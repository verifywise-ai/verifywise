"""Approve and deny decisions on agent actions are written to the sealed Agent
Control log in the same transaction, and stay out of the tool-call stats.

No live database: get_db is replaced with a fake session that captures each
statement and its parameters."""

import json
import os
import sys
from pathlib import Path

os.environ.setdefault("ENCRYPTION_KEY", "test-encryption-key-32-chars-long!!")
sys.path.insert(0, str(Path(__file__).parent.parent / "src"))

import pytest

import crud.mcp_approvals as approvals
import crud.mcp_audit as audit

pytestmark = pytest.mark.asyncio


class _Result:
    def __init__(self, row=None):
        self._row = row

    def mappings(self):
        return self

    def first(self):
        return self._row

    def fetchone(self):
        return self._row

    def all(self):
        return [] if self._row is None else [self._row]

    def scalar(self):
        return None


class _Session:
    def __init__(self, update_row):
        self.update_row = update_row
        self.calls = []  # ("execute", sql, params) | ("commit",)

    async def execute(self, stmt, params=None):
        sql = str(stmt)
        self.calls.append(("execute", sql, params or {}))
        return _Result(self.update_row if "UPDATE" in sql else None)

    async def commit(self):
        self.calls.append(("commit",))


def _patch(monkeypatch, module, session):
    class _Ctx:
        async def __aenter__(self):
            return session

        async def __aexit__(self, *a):
            return False

    monkeypatch.setattr(module, "get_db", lambda: _Ctx())


def _row(status="approved", reason="ok"):
    return {
        "id": 41, "organization_id": 1, "agent_key_id": 5, "tool_id": 9,
        "tool_name": "Bash", "arguments": {"command": "ls"}, "status": status,
        "decided_by": 7, "decided_at": None, "decision_reason": reason,
        "expires_at": None, "created_at": None,
    }


def _data(status="approved", reason="ok"):
    return {"status": status, "user_id": 7, "reason": reason}


async def test_approve_inserts_audit_row_in_same_transaction(monkeypatch):
    session = _Session(_row())
    _patch(monkeypatch, approvals, session)
    out = await approvals.decide_approval(1, 41, _data())
    assert out["id"] == 41
    kinds = [c[0] for c in session.calls]
    assert kinds == ["execute", "execute", "commit"]
    assert "INSERT INTO ai_gateway_mcp_audit_logs" in session.calls[1][1]
    p = session.calls[1][2]
    assert p["result_status"] == "approval_approved"
    assert p["agent_key_id"] == 5
    assert p["tool_name"] == "Bash"
    assert p["is_error"] is False
    assert json.loads(p["metadata"]) == {
        "approval_id": 41, "decided_by": 7, "decision_reason": "ok",
    }
    assert json.loads(p["arguments"]) == {"command": "ls"}


async def test_deny_writes_approval_denied(monkeypatch):
    session = _Session(_row(status="denied", reason=None))
    _patch(monkeypatch, approvals, session)
    await approvals.decide_approval(1, 41, _data("denied", None))
    p = session.calls[1][2]
    assert p["result_status"] == "approval_denied"
    assert json.loads(p["metadata"])["decision_reason"] is None


async def test_no_row_written_when_request_not_pending(monkeypatch):
    session = _Session(None)
    _patch(monkeypatch, approvals, session)
    assert await approvals.decide_approval(1, 41, _data()) is None
    assert not any("INSERT" in c[1] for c in session.calls if c[0] == "execute")


async def test_summary_names_the_decider(monkeypatch):
    session = _Session(_row())
    _patch(monkeypatch, approvals, session)
    await approvals.decide_approval(1, 41, _data())
    sql = session.calls[1][1]
    assert "users" in sql  # the decider's name is read from users in the INSERT
    # the summary is built in SQL from a bound prefix and reason
    p = session.calls[1][2]
    assert p["summary_prefix"] == "Approved by "
    assert p["reason"] == "ok"

    session = _Session(_row(status="denied", reason=None))
    _patch(monkeypatch, approvals, session)
    await approvals.decide_approval(1, 41, _data("denied", None))
    assert session.calls[1][2]["summary_prefix"] == "Denied by "


async def test_stats_exclude_decision_rows(monkeypatch):
    for fn, args in (
        (audit.get_audit_stats, (1,)),
        (audit.get_audit_stats_by_tool, (1,)),
        (audit.get_audit_stats_by_agent, (1,)),
        (audit.get_agent_activity, (1, 5)),
    ):
        session = _Session(None)
        _patch(monkeypatch, audit, session)
        await fn(*args)
        stmts = [c for c in session.calls if c[0] == "execute"]
        assert stmts
        for _, sql, params in stmts:
            assert "result_status <> ALL" in sql, fn.__name__
            assert tuple(params["non_call_statuses"]) == audit.NON_CALL_STATUSES


async def test_oversized_arguments_are_capped(monkeypatch):
    row = _row()
    row["arguments"] = {"data": "x" * 20_000}
    session = _Session(row)
    _patch(monkeypatch, approvals, session)
    await approvals.decide_approval(1, 41, _data())
    stored = session.calls[1][2]["arguments"]
    assert json.loads(stored).get("_truncated") is True
    assert len(stored) < 1_000


async def test_long_reason_is_truncated_in_the_log_row(monkeypatch):
    session = _Session(_row("denied", "r" * 5_000))
    _patch(monkeypatch, approvals, session)
    out = await approvals.decide_approval(1, 41, _data("denied", "r" * 5_000))
    assert out is not None
    p = session.calls[1][2]
    assert len(p["reason"]) == 2_000
    assert len(json.loads(p["metadata"])["decision_reason"]) == 2_000
