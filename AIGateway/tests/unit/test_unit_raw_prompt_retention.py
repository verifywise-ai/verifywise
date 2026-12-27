"""Retention of original prompts: what may be deleted, and what holds it back."""

from datetime import datetime, timedelta, timezone
from types import SimpleNamespace
from unittest.mock import AsyncMock

import pytest

import crud.raw_prompts as raw_prompts_crud
import routers.retention as retention_router
from conftest import FakeResult, FakeSession, make_get_db
from crud.purge import PartialPurgeError

ROW = {
    "organization_id": 4,
    "log_retention_days": 30,
    "spend_log_retention_days": 15,
    "raw_prompt_retention_days": 7,
}


class _Db(FakeSession):
    """The opt-in SELECT answers `row`; every statement is kept."""

    def __init__(self, row):
        super().__init__()
        self.row = row
        self.statements = []

    async def execute(self, stmt, params=None):
        self.statements.append((str(stmt), params))
        result = FakeResult()
        result.mappings = lambda: SimpleNamespace(first=lambda: self.row)
        return result


@pytest.fixture
def prune(monkeypatch):
    fake = AsyncMock(return_value={"deleted": 3, "batches": 1, "capped": False})
    monkeypatch.setattr(raw_prompts_crud, "prune_sealed_logs", fake)
    return fake


@pytest.fixture
def purges(monkeypatch):
    """The three purges the endpoint calls, all succeeding."""
    fakes = SimpleNamespace(
        guardrail=AsyncMock(return_value={"deleted": 1, "capped": False}),
        spend=AsyncMock(return_value={"deleted": 2, "capped": False}),
        raw=AsyncMock(return_value={"deleted": 3, "capped": True}),
    )
    monkeypatch.setattr(retention_router, "purge_guardrail_logs", fakes.guardrail)
    monkeypatch.setattr(retention_router.spend_crud, "purge_spend_logs", fakes.spend)
    monkeypatch.setattr(retention_router, "purge_raw_prompts", fakes.raw)
    monkeypatch.setattr(retention_router, "require_internal_job", lambda request: None)
    return fakes


async def _purge(monkeypatch, row):
    db = _Db(row)
    monkeypatch.setattr(retention_router, "get_db", make_get_db(db))
    out = await retention_router.purge_retention(
        None, retention_router.PurgeRequest(organization_id=4)
    )
    return out["results"], db


@pytest.mark.parametrize("days", [None, 0, -1])
async def test_without_a_positive_period_nothing_is_deleted(prune, days):
    assert await raw_prompts_crud.purge_raw_prompts(4, days, 10) == {
        "deleted": 0,
        "capped": False,
    }
    prune.assert_not_awaited()


async def test_a_period_prunes_whole_seals_of_the_organization_in_small_batches(prune):
    before = datetime.now(tz=timezone.utc)
    out = await raw_prompts_crud.purge_raw_prompts(4, 7, 10)

    assert out == {"deleted": 3, "capped": False}
    args, kwargs = prune.await_args
    org_id, log_type, cutoff, max_batches = args
    assert (org_id, log_type, max_batches) == (4, "raw_prompt", 10)
    assert kwargs == {"batch_size": 100, "deadline": None}
    assert abs(cutoff - (before - timedelta(days=7))) < timedelta(minutes=1)


async def test_the_endpoint_reads_the_period_and_only_opted_in_organizations(purges, monkeypatch):
    results, db = await _purge(monkeypatch, ROW)

    ((sql, params),) = db.statements
    assert "raw_prompt_retention_days" in sql
    assert "auto_purge_enabled" in sql
    assert params == {"org_id": 4}
    assert results[0]["raw_prompt_deleted"] == 3
    assert results[0]["raw_prompt_capped"] is True
    assert "raw_prompt_error" not in results[0]
    # 100 batches of 1,000 rows, as for the other logs, in batches of 100.
    args, kwargs = purges.raw.await_args
    assert (args, kwargs["max_batches"]) == ((4, 7), 1000)


async def test_the_prompt_deadline_counts_from_the_start_of_the_whole_call(purges, monkeypatch):
    clock = SimpleNamespace(now=1000.0)
    monkeypatch.setattr(retention_router.time, "monotonic", lambda: clock.now)

    async def slow(*args, **kwargs):
        clock.now += 90
        return {"deleted": 0, "capped": False}

    purges.guardrail.side_effect = slow

    await _purge(monkeypatch, ROW)

    assert purges.raw.await_args.kwargs["deadline"] == 1120.0


async def test_an_organization_without_automatic_deletion_is_not_purged(purges, monkeypatch):
    results, _ = await _purge(monkeypatch, None)

    assert results == []
    purges.raw.assert_not_awaited()


async def test_no_period_reports_nothing_and_deletes_nothing(purges, monkeypatch):
    results, _ = await _purge(monkeypatch, {**ROW, "raw_prompt_retention_days": None})

    purges.raw.assert_not_awaited()
    assert not any(key.startswith("raw_prompt") for key in results[0])
    assert (results[0]["guardrail_deleted"], results[0]["spend_deleted"]) == (1, 2)


async def test_settings_that_cannot_be_read_delete_nothing(purges, monkeypatch):
    db = _Db(None)
    db.execute = AsyncMock(side_effect=RuntimeError("db down"))
    monkeypatch.setattr(retention_router, "get_db", make_get_db(db))

    with pytest.raises(RuntimeError):
        await retention_router.purge_retention(
            None, retention_router.PurgeRequest(organization_id=4)
        )
    for fake in (purges.guardrail, purges.spend, purges.raw):
        fake.assert_not_awaited()


async def test_a_failed_prompt_purge_leaves_the_other_results(purges, monkeypatch):
    purges.raw.side_effect = PartialPurgeError(200, RuntimeError("connection lost"))

    results, _ = await _purge(monkeypatch, ROW)

    (entry,) = results
    assert entry["raw_prompt_deleted"] == 200
    assert entry["raw_prompt_error"] == "connection lost"
    assert (entry["guardrail_deleted"], entry["spend_deleted"]) == (1, 2)
    assert "guardrail_error" not in entry and "spend_error" not in entry


async def test_failures_of_the_other_types_do_not_stop_the_prompt_purge(purges, monkeypatch):
    purges.guardrail.side_effect = RuntimeError("boom")
    purges.spend.side_effect = RuntimeError("down")

    results, _ = await _purge(monkeypatch, ROW)

    (entry,) = results
    assert entry["raw_prompt_deleted"] == 3
    assert "raw_prompt_error" not in entry
    assert (entry["guardrail_error"], entry["spend_error"]) == ("boom", "down")
