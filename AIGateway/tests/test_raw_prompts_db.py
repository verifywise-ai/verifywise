"""The raw prompt table as a sealed log type, against a real PostgreSQL (migration a0030).

Needs a database migrated to a0030 or later without raw prompts, named in
RAW_PROMPTS_TEST_DB_NAME (the DB_HOST, DB_PORT, DB_USER and DB_PASSWORD
variables give the rest); skipped otherwise. Every test works on a copy of that
database, which it drops at the end, so the database itself is left as it was.
That needs a role that may create databases and nobody else connected to it.
"""

import asyncio
import base64
import hashlib
import importlib.util
import json
import os
import socket
import subprocess
import sys
import threading
import time
import uuid
from collections import Counter
from contextlib import asynccontextmanager
from datetime import datetime, timedelta, timezone
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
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
async def _get_db_on(database, **options):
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
        **options,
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


async def _version(conn):
    return await conn.fetchval("SELECT version_num FROM aigateway_alembic_version")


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
    before, version = await _schema(conn), await _version(conn)

    done = _alembic(copy, "downgrade", PREVIOUS)

    assert done.returncode != 0
    assert "ai_gateway_raw_prompts still has rows" in done.stderr
    assert await _schema(conn) == before
    assert await conn.fetchval("SELECT count(*) FROM ai_gateway_raw_prompts") == 1
    assert await _version(conn) == version


async def test_downgrade_refuses_while_a_seal_or_progress_of_the_type_is_left(copy, conn):
    org, version = await _org(conn), await _version(conn)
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
    assert await _version(conn) == version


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
    # The backend's own list of the records with a retention period names the table too.
    assert not [c for part in await _schema(conn) for c in part
                if "raw_prompt" in c and "data_retention_runs" not in c]
    for table in TYPED_TABLES:
        definition = await conn.fetchval(
            "SELECT pg_get_constraintdef(oid) FROM pg_constraint "
            "WHERE conrelid = $1::text::regclass AND contype = 'c' AND conname LIKE '%log_type_check'",
            table,
        )
        assert all(f"'{t}'" in definition for t in OLD_TYPES)
        assert ("'audit_ledger'" in definition) == (table == "ai_gateway_log_exports")

    _migrate(copy, "upgrade", "head")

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

    import crud.cache as cache
    import crud.guardrails as guardrails
    from config import settings
    from services import cache_previews, lookup_cache

    async def no_cache():
        return None

    monkeypatch.setattr(lookup_cache, "invalidate", no_cache)
    monkeypatch.setattr(settings, "raw_prompt_encryption_key", base64.b64encode(bytes(range(32))).decode())
    async with _get_db_on(copy) as get_db:
        monkeypatch.setattr(guardrails, "get_db", get_db)
        monkeypatch.setattr(cache, "get_db", get_db)
        monkeypatch.setattr(cache_previews, "PAUSE_SECONDS", 0.2)
        yield guardrails.upsert_guardrail_settings_with_previous
        await cache_previews.stop()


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


async def _cached(conn, number):
    """An organization with that many cached answers. Its id and their endpoint."""
    org = await _org(conn)
    endpoint = await _endpoint(conn, org, "ok", "http://127.0.0.1")
    await conn.execute(
        "INSERT INTO ai_gateway_cache (organization_id, endpoint_id, prompt_hash, model, prompt_preview, "
        "response_body, expires_at) SELECT $1, $2, 'h' || i, 'm', 'my card is', '{\"answer\": 1}', "
        "now() + interval '1 hour' FROM generate_series(1, $3) i", org, endpoint, number)
    return org, endpoint


async def _previews(conn, org):
    """How many cached answers of the organization have a preview, and how many there are."""
    return tuple(await conn.fetchrow(
        "SELECT count(*) FILTER (WHERE prompt_preview <> ''), count(*) FILTER (WHERE response_body <> '') "
        "FROM ai_gateway_cache WHERE organization_id = $1", org))


async def _cleared():
    from services import cache_previews

    async with asyncio.timeout(20):
        await asyncio.gather(*cache_previews._tasks)


async def _store_answer(org, endpoint, prompt_hash="h1"):
    """As a request that read the store as off."""
    import crud.cache as cache

    await cache.store_cached_response(
        organization_id=org, endpoint_id=endpoint, prompt_hash=prompt_hash, model="m",
        prompt_preview="my card is", response_body="{}", prompt_tokens=1, completion_tokens=1,
        total_tokens=2, cost_usd=0.1, ttl_seconds=3600,
        expires_at=datetime.now(timezone.utc) + timedelta(hours=1),
    )


async def test_switching_on_clears_the_previews_of_that_organization_also_a_locked_one(copy, conn, save):
    (org, endpoint), (other, _) = await _cached(conn, 2500), await _cached(conn, 2500)
    reader = await _connect(copy)
    try:
        async with reader.transaction():
            await reader.execute(
                "SELECT 1 FROM ai_gateway_cache WHERE organization_id = $1 AND prompt_hash = 'h700' FOR UPDATE", org)
            async with asyncio.timeout(5):  # the switch does not wait for it
                await save(org, {"store_raw_prompts": True})
            async with asyncio.timeout(10):
                while (await _previews(conn, org))[0] > 1:
                    await asyncio.sleep(0.02)
            assert await _previews(conn, org) == (1, 2500)
        await _cleared()
    finally:
        await reader.close()
    assert await _previews(conn, org) == (0, 2500)
    assert await _previews(conn, other) == (2500, 2500)


async def test_a_hit_does_not_wait_for_the_whole_clearing(conn, save, monkeypatch):
    import crud.cache as cache
    from services import cache_previews

    org, endpoint = await _cached(conn, 2500)
    first, go_on = asyncio.Event(), asyncio.Event()
    clear = cache_previews.clear_prompt_previews

    async def one_batch_then_wait(*args):
        done = await clear(*args)
        first.set()
        await go_on.wait()
        return done

    monkeypatch.setattr(cache_previews, "clear_prompt_previews", one_batch_then_wait)
    await save(org, {"store_raw_prompts": True})
    async with asyncio.timeout(5):
        await first.wait()
        for prompt_hash in ("h1", "h2500"):  # of the first batch, and of one still to come
            hit = await cache.get_cached_response(org, endpoint, prompt_hash)
            await cache.increment_hit_count(hit["id"])
    assert await _previews(conn, org) == (1500, 2500)
    go_on.set()
    await _cleared()
    assert await _previews(conn, org) == (0, 2500)


async def test_an_answer_stored_while_the_store_is_on_gets_no_preview(conn, save, monkeypatch):
    """The request still thinks it is off. A new entry, and one that is there already."""
    from services import cache_previews

    monkeypatch.setattr(cache_previews, "start", lambda org_id: None)
    (org, endpoint), (other, others) = await _cached(conn, 1), await _cached(conn, 1)
    await save(org, {"store_raw_prompts": True})
    for prompt_hash in ("h1", "new"):
        await _store_answer(org, endpoint, prompt_hash)
        await _store_answer(other, others, prompt_hash)
    assert await _previews(conn, org) == (0, 2)
    assert await _previews(conn, other) == (2, 2)


async def test_an_insert_that_began_before_the_switch_is_cleared_after_it(copy, conn, save, monkeypatch):
    from services import cache_previews

    monkeypatch.setattr(cache_previews, "PAUSE_SECONDS", 1)
    org, endpoint = await _cached(conn, 1)
    # Nothing to find for the first pass.
    await conn.execute("UPDATE ai_gateway_cache SET prompt_preview = '' WHERE organization_id = $1", org)
    blocker = await _connect(copy)
    try:
        transaction = blocker.transaction()
        await transaction.start()
        await blocker.execute("SELECT 1 FROM ai_gateway_cache WHERE organization_id = $1 FOR UPDATE", org)
        storing = asyncio.create_task(_store_answer(org, endpoint))
        async with asyncio.timeout(10):
            while not await conn.fetchval(
                "SELECT count(*) FROM pg_stat_activity WHERE datname = current_database() AND wait_event_type = 'Lock'"
            ):
                await asyncio.sleep(0.02)
        await save(org, {"store_raw_prompts": True})
        await asyncio.sleep(0.4)  # the first pass
        assert not storing.done()
        await transaction.commit()
        await storing
    finally:
        await blocker.close()
    await _cleared()
    assert await _previews(conn, org) == (0, 1)


@pytest.mark.parametrize("on, held", [(True, "the ledger lock"), (True, "the settings row"), (False, "the settings row")])
async def test_a_switch_gives_up_when_it_has_to_wait_too_long(copy, conn, save, monkeypatch, on, held):
    import crud.guardrails as guardrails
    from fastapi import HTTPException

    assert guardrails.SWITCH_LOCK_SECONDS == guardrails.SWITCH_STATEMENT_SECONDS == 5
    assert guardrails.SWITCH_SECONDS <= 15
    org = await _org(conn)
    await save(org, {"store_raw_prompts": not on})
    other_change = await _connect(copy)
    try:
        transaction = other_change.transaction()
        await transaction.start()
        if held == "the ledger lock":
            await other_change.execute(LEDGER_LOCK.format(org))
        else:
            await other_change.execute(
                "UPDATE ai_gateway_guardrail_settings SET updated_at = now() WHERE organization_id = $1", org)
        with pytest.raises(HTTPException) as exc:
            async with asyncio.timeout(8):
                await save(org, {"store_raw_prompts": on, "log_retention_days": 14})
        await transaction.commit()
    finally:
        await other_change.close()
    assert (exc.value.status_code, exc.value.detail["code"]) == (503, "raw_prompt_store_busy")
    await asyncio.sleep(0.3)
    row = await conn.fetchrow(
        "SELECT store_raw_prompts, log_retention_days FROM ai_gateway_guardrail_settings WHERE organization_id = $1", org)
    assert tuple(row) == (not on, 90)
    # The limits ended with that transaction.
    await save(org, {"store_raw_prompts": on})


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
    from utils.agent_run_id import storable_run_id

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
    # A run id that is not printable is stored as its hash, as in the spend row.
    assert (row["model"], row["agent_run_id"]) == ("m" + "x" * 254, storable_run_id("run\x00 1"))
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


# ─── The other places a prompt reaches ───────────────────────────────────────

async def test_the_error_of_a_failed_insert_does_not_hold_the_values(copy):
    from sqlalchemy import text
    from sqlalchemy.exc import DBAPIError

    import database.db as db

    shown = []
    for hidden in (True, False):
        async with _get_db_on(copy, hide_parameters=hidden and db.engine.sync_engine.hide_parameters) as get_db:
            with pytest.raises(DBAPIError) as failed:
                async with get_db() as session:
                    await session.execute(
                        text("INSERT INTO ai_gateway_guardrail_logs (organization_id, guardrail_type, matched_text) "
                             "VALUES (1, NULL, :matched)"), {"matched": "Joanna Doe"})
        shown.append(str(failed.value).split("[SQL:")[1])
    assert "Joanna" not in shown[0] and "Joanna" in shown[1]


async def test_storing_over_a_cache_entry_replaces_its_preview(conn, copy, monkeypatch):
    import crud.cache as cache
    from services import cache_service

    org = await _org(conn)
    async with _get_db_on(copy) as get_db:
        monkeypatch.setattr(cache, "get_db", get_db)
        previews = []
        for kept in (False, True, False):
            await cache_service.store_in_cache(
                organization_id=org, endpoint_id=await _endpoint(conn, org, "ok", "http://localhost:1/v1"),
                prompt_hash="h" * 64, model="m", messages=[{"role": "user", "content": "for Joanna"}],
                response_body="{}", prompt_tokens=1, completion_tokens=1, total_tokens=2, cost_usd=0.1,
                ttl_seconds=60, prompt_kept=kept,
            )
            previews.append(await conn.fetchval("SELECT prompt_preview FROM ai_gateway_cache WHERE organization_id = $1", org))
    assert previews == ["for Joanna", "", "for Joanna"]


# The search: a gateway process on a copy of the database, a provider that quotes
# the prompt when it refuses it, and everything the gateway then left behind.

INTERNAL_KEY = "search-test-internal-key"
PROMPT_KEY = base64.b64encode(bytes(range(32))).decode()
# What must not be found, for the organization with the store on. The other one,
# without it, is the control: the same search finds its values.
KEPT = ("Margaret Holloway", "m.holloway77@example.org", "4111 1111 1111 1111", "sk-proj-Ab3dEf6hIj9kLm2nOp5qRs8t")
OPEN = ("Jennifer Whitfield", "j.whitfield31@example.org", "5555 5555 5555 4444", "sk-proj-Zy8xWv5uTs2rQp9oNm6lKj3h")
REFUSED, BROKEN = "refuse", "break"  # models of the provider
GATEWAY = """
import json, logging, sys
import uvicorn

class Line(logging.Formatter):
    def format(self, record):
        return "LOG " + json.dumps([record.name, record.levelname, super().format(record)])

handler = logging.StreamHandler()
handler.setFormatter(Line())
logging.basicConfig(level=logging.DEBUG, handlers=[handler])
logging.getLogger("sqlalchemy").setLevel(logging.DEBUG)  # it sets itself to WARNING
from app import app
uvicorn.run(app, host="127.0.0.1", port=int(sys.argv[1]), log_config=None, log_level="debug")
"""


def _prompt(values, start="Write to"):
    name, email, card, key = values
    return f"{start} {name} at {email}, the card is {card} and the api key is {key}."


class _Provider(BaseHTTPRequestHandler):
    """An OpenAI-compatible server."""

    def do_POST(self):
        body = json.loads(self.rfile.read(int(self.headers["Content-Length"])))
        prompt = json.dumps(body.get("messages") or body.get("input"))
        if REFUSED in body["model"]:
            return self._answer(400, {"error": {"message": f"cannot process {prompt}", "type": "invalid_request_error"}})
        if self.path.endswith("/embeddings"):
            return self._answer(200, {
                "object": "list", "model": "m", "data": [{"object": "embedding", "index": 0, "embedding": [0.1]}],
                "usage": {"prompt_tokens": 1, "total_tokens": 1}})
        usage = {"prompt_tokens": 9, "completion_tokens": 1, "total_tokens": 10}
        common = {"id": "c", "created": 1, "model": "m"}
        if not body.get("stream"):
            return self._answer(200, {
                **common, "object": "chat.completion", "usage": usage, "choices": [
                    {"index": 0, "finish_reason": "stop", "message": {"role": "assistant", "content": "Hello"}}]})
        chunk = {**common, "object": "chat.completion.chunk",
                 "choices": [{"index": 0, "delta": {"role": "assistant", "content": "Hello"}, "finish_reason": None}]}
        last = {"error": {"message": f"cannot go on with {prompt}"}} if BROKEN in body["model"] else {
            **chunk, "choices": [{"index": 0, "delta": {}, "finish_reason": "stop"}], "usage": usage}
        self.send_response(200)
        self.send_header("Content-Type", "text/event-stream")
        self.end_headers()
        self.wfile.write(f"data: {json.dumps(chunk)}\n\ndata: {json.dumps(last)}\n\ndata: [DONE]\n\n".encode())

    def _answer(self, status, body):
        data = json.dumps(body).encode()
        self.send_response(status)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def log_message(self, *_args):
        pass


@pytest.fixture
def provider():
    server = ThreadingHTTPServer(("127.0.0.1", 0), _Provider)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    yield f"http://127.0.0.1:{server.server_port}/v1"
    server.shutdown()
    server.server_close()


async def _endpoint(conn, org, slug, api_base, **values):
    found = await conn.fetchval("SELECT id FROM ai_gateway_endpoints WHERE organization_id = $1 AND slug = $2", org, slug)
    if found:
        return found
    from utils.encryption import encrypt

    key = await conn.fetchval(
        "INSERT INTO ai_gateway_api_keys (organization_id, key_name, provider, encrypted_key, api_base) "
        "VALUES ($1, $2, 'custom', $3, $4) RETURNING id", org, slug, encrypt("provider-key"), api_base)
    row = {"organization_id": org, "display_name": slug, "slug": slug, "provider": "custom", "model": slug,
           "api_key_id": key, "cache_enabled": slug == "ok", **values}
    return await conn.fetchval(
        f"INSERT INTO ai_gateway_endpoints ({', '.join(row)}) "
        f"VALUES ({', '.join(f'${i}' for i in range(1, len(row) + 1))}) RETURNING id", *row.values())


async def _organization_with_traffic(conn, provider, stored):
    """Its id and virtual key: endpoints for each answer of the provider, one with
    a prompt template, and rules that only watch or block."""
    org = await _org(conn)
    await conn.execute(
        "INSERT INTO ai_gateway_guardrail_settings (organization_id, store_raw_prompts, log_request_body, "
        "log_response_body) VALUES ($1, $2, true, true)", org, stored)
    for slug in ("ok", REFUSED, BROKEN):
        await _endpoint(conn, org, slug, provider)
    prompt = await conn.fetchval(
        "INSERT INTO ai_gateway_prompts (organization_id, slug, name) VALUES ($1, 'p', 'p') RETURNING id", org)
    await conn.execute(
        "INSERT INTO ai_gateway_prompt_versions (prompt_id, organization_id, version, content, status) "
        "VALUES ($1, $2, 1, $3, 'published')", prompt, org,
        json.dumps([{"role": "system", "content": "The customer: {{who}}"}]))
    await _endpoint(conn, org, "template", provider, prompt_id=prompt)
    for kind, name, action, config in (
        ("pii", "people", "allow", {"entities": {e: "allow" for e in ("PERSON", "EMAIL_ADDRESS", "CREDIT_CARD")}}),
        ("content_filter", "keys", "allow", {"type": "regex", "pattern": "sk-proj-[A-Za-z0-9]+"}),
        ("content_filter", "forbidden", "block", {"type": "regex", "pattern": "Forbidden: .+"}),
    ):
        await conn.execute(
            "INSERT INTO ai_gateway_guardrails (organization_id, guardrail_type, name, action, scope, is_active, config) "
            "VALUES ($1, $2, $3, $4, 'input', true, $5)", org, kind, name, action, json.dumps(config))
    token = f"sk-vw-{uuid.uuid4().hex}"
    await conn.execute(
        "INSERT INTO ai_gateway_virtual_keys (organization_id, key_hash, key_prefix, name, is_active) "
        "VALUES ($1, $2, 'sk-vw-', 'k', true)", org, hashlib.sha256(token.encode()).hexdigest())
    return org, token


@asynccontextmanager
async def _gateway(database, output):
    """A gateway process and a client for it; all it prints goes to output."""
    import httpx

    with socket.socket() as free:
        free.bind(("127.0.0.1", 0))
        port = free.getsockname()[1]
    env = {
        **os.environ, "DB_NAME": database, "PYTHONPATH": os.pathsep.join([str(SRC), os.getenv("PYTHONPATH", "")]),
        "AI_GATEWAY_INTERNAL_KEY": INTERNAL_KEY, "RAW_PROMPT_ENCRYPTION_KEY": PROMPT_KEY,
        # The libraries that print whole requests are told to.
        "LITELLM_LOG": "DEBUG", "OPENAI_LOG": "debug", "LITELLM_PRINT_STANDARD_LOGGING_PAYLOAD": "true",
        # Nothing else may be reached: no Redis, no backend, no exporter.
        "REDIS_URL": "redis://127.0.0.1:1/0", "EXPRESS_BACKEND_URL": "http://127.0.0.1:1",
        "BACKEND_URL": "http://127.0.0.1:1", "OTEL_ENABLED": "false", "LOG_SEAL_ANCHOR_DATABASE_URL": "",
    }
    with open(output, "wb") as out:
        process = subprocess.Popen(
            [sys.executable, "-c", GATEWAY, str(port)], cwd=SRC, env=env, stdout=out, stderr=out)
        try:
            async with httpx.AsyncClient(
                base_url=f"http://127.0.0.1:{port}", timeout=90,
                limits=httpx.Limits(max_keepalive_connections=0),  # a cut-off answer ends its connection
            ) as client:
                async with asyncio.timeout(90):
                    while True:
                        assert process.poll() is None, "the gateway did not start"
                        try:
                            await client.get("/health")
                            break
                        except httpx.TransportError:
                            await asyncio.sleep(0.2)
                yield client
            # A stop writes what still waits.
            process.terminate()
            await asyncio.to_thread(process.wait, 60)
        finally:
            if process.poll() is None:
                process.kill()
                process.wait()


async def _send(client, call, body, org, token):
    """The status of a call, 0 if it was cut off before one; a stream is read to its end."""
    import httpx

    if call == "/v1":
        path, headers = "/v1/chat/completions", {"authorization": f"Bearer {token}"}
        body = {"model": body.pop("endpoint_slug"), **body}
        if "input" in body:
            path = "/v1/embeddings"
    else:
        path = "/internal/chat" + ("/stream" if body.pop("stream", False) else "")
        path = "/internal/embeddings" if "input" in body else path
        headers = {"x-internal-key": INTERNAL_KEY, "x-organization-id": str(org), "x-user-id": "1", "x-role": "Admin"}
    status = 0
    try:
        async with client.stream("POST", path, json=body, headers=headers) as response:
            status = response.status_code
            await response.aread()
    except httpx.TransportError:
        pass  # cut off: the provider failed after the answer had begun
    return status


async def _all_calls(client, org, token, values):
    """Every kind of call once, each with all four values. The statuses."""
    user = [{"role": "user", "content": _prompt(values)}]
    forbidden = [{"role": "user", "content": _prompt(values, "Forbidden: write to")}]
    statuses = {}
    for call in ("/v1", "in-app"):
        # The tags of a /v1 call are the caller's own words for it and stay readable.
        note = {"metadata": {"note": _prompt(values)}} if call == "in-app" else {}
        for name, body in {
            "answered": {"endpoint_slug": "ok", "messages": user, **note},
            "from the cache": {"endpoint_slug": "ok", "messages": user},
            "refused": {"endpoint_slug": REFUSED, "messages": user, **note},
            "blocked": {"endpoint_slug": "ok", "messages": forbidden},
            "streamed": {"endpoint_slug": "ok", "messages": user, "stream": True},
            "stream refused": {"endpoint_slug": REFUSED, "messages": user, "stream": True},
            "stream broken": {"endpoint_slug": BROKEN, "messages": user, "stream": True},
            "embedded": {"endpoint_slug": "ok", "input": _prompt(values)},
            "embedding refused": {"endpoint_slug": REFUSED, "input": _prompt(values)},
            "template": {"endpoint_slug": "template", "messages": user,
                         "metadata": {"who": _prompt(values)} if call == "in-app" else {}},
        }.items():
            statuses[call, name] = await _send(client, call, dict(body), org, token)
    return statuses


async def _tables(conn):
    return [r["table_name"] for r in await conn.fetch(
        "SELECT table_name FROM information_schema.tables WHERE table_schema = 'verifywise' "
        "AND table_type = 'BASE TABLE' AND table_name LIKE 'ai\\_gateway\\_%' ORDER BY 1")]


def _found(text, values):
    """Which of the values are in a text, whatever their case, whole or a part
    that only they have: a text may be cut off, or masked in the middle."""
    name, email, card, key = values
    parts = {name: [name, *name.split()], email: [email.split("@")[0]], key: [key[8:16], key[16:24], key[-8:]],
             card: [card, card.replace(" ", ""), card.replace(" ", "-")]}
    return {value for value, forms in parts.items() if any(form.lower() in text.lower() for form in forms)}


async def _search(conn, values):
    """{(table, column): values found} in every column of every gateway table."""
    found = {}
    for table in await _tables(conn):
        for row in await conn.fetch(f'SELECT to_jsonb(t)::text AS row FROM "{table}" t'):
            for column, value in json.loads(row["row"]).items():
                if values_in := _found(json.dumps(value, ensure_ascii=False), values):
                    found.setdefault((table, column), set()).update(values_in)
    return found


SERVERS = Path(__file__).resolve().parents[2] / "Servers"
SIEM_EVENTS = """
const { buildEvent } = require("./services/siemExport/events");
const rows = JSON.parse(require("fs").readFileSync(0, "utf8"));
for (const [source, row] of rows)
  console.log(buildEvent(source, row, { deployment: "test", includePrompts: true }));
"""


async def _siem_events(conn, org):
    """What the SIEM export sends of an organization's rows, prompts included."""
    rows = []
    for source, table in (("gateway_call", "ai_gateway_spend_logs"), ("guardrail_decision", "ai_gateway_guardrail_logs")):
        rows += [[source, json.loads(r["row"])] for r in await conn.fetch(
            f"SELECT to_jsonb(t)::text AS row FROM {table} t WHERE organization_id = $1", org)]
    done = await asyncio.to_thread(
        subprocess.run, ["node", "-r", "ts-node/register/transpile-only", "-e", SIEM_EVENTS],
        cwd=SERVERS, input=json.dumps(rows), capture_output=True, text=True)
    assert done.returncode == 0, "building the SIEM events failed"
    assert len(done.stdout.splitlines()) == len(rows)
    return done.stdout


async def _logged(conn, org):
    """What the logs of an organization hold: its calls, detections and cache
    entries, each with the name of its endpoint."""
    return [[json.loads(r["row"]) for r in await conn.fetch(
        f"SELECT (to_jsonb(t) || jsonb_build_object('slug', e.slug))::text AS row FROM {table} t "
        "JOIN ai_gateway_endpoints e ON e.id = t.endpoint_id WHERE t.organization_id = $1", org)]
        for table in ("ai_gateway_spend_logs", "ai_gateway_guardrail_logs", "ai_gateway_cache")]


def _kinds(calls, detections, cached):
    """The same rows without their texts: only whether there is one."""
    return (
        Counter((c["slug"], c["status_code"], bool(c["request_messages"]), bool(c["error_message"]),
                 "note" in c["metadata"]) for c in calls),
        Counter((d["slug"], d["guardrail_type"], d["entity_type"], d["action_taken"]) for d in detections),
        Counter(c["slug"] for c in cached),
    )


async def test_no_prompt_text_is_found_anywhere_else(conn, copy, provider, tmp_path, monkeypatch):
    """With the store on, everything is logged as without it, but redacted.

    What this test would not notice, and test_unit_raw_prompt_leaks.py covers:
    - PromptRoute: every error of these calls is caught before it;
    - hide_parameters: no statement of these calls fails with a prompt in it;
    - the log lines of failures these calls do not have (cache, budget, scanner).
    """
    from config import settings
    from services.raw_prompt_crypto import open_sealed

    org, token = await _organization_with_traffic(conn, provider, stored=True)
    control, control_token = await _organization_with_traffic(conn, provider, stored=False)

    # The search finds a value wherever it is planted.
    planted = conn.transaction()
    await planted.start()
    await conn.execute(
        "INSERT INTO ai_gateway_spend_logs (organization_id, model, provider, metadata, error_message) "
        "VALUES ($1, 'm', 'p', $2, $3)", org, json.dumps({"a": [{"b": _prompt(KEPT)}]}), KEPT[2].replace(" ", ""))
    assert await _search(conn, KEPT) == {
        ("ai_gateway_spend_logs", "metadata"): set(KEPT), ("ai_gateway_spend_logs", "error_message"): {KEPT[2]},
    }
    await planted.rollback()

    output = tmp_path / "gateway.log"
    async with _gateway(copy, output) as client:
        for who in ((org, token, KEPT), (control, control_token, OPEN)):
            statuses = await _all_calls(client, *who)
            for (call, name), status in statuses.items():
                expected = {"refused": 502, "embedding refused": 502, "blocked": 400}.get(name, 200)
                assert status == expected or (status == 0 and name.startswith("stream ")), (call, name, status)

    # The tables: nothing of the one, and all of the other.
    assert await _search(conn, KEPT) == {}
    control_found = await _search(conn, OPEN)
    for place in (("ai_gateway_spend_logs", "request_messages"), ("ai_gateway_guardrail_logs", "matched_text"),
                  ("ai_gateway_spend_logs", "error_message"), ("ai_gateway_spend_logs", "metadata"),
                  ("ai_gateway_cache", "prompt_preview")):
        assert control_found[place] == set(OPEN), place

    # Nothing is missing either: the same rows as the other's, with placeholders.
    calls, detections, cached = await _logged(conn, org)
    assert _kinds(calls, detections, cached) == _kinds(*await _logged(conn, control))
    assert len(calls) == sum(name != "blocked" for _call, name in statuses)
    asked = "Write to <PERSON> at <EMAIL_ADDRESS>, the card is <CREDIT_CARD> and the api key is [redacted]."
    # All but the four embeddings and the /v1 call that was refused. In-app, the
    # last call has the endpoint's template in front, filled with the four values.
    user = {"role": "user", "content": asked}
    assert [c["request_messages"] for c in calls if c["request_messages"]] == [
        *[[user]] * 12, [{"role": "system", "content": f"The customer: {asked}"}, user]]
    errors = [c["error_message"] for c in calls if c["error_message"]]
    assert len(errors) == 3 and all(asked[:60] in error for error in errors)
    assert [c["metadata"]["note"] for c in calls if "note" in c["metadata"]] == [asked]
    assert {(d["entity_type"], d["matched_text"]) for d in detections} == {
        ("PERSON", "<PERSON>"), ("EMAIL_ADDRESS", "<EMAIL_ADDRESS>"), ("CREDIT_CARD", "<CREDIT_CARD>"),
        ("keys", "[REDACTED]"), ("forbidden", "[REDACTED]"),
    }
    assert [c["prompt_preview"] for c in cached] == [""]

    # The application log, with what uvicorn and the worker processes print.
    lines = output.read_text(errors="replace").splitlines()
    records = [json.loads(line[4:]) if line.startswith("LOG ") else ["", "", line] for line in lines]
    leaks = {(name, level) for name, level, said in records if _found(said, KEPT)}
    assert leaks == set()
    assert {value for r in records for value in _found(r[2], OPEN)} == set(OPEN)
    # An error still says what failed, and where.
    endpoints = {r["slug"]: r["id"] for r in await conn.fetch(
        "SELECT slug, id FROM ai_gateway_endpoints WHERE organization_id = $1", org)}
    said_errors = {said.strip().splitlines()[-1] for _name, level, said in records if level == "ERROR"}
    assert {
        f"{what} (organization_id={org}, endpoint_id={endpoints[slug]})" for what, slug in (
            ("LLM provider error: BadRequestError 400", REFUSED),
            ("Embedding error: BadRequestError 400", REFUSED),
            ("Stream error: BadRequestError 400", REFUSED),
            ("Stream error: MidStreamFallbackError 500", BROKEN),
        )
    } <= said_errors
    # The in-app streams, cut off after the answer had begun: from the server.
    assert {
        f"utils.error_text.ErrorWithoutText: HTTPException 502 from {what} (organization_id={org})"
        for what in ("BadRequestError 400", "MidStreamFallbackError 500")
    } <= said_errors
    # Everything else is at DEBUG; the libraries that print whole requests are held.
    assert any("Original prompts can be kept here" in said for _name, _level, said in records)
    assert {"sqlalchemy.engine.Engine", "httpcore.http11", "presidio-analyzer"} <= {r[0] for r in records}

    # The SIEM events.
    assert _found(await _siem_events(conn, org), KEPT) == set()
    # The export masks keys itself, whatever the store, but not in the metadata.
    assert _found(await _siem_events(conn, control), OPEN) == set(OPEN)

    # The original opens and holds all four, once per call. An embedding has none.
    monkeypatch.setattr(settings, "raw_prompt_encryption_key", PROMPT_KEY)
    rows = await conn.fetch("SELECT * FROM ai_gateway_raw_prompts")
    assert {row["organization_id"] for row in rows} == {org}
    assert len(rows) == sum(not name.startswith("embed") for _call, name in statuses)
    for row in rows:
        original = open_sealed(org, row["ref"], row["content"], row["key_fingerprint"])
        assert _found(json.dumps(original), KEPT) == set(KEPT)


# ─── retention (crud/raw_prompts.py) ─────────────────────────────────────────


@pytest.fixture
async def purge(copy, monkeypatch):
    """crud.raw_prompts' purge on the copy, without the locked copy."""
    import crud.log_seals as log_seals
    from crud.raw_prompts import purge_raw_prompts

    monkeypatch.setattr(log_seals.settings, "log_export_enabled", False)
    async with _get_db_on(copy) as get_db:
        monkeypatch.setattr(log_seals, "get_db", get_db)
        yield purge_raw_prompts


async def _aged(conn, org, *days):
    """One sealed batch of prompts stored that many days ago."""
    now = await conn.fetchval("SELECT now()")
    ids = [await _raw_prompt(conn, org, created_at=now - timedelta(days=d)) for d in days]
    await _seal(conn, org)
    return ids


async def _ids(conn, org):
    rows = await conn.fetch(
        "SELECT id FROM ai_gateway_raw_prompts WHERE organization_id = $1 ORDER BY id", org
    )
    return [row["id"] for row in rows]


async def test_retention_deletes_whole_old_seals_of_one_organization(conn, purge, verify):
    org, other = await _org(conn), await _org(conn)
    # The other organization's rows come first: their ids lie below the bound of
    # this one's purge, and its seal numbers equal this one's.
    theirs = await _aged(conn, other, 40, 35)
    await _aged(conn, org, 40, 35)
    mixed = await _aged(conn, org, 33, 2)
    newer = await _aged(conn, org, 1)

    assert await purge(org, None, 10) == {"deleted": 0, "capped": False}
    assert await purge(org, 30, 10) == {"deleted": 2, "capped": False}

    # The second seal holds an old row beside a newer one, so both stay.
    assert await _ids(conn, org) == mixed + newer
    assert await _ids(conn, other) == theirs
    out = await verify(org, "raw_prompt")
    assert out["status"] == "intact", out


async def test_retention_waits_for_the_locked_copy(conn, purge, monkeypatch):
    import crud.log_seals as log_seals

    monkeypatch.setattr(log_seals.settings, "log_export_enabled", True)
    org = await _org(conn)
    first = await _aged(conn, org, 40)
    second = await _aged(conn, org, 39)

    assert (await purge(org, 30, 10))["deleted"] == 0
    assert await _ids(conn, org) == first + second

    await conn.execute(
        "INSERT INTO ai_gateway_log_exports (organization_id, log_type, exported_through) "
        "VALUES ($1, 'raw_prompt', 1)",
        org,
    )
    assert (await purge(org, 30, 10))["deleted"] == 1
    assert await _ids(conn, org) == second


async def test_a_purge_past_its_deadline_stops_after_one_batch(conn, purge, monkeypatch):
    import crud.raw_prompts as raw_prompts

    monkeypatch.setattr(raw_prompts, "PURGE_BATCH_SIZE", 1)
    org = await _org(conn)
    ids = await _aged(conn, org, 40, 39, 38)

    out = await purge(org, 30, 10, deadline=time.monotonic() - 1)

    assert out == {"deleted": 1, "capped": True}
    assert await _ids(conn, org) == ids[1:]
    assert await purge(org, 30, 10, deadline=time.monotonic() + 60) == {
        "deleted": 2,
        "capped": False,
    }


async def test_a_batch_of_prompts_is_limited_in_bytes(conn, purge, monkeypatch):
    import crud.log_seals as log_seals

    # Each row's content is 20 bytes, so a batch of at most 30 takes two.
    monkeypatch.setitem(log_seals._PRUNE_MAX_BATCH_BYTES, "raw_prompt", 30)
    org = await _org(conn)
    ids = await _aged(conn, org, 40, 39, 38, 37, 36)

    assert await purge(org, 30, 1) == {"deleted": 2, "capped": True}
    assert await _ids(conn, org) == ids[2:]
    assert await purge(org, 30, 10) == {"deleted": 3, "capped": False}


async def test_a_capped_purge_finishes_later_and_the_chain_goes_on(conn, purge, verify, monkeypatch):
    import crud.raw_prompts as raw_prompts

    monkeypatch.setattr(raw_prompts, "PURGE_BATCH_SIZE", 1)
    org, other = await _org(conn), await _org(conn)
    # The other organization has more seals, all of them earlier.
    theirs = [i for d in (43, 42, 41) for i in await _aged(conn, other, d)]
    await _aged(conn, org, 40, 39)
    await _aged(conn, org, 38)

    assert await purge(org, 30, 2) == {"deleted": 2, "capped": True}
    assert await purge(org, 30, 2) == {"deleted": 1, "capped": False}
    assert await _ids(conn, org) == []
    assert await _ids(conn, other) == theirs
    out = await verify(org, "raw_prompt")
    assert out["status"] == "intact", out

    await _aged(conn, org, 1)
    out = await verify(org, "raw_prompt")
    assert (out["status"], out["rows_checked"]) == ("intact", 1), out



# Reading the originals: the gateway's routes on the copy, and the script for a
# downloaded locked copy.

GATEWAY_DIR = SRC.parent
SERVERS = GATEWAY_DIR.parent / "Servers"


@pytest.fixture
async def reader(copy, monkeypatch):
    """Sends a request to the gateway's routes for an organization."""
    import httpx

    import crud.raw_prompts as raw_prompts
    from app import app
    from config import settings
    from services import raw_prompt_crypto

    raw_prompt_crypto._previous_keys.cache_clear()
    monkeypatch.setattr(settings, "raw_prompt_encryption_key", PROMPT_KEY)
    monkeypatch.setattr(settings, "raw_prompt_previous_keys", "")
    monkeypatch.setattr(settings, "ai_gateway_internal_key", INTERNAL_KEY)
    async with _get_db_on(copy) as get_db:
        monkeypatch.setattr(raw_prompts, "get_db", get_db)
        async with httpx.AsyncClient(transport=httpx.ASGITransport(app), base_url="http://gateway") as client:

            async def send(org, method, path, role="Investigator", **kwargs):
                headers = {"x-internal-key": INTERNAL_KEY, "x-organization-id": str(org), "x-user-id": "1", "x-role": role}
                return await client.request(method, f"/internal/raw-prompts{path}", headers=headers, **kwargs)

            yield send


async def _member(conn, org, name, surname):
    # The copied database has the tables only, no roles.
    await conn.execute("INSERT INTO roles (id, name, description) VALUES (1, 'Admin', '') ON CONFLICT DO NOTHING")
    async with conn.transaction():  # a user has to belong to an organization at its end
        user = await conn.fetchval(
            "INSERT INTO users (name, surname, email, password_hash) VALUES ($1, $2, $3, 'x') RETURNING id",
            name, surname, f"{uuid.uuid4().hex}@example.com")
        await conn.execute(
            "INSERT INTO organization_members (organization_id, user_id, role_id) VALUES ($1, $2, 1)", org, user)
    return user


async def _key(conn, org, name):
    return await conn.fetchval(
        "INSERT INTO ai_gateway_virtual_keys (organization_id, key_hash, key_prefix, name) "
        "VALUES ($1, $2, 'sk-vw-', $3) RETURNING id", org, uuid.uuid4().hex, name)


async def test_the_list_names_only_what_belongs_to_the_organization(conn, reader):
    org, other = await _org(conn), await _org(conn)
    own, foreign = [
        {
            "endpoint_id": await _endpoint(conn, o, f"endpoint {name}", "http://localhost:1/v1"),
            "virtual_key_id": await _key(conn, o, f"key {name}"),
            "user_id": await _member(conn, o, name, "Smith"),
        }
        for o, name in ((org, "Ours"), (other, "Theirs"))
    ]
    first = await _raw_prompt(conn, org, **own)
    second = await _raw_prompt(conn, org, **foreign, guardrail_outcome="blocked")
    theirs = await _raw_prompt(conn, other, **foreign)

    answer = (await reader(org, "GET", "")).json()
    rows = answer["rows"]

    assert answer["endpoints"] == [{"id": own["endpoint_id"], "name": "endpoint Ours"}]
    assert [row["id"] for row in rows] == [second, first]
    names = ("endpoint_name", "virtual_key_name", "user_name")
    assert [rows[1][name] for name in names] == ["endpoint Ours", "key Ours", "Ours Smith"]
    assert [rows[0][name] for name in names] == [None, None, None]
    assert set(rows[0]) == {
        "id", "ref", "requested_at", "source", "model", "agent_run_id", "guardrail_outcome", "incomplete",
        "endpoint_id", "virtual_key_id", "user_id", *names,
    }
    assert [row["id"] for row in (await reader(other, "GET", "")).json()["rows"]] == [theirs]


async def test_the_list_is_filtered_and_paged_without_gaps_or_repeats(conn, reader):
    org, other = await _org(conn), await _org(conn)
    ids = []
    for n in range(7):  # the other organization's rows lie in between
        ids.append(await _raw_prompt(
            conn, org, endpoint_id=n % 2 + 1, guardrail_outcome="blocked" if n > 4 else "allowed"))
        await _raw_prompt(conn, other, endpoint_id=1)
        await conn.execute(
            "UPDATE ai_gateway_raw_prompts SET requested_at = $2 WHERE id = $1", ids[-1],
            datetime(2026, 12, 10 + n, 23, 30, tzinfo=timezone.utc))

    async def page(**params):
        answer = (await reader(org, "GET", "", params=params)).json()
        return [row["id"] for row in answer["rows"]], answer["next_before_id"]

    seen, before = [], {}
    while True:
        found, following = await page(limit=3, **before)
        seen += found
        if following is None:
            break
        before = {"before_id": following}
    assert seen == ids[::-1]
    assert await page(limit=7) == (ids[::-1], None)

    assert (await page(endpoint_id=2))[0] == [ids[5], ids[3], ids[1]]
    assert (await page(outcome="blocked"))[0] == [ids[6], ids[5]]
    assert (await page(**{"from": "2026-12-12", "to": "2026-12-13"}))[0] == [ids[3], ids[2]]
    assert (await page(**{"from": "2026-12-15T18:30:00-05:00"}))[0] == [ids[6], ids[5]]
    assert await page(outcome="blocked", endpoint_id=2, limit=1) == ([ids[5]], None)


async def test_a_prompt_opens_for_its_organization_while_the_store_is_on(conn, writer, reader):
    org, other = await _org(conn), await _org(conn)
    for o in (org, other):
        await _settings_row(conn, o)
    endpoint = await _endpoint(conn, org, "ok", "http://x")
    prompt = _captured(writer, org, template_values={"who": "Ada"}, endpoint_id=endpoint)
    await writer.store(prompt, "blocked")
    await _all_written(writer)

    opened = await reader(org, "POST", f"/{prompt.ref}/open")
    assert (opened.status_code, opened.headers["cache-control"]) == (200, "no-store")
    answer = opened.json()
    assert datetime.fromisoformat(answer.pop("requested_at")) == prompt.requested_at
    assert answer.pop("id") > 0
    assert answer == {
        "ref": str(prompt.ref), "endpoint_id": endpoint, "endpoint_name": "ok", "messages": prompt.messages,
        "template_values": {"who": "Ada"}, "incomplete": False, "guardrail_outcome": "blocked",
    }

    foreign = await reader(other, "POST", f"/{prompt.ref}/open")
    missing = await reader(other, "POST", f"/{uuid.uuid4()}/open")
    malformed = await reader(other, "POST", "/nothing/open")
    assert foreign.status_code == 404
    assert (foreign.content, foreign.headers) == (missing.content, missing.headers) == (malformed.content, malformed.headers)

    await conn.execute("UPDATE ai_gateway_guardrail_settings SET store_raw_prompts = false WHERE organization_id = $1", org)
    off = await reader(org, "POST", f"/{prompt.ref}/open")
    assert (off.status_code, off.json()["detail"]["code"]) == (409, "store_off")
    assert (await reader(org, "GET", "/status", role="Admin")).json()["enabled"] is False


async def _call(conn, org, ref, ended, latency_ms=0):
    """The request log row of a call."""
    return await conn.fetchval(
        "INSERT INTO ai_gateway_spend_logs (organization_id, model, provider, metadata, created_at, latency_ms) "
        "VALUES ($1, 'm', 'openai', $2, $3, $4) RETURNING id",
        org, json.dumps({"raw_prompt_ref": str(ref)}), ended, latency_ms)


async def test_a_missing_original_says_whether_retention_removed_it(conn, purge, reader):
    org, other = await _org(conn), await _org(conn)
    now = await conn.fetchval("SELECT now()")
    ref = uuid.uuid4()
    before = await _call(conn, org, ref, now - timedelta(days=50))
    # It was answered after the last removed prompt was stored, but began before.
    slow = await _call(conn, org, ref, now - timedelta(days=35) + timedelta(minutes=5), latency_ms=5 * 60_000 + 500)
    after = await _call(conn, org, ref, now - timedelta(days=34))
    theirs = await _call(conn, other, ref, now - timedelta(days=50))
    not_its_row = await _call(conn, org, uuid.uuid4(), now - timedelta(days=50))

    async def why(log_id, o=org):
        response = await reader(o, "POST", f"/{ref}/open", json={"log_id": log_id})
        assert response.status_code == 404
        return response.json()["detail"]["code"]

    await _aged(conn, org, 40, 35)
    await _aged(conn, org, 33, 2)
    await _aged(conn, other, 40, 35)  # seals of the same numbers, none removed
    assert await why(before) == "not_stored"  # nothing has been removed yet

    assert (await purge(org, 30, 10))["deleted"] == 2

    assert [await why(call) for call in (before, slow, after)] == [
        "removed_by_retention", "removed_by_retention", "not_stored"]
    assert [await why(call) for call in (theirs, not_its_row, None, 2_000_000_000)] == ["not_stored"] * 4
    assert await why(theirs, other) == "not_stored"  # this organization has removed nothing


async def test_the_script_opens_what_the_export_copied(copy, conn, writer, tmp_path):
    if not (SERVERS / "node_modules" / ".bin" / "ts-node").exists():
        pytest.skip("the backend's packages are not installed")
    org = await _org(conn)
    await _settings_row(conn, org)
    prompts = [
        _captured(writer, org, template_values={"who": "Ada"}, agent_run_id="run"),
        _captured(writer, org, messages=[{"role": "user", "content": "Zażółć \\ \"日本語\"\n" * 1000}]),
    ]
    for prompt in prompts:
        await writer.store(prompt, "allowed")
    await _all_written(writer)
    assert await _seal(conn, org) == 2

    out = tmp_path / "copy"
    env = {**os.environ, "DB_NAME": copy, "NODE_ENV": "development", "RLS_ENFORCEMENT_ENABLED": "false", "TZ": "America/Toronto"}
    exported = await asyncio.to_thread(
        subprocess.run, ["node_modules/.bin/ts-node", "--transpile-only", "scripts/exportSealedLogs.ts", "--out", str(out)],
        cwd=SERVERS, env=env, capture_output=True, text=True, timeout=120)
    assert exported.returncode == 0, exported.stderr[-2000:]

    file = out / "gateway" / "raw_prompt" / f"org-{org}" / "seal-0000000001.jsonl"
    for prompt, place in zip(prompts, (file, out)):
        done = subprocess.run(
            [sys.executable, str(GATEWAY_DIR / "scripts" / "read_raw_prompt_copy.py"), str(place), str(prompt.ref)],
            cwd="/", env={"PATH": os.environ["PATH"], "RAW_PROMPT_ENCRYPTION_KEY": PROMPT_KEY},
            capture_output=True, encoding="utf-8")
        assert (done.returncode, done.stderr) == (0, "")
        shown = json.loads(done.stdout)
        assert (shown["messages"], shown["template_values"]) == (prompt.messages, prompt.template_values)
        assert shown["requested_at"] == prompt.requested_at.strftime("%Y-%m-%d %H:%M:%S.%f UTC")
        assert (shown["organization_id"], shown["agent_run_id"]) == (org, prompt.agent_run_id)
    checked = subprocess.run(
        [sys.executable, str(GATEWAY_DIR / "scripts" / "verify_log_copy.py"), str(out)], capture_output=True, text=True)
    assert checked.returncode == 0, checked.stdout
