"""The raw prompt table as a sealed log type, against a real PostgreSQL (migration a0030).

Needs a database migrated to a0030 or later without raw prompts, named in
RAW_PROMPTS_TEST_DB_NAME (the DB_HOST, DB_PORT, DB_USER and DB_PASSWORD
variables give the rest); skipped otherwise. Every test works on a copy of that
database, which it drops at the end, so the database itself is left as it was.
That needs a role that may create databases and nobody else connected to it.
"""

import asyncio
import importlib.util
import os
import subprocess
import sys
import uuid
from contextlib import asynccontextmanager
from datetime import timedelta
from pathlib import Path
from unittest.mock import MagicMock

import pytest

asyncpg = pytest.importorskip("asyncpg")

SRC = Path(__file__).resolve().parents[1] / "src"
sys.path.insert(0, str(SRC))

DB_NAME = os.getenv("RAW_PROMPTS_TEST_DB_NAME")
pytestmark = pytest.mark.skipif(not DB_NAME, reason="RAW_PROMPTS_TEST_DB_NAME not set")

NOW = timedelta(0)
OLD_TYPES = ("spend", "guardrail", "agent_control")
REVISION, PREVIOUS = "a0030", "a0029"

OLD_ROWS = {
    "spend": "INSERT INTO ai_gateway_spend_logs (organization_id, model, provider, request_messages) "
    "VALUES ($1, 'gpt-x', 'openai', '[{\"role\": \"user\"}]')",
    "guardrail": "INSERT INTO ai_gateway_guardrail_logs (organization_id, guardrail_type, action_taken) "
    "VALUES ($1, 'pii', 'blocked')",
    "agent_control": "INSERT INTO ai_gateway_mcp_audit_logs (organization_id, tool_name, result_status) "
    "VALUES ($1, 'read_file', 'allowed')",
}

TYPED_TABLES = (
    "ai_gateway_log_seals",
    "ai_gateway_log_prune_checkpoints",
    "ai_gateway_log_removals",
    "ai_gateway_log_exports",
)


async def _connect(database, **server_settings):
    return await asyncpg.connect(
        host=os.getenv("DB_HOST", "localhost"),
        port=int(os.getenv("DB_PORT", "5432")),
        user=os.getenv("DB_USER"),
        password=os.getenv("DB_PASSWORD"),
        database=database,
        server_settings={"search_path": "verifywise", **server_settings},
    )


@pytest.fixture
async def copy():
    """The name of a fresh copy of the scratch database."""
    name = f"{DB_NAME}_t_{uuid.uuid4().hex[:8]}"
    admin = await _connect("postgres")
    try:
        await admin.execute(f'CREATE DATABASE "{name}" TEMPLATE "{DB_NAME}"')
        try:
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


@asynccontextmanager
async def _get_db_on(database):
    """A replacement for database.db.get_db that connects to the given database."""
    from sqlalchemy.engine import URL
    from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine

    engine = create_async_engine(
        URL.create(
            "postgresql+asyncpg",
            username=os.getenv("DB_USER"),
            password=os.getenv("DB_PASSWORD"),
            host=os.getenv("DB_HOST", "localhost"),
            port=int(os.getenv("DB_PORT", "5432")),
            database=database,
        ),
        connect_args={"server_settings": {"search_path": "verifywise"}},
    )
    session = async_sessionmaker(engine, expire_on_commit=False)

    @asynccontextmanager
    async def get_db():
        async with session() as db:
            yield db

    try:
        yield get_db
    finally:
        await engine.dispose()


@pytest.fixture
async def verify(copy, monkeypatch):
    """crud.log_seals.verify on the copy."""
    import crud.log_seals as log_seals

    async with _get_db_on(copy) as get_db:
        monkeypatch.setattr(log_seals, "get_db", get_db)
        yield log_seals.verify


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
    return await conn.fetchval("INSERT INTO organizations (name) VALUES ('raw prompt test') RETURNING id")


async def _raw_prompt(conn, org, **values) -> int:
    row = {
        "organization_id": org,
        "ref": uuid.uuid4(),
        "source": "api",
        "model": "gpt-x",
        "guardrail_outcome": "allowed",
        "key_fingerprint": "0123456789abcdef",
        "content": "bm9uY2UgdGV4dCB0YWc=",
        **values,
    }
    marks = ", ".join(f"${i}" for i in range(1, len(row) + 1))
    return await conn.fetchval(
        f"INSERT INTO ai_gateway_raw_prompts ({', '.join(row)}, requested_at) "
        f"VALUES ({marks}, now() - interval '3 seconds') RETURNING id",
        *row.values(),
    )


async def _seal(conn, org, log_type="raw_prompt"):
    return await conn.fetchval("SELECT ai_gateway_seal_logs($1, $2, $3, 100)", org, log_type, NOW)


async def _function_source(conn, name):
    return await conn.fetchval(
        "SELECT prosrc FROM pg_proc WHERE proname = $1 AND pronamespace = 'verifywise'::regnamespace", name
    )


async def _schema(conn):
    """What the migration may change: columns, constraints, triggers and functions."""
    queries = (
        "SELECT table_name, column_name, data_type, column_default, is_nullable "
        "FROM information_schema.columns WHERE table_schema = 'verifywise'",
        "SELECT conrelid::regclass::text, conname, pg_get_constraintdef(oid) FROM pg_constraint "
        "WHERE connamespace = 'verifywise'::regnamespace",
        "SELECT tgrelid::regclass::text, tgname FROM pg_trigger WHERE NOT tgisinternal",
        "SELECT oid::regprocedure::text, prosrc FROM pg_proc "
        "WHERE pronamespace = 'verifywise'::regnamespace AND proname LIKE 'ai_gateway%'",
    )
    return [sorted(map(str, await conn.fetch(q))) for q in queries]


async def test_a_raw_prompt_is_sealed_and_verifies(conn, verify):
    org = await _org(conn)
    await _raw_prompt(conn, org)
    await _raw_prompt(conn, org, source="app", guardrail_outcome="blocked", incomplete=True)

    assert await _seal(conn, org) == 2

    out = await verify(org, "raw_prompt")
    assert (out["status"], out["rows_checked"]) == ("intact", 2)


async def test_a_sealed_raw_prompt_cannot_be_changed_or_deleted(conn):
    org = await _org(conn)
    row = await _raw_prompt(conn, org)
    await _seal(conn, org)

    with pytest.raises(asyncpg.IntegrityConstraintViolationError, match="sealed"):
        await conn.execute("UPDATE ai_gateway_raw_prompts SET incomplete = true WHERE id = $1", row)
    with pytest.raises(asyncpg.IntegrityConstraintViolationError, match="retention or a recorded removal"):
        await conn.execute("DELETE FROM ai_gateway_raw_prompts WHERE id = $1", row)


async def test_a_change_made_with_the_guard_off_is_detected(conn, verify):
    # Every column: one that the row hash left out could be changed unseen.
    changes = [
        "content = 'b3RoZXI='",
        "ref = gen_random_uuid()",
        "source = 'app'",
        "endpoint_id = 5",
        "model = 'other'",
        "virtual_key_id = 5",
        "user_id = 5",
        "agent_run_id = 'run'",
        "guardrail_outcome = 'blocked'",
        "incomplete = true",
        "key_fingerprint = 'fedcba9876543210'",
        "requested_at = requested_at - interval '1 second'",
        "created_at = created_at - interval '1 second'",
    ]
    guard = "ALTER TABLE ai_gateway_raw_prompts {} TRIGGER ai_gateway_raw_prompts_seal_guard"
    for change in changes:
        org = await _org(conn)
        row = await _raw_prompt(conn, org)
        assert await _seal(conn, org) == 1
        await conn.execute(guard.format("DISABLE"))
        await conn.execute(f"UPDATE ai_gateway_raw_prompts SET {change} WHERE id = $1", row)
        await conn.execute(guard.format("ENABLE"))

        out = await verify(org, "raw_prompt")

        assert out["status"] == "compromised", change
        assert out["broken_seal"]["reason"] == "rows_changed", change


async def test_the_hash_is_the_row_texts_and_no_time_zone_changes_it(copy, conn):
    row = await _raw_prompt(conn, await _org(conn))
    seen = set()
    for zone in ("UTC", "America/Toronto", "Asia/Kolkata"):
        other = await _connect(copy, timezone=zone)
        try:
            text, text_hash, row_hash = await other.fetchrow(
                """
                SELECT ai_gateway_log_row_text_raw_prompt(t),
                       encode(sha256(convert_to(ai_gateway_log_row_text_raw_prompt(t), 'UTF8')), 'hex'),
                       ai_gateway_log_row_hash_raw_prompt(t)
                FROM ai_gateway_raw_prompts t WHERE t.id = $1
                """,
                row,
            )
        finally:
            await other.close()
        assert text_hash == row_hash
        seen.add((text, row_hash))
    assert len(seen) == 1


async def test_the_table_refuses_unknown_values_and_a_second_ref(conn):
    org = await _org(conn)
    for bad in ({"source": "web"}, {"guardrail_outcome": "masked"}):
        with pytest.raises(asyncpg.CheckViolationError):
            await _raw_prompt(conn, org, **bad)
    ref = uuid.uuid4()
    await _raw_prompt(conn, org, ref=ref)
    with pytest.raises(asyncpg.UniqueViolationError):
        await _raw_prompt(conn, org, ref=ref)


async def test_the_settings_start_off_and_keep_prompts_indefinitely(conn):
    org = await _org(conn)
    await conn.execute(
        "INSERT INTO ai_gateway_guardrail_settings (organization_id) VALUES ($1) ON CONFLICT DO NOTHING", org
    )
    row = await conn.fetchrow(
        "SELECT store_raw_prompts, raw_prompt_retention_days, raw_prompts_not_stored, "
        "raw_prompts_not_stored_at FROM ai_gateway_guardrail_settings WHERE organization_id = $1",
        org,
    )
    assert tuple(row) == (False, None, 0, None)
    update = "UPDATE ai_gateway_guardrail_settings SET raw_prompt_retention_days = $2 WHERE organization_id = $1"
    for days in (1, 3650):
        await conn.execute(update, org, days)
    for days in (0, 3651):
        with pytest.raises(asyncpg.CheckViolationError):
            await conn.execute(update, org, days)


async def test_old_seals_verify_after_the_upgrade_and_new_ones_follow(copy, conn, verify):
    _migrate(copy, "downgrade", PREVIOUS)
    org = await _org(conn)
    for log_type in OLD_TYPES:
        await conn.execute(OLD_ROWS[log_type], org)
        assert await _seal(conn, org, log_type) == 1

    _migrate(copy, "upgrade", REVISION)

    for log_type in OLD_TYPES:
        assert (await verify(org, log_type))["status"] == "intact"
        await conn.execute(OLD_ROWS[log_type], org)
        assert await _seal(conn, org, log_type) == 1
        out = await verify(org, log_type)
        assert (out["status"], out["seals_checked"]) == ("intact", 2)


async def test_only_the_new_type_is_added_to_the_functions(copy, conn):
    names = ("ai_gateway_log_batch", "ai_gateway_seal_logs")
    new = {n: (await _function_source(conn, n)).splitlines() for n in names}
    _migrate(copy, "downgrade", PREVIOUS)
    downgraded = {n: await _function_source(conn, n) for n in names}

    # What a0022 itself installs, not only what the downgrade puts back.
    path = SRC / "database" / "migrations" / "versions" / "a0022_log_seals.py"
    spec = importlib.util.spec_from_file_location("a0022_for_test", path)
    a0022 = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(a0022)
    executed = []
    a0022.op = MagicMock()
    a0022.op.execute.side_effect = executed.append
    a0022.upgrade()

    for name in names:
        original = next(s for s in executed if f"FUNCTION {name}(" in s).split("$fn$")[1]
        assert downgraded[name] == original
        added = [line for line in new[name] if "raw_prompt" in line]
        assert [line.strip() for line in added] == ["WHEN 'raw_prompt' THEN 'ai_gateway_raw_prompts'"]
        assert [line for line in new[name] if line not in added] == original.splitlines()


async def test_downgrade_refuses_while_there_are_prompts(copy, conn):
    org = await _org(conn)
    await _raw_prompt(conn, org)
    before = await _schema(conn)

    done = _alembic(copy, "downgrade", PREVIOUS)

    assert done.returncode != 0
    assert "ai_gateway_raw_prompts still has rows" in done.stderr
    assert await _schema(conn) == before
    assert await conn.fetchval("SELECT count(*) FROM ai_gateway_raw_prompts") == 1
    assert await conn.fetchval("SELECT version_num FROM aigateway_alembic_version") == REVISION


async def test_downgrade_refuses_while_a_seal_or_progress_of_the_type_is_left(copy, conn):
    org = await _org(conn)
    for progress in ("exported_through", "rows_pruned_before_copy"):
        await conn.execute(
            f"INSERT INTO ai_gateway_log_exports (organization_id, log_type, {progress}) "
            "VALUES ($1, 'raw_prompt', 1)",
            org,
        )
        done = _alembic(copy, "downgrade", PREVIOUS)
        assert done.returncode != 0, progress
        assert "ai_gateway_log_exports still has raw_prompt rows" in done.stderr
        await conn.execute("DELETE FROM ai_gateway_log_exports WHERE organization_id = $1", org)

    # Retention leaves the seal and its checkpoint after the prompt is gone.
    row = await _raw_prompt(conn, org, created_at=await conn.fetchval("SELECT now() - interval '40 days'"))
    await _seal(conn, org)
    await conn.execute(
        "INSERT INTO ai_gateway_log_prune_checkpoints (organization_id, log_type, through_seq, through_id, cutoff) "
        "VALUES ($1, 'raw_prompt', 1, $2, now() - interval '30 days')",
        org,
        row,
    )
    await conn.execute("SELECT set_config('verifywise.gateway_log_delete', 'retention', false)")
    await conn.execute("DELETE FROM ai_gateway_raw_prompts WHERE id = $1", row)
    done = _alembic(copy, "downgrade", PREVIOUS)
    assert done.returncode != 0
    assert "ai_gateway_log_seals still has raw_prompt rows" in done.stderr
    assert await conn.fetchval("SELECT version_num FROM aigateway_alembic_version") == REVISION


async def test_downgrade_drops_progress_rows_that_hold_nothing_copied(copy, conn):
    # A copy run that failed writes one for every organization and type.
    org = await _org(conn)
    await conn.executemany(
        "INSERT INTO ai_gateway_log_exports (organization_id, log_type, last_error) VALUES ($1, $2, 'failed')",
        [(org, "raw_prompt"), (org, "spend")],
    )

    _migrate(copy, "downgrade", PREVIOUS)

    left = await conn.fetch("SELECT log_type FROM ai_gateway_log_exports WHERE organization_id = $1", org)
    assert [r["log_type"] for r in left] == ["spend"]


async def test_downgrade_when_empty_and_upgrade_again(copy, conn, verify):
    upgraded = await _schema(conn)
    org = await _org(conn)

    _migrate(copy, "downgrade", PREVIOUS)

    assert await conn.fetchval("SELECT to_regclass('ai_gateway_raw_prompts')") is None
    assert not [c for part in await _schema(conn) for c in part if "raw_prompt" in c]
    for table in TYPED_TABLES:
        definition = await conn.fetchval(
            "SELECT pg_get_constraintdef(oid) FROM pg_constraint "
            "WHERE conrelid = $1::text::regclass AND contype = 'c' AND conname LIKE '%log_type_check'",
            table,
        )
        assert all(f"'{t}'" in definition for t in OLD_TYPES)
        assert ("'audit_ledger'" in definition) == (table == "ai_gateway_log_exports")

    _migrate(copy, "upgrade", REVISION)

    assert await _schema(conn) == upgraded
    await _raw_prompt(conn, org)
    assert await _seal(conn, org) == 1
    assert (await verify(org, "raw_prompt"))["status"] == "intact"


# ─── the switch (crud/guardrails.py) ─────────────────────────────────────────

LEDGER_LOCK = "SELECT pg_advisory_xact_lock(hashtext('feature_settings'), {})"


@pytest.fixture
async def save(copy, monkeypatch):
    """crud.guardrails' settings save on the copy, with a usable key."""
    import base64

    import crud.guardrails as guardrails
    from config import settings
    from services import lookup_cache

    async def no_cache():
        return None

    monkeypatch.setattr(lookup_cache, "invalidate", no_cache)
    monkeypatch.setattr(settings, "raw_prompt_encryption_key", base64.b64encode(bytes(range(32))).decode())
    async with _get_db_on(copy) as get_db:
        monkeypatch.setattr(guardrails, "get_db", get_db)
        yield guardrails.upsert_guardrail_settings_with_previous


async def _stored(conn, org):
    row = await conn.fetchrow(
        "SELECT store_raw_prompts, raw_prompt_retention_days FROM ai_gateway_guardrail_settings "
        "WHERE organization_id = $1",
        org,
    )
    return tuple(row) if row else None


async def _ledger(conn, org, on):
    await conn.execute("DELETE FROM feature_settings WHERE organization_id = $1", org)
    await conn.execute(
        "INSERT INTO feature_settings (organization_id, audit_ledger_enabled) VALUES ($1, $2)", org, on
    )


async def test_the_first_save_of_an_organization_can_switch_the_store_on(conn, save):
    # No settings row, and no feature_settings row: the ledger is on by default.
    org = await _org(conn)

    row, previous = await save(org, {"store_raw_prompts": True, "raw_prompt_retention_days": 30})

    assert (row["store_raw_prompts"], row["raw_prompt_retention_days"]) == (True, 30)
    assert previous["raw_prompt_retention_days"] is None
    assert await _stored(conn, org) == (True, 30)

    # A save without the fields keeps them; null goes back to indefinitely.
    await save(org, {"log_retention_days": 14})
    assert await _stored(conn, org) == (True, 30)
    _, previous = await save(org, {"store_raw_prompts": False, "raw_prompt_retention_days": None})
    assert previous["raw_prompt_retention_days"] == 30
    assert await _stored(conn, org) == (False, None)


async def test_the_store_needs_this_organizations_ledger(conn, save):
    from fastapi import HTTPException

    org, other = await _org(conn), await _org(conn)
    await _ledger(conn, org, False)

    with pytest.raises(HTTPException) as exc:
        await save(org, {"store_raw_prompts": True})
    assert (exc.value.status_code, exc.value.detail["code"]) == (409, "audit_ledger_off")
    assert await _stored(conn, org) is None  # nothing is left behind, not even the row

    await save(other, {"store_raw_prompts": True})
    await _ledger(conn, org, True)
    await save(org, {"store_raw_prompts": True})
    assert await _stored(conn, org) == (True, None)


async def test_the_switch_waits_for_a_change_of_the_ledger_and_sees_it(copy, conn, save):
    """The lock is the one updateFeatureSettingsQuery (Servers) takes: while it
    is held the switch waits, and then reads what that change saved."""
    from fastapi import HTTPException

    org, other = await _org(conn), await _org(conn)
    ledger_change = await _connect(copy)
    try:
        transaction = ledger_change.transaction()
        await transaction.start()
        # As Sequelize sends it, with the id written into the statement.
        await ledger_change.execute(LEDGER_LOCK.format(org))

        switch = asyncio.create_task(save(org, {"store_raw_prompts": True}))
        async with asyncio.timeout(10):
            while not await conn.fetchval(
                "SELECT count(*) FROM pg_locks WHERE locktype = 'advisory' AND NOT granted "
                "AND database = (SELECT oid FROM pg_database WHERE datname = current_database())"
            ):
                assert not switch.done()
                await asyncio.sleep(0.02)
            # Neither another organization nor a save that leaves the switch out waits.
            await save(other, {"store_raw_prompts": True})
            await save(org, {"log_retention_days": 14})
        assert not switch.done()

        await _ledger(ledger_change, org, False)
        await transaction.commit()

        with pytest.raises(HTTPException) as exc:
            async with asyncio.timeout(10):
                await switch
        assert exc.value.detail["code"] == "audit_ledger_off"
        assert await _stored(conn, org) == (False, None)
    finally:
        await ledger_change.close()


# ─── writing (services/raw_prompt_writer.py) ─────────────────────────────────

@pytest.fixture
async def writer(copy, monkeypatch):
    """The running writer on the copy, with a usable key and short pauses."""
    import base64

    from config import settings
    from services import raw_prompt_writer

    monkeypatch.setattr(settings, "raw_prompt_encryption_key", base64.b64encode(bytes(range(32))).decode())
    monkeypatch.setattr(raw_prompt_writer, "FIRST_PAUSE", 0.05)
    monkeypatch.setattr(raw_prompt_writer, "COUNT_SECONDS", 0.05)
    async with _get_db_on(copy) as get_db:
        monkeypatch.setattr(raw_prompt_writer, "get_db", get_db)
        raw_prompt_writer.start()
        yield raw_prompt_writer
        await raw_prompt_writer.stop(timeout=3)


def _captured(writer, org, **values):
    return writer.capture(
        {"store_raw_prompts": True}, organization_id=org, source="api",
        **{"messages": [{"role": "user", "content": "hello 🙂 \x00"}], **values},
    )


async def _settings_row(conn, org, not_stored=0):
    await conn.execute(
        "INSERT INTO ai_gateway_guardrail_settings (organization_id, store_raw_prompts, raw_prompts_not_stored) "
        "VALUES ($1, true, $2)", org, not_stored,
    )


async def _not_stored(conn, org):
    return tuple(await conn.fetchrow(
        "SELECT raw_prompts_not_stored, raw_prompts_not_stored_at FROM ai_gateway_guardrail_settings "
        "WHERE organization_id = $1", org,
    ))


async def _all_written(writer):
    async with asyncio.timeout(10):
        while writer._writer.lanes or writer._writer.sealing:
            await asyncio.sleep(0.01)


async def test_a_prompt_is_written_once_opens_again_and_is_sealed(conn, writer, verify):
    from services.raw_prompt_crypto import open_sealed

    org = await _org(conn)
    await _settings_row(conn, org)
    prompt = _captured(
        writer, org, template_values={"name": "Ada"}, endpoint_id=4, model="m\x00" + "x" * 300,
        virtual_key_id=5, user_id=6, agent_run_id="run\x00 1",
    )
    await asyncio.gather(writer.store(prompt, "blocked"), writer.store(prompt, "blocked"))
    await _all_written(writer)
    await writer.store(prompt, "blocked")
    await _all_written(writer)

    (row,) = await conn.fetch("SELECT * FROM ai_gateway_raw_prompts WHERE organization_id = $1", org)
    assert await _not_stored(conn, org) == (0, None)  # writing it again is no failure
    assert (row["ref"], row["requested_at"]) == (prompt.ref, prompt.requested_at)
    assert (row["source"], row["guardrail_outcome"], row["incomplete"]) == ("api", "blocked", False)
    assert (row["endpoint_id"], row["virtual_key_id"], row["user_id"]) == (4, 5, 6)
    assert (row["model"], row["agent_run_id"]) == ("m" + "x" * 254, "run 1")
    assert open_sealed(org, prompt.ref, row["content"], row["key_fingerprint"]) == {
        "messages": prompt.messages, "template_values": {"name": "Ada"},
    }
    assert await _seal(conn, org) == 1
    assert (await verify(org, "raw_prompt"))["status"] == "intact"


async def test_what_the_database_refuses_for_good_is_counted_at_once(conn, writer):
    """The rows next to it are written, and the number is added to the stored one."""
    org, deleted = await _org(conn), await _org(conn)
    await _settings_row(conn, org, not_stored=40)
    await conn.execute("DELETE FROM organizations WHERE id = $1", deleted)

    # Too large for the column: the driver refuses it before it is sent.
    prompts = [_captured(writer, org, endpoint_id=2**40 if i == 2 else i) for i in range(5)]
    for prompt in [*prompts, _captured(writer, deleted)]:
        await writer.store(prompt, "allowed")
    await _all_written(writer)

    stored = await conn.fetch("SELECT endpoint_id FROM ai_gateway_raw_prompts ORDER BY endpoint_id")
    assert [row["endpoint_id"] for row in stored] == [0, 1, 3, 4]
    number, at = await _not_stored(conn, org)
    assert number == 41
    assert at >= prompts[2].requested_at


async def test_the_number_stops_at_the_largest_the_column_holds(conn, writer, monkeypatch):
    from config import settings

    org = await _org(conn)
    await _settings_row(conn, org, not_stored=2**31 - 1)
    monkeypatch.setattr(settings, "raw_prompt_encryption_key", "")
    await writer.store(_captured(writer, org), "allowed")
    await _all_written(writer)
    number, at = await _not_stored(conn, org)
    assert number == 2**31 - 1 and at is not None


async def test_a_lock_and_a_lost_connection_delay_only_their_organization(conn, writer):
    """The lock is the one ai_gateway_seal_logs takes."""
    org, other = await _org(conn), await _org(conn)
    await _settings_row(conn, org)
    waiting = (
        "SELECT pid FROM pg_locks WHERE locktype = 'advisory' AND NOT granted "
        "AND database = (SELECT oid FROM pg_database WHERE datname = current_database())"
    )
    async with conn.transaction():
        await conn.execute("SELECT pg_advisory_xact_lock(9102, hashtext($1))", f"{org}:raw_prompt")
        await writer.store(_captured(writer, org), "allowed")
        async with asyncio.timeout(10):
            while not (pid := await conn.fetchval(waiting)):
                await asyncio.sleep(0.01)
            await writer.store(_captured(writer, other), "allowed")
            while not await conn.fetchval("SELECT count(*) FROM ai_gateway_raw_prompts WHERE organization_id = $1", other):
                await asyncio.sleep(0.01)
            await conn.execute("SELECT pg_terminate_backend($1)", pid)
            while await conn.fetchval(waiting) in (None, pid):  # it comes back on a new connection
                await asyncio.sleep(0.01)
    await _all_written(writer)
    assert await conn.fetchval("SELECT count(*) FROM ai_gateway_raw_prompts WHERE organization_id = $1", org) == 1
    assert (await _not_stored(conn, org))[0] == 0
