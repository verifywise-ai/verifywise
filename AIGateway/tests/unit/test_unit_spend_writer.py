"""The spend writer: what is queued, how a batch is stored, what happens when
the database refuses it, and that stopping writes everything first.

Self-contained: the database is a FakeSession.
"""

import asyncio
import os
import sys
from contextlib import asynccontextmanager
from types import SimpleNamespace
from datetime import datetime, timedelta, timezone

import pytest

sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "..", "src"))

from config import settings  # noqa: E402
import routers.proxy as proxy_router  # noqa: E402
from services import proxy_service, spend_writer  # noqa: E402
from services.spend_writer import Settlement  # noqa: E402
from conftest import FakeSession, make_get_db  # noqa: E402


def _settlement(cost=0.01, estimated=0.05, org=1, key=7, **overrides) -> Settlement:
    spend = dict(
        organization_id=org, endpoint_id=3, virtual_key_id=key, provider="openai", model="gpt-4o",
        prompt_tokens=10, completion_tokens=5, total_tokens=15, cost_usd=cost, latency_ms=20,
    )
    return Settlement({**spend, **overrides}, estimated)


@pytest.fixture
def db(monkeypatch):
    """One fake session behind both the writer and the per-call fallbacks."""
    session = FakeSession()
    get_db = make_get_db(session)
    monkeypatch.setattr(spend_writer, "get_db", get_db)
    monkeypatch.setattr(proxy_service, "get_db", get_db)
    return session


@pytest.fixture
async def writer(monkeypatch):
    monkeypatch.setattr(settings, "spend_log_async", True)
    spend_writer.start()
    yield
    await spend_writer.stop(timeout=5)


def _statements(session, fragment):
    return [params for sql, params in session.queries if fragment in sql]


# ─── a batch ─────────────────────────────────────────────────────────────────

async def test_a_batch_is_one_transaction_with_one_update_per_key_and_per_budget(db):
    await spend_writer.write([
        _settlement(cost=0.01, estimated=0.05, org=1, key=7),
        _settlement(cost=0.02, estimated=0.05, org=1, key=7),
        _settlement(cost=0.04, estimated=0.01, org=2, key=9),
    ])

    assert db.commits == 1
    inserts = _statements(db, "INSERT INTO ai_gateway_spend_logs")
    assert len(inserts) == 1 and len(inserts[0]) == 3      # one statement, three rows

    key_updates = _statements(db, "UPDATE ai_gateway_virtual_keys")
    assert [(u["vk_id"], round(u["cost"], 6)) for u in key_updates] == [(7, 0.03), (9, 0.04)]

    budget_updates = _statements(db, "UPDATE ai_gateway_budgets")
    assert [(u["org_id"], round(u["adjustment"], 6)) for u in budget_updates] == [(1, -0.07), (2, 0.03)]


async def test_a_batch_adjusts_each_organizations_quota_before_its_budget(db, monkeypatch):
    # Without this the estimate reserved on a quota would never be swapped for
    # the actual cost on the queued path. Quota rows go first, the order
    # check_org_budget locks them in.
    monkeypatch.setattr(settings, "ai_gateway_quota_tiers", {"standard": 100.0})
    await spend_writer.write([
        _settlement(cost=0.01, estimated=0.05, org=1, key=7),
        _settlement(cost=0.02, estimated=0.05, org=1, key=7),
        _settlement(cost=0.04, estimated=0.01, org=2, key=9),
    ])

    quota_updates = _statements(db, "UPDATE ai_gateway_org_quotas")
    assert [(u["org_id"], round(u["adjustment"], 6)) for u in quota_updates] == [(1, -0.07), (2, 0.03)]
    order = [sql for sql, _ in db.queries if "ai_gateway_org_quotas" in sql or "UPDATE ai_gateway_budgets" in sql]
    assert ["org_quotas" in sql for sql in order] == [True, True, False, False]
    assert db.commits == 1


async def test_a_batch_leaves_quotas_alone_when_they_are_off(db):
    await spend_writer.write([_settlement(org=1), _settlement(org=2)])
    assert _statements(db, "ai_gateway_org_quotas") == []


async def test_a_batch_skips_updates_that_would_change_nothing(db):
    """A free call adds nothing to its key; a cost equal to the estimate
    leaves the budget where the reservation put it."""
    await spend_writer.write([
        _settlement(cost=0.0, estimated=0.0),
        _settlement(cost=0.0, estimated=0.0),
    ])
    assert len(_statements(db, "INSERT INTO ai_gateway_spend_logs")) == 1
    assert _statements(db, "UPDATE ai_gateway_virtual_keys") == []
    assert _statements(db, "UPDATE ai_gateway_budgets") == []


async def test_a_non_finite_cost_is_stored_as_zero_and_releases_the_estimate(db):
    await spend_writer.write([
        _settlement(cost=float("nan"), estimated=0.05),
        _settlement(cost=float("inf"), estimated=0.05),
    ])
    rows = _statements(db, "INSERT INTO ai_gateway_spend_logs")[0]
    assert [row["cost_usd"] for row in rows] == [0.0, 0.0]
    assert _statements(db, "UPDATE ai_gateway_virtual_keys") == []
    assert round(_statements(db, "UPDATE ai_gateway_budgets")[0]["adjustment"], 6) == -0.10


async def test_a_single_call_is_written_the_way_it_was_before_batching(db):
    await spend_writer.write([_settlement(cost=0.01, estimated=0.05)])
    assert db.commits == 2      # the spend row with its key update, then the budget
    assert isinstance(_statements(db, "INSERT INTO ai_gateway_spend_logs")[0], dict)


async def test_when_the_database_refuses_a_batch_each_call_is_written_on_its_own(monkeypatch):
    """One row the database refuses must not cost the other calls theirs."""
    logged, reconciled = [], []

    async def log_spend(**spend):
        logged.append(spend["cost_usd"])

    async def reconcile_budget(org_id, estimated, actual):
        reconciled.append((org_id, estimated, actual))

    async def refuse(batch):
        raise RuntimeError("foreign key violation")

    monkeypatch.setattr(spend_writer, "_write_together", refuse)
    monkeypatch.setattr(spend_writer, "log_spend", log_spend)
    monkeypatch.setattr(spend_writer, "reconcile_budget", reconcile_budget)

    await spend_writer.write([_settlement(cost=0.01), _settlement(cost=0.02), _settlement(cost=0.03)])
    assert logged == [0.01, 0.02, 0.03]
    assert reconciled == [(1, 0.05, 0.01), (1, 0.05, 0.02), (1, 0.05, 0.03)]


async def test_a_batch_whose_commit_fails_is_not_written_again(monkeypatch, caplog):
    """The database may have stored it before the connection dropped; a
    second write would count every call's spend twice."""
    class DropsOnCommit(FakeSession):
        async def commit(self):
            raise ConnectionError("connection reset")

    session = DropsOnCommit()
    monkeypatch.setattr(spend_writer, "get_db", make_get_db(session))

    async def must_not_run(*args, **kwargs):
        raise AssertionError("the batch was written a second time")

    monkeypatch.setattr(spend_writer, "log_spend", must_not_run)
    monkeypatch.setattr(spend_writer, "reconcile_budget", must_not_run)

    with caplog.at_level("ERROR", logger="uvicorn"):
        await spend_writer.write([_settlement(), _settlement()])
    assert len(_statements(session, "INSERT INTO ai_gateway_spend_logs")) == 1
    assert "may not have been stored" in caplog.text and "connection reset" in caplog.text


async def test_a_row_carries_the_time_its_call_finished(db):
    """Rows of one batch share a transaction; without their own time they
    would tie, and sort after tool calls made since."""
    first = datetime(2026, 12, 5, 10, 0, 0, tzinfo=timezone.utc)
    await spend_writer.write([
        _settlement(created_at=first),
        _settlement(created_at=first + timedelta(seconds=2)),
    ])
    rows = _statements(db, "INSERT INTO ai_gateway_spend_logs")[0]
    assert "COALESCE(CAST(:created_at AS timestamptz), NOW())" in " ".join(str(proxy_service.SPEND_INSERT).split())
    assert [row["created_at"] for row in rows] == [first, first + timedelta(seconds=2)]


async def test_one_calls_budget_write_failing_does_not_cost_the_others_theirs(monkeypatch):
    logged, reconciled = [], []

    async def log_spend(**spend):
        logged.append(spend["cost_usd"])

    async def reconcile_budget(org_id, estimated, actual):
        if actual == 0.02:
            raise RuntimeError("deadlock detected")
        reconciled.append(actual)

    async def refuse(batch):
        raise RuntimeError("batch refused")

    monkeypatch.setattr(spend_writer, "_write_together", refuse)
    monkeypatch.setattr(spend_writer, "log_spend", log_spend)
    monkeypatch.setattr(spend_writer, "reconcile_budget", reconcile_budget)

    await spend_writer.write([_settlement(cost=0.01), _settlement(cost=0.02), _settlement(cost=0.03)])
    assert logged == [0.01, 0.02, 0.03]
    assert reconciled == [0.01, 0.03]


async def test_a_lost_connection_is_not_answered_with_another_row(monkeypatch, caplog):
    """Only a row refused for its data is written again without its content."""
    tried = []

    @asynccontextmanager
    async def get_db():
        tried.append(1)
        raise ConnectionRefusedError("Joanna Doe")
        yield

    monkeypatch.setattr(proxy_service, "get_db", get_db)
    await proxy_service.log_spend(**_settlement(response_text="Joanna Doe").spend)
    assert tried == [1]
    assert "Failed to log spend" in caplog.text and "Joanna" not in caplog.text


def test_the_spend_row_keeps_a_call_whose_endpoint_or_key_was_deleted():
    """The ids are looked up as the row is written, so one deleted since the
    call becomes NULL. Inserting the id itself would violate the foreign key
    and lose the audit row."""
    sql = " ".join(str(proxy_service.SPEND_INSERT).split())
    assert "(SELECT id FROM ai_gateway_endpoints WHERE id = :endpoint_id)" in sql
    assert "(SELECT id FROM ai_gateway_virtual_keys WHERE id = :vk_id)" in sql


# ─── the queue ───────────────────────────────────────────────────────────────

async def test_nothing_is_queued_when_the_writer_is_not_running():
    assert spend_writer.submit(_settlement()) is False


async def test_spend_log_async_false_never_starts_the_writer(monkeypatch):
    monkeypatch.setattr(settings, "spend_log_async", False)
    spend_writer.start()
    assert spend_writer.submit(_settlement()) is False
    assert await spend_writer.stop(timeout=1) is True


async def test_queued_calls_are_written_without_being_waited_for(db, writer):
    assert spend_writer.submit(_settlement()) is True
    assert db.queries == []                 # submit returned before any write
    await asyncio.sleep(0.01)
    assert len(_statements(db, "INSERT INTO ai_gateway_spend_logs")) == 1


async def test_calls_that_queue_up_during_a_write_go_out_as_one_batch(monkeypatch, writer):
    batches = []
    release = asyncio.Event()

    async def write(batch):
        batches.append(len(batch))
        await release.wait()

    monkeypatch.setattr(spend_writer, "write", write)
    spend_writer.submit(_settlement())
    await asyncio.sleep(0.01)               # the first write is now in progress
    for _ in range(5):
        spend_writer.submit(_settlement())
    release.set()
    await asyncio.sleep(0.01)
    assert batches == [1, 5]


async def test_stop_writes_everything_queued_and_then_refuses_new_work(db, monkeypatch):
    monkeypatch.setattr(settings, "spend_log_async", True)
    spend_writer.start()
    for _ in range(25):
        assert spend_writer.submit(_settlement()) is True
    assert await spend_writer.stop(timeout=5) is True
    rows = sum(len(p) if isinstance(p, list) else 1 for p in _statements(db, "INSERT INTO ai_gateway_spend_logs"))
    assert rows == 25
    assert spend_writer.submit(_settlement()) is False


async def test_stop_reports_a_writer_that_is_still_writing(monkeypatch):
    monkeypatch.setattr(settings, "spend_log_async", True)
    hold = asyncio.Event()

    async def write(batch):
        await hold.wait()

    monkeypatch.setattr(spend_writer, "write", write)
    spend_writer.start()
    spend_writer.submit(_settlement())
    assert await spend_writer.stop(timeout=0.05) is False
    hold.set()                              # let the abandoned writer finish


async def test_a_full_queue_hands_the_call_back_to_the_request(monkeypatch):
    monkeypatch.setattr(settings, "spend_log_async", True)
    monkeypatch.setattr(spend_writer, "MAX_QUEUED", 2)
    hold = asyncio.Event()

    async def write(batch):
        await hold.wait()

    monkeypatch.setattr(spend_writer, "write", write)
    spend_writer.start()
    spend_writer.submit(_settlement())
    await asyncio.sleep(0.01)               # taken off the queue, being "written"
    assert spend_writer.submit(_settlement()) is True
    assert spend_writer.submit(_settlement()) is True
    assert spend_writer.submit(_settlement()) is False
    hold.set()
    await spend_writer.stop(timeout=5)


async def test_stop_gives_up_on_a_full_queue_behind_a_stuck_writer(monkeypatch):
    """Shutdown must not wait forever for room to queue its stop marker."""
    monkeypatch.setattr(settings, "spend_log_async", True)
    monkeypatch.setattr(spend_writer, "MAX_QUEUED", 1)
    hold = asyncio.Event()

    async def write(batch):
        await hold.wait()

    monkeypatch.setattr(spend_writer, "write", write)
    spend_writer.start()
    spend_writer.submit(_settlement())
    await asyncio.sleep(0.01)
    assert spend_writer.submit(_settlement()) is True      # the queue is now full
    assert await asyncio.wait_for(spend_writer.stop(timeout=0.05), timeout=2) is False
    hold.set()


async def test_a_writer_whose_task_ended_takes_nothing(monkeypatch):
    monkeypatch.setattr(settings, "spend_log_async", True)
    spend_writer.start()
    spend_writer._task.cancel()
    await asyncio.sleep(0.01)
    assert spend_writer.submit(_settlement()) is False      # the request writes inline
    spend_writer.start()                                    # and a new writer can start
    assert spend_writer.submit(_settlement(cost=0.0, estimated=0.0)) is True
    await spend_writer.stop(timeout=1)


async def test_captured_bodies_bound_the_queue_too(monkeypatch):
    monkeypatch.setattr(settings, "spend_log_async", True)
    monkeypatch.setattr(spend_writer, "MAX_QUEUED_BODY_CHARS", 1000)
    hold = asyncio.Event()
    written = []

    async def write(batch):
        await hold.wait()
        written.extend(batch)

    monkeypatch.setattr(spend_writer, "write", write)
    spend_writer.start()
    spend_writer.submit(_settlement())
    await asyncio.sleep(0.01)               # the writer is busy; the rest queue up
    big = dict(request_messages=[{"role": "user", "content": "x" * 300}], response_text="y" * 300)
    assert spend_writer.submit(_settlement(**big)) is True
    assert spend_writer.submit(_settlement(**big)) is False     # 1,200 chars would be held
    assert spend_writer.submit(_settlement()) is True            # a call without bodies still fits
    hold.set()
    await asyncio.sleep(0.01)
    assert spend_writer.submit(_settlement(**big)) is True       # room again once written
    await spend_writer.stop(timeout=5)


async def test_calls_that_wait_for_their_text_take_room(monkeypatch, writer):
    monkeypatch.setattr(spend_writer, "MAX_QUEUED", 4)
    monkeypatch.setattr(spend_writer, "MAX_QUEUED_BODY_CHARS", 1000)
    assert spend_writer.has_room()

    spend_writer.hold_room(500)              # by size
    assert not spend_writer.has_room()
    spend_writer.release_room(500)
    assert spend_writer.has_room()

    spend_writer.hold_room(0)
    spend_writer.hold_room(0)                # by number
    assert not spend_writer.has_room()
    spend_writer.release_room(0)
    assert spend_writer.has_room()
    spend_writer.release_room(0)


async def test_other_calls_do_not_take_the_room_of_those_that_wait(monkeypatch, writer):
    monkeypatch.setattr(spend_writer, "MAX_QUEUED", 2)
    monkeypatch.setattr(spend_writer, "MAX_QUEUED_BODY_CHARS", 1000)
    monkeypatch.setattr(spend_writer, "log_spend", _done)
    monkeypatch.setattr(spend_writer, "write", _done)
    big = dict(request_messages=[{"role": "user", "content": "x" * 400}], response_text="y" * 200)
    spend_writer.hold_room(600)
    assert spend_writer.submit(_settlement(**big)) is False    # no room by size
    assert spend_writer.submit(_settlement()) is True
    assert spend_writer.submit(_settlement()) is False         # nor by number: the second place is held
    spend_writer.release_room(600)
    assert spend_writer.submit(_settlement(**big)) is True     # its own room


async def _done(*_args, **_kwargs):
    pass


async def test_a_batch_that_raises_does_not_end_the_writer(monkeypatch, writer):
    seen = []

    async def write(batch):
        seen.append(len(batch))
        if len(seen) == 1:
            raise RuntimeError("database gone")

    monkeypatch.setattr(spend_writer, "write", write)
    spend_writer.submit(_settlement())
    await asyncio.sleep(0.01)
    spend_writer.submit(_settlement())
    await asyncio.sleep(0.01)
    assert seen == [1, 1]


# ─── the router's use of it ──────────────────────────────────────────────────

async def test_the_router_writes_inline_when_the_writer_takes_nothing(monkeypatch):
    order = []

    async def log_spend(**spend):
        order.append(("spend", spend["cost_usd"]))

    async def reconcile_budget(org_id, estimated, actual):
        order.append(("budget", org_id, estimated, actual))

    monkeypatch.setattr(proxy_router, "log_spend", log_spend)
    monkeypatch.setattr(proxy_router, "reconcile_budget", reconcile_budget)
    await proxy_router._settle(0.05, **_settlement(cost=0.01).spend)
    assert order == [("spend", 0.01), ("budget", 1, 0.05, 0.01)]


async def test_the_router_hands_the_call_to_a_running_writer(monkeypatch, writer):
    written = []

    async def write(batch):
        written.extend(batch)

    async def must_not_run(*args, **kwargs):
        raise AssertionError("written inline although the writer is running")

    monkeypatch.setattr(spend_writer, "write", write)
    monkeypatch.setattr(proxy_router, "log_spend", must_not_run)
    monkeypatch.setattr(proxy_router, "reconcile_budget", must_not_run)

    await proxy_router._settle(0.05, **_settlement(cost=0.01).spend)
    await asyncio.sleep(0.01)
    assert [(s.estimated_cost, s.spend["cost_usd"]) for s in written] == [(0.05, 0.01)]


async def test_the_router_stamps_a_call_with_the_time_it_finished(monkeypatch, writer):
    written = []

    async def write(batch):
        written.extend(batch)

    monkeypatch.setattr(spend_writer, "write", write)
    before = datetime.now(timezone.utc)
    await proxy_router._settle(0.05, **_settlement().spend)
    await asyncio.sleep(0.01)
    assert before <= written[0].spend["created_at"] <= datetime.now(timezone.utc)


@pytest.mark.parametrize("hard_limit, key_budget", [(True, None), (False, 25)])
async def test_the_router_writes_inline_a_call_whose_spend_decides_the_next(
    monkeypatch, writer, hard_limit, key_budget,
):
    """Queued, its estimate would still be on the hard limit when the caller's
    next request is checked, and a key's spend would lag behind its budget."""
    order = []

    async def log_spend(**spend):
        order.append("spend")

    async def reconcile_budget(org_id, estimated, actual):
        order.append("budget")

    async def must_not_run(batch):
        raise AssertionError("queued although the next call depends on it")

    monkeypatch.setattr(proxy_router, "log_spend", log_spend)
    monkeypatch.setattr(proxy_router, "reconcile_budget", reconcile_budget)
    monkeypatch.setattr(proxy_router, "reserved_against_hard_limit", lambda: hard_limit)
    monkeypatch.setattr(spend_writer, "write", must_not_run)

    proxy_router._budget_checked({"id": 7, "max_budget_usd": key_budget})
    await proxy_router._settle(0.05, **_settlement().spend)
    await asyncio.sleep(0.01)
    assert order == ["spend", "budget"]


async def test_the_router_queues_a_call_with_no_limit_to_enforce(monkeypatch, writer):
    written = []

    async def write(batch):
        written.extend(batch)

    monkeypatch.setattr(spend_writer, "write", write)
    monkeypatch.setattr(proxy_router, "reserved_against_hard_limit", lambda: False)
    proxy_router._budget_checked({"id": 7, "max_budget_usd": None})
    await proxy_router._settle(0.05, **_settlement().spend)
    await asyncio.sleep(0.01)
    assert len(written) == 1


# ─── the monthly reset ───────────────────────────────────────────────────────

async def test_the_monthly_reset_locks_keys_in_the_order_the_writer_updates_them(monkeypatch):
    """A batch updates several keys in id order in one transaction; a reset
    taking them in table order could hold one the batch waits for."""
    import database.db
    from routers.virtual_keys import reset_all_virtual_key_budgets

    session = FakeSession()
    monkeypatch.setattr(database.db, "get_db", make_get_db(session))
    # A scheduled-job call: no proxy marker header.
    await reset_all_virtual_key_budgets(SimpleNamespace(headers={}))
    statements = [sql for sql, _ in session.queries]
    assert "ORDER BY id FOR UPDATE" in statements[0]
    assert statements[1].startswith("UPDATE ai_gateway_virtual_keys")
    # Old spend limit usage is pruned after the reset commits, so the key
    # locks are not held while it runs.
    assert "DELETE FROM ai_gateway_spend_limit_usage" in statements[2]
    assert session.commits == 2
