"""Scope of guardrail rules and direction of detections in the sealed guardrail
log, against a real PostgreSQL (migration a0031).

Needs a database migrated to a0031 or later, named in
GUARDRAIL_SCOPE_TEST_DB_NAME (the DB_HOST, DB_PORT, DB_USER and DB_PASSWORD
variables give the rest); skipped otherwise. Every test works on a copy of that
database, which it drops at the end, so the database itself is left as it was.
That needs a role that may create databases and nobody else connected to it.
"""

import os
import subprocess
import sys
import uuid
from contextlib import asynccontextmanager
from datetime import timedelta
from pathlib import Path

import pytest

asyncpg = pytest.importorskip("asyncpg")

SRC = Path(__file__).resolve().parents[1] / "src"
sys.path.insert(0, str(SRC))

DB_NAME = os.getenv("GUARDRAIL_SCOPE_TEST_DB_NAME")
pytestmark = pytest.mark.skipif(not DB_NAME, reason="GUARDRAIL_SCOPE_TEST_DB_NAME not set")

REVISION, PREVIOUS = "a0031", "a0030"
FUNCTIONS = ("ai_gateway_log_row_hash_guardrail", "ai_gateway_log_row_text_guardrail")
GUARD = "ALTER TABLE ai_gateway_guardrail_logs {} TRIGGER ai_gateway_guardrail_logs_seal_guard"


async def _connect(database):
    return await asyncpg.connect(
        host=os.getenv("DB_HOST", "localhost"),
        port=int(os.getenv("DB_PORT", "5432")),
        user=os.getenv("DB_USER"),
        password=os.getenv("DB_PASSWORD"),
        database=database,
        server_settings={"search_path": "verifywise"},
    )


@pytest.fixture
async def copy():
    """The name of a fresh copy of the scratch database, at a0031."""
    name = f"{DB_NAME}_t_{uuid.uuid4().hex[:8]}"
    admin = await _connect("postgres")
    try:
        await admin.execute(f'CREATE DATABASE "{name}" TEMPLATE "{DB_NAME}"')
        try:
            # Nothing to do until a later migration exists.
            _migrate(name, "downgrade", REVISION)
            yield name
        finally:
            await admin.execute(f'DROP DATABASE "{name}" WITH (FORCE)')
    finally:
        await admin.close()


@pytest.fixture
async def conn(copy):
    c = await _connect(copy)
    try:
        yield c
    finally:
        await c.close()


@pytest.fixture
async def on_copy(copy, monkeypatch):
    """crud.log_seals and crud.guardrails read the copy."""
    from sqlalchemy.engine import URL
    from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine

    import crud.guardrails as guardrails
    import crud.log_seals as log_seals

    engine = create_async_engine(
        URL.create(
            "postgresql+asyncpg",
            username=os.getenv("DB_USER"),
            password=os.getenv("DB_PASSWORD"),
            host=os.getenv("DB_HOST", "localhost"),
            port=int(os.getenv("DB_PORT", "5432")),
            database=copy,
        ),
        connect_args={"server_settings": {"search_path": "verifywise"}},
    )
    session = async_sessionmaker(engine, expire_on_commit=False)

    @asynccontextmanager
    async def get_db():
        async with session() as db:
            yield db

    monkeypatch.setattr(log_seals, "get_db", get_db)
    monkeypatch.setattr(guardrails, "get_db", get_db)
    try:
        yield
    finally:
        await engine.dispose()


@pytest.fixture
def verify(on_copy):
    from crud.log_seals import verify

    return verify


def _alembic(database, *args):
    return subprocess.run(
        [sys.executable, "-m", "alembic", *args],
        cwd=SRC,
        env={**os.environ, "DB_NAME": database, "PYTHONPATH": "."},
        capture_output=True,
        text=True,
    )


def _migrate(database, *args):
    done = _alembic(database, *args)
    assert done.returncode == 0, done.stderr[-2000:]


async def _org(conn) -> int:
    return await conn.fetchval("INSERT INTO organizations (name) VALUES ('guardrail scope test') RETURNING id")


async def _detection(conn, org, direction=None) -> int:
    values = {"organization_id": org, "guardrail_type": "pii", "action_taken": "blocked", "matched_text": "é"}
    if direction:
        values["direction"] = direction
    marks = ", ".join(f"${i}" for i in range(1, len(values) + 1))
    return await conn.fetchval(
        f"INSERT INTO ai_gateway_guardrail_logs ({', '.join(values)}) VALUES ({marks}) RETURNING id",
        *values.values(),
    )


async def _rule(conn, org, scope) -> int:
    return await conn.fetchval(
        "INSERT INTO ai_gateway_guardrails (organization_id, guardrail_type, name, scope) "
        "VALUES ($1, 'pii', 'rule', $2) RETURNING id",
        org, scope,
    )


async def _seal(conn, org):
    return await conn.fetchval("SELECT ai_gateway_seal_logs($1, 'guardrail', $2, 100)", org, timedelta(0))


async def _text_and_hash(conn, row_id):
    return await conn.fetchrow(
        """
        SELECT ai_gateway_log_row_text_guardrail(t) AS text,
               encode(sha256(convert_to(ai_gateway_log_row_text_guardrail(t), 'UTF8')), 'hex') AS text_hash,
               ai_gateway_log_row_hash_guardrail(t) AS row_hash
        FROM ai_gateway_guardrail_logs t WHERE t.id = $1
        """,
        row_id,
    )


async def _version(conn):
    return await conn.fetchval("SELECT version_num FROM aigateway_alembic_version")


async def _schema(conn):
    """What the migration may change: columns, constraints and functions."""
    queries = (
        "SELECT table_name, column_name, data_type, column_default, is_nullable "
        "FROM information_schema.columns WHERE table_schema = 'verifywise'",
        "SELECT conrelid::regclass::text, conname, pg_get_constraintdef(oid) FROM pg_constraint "
        "WHERE connamespace = 'verifywise'::regnamespace",
        "SELECT oid::regprocedure::text, prosrc FROM pg_proc "
        "WHERE pronamespace = 'verifywise'::regnamespace AND proname LIKE 'ai_gateway%'",
    )
    return [sorted(map(str, await conn.fetch(q))) for q in queries]


async def test_seals_made_before_the_upgrade_verify_after_it(copy, conn, verify):
    _migrate(copy, "downgrade", PREVIOUS)
    org = await _org(conn)
    rows = [await _detection(conn, org) for _ in range(3)]
    before = [tuple(await _text_and_hash(conn, r)) for r in rows]
    assert await _seal(conn, org) == 3

    _migrate(copy, "upgrade", REVISION)

    assert [tuple(await _text_and_hash(conn, r)) for r in rows] == before
    assert await conn.fetch("SELECT DISTINCT direction FROM ai_gateway_guardrail_logs") == [("input",)]
    assert (await verify(org, "guardrail"))["status"] == "intact"

    # The chain goes on over rows of both directions.
    await _detection(conn, org, "input")
    await _detection(conn, org, "output")
    assert await _seal(conn, org) == 2
    out = await verify(org, "guardrail")
    assert (out["status"], out["seals_checked"], out["rows_checked"]) == ("intact", 2, 5)


async def test_text_and_hash_agree_and_only_output_is_in_the_text(conn):
    org = await _org(conn)
    row = await _detection(conn, org)
    asked = await _text_and_hash(conn, row)
    await conn.execute("UPDATE ai_gateway_guardrail_logs SET direction = 'output' WHERE id = $1", row)
    answered = await _text_and_hash(conn, row)

    assert asked["text_hash"] == asked["row_hash"]
    assert answered["text_hash"] == answered["row_hash"]
    assert "direction" not in asked["text"]
    assert '"direction": "output"' in answered["text"]
    assert asked["row_hash"] != answered["row_hash"]


@pytest.mark.parametrize("sealed, changed", [("input", "output"), ("output", "input")])
async def test_a_changed_direction_of_a_sealed_row_is_detected(conn, verify, sealed, changed):
    org = await _org(conn)
    row = await _detection(conn, org, sealed)
    assert await _seal(conn, org) == 1
    change = "UPDATE ai_gateway_guardrail_logs SET direction = $2 WHERE id = $1"
    with pytest.raises(asyncpg.IntegrityConstraintViolationError, match="sealed"):
        await conn.execute(change, row, changed)

    await conn.execute(GUARD.format("DISABLE"))
    await conn.execute(change, row, changed)
    await conn.execute(GUARD.format("ENABLE"))

    out = await verify(org, "guardrail")
    assert (out["status"], out["broken_seal"]["reason"]) == ("compromised", "rows_changed")


async def test_every_rule_checks_prompts_after_the_upgrade(copy, conn):
    _migrate(copy, "downgrade", PREVIOUS)
    org = await _org(conn)
    rules = [await _rule(conn, org, scope) for scope in ("input", "output", "both", "anything")]

    _migrate(copy, "upgrade", REVISION)

    scopes = await conn.fetch("SELECT id, scope FROM ai_gateway_guardrails WHERE organization_id = $1 ORDER BY id", org)
    assert [tuple(r) for r in scopes] == [(r, "input") for r in rules]


async def test_the_columns_take_only_their_values(conn):
    org = await _org(conn)
    for scope in ("input", "output", "both"):
        await _rule(conn, org, scope)
    with pytest.raises(asyncpg.CheckViolationError, match="ai_gateway_guardrails_scope_check"):
        await _rule(conn, org, "all")
    with pytest.raises(asyncpg.CheckViolationError):
        await _detection(conn, org, "both")


async def test_the_log_page_gets_the_direction(conn, on_copy):
    from crud.guardrails import get_guardrail_logs

    org = await _org(conn)
    rows = {await _detection(conn, org, d): d for d in ("input", "output")}
    assert {log["id"]: log["direction"] for log in await get_guardrail_logs(org)} == rows


async def test_downgrade_refuses_while_a_detection_in_an_answer_is_left(copy, conn, verify):
    org = await _org(conn)
    await _detection(conn, org, "output")
    assert await _seal(conn, org) == 1
    before = await _schema(conn)

    done = _alembic(copy, "downgrade", PREVIOUS)

    assert done.returncode != 0
    assert "ai_gateway_guardrail_logs still has detections in answers" in done.stderr
    assert await _schema(conn) == before
    assert await _version(conn) == REVISION
    assert (await verify(org, "guardrail"))["status"] == "intact"


async def test_downgrade_and_upgrade_again_keep_the_seals(copy, conn, verify):
    org = await _org(conn)
    await _detection(conn, org, "input")
    assert await _seal(conn, org) == 1
    upgraded = await _schema(conn)

    _migrate(copy, "downgrade", PREVIOUS)

    columns, constraints, functions = await _schema(conn)
    assert not [c for c in columns if "ai_gateway_guardrail_logs" in c and "direction" in c]
    assert not [c for c in constraints if "ai_gateway_guardrails_scope_check" in c]
    assert not [f for f in functions if any(name in f for name in FUNCTIONS) and "direction" in f]
    assert (await verify(org, "guardrail"))["status"] == "intact"

    _migrate(copy, "upgrade", REVISION)

    assert await _schema(conn) == upgraded
    assert (await verify(org, "guardrail"))["status"] == "intact"


async def test_the_downgrade_puts_back_the_functions_of_the_older_migrations(copy, conn):
    """Compared with what a0022 and a0024 install on their own, not only with
    what this migration's downgrade says they were."""
    from importlib import util

    _migrate(copy, "downgrade", PREVIOUS)
    sources = "SELECT proname, prosrc FROM pg_proc WHERE proname = ANY($1::text[]) ORDER BY proname"
    restored = await conn.fetch(sources, list(FUNCTIONS))

    versions = SRC / "database" / "migrations" / "versions"
    loaded = {}
    for name in ("a0022_log_seals", "a0024_log_export"):
        spec = util.spec_from_file_location(f"{name}_for_test", versions / f"{name}.py")
        loaded[name] = util.module_from_spec(spec)
        spec.loader.exec_module(loaded[name])
    table, hash_function, columns = loaded["a0022_log_seals"].LOG_TABLES["guardrail"]
    await conn.execute(loaded["a0022_log_seals"]._row_hash_function(table, hash_function, columns))
    await conn.execute(loaded["a0024_log_export"]._row_text_function("guardrail", table, columns))

    assert restored == await conn.fetch(sources, list(FUNCTIONS))
