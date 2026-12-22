"""Sealed AI Gateway logs against a real PostgreSQL (migration a0022).

Needs a database migrated to a0022 or later, named in LOG_SEALS_TEST_DB_NAME
(the DB_HOST, DB_PORT, DB_USER and DB_PASSWORD variables give the rest);
skipped otherwise. Every test runs in a transaction that is rolled back, with
an organization of its own, so the database is left as it was. One test
switches a trigger off inside its transaction, which needs the table owner.
"""

import os
import re
import sys
from contextlib import asynccontextmanager
from datetime import timedelta

import pytest

asyncpg = pytest.importorskip("asyncpg")

DB_NAME = os.getenv("LOG_SEALS_TEST_DB_NAME")
pytestmark = pytest.mark.skipif(not DB_NAME, reason="LOG_SEALS_TEST_DB_NAME not set")

HOUR = timedelta(hours=1)


@pytest.fixture
async def conn():
    c = await asyncpg.connect(
        host=os.getenv("DB_HOST", "localhost"),
        port=int(os.getenv("DB_PORT", "5432")),
        user=os.getenv("DB_USER"),
        password=os.getenv("DB_PASSWORD"),
        database=DB_NAME,
        server_settings={"search_path": "verifywise"},
    )
    tx = c.transaction()
    await tx.start()
    try:
        yield c
    finally:
        await tx.rollback()
        await c.close()


async def _org(conn) -> int:
    return await conn.fetchval("INSERT INTO organizations (name) VALUES ('log seal test') RETURNING id")


async def _guardrail_logs(conn, org, n, age=timedelta(hours=3)):
    return [
        await conn.fetchval(
            """
            INSERT INTO ai_gateway_guardrail_logs
                (organization_id, guardrail_type, action_taken, matched_text, created_at)
            VALUES ($1, 'pii', 'blocked', $2, now() - $3::interval)
            RETURNING id
            """,
            org,
            f"match {i}",
            age,
        )
        for i in range(n)
    ]


async def _seal(conn, org, log_type="guardrail", settle=HOUR):
    return await conn.fetchval(
        "SELECT ai_gateway_seal_logs($1, $2, $3, 10000)", org, log_type, settle
    )


async def _seal_matches(conn, org, log_type="guardrail"):
    rows = await conn.fetch(
        """
        SELECT s.row_count = b.row_count AND s.batch_hash = b.batch_hash AS ok
        FROM ai_gateway_log_seals s,
             LATERAL ai_gateway_log_batch(s.log_type, s.organization_id, s.after_id, s.through_id) b
        WHERE s.organization_id = $1 AND s.log_type = $2
        """,
        org,
        log_type,
    )
    return [r["ok"] for r in rows]


async def test_settled_rows_are_sealed_and_recompute(conn):
    org = await _org(conn)
    await _guardrail_logs(conn, org, 3)
    await _guardrail_logs(conn, org, 2, age=timedelta(0))  # not settled yet

    assert await _seal(conn, org) == 3
    assert await _seal(conn, org) == 0
    assert await _seal_matches(conn, org) == [True]

    seal = await conn.fetchrow(
        "SELECT * FROM ai_gateway_log_seals WHERE organization_id = $1", org
    )
    assert seal["seq"] == 1 and seal["prev_seal_hash"] == "0" * 64
    expected = await conn.fetchval(
        "SELECT ai_gateway_log_seal_hash($1, $2, $3, $4, $5, $6, $7, $8, $9)",
        seal["prev_seal_hash"], org, "guardrail", 1, seal["after_id"], seal["through_id"],
        seal["row_count"], seal["last_created_at"], seal["batch_hash"],
    )
    assert seal["seal_hash"] == expected


async def test_seals_chain(conn):
    org = await _org(conn)
    await _guardrail_logs(conn, org, 2)
    await _seal(conn, org)
    await _guardrail_logs(conn, org, 2)
    await _seal(conn, org)
    first, second = await conn.fetch(
        "SELECT * FROM ai_gateway_log_seals WHERE organization_id = $1 ORDER BY seq", org
    )
    assert second["seq"] == 2
    assert second["prev_seal_hash"] == first["seal_hash"]
    assert second["after_id"] == first["through_id"]


async def test_a_sealed_row_cannot_be_changed_or_deleted_without_a_reason(conn):
    org = await _org(conn)
    ids = await _guardrail_logs(conn, org, 2)
    await _seal(conn, org)
    with pytest.raises(asyncpg.IntegrityConstraintViolationError, match="sealed"):
        async with conn.transaction():
            await conn.execute(
                "UPDATE ai_gateway_guardrail_logs SET matched_text = 'x' WHERE id = $1", ids[0]
            )
    with pytest.raises(asyncpg.IntegrityConstraintViolationError, match="retention or a recorded removal"):
        async with conn.transaction():
            await conn.execute("DELETE FROM ai_gateway_guardrail_logs WHERE id = $1", ids[0])


async def test_an_unsealed_row_can_still_be_completed(conn):
    # Agent Control rows get their result after they are written.
    org = await _org(conn)
    (row_id,) = await _guardrail_logs(conn, org, 1, age=timedelta(0))
    await conn.execute(
        "UPDATE ai_gateway_guardrail_logs SET matched_text = 'done' WHERE id = $1", row_id
    )


async def test_a_recorded_removal_keeps_the_seal_verifiable(conn):
    org = await _org(conn)
    ids = await _guardrail_logs(conn, org, 4)
    await _seal(conn, org)
    await conn.execute("SELECT set_config('verifywise.gateway_log_delete', 'demo_data', true)")
    await conn.execute("DELETE FROM ai_gateway_guardrail_logs WHERE id = ANY($1::int[])", ids[:2])
    assert await _seal_matches(conn, org) == [True]
    removed = await conn.fetch(
        "SELECT row_id, reason FROM ai_gateway_log_removals WHERE organization_id = $1 ORDER BY row_id",
        org,
    )
    assert [(r["row_id"], r["reason"]) for r in removed] == [(ids[0], "demo_data"), (ids[1], "demo_data")]


async def test_a_change_made_with_the_guard_off_is_detected(conn):
    org = await _org(conn)
    ids = await _guardrail_logs(conn, org, 3)
    await _seal(conn, org)
    await conn.execute(
        "ALTER TABLE ai_gateway_guardrail_logs DISABLE TRIGGER ai_gateway_guardrail_logs_seal_guard"
    )
    await conn.execute("UPDATE ai_gateway_guardrail_logs SET action_taken = 'masked' WHERE id = $1", ids[1])
    assert await _seal_matches(conn, org) == [False]


async def test_seals_removals_and_checkpoints_are_append_only(conn):
    org = await _org(conn)
    await _guardrail_logs(conn, org, 1)
    await _seal(conn, org)
    for sql in (
        "UPDATE ai_gateway_log_seals SET row_count = 2 WHERE organization_id = $1",
        "DELETE FROM ai_gateway_log_seals WHERE organization_id = $1",
    ):
        with pytest.raises(asyncpg.IntegrityConstraintViolationError, match="append-only"):
            async with conn.transaction():
                await conn.execute(sql, org)


async def test_retention_deletes_only_rows_of_checkpointed_seals(conn):
    org = await _org(conn)
    old = await _guardrail_logs(conn, org, 3, age=timedelta(days=40))
    await _seal(conn, org)
    newer = await _guardrail_logs(conn, org, 2, age=timedelta(hours=3))
    await _seal(conn, org)
    first = await conn.fetchrow(
        "SELECT seq, through_id, last_created_at FROM ai_gateway_log_seals WHERE organization_id = $1 AND seq = 1",
        org,
    )

    # A cutoff less than a day old, or one the seal is not older than, is refused.
    now = await conn.fetchval("SELECT now()")
    for cutoff in (now, first["last_created_at"] - timedelta(seconds=1)):
        with pytest.raises(asyncpg.RaiseError):
            async with conn.transaction():
                await conn.execute(
                    "INSERT INTO ai_gateway_log_prune_checkpoints "
                    "(organization_id, log_type, through_seq, through_id, cutoff) "
                    "VALUES ($1, 'guardrail', $2, $3, $4)",
                    org, first["seq"], first["through_id"], cutoff,
                )

    await conn.execute(
        "INSERT INTO ai_gateway_log_prune_checkpoints "
        "(organization_id, log_type, through_seq, through_id, cutoff) "
        "VALUES ($1, 'guardrail', $2, $3, now() - interval '30 days')",
        org, first["seq"], first["through_id"],
    )
    await conn.execute("SELECT set_config('verifywise.gateway_log_delete', 'retention', true)")
    deleted = await conn.execute(
        "DELETE FROM ai_gateway_guardrail_logs WHERE organization_id = $1 AND id <= $2",
        org, first["through_id"],
    )
    assert deleted == f"DELETE {len(old)}"
    with pytest.raises(asyncpg.IntegrityConstraintViolationError, match="retention checkpoint"):
        async with conn.transaction():
            await conn.execute("DELETE FROM ai_gateway_guardrail_logs WHERE id = $1", newer[0])
    # The seal after the checkpoint still verifies.
    assert (await _seal_matches(conn, org))[1] is True


async def test_rows_keep_references_to_deleted_users(conn):
    # The user foreign keys are gone, so deleting a user no longer rewrites
    # (and so unseals) old logs.
    fks = await conn.fetch(
        """
        SELECT conrelid::regclass::text AS t, pg_get_constraintdef(oid) AS def
        FROM pg_constraint
        WHERE contype = 'f' AND conrelid::regclass::text IN
            ('ai_gateway_spend_logs', 'ai_gateway_guardrail_logs', 'ai_gateway_mcp_audit_logs')
        """
    )
    assert fks and all("organizations" in r["def"] for r in fks)


async def test_a_seal_waits_for_a_transaction_still_writing_the_logs(conn):
    # conn has written a log row for this organization and not committed: it
    # holds the organization's log lock shared. A seal from another session
    # must not run past it (whichever role either session uses); after 5
    # seconds it gives up and seals nothing, and the next run tries again.
    import time

    org = await _org(conn)
    await _guardrail_logs(conn, org, 1)
    other = await asyncpg.connect(
        host=os.getenv("DB_HOST", "localhost"),
        port=int(os.getenv("DB_PORT", "5432")),
        user=os.getenv("DB_USER"),
        password=os.getenv("DB_PASSWORD"),
        database=DB_NAME,
        server_settings={"search_path": "verifywise"},
    )
    try:
        started = time.monotonic()
        async with other.transaction():
            sealed = await other.fetchval(
                "SELECT ai_gateway_seal_logs($1, 'guardrail', $2, 10000)", org, HOUR
            )
        assert sealed == 0
        assert time.monotonic() - started >= 4.5
    finally:
        await other.close()


# Row text (migration a0024): the exact text each row hash covers, exported to
# the locked copy so a reader can recompute the hash without the database.
ROW_INSERTS = {
    "spend": (
        "ai_gateway_spend_logs",
        """
        INSERT INTO ai_gateway_spend_logs
            (organization_id, model, provider, cost_usd, metadata, request_messages, response_text)
        VALUES ($1, 'gpt-x', 'openai', 0.0123, '{"b": 1, "a": "é"}', '[{"role": "user", "content": "hi"}]', 'hello')
        RETURNING id
        """,
    ),
    "guardrail": (
        "ai_gateway_guardrail_logs",
        """
        INSERT INTO ai_gateway_guardrail_logs
            (organization_id, guardrail_type, action_taken, matched_text)
        VALUES ($1, 'pii', 'blocked', 'match ü')
        RETURNING id
        """,
    ),
    "agent_control": (
        "ai_gateway_mcp_audit_logs",
        """
        INSERT INTO ai_gateway_mcp_audit_logs
            (organization_id, tool_name, result_status, arguments, metadata)
        VALUES ($1, 'read_file', 'allowed', '{"path": "/tmp/x"}', '{"k": [1, 2]}')
        RETURNING id
        """,
    ),
}


@pytest.mark.parametrize("log_type", sorted(ROW_INSERTS))
async def test_row_text_hashes_to_row_hash(conn, log_type):
    table, insert = ROW_INSERTS[log_type]
    org = await _org(conn)
    row_id = await conn.fetchval(insert, org)
    text, text_hash, row_hash = await conn.fetchrow(
        f"""
        SELECT ai_gateway_log_row_text_{log_type}(t),
               encode(sha256(convert_to(ai_gateway_log_row_text_{log_type}(t), 'UTF8')), 'hex'),
               ai_gateway_log_row_hash_{log_type}(t)
        FROM {table} t WHERE t.id = $1
        """,
        row_id,
    )
    assert f'"id": {row_id}' in text
    assert text_hash == row_hash


async def test_log_exports_table_check_rejects_unknown_type(conn):
    org = await _org(conn)
    for log_type in ("spend", "guardrail", "agent_control", "audit_ledger"):
        await conn.execute(
            "INSERT INTO ai_gateway_log_exports (organization_id, log_type) VALUES ($1, $2)",
            org,
            log_type,
        )
    row = await conn.fetchrow(
        "SELECT * FROM ai_gateway_log_exports WHERE organization_id = $1 AND log_type = 'spend'", org
    )
    assert row["exported_through"] == 0 and row["rows_pruned_before_copy"] == 0
    assert row["last_success_at"] is None and row["last_error"] is None
    with pytest.raises(asyncpg.CheckViolationError):
        async with conn.transaction():
            await conn.execute(
                "INSERT INTO ai_gateway_log_exports (organization_id, log_type) VALUES ($1, 'audit')",
                org,
            )


async def test_mcp_audit_retention_zero_allowed(conn):
    # 0 means keep Agent Control logs indefinitely.
    org = await _org(conn)
    await conn.execute(
        "INSERT INTO ai_gateway_guardrail_settings (organization_id) VALUES ($1) ON CONFLICT DO NOTHING",
        org,
    )
    await conn.execute(
        "UPDATE ai_gateway_guardrail_settings SET mcp_audit_retention_days = 0 WHERE organization_id = $1",
        org,
    )
    with pytest.raises(asyncpg.CheckViolationError):
        async with conn.transaction():
            await conn.execute(
                "UPDATE ai_gateway_guardrail_settings SET mcp_audit_retention_days = -1 "
                "WHERE organization_id = $1",
                org,
            )


# ---------------------------------------------------------------------------
# crud.log_seals.prune_sealed_logs against this test's transaction
# ---------------------------------------------------------------------------


class _Result:
    def __init__(self, rows, rowcount=0):
        self._rows = rows
        self.rowcount = rowcount

    def scalar(self):
        return self._rows[0][0] if self._rows else None

    def mappings(self):
        return self

    def first(self):
        return dict(self._rows[0]) if self._rows else None


class _ConnSession:
    """Runs the SQLAlchemy text() statements of crud.log_seals on the test's
    asyncpg connection, so they see its rows and roll back with it. Commits
    are no-ops: the whole test is one transaction."""

    def __init__(self, conn):
        self.conn = conn

    async def execute(self, stmt, params=None):
        params = params or {}
        names = []

        def positional(match):
            if match.group(1) not in names:
                names.append(match.group(1))
            return f"${names.index(match.group(1)) + 1}"

        sql = re.sub(r"(?<!:):([a-z_]+)", positional, str(stmt))
        args = [params[n] for n in names]
        if sql.lstrip().upper().startswith("SELECT"):
            return _Result(await self.conn.fetch(sql, *args))
        status = await self.conn.execute(sql, *args)
        return _Result([], rowcount=int(status.split()[-1]))

    async def commit(self):
        pass

    async def rollback(self):
        pass


@pytest.fixture
def log_seals_on(conn, monkeypatch):
    sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "src"))
    import crud.log_seals as log_seals

    @asynccontextmanager
    async def get_db():
        yield _ConnSession(conn)

    monkeypatch.setattr(log_seals, "get_db", get_db)
    return log_seals


async def _old_seals(conn, org, n):
    for _ in range(n):
        await _guardrail_logs(conn, org, 1, age=timedelta(days=40))
        await _seal(conn, org)


async def test_prune_holds_at_exported_through(conn, log_seals_on, monkeypatch):
    monkeypatch.setattr(log_seals_on.settings, "log_export_enabled", True)
    org = await _org(conn)
    await _old_seals(conn, org, 5)
    await conn.execute(
        "INSERT INTO ai_gateway_log_exports (organization_id, log_type, exported_through) "
        "VALUES ($1, 'guardrail', 2)",
        org,
    )
    cutoff = await conn.fetchval("SELECT now() - interval '30 days'")

    out = await log_seals_on.prune_sealed_logs(org, "guardrail", cutoff, max_batches=10)

    assert out["deleted"] == 2
    checkpoint = await conn.fetchval(
        "SELECT max(through_seq) FROM ai_gateway_log_prune_checkpoints "
        "WHERE organization_id = $1 AND log_type = 'guardrail'",
        org,
    )
    assert checkpoint == 2
    # The rows of seals 3 to 5 wait for the copy.
    left = await conn.fetchval(
        "SELECT count(*) FROM ai_gateway_guardrail_logs WHERE organization_id = $1", org
    )
    assert left == 3

    # The copy catching up lets the next run go on.
    await conn.execute(
        "UPDATE ai_gateway_log_exports SET exported_through = 4 "
        "WHERE organization_id = $1 AND log_type = 'guardrail'",
        org,
    )
    out = await log_seals_on.prune_sealed_logs(org, "guardrail", cutoff, max_batches=10)
    assert out["deleted"] == 2


async def test_prune_db_unchanged_when_export_off(conn, log_seals_on, monkeypatch):
    monkeypatch.setattr(log_seals_on.settings, "log_export_enabled", False)
    org = await _org(conn)
    await _old_seals(conn, org, 3)
    cutoff = await conn.fetchval("SELECT now() - interval '30 days'")

    out = await log_seals_on.prune_sealed_logs(org, "guardrail", cutoff, max_batches=10)

    assert out["deleted"] == 3
