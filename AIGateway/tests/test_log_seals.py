"""Sealed AI Gateway logs: the Python side (crud.log_seals, routers.log_integrity).

The hashes, sealing and guard triggers are SQL (migration a0022); they are
tested against a real database in test_log_seals_db.py. These tests use a fake
session and check what the Python code sends and how it reads the answers.
"""

import os
import sys
from contextlib import asynccontextmanager
from datetime import datetime, timedelta, timezone
from types import SimpleNamespace
from unittest.mock import AsyncMock, MagicMock

import pytest
from fastapi import HTTPException
from pydantic import ValidationError

sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "src"))

import crud.log_export as log_export
import crud.log_seal_anchor as log_seal_anchor
import crud.log_seals as log_seals
import crud.siem_export as siem_export
import routers.log_integrity as log_integrity
from crud.purge import PartialPurgeError

H = lambda c: c * 64  # noqa: E731 - a 64-character "hash"


class FakeDB:
    """Answers statements by the first handler whose key is in the SQL."""

    def __init__(self, handlers):
        self.handlers = handlers
        self.executed = []
        self.commit = AsyncMock()
        self.rollback = AsyncMock()

    async def execute(self, stmt, params=None):
        sql = str(stmt)
        self.executed.append((sql, params))
        for key, handler in self.handlers:
            if key in sql:
                out = handler if isinstance(handler, MagicMock) else handler(params)
                if isinstance(out, Exception):
                    raise out
                return out
        return _result()


def _result(scalar=None, first=None, rows=(), rowcount=0):
    r = MagicMock()
    r.scalar.return_value = scalar
    r.mappings.return_value.first.return_value = first
    r.mappings.return_value.fetchone.return_value = first
    r.mappings.return_value.all.return_value = list(rows)
    r.fetchall.return_value = list(rows)
    r.rowcount = rowcount
    return r


def _patch_db(monkeypatch, db):
    @asynccontextmanager
    async def get_db():
        yield db

    monkeypatch.setattr(log_seals, "get_db", get_db)


def _db_cm(db):
    @asynccontextmanager
    async def get_db():
        yield db

    return get_db


# ---------------------------------------------------------------------------
# Sealing
# ---------------------------------------------------------------------------


async def test_seal_org_repeats_while_seals_are_full_and_commits_each(monkeypatch):
    full = log_seals.SEAL_MAX_ROWS["agent_control"]
    counts = [full, full, 7]
    db = FakeDB([("ai_gateway_seal_logs", lambda p: _result(scalar=counts.pop(0)))])
    _patch_db(monkeypatch, db)

    assert await log_seals.seal_org(3, "agent_control") == 2 * full + 7
    assert db.commit.await_count == 3
    params = db.executed[0][1]
    assert params["settle"] == timedelta(hours=24)
    assert params["org_id"] == 3 and params["log_type"] == "agent_control"
    assert params["max_rows"] == full


async def test_seal_org_starts_no_seal_after_its_deadline(monkeypatch):
    db = FakeDB([("ai_gateway_seal_logs", _result(scalar=log_seals.SEAL_MAX_ROWS["spend"]))])
    _patch_db(monkeypatch, db)
    assert await log_seals.seal_org(3, "spend", deadline=0.0) == 0
    assert db.executed == []


def test_seals_of_rows_with_whole_prompts_are_the_smallest():
    # A raw prompt row can be 10 MB; spend rows can hold whole prompts and responses.
    by_size = sorted(log_seals.SEAL_MAX_ROWS, key=log_seals.SEAL_MAX_ROWS.get)
    assert by_size[:2] == ["raw_prompt", "spend"]


async def test_seal_org_rejects_an_unknown_log_type():
    with pytest.raises(ValueError):
        await log_seals.seal_org(1, "users")


async def test_seal_all_goes_on_after_one_org_fails(monkeypatch):
    db = FakeDB([("FROM organizations o", _result(rows=[(1,), (2,)]))])
    _patch_db(monkeypatch, db)
    sealed = []

    async def seal_org(org_id, log_type, deadline=None):
        assert deadline is not None
        if org_id == 1:
            raise RuntimeError("deadlock")
        sealed.append((org_id, log_type))
        return 4

    monkeypatch.setattr(log_seals, "seal_org", seal_org)
    out = await log_seals.seal_all()
    assert out["complete"] is True
    assert out["errors"] == 4
    assert out["sealed"] == {"spend": 4, "guardrail": 4, "agent_control": 4, "raw_prompt": 4}
    assert sealed == [(2, "spend"), (2, "guardrail"), (2, "agent_control"), (2, "raw_prompt")]


# ---------------------------------------------------------------------------
# Retention
# ---------------------------------------------------------------------------


def _prune_db(target, latest, deletes, remaining=True):
    deletes = list(deletes)

    def delete(_params):
        if not deletes:
            return RuntimeError("connection lost")
        return _result(rowcount=deletes.pop(0))

    return FakeDB(
        [
            ("SELECT seq, through_id FROM ai_gateway_log_seals", _result(first=target)),
            ("FROM ai_gateway_log_prune_checkpoints", _result(first=latest)),
            ("INSERT INTO ai_gateway_log_prune_checkpoints", _result()),
            ("set_config", _result()),
            ("DELETE FROM", delete),
            ("SELECT EXISTS", _result(scalar=remaining)),
        ]
    )


@pytest.fixture
def no_seal(monkeypatch):
    seal = AsyncMock(return_value=0)
    monkeypatch.setattr(log_seals, "seal_org", seal)
    return seal


CUTOFF = datetime(2026, 11, 1, tzinfo=timezone.utc)


async def test_prune_seals_first_then_checkpoints_and_deletes_up_to_the_seal(monkeypatch, no_seal):
    db = _prune_db({"seq": 4, "through_id": 900}, None, [1000, 20])
    _patch_db(monkeypatch, db)

    out = await log_seals.prune_sealed_logs(5, "spend", CUTOFF, max_batches=10)

    assert out == {"deleted": 1020, "batches": 2, "capped": False}
    # Only a few batches: the request must stay inside the proxy timeout.
    no_seal.assert_awaited_once_with(5, "spend", max_calls=log_seals.PRUNE_SEAL_MAX_CALLS)
    insert = next(p for s, p in db.executed if "INSERT INTO ai_gateway_log_prune_checkpoints" in s)
    assert insert == {"org_id": 5, "log_type": "spend", "seq": 4, "through_id": 900, "cutoff": CUTOFF}
    deletes = [p for s, p in db.executed if "DELETE FROM ai_gateway_spend_logs" in s]
    assert all(p["bound"] == 900 and p["org_id"] == 5 for p in deletes)
    # Every delete runs right after the 'retention' setting in its transaction.
    kinds = [("set" if "set_config" in s else "del") for s, _ in db.executed if "set_config" in s or "DELETE" in s]
    assert kinds == ["set", "del", "set", "del"]


async def test_prune_keeps_the_existing_checkpoint_when_no_newer_seal_is_old_enough(monkeypatch, no_seal):
    db = _prune_db({"seq": 4, "through_id": 900}, {"through_seq": 4, "through_id": 900}, [3])
    _patch_db(monkeypatch, db)

    out = await log_seals.prune_sealed_logs(5, "guardrail", CUTOFF, max_batches=10)

    assert out["deleted"] == 3
    assert not any("INSERT INTO" in s for s, _ in db.executed)


async def test_prune_without_any_old_seal_deletes_nothing(monkeypatch, no_seal):
    db = _prune_db(None, None, [])
    _patch_db(monkeypatch, db)
    out = await log_seals.prune_sealed_logs(5, "agent_control", CUTOFF, max_batches=10)
    assert out == {"deleted": 0, "batches": 0, "capped": False}
    assert not any("DELETE" in s for s, _ in db.executed)


@pytest.mark.parametrize("remaining, capped", [(True, True), (False, False)])
async def test_prune_is_capped_only_when_checkpointed_rows_remain(monkeypatch, no_seal, remaining, capped):
    db = _prune_db({"seq": 2, "through_id": 50}, None, [1000, 1000], remaining=remaining)
    _patch_db(monkeypatch, db)
    out = await log_seals.prune_sealed_logs(5, "spend", CUTOFF, max_batches=2)
    assert out == {"deleted": 2000, "batches": 2, "capped": capped}


async def test_prune_failure_carries_the_rows_already_deleted(monkeypatch, no_seal):
    db = _prune_db({"seq": 2, "through_id": 50}, None, [1000])
    _patch_db(monkeypatch, db)
    with pytest.raises(PartialPurgeError) as exc:
        await log_seals.prune_sealed_logs(5, "spend", CUTOFF, max_batches=5)
    assert exc.value.deleted == 1000
    assert str(exc.value) == "connection lost"


async def test_prune_unchanged_when_export_off(monkeypatch, no_seal):
    monkeypatch.setattr(log_seals.settings, "log_export_enabled", False)
    db = _prune_db({"seq": 4, "through_id": 900}, None, [20])
    _patch_db(monkeypatch, db)

    out = await log_seals.prune_sealed_logs(5, "spend", CUTOFF, max_batches=10)

    assert out == {"deleted": 20, "batches": 1, "capped": False}
    assert not any("ai_gateway_log_exports" in s for s, _ in db.executed)
    insert = next(p for s, p in db.executed if "INSERT INTO ai_gateway_log_prune_checkpoints" in s)
    assert insert["seq"] == 4


async def test_prune_with_export_on_targets_no_seal_past_the_copy(monkeypatch, no_seal):
    monkeypatch.setattr(log_seals.settings, "log_export_enabled", True)
    db = _prune_db({"seq": 2, "through_id": 300}, None, [5])
    db.handlers.insert(0, ("FROM ai_gateway_log_exports", _result(scalar=2)))
    _patch_db(monkeypatch, db)

    await log_seals.prune_sealed_logs(5, "guardrail", CUTOFF, max_batches=10)

    read = next(p for s, p in db.executed if "FROM ai_gateway_log_exports" in s)
    assert read == {"org_id": 5, "log_type": "guardrail"}
    target = next(p for s, p in db.executed if "SELECT seq, through_id FROM ai_gateway_log_seals" in s)
    assert target["max_seq"] == 2


async def test_prune_with_export_on_and_nothing_copied_deletes_nothing(monkeypatch, no_seal):
    monkeypatch.setattr(log_seals.settings, "log_export_enabled", True)
    # No progress row: nothing is copied, so no seal qualifies.
    db = _prune_db(None, None, [])
    db.handlers.insert(0, ("FROM ai_gateway_log_exports", _result(scalar=None)))
    _patch_db(monkeypatch, db)

    out = await log_seals.prune_sealed_logs(5, "spend", CUTOFF, max_batches=10)

    assert out == {"deleted": 0, "batches": 0, "capped": False}
    target = next(p for s, p in db.executed if "SELECT seq, through_id FROM ai_gateway_log_seals" in s)
    assert target["max_seq"] == 0


async def test_status_export_block_disabled(monkeypatch):
    monkeypatch.setattr(log_export.settings, "log_export_enabled", False)
    monkeypatch.setattr(log_export.settings, "log_export_bucket_url", "gs://ignored")
    db = FakeDB([])
    monkeypatch.setattr(log_export, "get_db", _db_cm(db))

    out = await log_export.export_status(1, {"spend": 3, "guardrail": 0, "agent_control": 0})

    assert out == {"enabled": False, "bucket_url": "", "log_types": {}}
    assert db.executed == []


async def test_status_export_block_waiting(monkeypatch):
    monkeypatch.setattr(log_export.settings, "log_export_enabled", True)
    monkeypatch.setattr(log_export.settings, "log_export_bucket_url", "gs://acme-logs")
    success = datetime(2026, 12, 18, 2, 31, tzinfo=timezone.utc)
    copied_at = datetime(2026, 12, 17, 23, 0, tzinfo=timezone.utc)
    rows = [
        {
            "log_type": "spend",
            "exported_through": 7,
            "rows_pruned_before_copy": 4,
            "last_success_at": success,
            "last_attempt_at": success,
            "last_error": None,
            "copied_through_time": copied_at,
        }
    ]
    db = FakeDB([("FROM ai_gateway_log_exports", _result(rows=rows))])
    monkeypatch.setattr(log_export, "get_db", _db_cm(db))

    out = await log_export.export_status(1, {"spend": 10, "guardrail": 2, "agent_control": 0})

    assert out["enabled"] is True and out["bucket_url"] == "gs://acme-logs"
    assert db.executed[0][1] == {"org_id": 1}
    assert out["log_types"]["spend"] == {
        "exported_through": 7,
        "latest_seq": 10,
        "waiting": 3,
        "last_success_at": success.isoformat(),
        "last_attempt_at": success.isoformat(),
        "last_error": None,
        "rows_pruned_before_copy": 4,
        "copied_through_time": copied_at.isoformat(),
    }
    # A type the job has not recorded yet: nothing copied, every seal waits.
    assert out["log_types"]["guardrail"] == {
        "exported_through": 0,
        "latest_seq": 2,
        "waiting": 2,
        "last_success_at": None,
        "last_attempt_at": None,
        "last_error": None,
        "rows_pruned_before_copy": 0,
        "copied_through_time": None,
    }
    assert set(out["log_types"]) == {"spend", "guardrail", "agent_control", "raw_prompt"}


async def test_status_route_returns_the_export_block(monkeypatch):
    export = {"enabled": False, "bucket_url": "", "log_types": {}}
    monkeypatch.setattr(
        log_seals,
        "get_status",
        AsyncMock(return_value={"log_types": [], "copy": "off", "export": export}),
    )
    monkeypatch.setattr(
        siem_export, "siem_status", AsyncMock(return_value={"enabled": False})
    )
    out = await log_integrity.get_log_integrity(_request(role="Auditor"))
    assert out == {"data": [], "copy": "off", "export": export, "siem": {"enabled": False}}


# ---------------------------------------------------------------------------
# Verification
# ---------------------------------------------------------------------------


def _seal(seq, after, through, prev, own, count=10, actual=None, actual_hash=None):
    at = datetime(2026, 12, 1, tzinfo=timezone.utc) + timedelta(hours=seq)
    return {
        "seq": seq,
        "after_id": after,
        "through_id": through,
        "row_count": count,
        "batch_hash": H(str(seq)),
        "prev_seal_hash": prev,
        "seal_hash": own,
        "first_created_at": at,
        "last_created_at": at,
        "expected_seal_hash": own,
        "actual_count": count if actual is None else actual,
        "actual_hash": H(str(seq)) if actual_hash is None else actual_hash,
    }


def _chain(n):
    seals, prev, through = [], log_seals.ZERO_HASH, 0
    for seq in range(1, n + 1):
        own = H("abcdef"[seq % 6])
        seals.append(_seal(seq, through, through + 10, prev, own))
        prev, through = own, through + 10
    return seals


def _verify_db(seals, checkpoint=None):
    size = log_seals.VERIFY_PAGE_SEALS
    pages = [seals[i : i + size] for i in range(0, len(seals), size)] + [[]]

    def page(_params):
        return _result(rows=pages.pop(0))

    return FakeDB(
        [
            ("SET TRANSACTION", _result()),
            ("FROM ai_gateway_log_prune_checkpoints", _result(first=checkpoint)),
            ("LEFT JOIN LATERAL", page),
        ]
    )


async def test_verify_intact_chain(monkeypatch):
    seals = _chain(3)
    db = _verify_db(seals)
    _patch_db(monkeypatch, db)
    out = await log_seals.verify(1, "spend")
    assert out["status"] == "intact"
    assert out["seals_checked"] == 3 and out["rows_checked"] == 30
    assert out["latest_seal_hash"] == seals[-1]["seal_hash"]
    # The whole check reads one snapshot.
    assert "REPEATABLE READ" in db.executed[0][0]


async def test_verify_empty(monkeypatch):
    _patch_db(monkeypatch, _verify_db([]))
    assert (await log_seals.verify(1, "guardrail"))["status"] == "empty"


@pytest.mark.parametrize(
    "change, reason",
    [
        (lambda s: s.update(actual_count=9), "rows_changed"),
        (lambda s: s.update(actual_hash=H("9")), "rows_changed"),
        (lambda s: s.update(expected_seal_hash=H("9")), "seal_changed"),
        (lambda s: s.update(prev_seal_hash=H("9")), "chain_broken"),
        (lambda s: s.update(after_id=11), "chain_broken"),
        (lambda s: s.update(seq=3), "missing_seal"),
    ],
)
async def test_verify_reports_the_first_broken_seal(monkeypatch, change, reason):
    seals = _chain(3)
    change(seals[1])
    _patch_db(monkeypatch, _verify_db(seals))
    out = await log_seals.verify(1, "agent_control")
    assert out["status"] == "compromised"
    assert out["broken_seal"]["seq"] == seals[1]["seq"]
    assert out["broken_seal"]["reason"] == reason
    assert out["seals_checked"] == 1


async def test_verify_skips_rows_of_seals_removed_by_retention(monkeypatch):
    seals = _chain(3)
    # Seals 1 and 2 were pruned: their rows are gone, so the batch query is
    # not run for them (no actual values), but their chain still counts.
    for s in seals[:2]:
        s.update(actual_count=None, actual_hash=None)
    checkpoint = {"through_seq": 2, "through_id": 20, "cutoff": datetime(2026, 11, 1, tzinfo=timezone.utc)}
    db = _verify_db(seals, checkpoint)
    _patch_db(monkeypatch, db)
    out = await log_seals.verify(1, "spend")
    assert out["status"] == "intact"
    assert out["rows_checked"] == 10
    assert out["pruned_before"] == "2026-11-01T00:00:00+00:00"
    page_params = next(p for s, p in db.executed if "LEFT JOIN LATERAL" in s)
    assert page_params["pruned_seq"] == 2


async def test_verify_stops_at_the_time_budget_and_resumes(monkeypatch):
    seals = _chain(60)
    monkeypatch.setattr(log_seals, "VERIFY_BUDGET_SECONDS", 0.0)
    _patch_db(monkeypatch, _verify_db(seals))
    out = await log_seals.verify(1, "spend")
    size = log_seals.VERIFY_PAGE_SEALS
    assert out == {
        "status": "partial",
        "next_seq": size + 1,
        "seals_checked": size,
        "rows_checked": size * 10,
        "pruned_before": None,
        "copy": {"status": "off", "seals_compared": 0},
    }

    # Resuming reads seal 50 to link seal 51 to it.
    monkeypatch.setattr(log_seals, "VERIFY_BUDGET_SECONDS", 15.0)
    prev = {k: seals[size - 1][k] for k in ("seq", "through_id", "seal_hash", "last_created_at")}
    db = FakeDB(
        [
            ("SET TRANSACTION", _result()),
            ("FROM ai_gateway_log_prune_checkpoints", _result(first=None)),
            ("AND seq = :seq", _result(first=prev)),
            ("LEFT JOIN LATERAL", (lambda pages: lambda _p: _result(rows=pages.pop(0)))([seals[size:], []])),
        ]
    )
    _patch_db(monkeypatch, db)
    out = await log_seals.verify(1, "spend", from_seq=size + 1)
    assert out["status"] == "intact" and out["seals_checked"] == 60 - size


async def test_verify_resume_from_a_missing_seal_is_compromised(monkeypatch):
    db = FakeDB(
        [
            ("SET TRANSACTION", _result()),
            ("FROM ai_gateway_log_prune_checkpoints", _result(first=None)),
            ("AND seq = :seq", _result(first=None)),
        ]
    )
    _patch_db(monkeypatch, db)
    out = await log_seals.verify(1, "spend", from_seq=9)
    assert out["status"] == "compromised"
    assert out["broken_seal"]["reason"] == "missing_seal"


# ---------------------------------------------------------------------------
# Routes
# ---------------------------------------------------------------------------


def _request(headers=None, role="Admin", org_id=1):
    return SimpleNamespace(
        headers=headers or {},
        state=SimpleNamespace(organization_id=org_id, user_id=2, role=role),
    )


async def test_seal_route_refuses_a_request_through_the_backend_proxy(monkeypatch):
    seal_all = AsyncMock(return_value={"sealed": {}, "errors": 0})
    monkeypatch.setattr(log_seals, "seal_all", seal_all)
    anchor_all = AsyncMock(return_value={"status": "off", "anchored": 0})
    monkeypatch.setattr(log_seal_anchor, "anchor_all", anchor_all)
    with pytest.raises(HTTPException) as exc:
        await log_integrity.seal_logs(_request({"x-verifywise-proxy": "1"}))
    assert exc.value.status_code == 403
    seal_all.assert_not_awaited()
    anchor_all.assert_not_awaited()

    # The job seals, then copies the new seals.
    assert await log_integrity.seal_logs(_request()) == {
        "sealed": {},
        "errors": 0,
        "copy": {"status": "off", "anchored": 0},
    }


async def test_seal_all_stops_starting_orgs_after_its_budget(monkeypatch):
    db = FakeDB([("FROM organizations o", _result(rows=[(1,), (2,)]))])
    _patch_db(monkeypatch, db)
    monkeypatch.setattr(log_seals, "SEAL_ALL_BUDGET_SECONDS", -1.0)
    seal_org = AsyncMock(return_value=1)
    monkeypatch.setattr(log_seals, "seal_org", seal_org)
    out = await log_seals.seal_all()
    assert out["complete"] is False
    seal_org.assert_not_awaited()


@pytest.mark.parametrize("role", ["Editor", "Reviewer", ""])
async def test_status_and_verify_need_admin_or_auditor(monkeypatch, role):
    monkeypatch.setattr(log_seals, "get_status", AsyncMock(return_value={"log_types": [], "copy": "off"}))
    with pytest.raises(HTTPException) as exc:
        await log_integrity.get_log_integrity(_request(role=role))
    assert exc.value.status_code == 403
    with pytest.raises(HTTPException):
        await log_integrity.verify_log_integrity(
            _request(role=role), log_integrity.VerifyRequest(log_type="spend")
        )


@pytest.mark.parametrize("role", ["Admin", "Auditor"])
async def test_verify_route_scopes_to_the_callers_org(monkeypatch, role):
    verify = AsyncMock(return_value={"status": "intact", "seals_checked": 1, "rows_checked": 3})
    monkeypatch.setattr(log_seals, "verify", verify)
    out = await log_integrity.verify_log_integrity(
        _request(role=role, org_id=9), log_integrity.VerifyRequest(log_type="guardrail", from_seq=4)
    )
    verify.assert_awaited_once_with(9, "guardrail", 4)
    assert out["data"]["log_type"] == "guardrail" and out["data"]["status"] == "intact"


@pytest.mark.parametrize("body", [{"log_type": "users"}, {"log_type": "spend", "from_seq": 0}, {}])
def test_verify_request_validation(body):
    with pytest.raises(ValidationError):
        log_integrity.VerifyRequest(**body)


# ---------------------------------------------------------------------------
# A tool result that arrives after its Agent Control row was sealed
# ---------------------------------------------------------------------------


@pytest.mark.parametrize(
    "message, outcome",
    [
        ("AI Gateway log row 12 is sealed and cannot be changed", "sealed"),
        ("duplicate key value violates unique constraint", "error"),
    ],
)
async def test_a_late_tool_result_reports_sealed(monkeypatch, message, outcome):
    from sqlalchemy.exc import IntegrityError

    import services.mcp_audit_service as audit_service

    row = {"id": 12, "agent_key_id": 4, "result_status": "approval_required", "events": []}

    def update(_params):
        return IntegrityError("UPDATE ai_gateway_mcp_audit_logs", {}, Exception(message))

    db = FakeDB(
        [
            ("SELECT id, agent_key_id", _result(first=row)),
            ("UPDATE ai_gateway_mcp_audit_logs", update),
        ]
    )

    @asynccontextmanager
    async def get_db():
        yield db

    monkeypatch.setattr(audit_service, "get_db", get_db)
    out = await audit_service.update_tool_result(
        organization_id=1,
        session_id="s",
        tool_use_id="t",
        agent_key_id=4,
        result_response={"ok": True},
        result_truncated=False,
        outcome_event={"type": "completed", "at": "now"},
    )
    assert out == outcome



# ---------------------------------------------------------------------------
# The copy of the seals in a second database
# ---------------------------------------------------------------------------


def _copies(monkeypatch, status, hashes):
    monkeypatch.setattr(log_seal_anchor, "fetch_hashes", AsyncMock(return_value=(status, hashes)))


async def test_verify_compares_every_copied_seal(monkeypatch):
    seals = _chain(3)
    _patch_db(monkeypatch, _verify_db(seals))
    # Seal 3 is not copied yet: the copy lags the job by up to 10 minutes.
    _copies(monkeypatch, "ok", {1: seals[0]["seal_hash"], 2: seals[1]["seal_hash"]})
    out = await log_seals.verify(1, "spend")
    assert out["status"] == "intact"
    assert out["copy"] == {"status": "ok", "seals_compared": 2}


async def test_verify_reports_a_seal_that_differs_from_its_copy(monkeypatch):
    # The rows and seals here were rewritten together, so they agree with each
    # other; only the copy shows it.
    seals = _chain(3)
    _patch_db(monkeypatch, _verify_db(seals))
    _copies(monkeypatch, "ok", {1: seals[0]["seal_hash"], 2: H("rewritten")})
    out = await log_seals.verify(1, "spend")
    assert out["status"] == "compromised"
    assert out["broken_seal"]["seq"] == 2 and out["broken_seal"]["reason"] == "copy_mismatch"
    assert out["copy"]["seals_compared"] == 2


async def test_verify_reports_copied_seals_missing_here(monkeypatch):
    seals = _chain(2)
    _patch_db(monkeypatch, _verify_db(seals))
    _copies(monkeypatch, "ok", {s["seq"]: s["seal_hash"] for s in seals} | {3: H("x"), 4: H("y")})
    out = await log_seals.verify(1, "spend")
    assert out["status"] == "compromised"
    assert out["broken_seal"] == {
        "seq": 3,
        "reason": "seals_missing",
        "first_created_at": None,
        "last_created_at": None,
    }


async def test_verify_reports_seals_missing_when_none_are_left_here(monkeypatch):
    _patch_db(monkeypatch, _verify_db([]))
    _copies(monkeypatch, "ok", {1: H("a")})
    out = await log_seals.verify(1, "guardrail")
    assert out["status"] == "compromised" and out["broken_seal"]["reason"] == "seals_missing"


async def test_verify_still_checks_locally_when_the_copy_cannot_be_read(monkeypatch):
    _patch_db(monkeypatch, _verify_db(_chain(2)))
    _copies(monkeypatch, "unavailable", None)
    out = await log_seals.verify(1, "spend")
    assert out["status"] == "intact"
    assert out["copy"] == {"status": "unavailable", "seals_compared": 0}


async def test_the_copy_is_off_without_a_second_database(monkeypatch):
    monkeypatch.setattr(log_seal_anchor.settings, "log_seal_anchor_database_url", "")
    connect = AsyncMock()
    monkeypatch.setattr(log_seal_anchor, "_connect", connect)
    assert await log_seal_anchor.anchor_all() == {"status": "off", "anchored": 0}
    assert await log_seal_anchor.fetch_hashes(1, "spend", 1) == ("off", None)
    assert await log_seal_anchor.get_status(1, {"spend": 3}) == {"status": "off", "by_type": {}}
    connect.assert_not_awaited()


class FakeAnchorConn:
    """The second database: answers the queries log_seal_anchor sends from
    the copies it holds, {(org, log_type): {seq, ...}}."""

    def __init__(self, copies, writable=False):
        self.copies = copies
        self.writable = writable
        self.inserted = []
        self.closed = False

    def _in_range(self, org, log_type, top):
        return {q for q in self.copies.get((org, log_type), set()) if 1 <= q <= top}

    async def fetch(self, sql, *args):
        assert "BETWEEN 1 AND $3" in sql
        return [{"seq": q} for q in sorted(self._in_range(*args))]

    async def fetchval(self, sql, *args):
        if "count(*)" in sql:
            return len(self._in_range(*args))
        return self.writable

    def transaction(self):
        @asynccontextmanager
        async def tx():
            yield

        return tx()

    async def executemany(self, sql, rows):
        assert "ON CONFLICT DO NOTHING" in sql
        self.inserted.extend(rows)

    async def close(self):
        self.closed = True


async def _anchor_run(monkeypatch, copies, local):
    """Run anchor_all with `local` = {(org, log_type): newest seq here}."""
    monkeypatch.setattr(log_seal_anchor.settings, "log_seal_anchor_database_url", "postgresql://copy")
    conn = FakeAnchorConn(copies)
    monkeypatch.setattr(log_seal_anchor, "_connect", AsyncMock(return_value=conn))
    at = datetime(2026, 12, 1, tzinfo=timezone.utc)
    asked = []

    def seals_by_seq(params):
        asked.append((params["org_id"], params["log_type"], list(params["seqs"])))
        return _result(
            rows=[
                {"organization_id": params["org_id"], "log_type": params["log_type"],
                 "seq": q, "seal_hash": H(str(q)), "last_created_at": at}
                for q in params["seqs"]
            ]
        )

    db = FakeDB(
        [
            ("GROUP BY organization_id, log_type", _result(rows=[
                {"organization_id": o, "log_type": t, "seq": q} for (o, t), q in local.items()
            ])),
            ("seq = ANY(:seqs)", seals_by_seq),
        ]
    )
    monkeypatch.setattr(log_seal_anchor, "get_db", _db_cm(db))
    out = await log_seal_anchor.anchor_all()
    return out, conn, asked


async def test_anchor_all_copies_only_seals_not_copied_yet(monkeypatch):
    out, conn, asked = await _anchor_run(
        monkeypatch,
        copies={(1, "spend"): {1, 2}, (2, "spend"): {1, 2, 3, 4, 5}},
        local={(1, "spend"): 4, (2, "spend"): 5},
    )
    # Org 2 is fully copied; org 1 gets seals 3 and 4.
    assert asked == [(1, "spend", [3, 4])]
    assert out == {"status": "ok", "anchored": 2}
    assert [r[2] for r in conn.inserted] == [3, 4]
    assert conn.closed


async def test_a_stray_high_copy_does_not_stop_copying(monkeypatch):
    # A copy with a seq far past anything here (it can never be removed) must
    # not make the newer seals look copied already; verify reports the stray
    # copy as seals_missing.
    out, conn, asked = await _anchor_run(
        monkeypatch,
        copies={(1, "spend"): {1, 2147483647}},
        local={(1, "spend"): 3},
    )
    assert asked == [(1, "spend", [2, 3])]
    assert out["anchored"] == 2


async def test_anchor_all_fills_a_gap_in_the_copies(monkeypatch):
    out, conn, asked = await _anchor_run(
        monkeypatch,
        copies={(1, "guardrail"): {1, 3}},
        local={(1, "guardrail"): 3},
    )
    assert asked == [(1, "guardrail", [2])]


async def test_anchor_all_copies_at_most_its_limit_per_run(monkeypatch):
    monkeypatch.setattr(log_seal_anchor, "ANCHOR_MAX_SEALS", 3)
    out, conn, asked = await _anchor_run(
        monkeypatch,
        copies={},
        local={(1, "spend"): 2, (2, "spend"): 5, (3, "spend"): 1},
    )
    assert asked == [(1, "spend", [1, 2]), (2, "spend", [1])]
    assert out["anchored"] == 3


async def test_anchor_all_reports_an_unreachable_copy(monkeypatch):
    monkeypatch.setattr(log_seal_anchor.settings, "log_seal_anchor_database_url", "postgresql://copy")
    monkeypatch.setattr(log_seal_anchor, "_connect", AsyncMock(side_effect=OSError("refused")))
    assert await log_seal_anchor.anchor_all() == {"status": "unavailable", "anchored": 0}
