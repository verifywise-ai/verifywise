"""SIEM export status block (migration a0025, crud/siem_export.py).

The DB tests need a database migrated to a0025 or later, named in
LOG_SEALS_TEST_DB_NAME (see test_log_seals_db.py); they are skipped otherwise.
Each runs in a transaction that is rolled back, with organizations of its own.
"""

import os
import sys
from contextlib import asynccontextmanager
from datetime import timedelta
from types import SimpleNamespace
from unittest.mock import AsyncMock

import pytest

sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "src"))

from crud import log_seals, siem_export  # noqa: E402
import routers.log_integrity as log_integrity  # noqa: E402

SOURCES = ["audit_ledger", "gateway_call", "guardrail_decision", "agent_action", "agent_action_final"]


async def test_status_off_returns_only_enabled_false(monkeypatch):
    monkeypatch.setattr(siem_export.settings, "siem_export_enabled", False)
    assert await siem_export.siem_status(1) == {"enabled": False}


async def test_log_integrity_survives_an_unreadable_siem_status(monkeypatch):
    export = {"enabled": False}
    monkeypatch.setattr(
        log_seals,
        "get_status",
        AsyncMock(return_value={"log_types": [], "copy": "off", "export": export}),
    )
    monkeypatch.setattr(siem_export, "siem_status", AsyncMock(side_effect=RuntimeError("no table")))
    request = SimpleNamespace(headers={}, state=SimpleNamespace(organization_id=1, user_id=2, role="Auditor"))
    out = await log_integrity.get_log_integrity(request)
    assert out["siem"] == {"enabled": True, "status_unavailable": True}
    assert out["data"] == [] and out["copy"] == "off" and out["export"] == export


async def test_log_integrity_includes_siem(monkeypatch):
    siem = {"enabled": False}
    monkeypatch.setattr(
        log_seals,
        "get_status",
        AsyncMock(return_value={"log_types": [], "copy": "off", "export": {"enabled": False}}),
    )
    monkeypatch.setattr(siem_export, "siem_status", AsyncMock(return_value=siem))
    request = SimpleNamespace(headers={}, state=SimpleNamespace(organization_id=1, user_id=2, role="Auditor"))
    out = await log_integrity.get_log_integrity(request)
    assert out["siem"] == siem


# ---------------------------------------------------------------------------
# Against PostgreSQL
# ---------------------------------------------------------------------------

DB_NAME = os.getenv("LOG_SEALS_TEST_DB_NAME")
needs_db = pytest.mark.skipif(not DB_NAME, reason="LOG_SEALS_TEST_DB_NAME not set")

if DB_NAME:
    from test_log_seals_db import (  # noqa: E402,F401
        _ConnSession,
        _Result,
        _guardrail_logs,
        _org,
        _seal,
        conn,
    )
else:
    # Stand-ins so the module loads; every test that needs them is skipped.
    _Result = _ConnSession = object


class _AllResult(_Result):
    def all(self):
        return [dict(r) for r in self._rows]


class _SiemSession(_ConnSession):
    async def execute(self, stmt, params=None):
        result = await super().execute(stmt, params)
        return _AllResult(result._rows, result.rowcount)


@pytest.fixture
def siem_on(conn, monkeypatch):
    @asynccontextmanager
    async def get_db():
        yield _SiemSession(conn)

    monkeypatch.setattr(siem_export, "get_db", get_db)
    monkeypatch.setattr(siem_export.settings, "siem_export_enabled", True)
    monkeypatch.setattr(siem_export.settings, "siem_export_stdout", True)
    monkeypatch.setattr(siem_export.settings, "siem_export_otlp", False)
    monkeypatch.setattr(siem_export.settings, "siem_export_include_prompts", False)
    # Rows written in the test's transaction are as old as its now(): with no
    # lag they count as waiting. The lag tests set their own.
    monkeypatch.setattr(siem_export.settings, "siem_export_lag_seconds", 0)
    return siem_export


async def _spend_logs(conn, org, n, age=timedelta(0)):
    return [
        await conn.fetchval(
            "INSERT INTO ai_gateway_spend_logs (organization_id, model, provider, created_at) "
            "VALUES ($1, 'm', 'p', now() - $2::interval) RETURNING id",
            org,
            age,
        )
        for _ in range(n)
    ]


def _by_source(status):
    return {s["source"]: s for s in status["sources"]}


@needs_db
async def test_status_lists_all_sources_with_nulls(conn, siem_on):
    org = await _org(conn)
    out = await siem_on.siem_status(org)
    assert out["enabled"] is True
    assert out["stdout"] is True and out["otlp"] is False and out["include_prompts"] is False
    assert [s["source"] for s in out["sources"]] == SOURCES
    for s in out["sources"]:
        assert s["last_success_at"] is None
        assert s["last_attempt_at"] is None
        assert s["last_error"] is None
        assert s["rows_missing"] == 0


@needs_db
async def test_status_reads_own_org_only(conn, siem_on):
    one, two = await _org(conn), await _org(conn)
    for org, err in ((one, "output down"), (two, "other org error")):
        await conn.execute(
            "INSERT INTO ai_gateway_siem_export_progress "
            "(organization_id, source, exported_through, last_error, last_attempt_at, rows_missing) "
            "VALUES ($1, 'gateway_call', 5, $2, now(), 2)",
            org,
            err,
        )
    out = _by_source(await siem_on.siem_status(one))
    assert out["gateway_call"]["last_error"] == "output down"
    assert out["gateway_call"]["last_attempt_at"] is not None
    assert out["gateway_call"]["rows_missing"] == 2
    assert out["agent_action"]["last_error"] is None


@needs_db
async def test_status_counts_waiting_rows(conn, siem_on):
    org, other = await _org(conn), await _org(conn)
    ids = await _spend_logs(conn, org, 5)
    await _spend_logs(conn, other, 4)
    await conn.execute(
        "INSERT INTO ai_gateway_siem_export_progress (organization_id, source, exported_through) "
        "VALUES ($1, 'gateway_call', $2)",
        org,
        ids[1],
    )
    out = _by_source(await siem_on.siem_status(org))
    assert out["gateway_call"]["waiting"] == 3


@needs_db
async def test_waiting_counts_only_rows_older_than_the_lag(conn, siem_on, monkeypatch):
    monkeypatch.setattr(siem_export.settings, "siem_export_lag_seconds", 120)
    org = await _org(conn)
    old = await _spend_logs(conn, org, 2, age=timedelta(minutes=30))
    await _spend_logs(conn, org, 3, age=timedelta(seconds=30))
    await conn.execute(
        "INSERT INTO ai_gateway_siem_export_progress (organization_id, source, exported_through) "
        "VALUES ($1, 'gateway_call', $2)",
        org,
        old[0] - 1,
    )
    out = _by_source(await siem_on.siem_status(org))["gateway_call"]
    assert out["waiting"] == 2
    first = await conn.fetchval("SELECT created_at FROM ai_gateway_spend_logs WHERE id = $1", old[0])
    assert out["oldest_waiting_at"] == first.isoformat()


@needs_db
async def test_nothing_waiting_has_no_oldest_time(conn, siem_on, monkeypatch):
    monkeypatch.setattr(siem_export.settings, "siem_export_lag_seconds", 120)
    org = await _org(conn)
    ids = await _spend_logs(conn, org, 2, age=timedelta(seconds=10))
    await conn.execute(
        "INSERT INTO ai_gateway_siem_export_progress (organization_id, source, exported_through) "
        "VALUES ($1, 'gateway_call', $2)",
        org,
        ids[0] - 1,
    )
    out = _by_source(await siem_on.siem_status(org))["gateway_call"]
    assert out["waiting"] == 0
    assert out["oldest_waiting_at"] is None


@needs_db
async def test_waiting_without_progress_counts_from_start_id(conn, siem_on):
    org = await _org(conn)
    ids = await _spend_logs(conn, org, 4)
    # No start row recorded yet: nothing to count. Start rows are
    # deployment-wide and may be left by another run; the test's transaction
    # rolls the delete back.
    await conn.execute("DELETE FROM ai_gateway_siem_export_start WHERE source = 'gateway_call'")
    assert _by_source(await siem_on.siem_status(org))["gateway_call"]["waiting"] is None

    await conn.execute(
        "INSERT INTO ai_gateway_siem_export_start (source, start_id) VALUES ('gateway_call', $1)",
        ids[0],
    )
    assert _by_source(await siem_on.siem_status(org))["gateway_call"]["waiting"] == 3


@needs_db
async def test_waiting_is_capped_at_10000(conn, siem_on):
    org = await _org(conn)
    await conn.execute(
        "INSERT INTO ai_gateway_spend_logs (organization_id, model, provider) "
        "SELECT $1, 'm', 'p' FROM generate_series(1, 10005)",
        org,
    )
    await conn.execute(
        "INSERT INTO ai_gateway_siem_export_progress (organization_id, source, exported_through) "
        "VALUES ($1, 'gateway_call', 0)",
        org,
    )
    assert _by_source(await siem_on.siem_status(org))["gateway_call"]["waiting"] == 10000


@needs_db
async def test_agent_action_final_waiting_counts_seals(conn, siem_on):
    org = await _org(conn)
    await conn.execute(
        """
        INSERT INTO ai_gateway_mcp_audit_logs (organization_id, tool_name, result_status, created_at)
        SELECT $1, 't', 'ok', now() - interval '3 hours' FROM generate_series(1, 3)
        """,
        org,
    )
    for _ in range(2):
        await _seal(conn, org, "agent_control", timedelta(0))
        await conn.execute(
            "INSERT INTO ai_gateway_mcp_audit_logs (organization_id, tool_name, result_status, created_at) "
            "VALUES ($1, 't', 'ok', now() - interval '3 hours')",
            org,
        )
    seqs = await conn.fetch(
        "SELECT seq, through_id FROM ai_gateway_log_seals "
        "WHERE organization_id = $1 AND log_type = 'agent_control' ORDER BY seq",
        org,
    )
    assert len(seqs) == 2

    # No progress row, start at the first seal's through_id: only the second seal counts.
    await conn.execute("DELETE FROM ai_gateway_siem_export_start WHERE source = 'agent_action_final'")
    await conn.execute(
        "INSERT INTO ai_gateway_siem_export_start (source, start_id) VALUES ('agent_action_final', $1)",
        seqs[0]["through_id"],
    )
    assert _by_source(await siem_on.siem_status(org))["agent_action_final"]["waiting"] == 1

    # With a progress row the cursor is a seal seq.
    await conn.execute(
        "INSERT INTO ai_gateway_siem_export_progress (organization_id, source, exported_through) "
        "VALUES ($1, 'agent_action_final', 0)",
        org,
    )
    assert _by_source(await siem_on.siem_status(org))["agent_action_final"]["waiting"] == 2


async def _ledger_rows(conn, org, n):
    return [
        await conn.fetchval(
            "INSERT INTO audit_ledger (organization_id, entry_type, entry_hash, prev_hash) "
            "VALUES ($1, 'event', repeat('a', 64), repeat('b', 64)) RETURNING id",
            org,
        )
        for _ in range(n)
    ]


@needs_db
async def test_ledger_waiting_counts_own_org_rows(conn, siem_on):
    one, two = await _org(conn), await _org(conn)
    ids = await _ledger_rows(conn, one, 3)
    await _ledger_rows(conn, two, 5)
    for org in (one, two):
        await conn.execute(
            "INSERT INTO ai_gateway_siem_export_progress (organization_id, source, exported_through) "
            "VALUES ($1, 'audit_ledger', $2)",
            org,
            ids[0] - 1,
        )
    assert _by_source(await siem_on.siem_status(one))["audit_ledger"]["waiting"] == 3
    assert _by_source(await siem_on.siem_status(two))["audit_ledger"]["waiting"] == 5


@needs_db
async def test_ledger_waiting_under_row_level_security(conn, siem_on):
    # The app role does not bypass RLS: without app.current_org the count is 0.
    if not await conn.fetchval("SELECT 1 FROM pg_roles WHERE rolname = 'verifywise_app'"):
        pytest.skip("role verifywise_app not in this database")
    one, two = await _org(conn), await _org(conn)
    ids = await _ledger_rows(conn, one, 3)
    await _ledger_rows(conn, two, 5)
    await conn.execute(
        "INSERT INTO ai_gateway_siem_export_progress (organization_id, source, exported_through) "
        "VALUES ($1, 'audit_ledger', $2)",
        one,
        ids[0] - 1,
    )
    await conn.execute("SET LOCAL ROLE verifywise_app")
    try:
        assert await conn.fetchval("SELECT count(*) FROM audit_ledger") == 0  # RLS is in force
        out = _by_source(await siem_on.siem_status(one))
    finally:
        await conn.execute("RESET ROLE")
    assert out["audit_ledger"]["waiting"] == 3
