"""Spend of calls sent with a virtual key: the tags on their spend rows, the
spend-by-user report, and the budget alerts they trigger.

Self-contained: the database and Redis are fakes, the provider is mocked.
"""

import os
import sys
import time
from decimal import Decimal
from types import SimpleNamespace

import pytest
from sqlalchemy.dialects import postgresql

sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "..", "src"))

import routers.proxy as proxy_router  # noqa: E402
from crud.spend import get_spend_by_user  # noqa: E402
from services import budget_alerts, spend_writer  # noqa: E402
from services.spend_writer import Settlement  # noqa: E402
from conftest import FakeResult, FakeSession, make_get_db  # noqa: E402

# conftest replaces after_spend for every test; these tests call the real one.
real_after_spend = budget_alerts.after_spend

ENDPOINT = {"id": 7, "model": "gpt-4o", "provider": "openai", "decrypted_key": "sk-test"}


def _body(**fields):
    return proxy_router.ProxyChatRequest(model="prod", messages=[], **fields)


# ─── request fields ──────────────────────────────────────────────────────────

def test_user_and_metadata_are_optional():
    body = _body()
    assert body.user is None and body.metadata is None
    assert proxy_router._request_tags(body) == {}


def test_embeddings_take_the_same_fields():
    body = proxy_router.ProxyEmbeddingRequest(model="e", input="x", user="u-1", metadata={"team": "risk"})
    assert proxy_router._request_tags(body) == {"team": "risk", "end_user": "u-1"}


@pytest.mark.parametrize("fields", [
    {"metadata": {"tags": ["a"], "trace": {"id": 1}, "flag": True, "": "v", "has space": "v", "k" * 65: "v"}},
    {"metadata": ["team"]},
    {"metadata": "team"},
    {"user": ""},
    {"user": 42},
    {"user": None, "metadata": None},
])
def test_fields_the_gateway_cannot_use_are_ignored_not_refused(fields):
    # Before these fields were read, a call carrying them in any shape went through.
    assert proxy_router._request_tags(_body(**fields)) == {}


def test_numbers_become_text_and_long_values_are_cut():
    tags = proxy_router._request_tags(_body(
        user="u" * 300, metadata={"trace_id": 123, "ratio": 0.5, "note": "v" * 600},
    ))
    assert tags == {"trace_id": "123", "ratio": "0.5", "note": "v" * 512, "end_user": "u" * 256}


def test_only_the_first_sixteen_usable_tags_are_kept():
    metadata = {"bad key": "x", **{f"k{i}": "v" for i in range(20)}}
    tags = proxy_router._request_tags(_body(metadata=metadata))
    assert list(tags) == [f"k{i}" for i in range(16)]


def test_characters_postgres_cannot_store_are_removed():
    # A NUL or a lone surrogate makes Postgres refuse the jsonb, and with it
    # the spend row and the key's spend: an app could spend without counting.
    tags = proxy_router._request_tags(_body(user="a\x00b", metadata={"team": "r\ud800isk", "x": "\x00"}))
    assert tags == {"team": "r?isk", "end_user": "ab"}
    import json
    assert "\\u0000" not in json.dumps(tags) and "\\ud800" not in json.dumps(tags)


# ─── tags on the spend row ───────────────────────────────────────────────────

def test_call_tags_merge_request_key_and_end_user():
    vk = {"id": 3, "metadata": {"team": "risk", "cost_center": "cc-9", "end_user": "key-default"}}
    tags = proxy_router._call_tags(vk, _body(user="emp-42", metadata={"project": "chatbot", "team": "growth"}))
    # The key's tags are the admin's word on whose spend it is: the app cannot
    # change them. The end user is the request's: only the app knows it.
    assert tags == {"project": "chatbot", "team": "risk", "cost_center": "cc-9", "end_user": "emp-42"}


def test_tags_cannot_use_the_gateway_s_own_names():
    # Else an app could make a paid call look like a cache hit, or name another key.
    forged = {name: "x" for name in proxy_router.GATEWAY_FIELDS}
    vk = {"id": 3, "metadata": {**forged, "team": "risk"}}
    tags = proxy_router._call_tags(vk, _body(user="emp-1", metadata={**forged, "project": "p"}))
    assert tags == {"project": "p", "team": "risk", "end_user": "emp-1"}
    assert proxy_router._spend_metadata({"id": 3, "call_tags": tags}) == {
        "project": "p", "team": "risk", "end_user": "emp-1", "virtual_key_id": "3",
    }


def test_call_tags_without_any():
    assert proxy_router._call_tags({"id": 3, "metadata": None}, _body()) == {}
    assert proxy_router._call_tags({"id": 3}, _body()) == {}


def test_gateway_fields_and_key_id_win_over_tags():
    vk = {"id": 3, "call_tags": {"virtual_key_id": "999", "cache_hit": "no", "team": "risk"}}
    assert proxy_router._spend_metadata(vk, {"cache_hit": True}) == {
        "team": "risk", "cache_hit": True, "virtual_key_id": "3",
    }
    assert proxy_router._spend_metadata({"id": 3}) == {"virtual_key_id": "3"}


@pytest.fixture
def spend(monkeypatch):
    rows, budget = [], []

    async def log_spend(**kwargs):
        rows.append(kwargs)

    async def reconcile_budget(*args):
        budget.append(args)

    monkeypatch.setattr(proxy_router, "log_spend", log_spend)
    monkeypatch.setattr(proxy_router, "reconcile_budget", reconcile_budget)
    return SimpleNamespace(rows=rows, budget=budget)


VK = {"id": 3, "organization_id": 1, "call_tags": {"team": "risk", "end_user": "emp-42"}}


async def test_a_completed_call_carries_the_tags(monkeypatch, spend):
    async def completion(**_kwargs):
        return {"response": {"choices": [{"message": {"content": "hi"}}]}, "usage": {}, "cost_usd": 0.01}

    monkeypatch.setattr(proxy_router, "chat_completion", completion)
    await proxy_router._handle_completion(
        org_id=1, vk=VK, endpoint=ENDPOINT, messages=[], kwargs={},
        estimated_cost=0.02, start_time=time.time(),
    )
    assert spend.rows[0]["metadata"] == {"team": "risk", "end_user": "emp-42", "virtual_key_id": "3"}


async def test_a_failed_call_carries_the_tags_and_the_key(monkeypatch, spend):
    async def completion(**_kwargs):
        raise RuntimeError("connection reset")

    monkeypatch.setattr(proxy_router, "chat_completion", completion)
    with pytest.raises(Exception):
        await proxy_router._handle_completion(
            org_id=1, vk=VK, endpoint=ENDPOINT, messages=[], kwargs={},
            estimated_cost=0.02, start_time=time.time(),
        )
    # Before, a failed call's row had no metadata at all, not even the key.
    assert spend.rows[0]["metadata"] == {"team": "risk", "end_user": "emp-42", "virtual_key_id": "3"}


async def test_an_embedding_carries_the_tags(monkeypatch, spend):
    async def fake_key(_request):
        return {"id": 3, "organization_id": 1, "metadata": {"team": "risk"}}

    async def endpoint_for_key(*_args):
        return ENDPOINT

    async def no_op(*_args, **_kwargs):
        return None

    async def scan(_org, messages, *_args, **_kwargs):
        return messages

    async def budget_ok(*_args):
        return True

    async def embed(**_kwargs):
        return {"response": {"data": [], "usage": {"prompt_tokens": 2, "total_tokens": 2}}, "cost_usd": 0.001}

    monkeypatch.setattr(proxy_router, "_extract_virtual_key", fake_key)
    monkeypatch.setattr(proxy_router, "resolve_endpoint_for_key", endpoint_for_key)
    monkeypatch.setattr(proxy_router, "enforce_model_provider_acls", lambda *_a: None)
    monkeypatch.setattr(proxy_router, "enforce_rate_limits", no_op)
    monkeypatch.setattr(proxy_router, "run_guardrails", scan)
    monkeypatch.setattr(proxy_router, "check_org_budget", budget_ok)
    monkeypatch.setattr(proxy_router, "embedding", embed)
    request = SimpleNamespace(headers={})

    body = proxy_router.ProxyEmbeddingRequest(model="e", input="x", user="emp-1", metadata={"project": "p"})
    await proxy_router.proxy_embeddings(request, body)

    assert spend.rows[0]["metadata"] == {
        "project": "p", "team": "risk", "end_user": "emp-1", "virtual_key_id": "3",
    }


# ─── alerts are checked once the spend is stored ─────────────────────────────

@pytest.fixture
def alerts(monkeypatch):
    seen = []
    monkeypatch.setattr(budget_alerts, "after_spend", lambda org, vk=None: seen.append((org, vk)))
    return seen


async def test_an_inline_settle_checks_the_alerts(spend, alerts):
    proxy_router._settle_before_response.set(True)
    try:
        await proxy_router._settle(0.02, organization_id=1, virtual_key_id=3, cost_usd=0.01)
    finally:
        proxy_router._settle_before_response.set(False)
    assert alerts == [(1, 3)]


async def test_a_queued_batch_checks_each_org_and_key_once(alerts):
    def settlement(org, key):
        return Settlement({"organization_id": org, "virtual_key_id": key}, 0.0)

    spend_writer._check_alerts([settlement(1, 3), settlement(1, 3), settlement(1, 4), settlement(2, 5)])
    assert sorted(alerts) == [(1, 3), (1, 4), (2, 5)]


# ─── the alerts themselves ───────────────────────────────────────────────────

class FakeRedis:
    def __init__(self):
        self.keys = {}

    async def set(self, key, value, ex=None, nx=False):
        if nx and key in self.keys:
            return None
        self.keys[key] = (value, ex)
        return True

    async def delete(self, key):
        self.keys.pop(key, None)


@pytest.fixture
def notified(monkeypatch):
    sent = []
    redis = FakeRedis()
    delivered = [True]

    async def get_redis():
        return redis

    async def warning(org, budget):
        sent.append(("warning", org, budget))
        return delivered[0]

    async def exhausted(org, budget):
        sent.append(("exhausted", org, budget))
        return delivered[0]

    async def key_exhausted(org, name, spend_usd, limit):
        sent.append(("key_exhausted", org, name, spend_usd, limit))
        return delivered[0]

    monkeypatch.setattr(budget_alerts, "get_redis", get_redis)
    monkeypatch.setattr(budget_alerts, "notify_budget_warning", warning)
    monkeypatch.setattr(budget_alerts, "notify_budget_exhausted", exhausted)
    monkeypatch.setattr(budget_alerts, "notify_virtual_key_budget_exhausted", key_exhausted)
    return SimpleNamespace(sent=sent, redis=redis, delivered=delivered)


async def test_a_check_says_whether_it_must_run_again(monkeypatch, notified):
    _db(monkeypatch, _key_row("11"), _key_row("11"), _key_row("1"))
    notified.delivered[0] = False
    assert await budget_alerts.check_virtual_key_budget_alert(3) is True
    notified.delivered[0] = True
    assert await budget_alerts.check_virtual_key_budget_alert(3) is False
    assert await budget_alerts.check_virtual_key_budget_alert(3) is False  # within budget


async def test_a_check_that_fails_must_run_again(monkeypatch, notified):
    async def broken():
        raise RuntimeError("redis down")

    monkeypatch.setattr(budget_alerts, "get_redis", broken)
    _db(monkeypatch, _budget_row("90"))
    assert await budget_alerts.check_budget_alert(1) is True


async def test_a_failed_send_is_tried_again_at_the_next_check(monkeypatch, notified):
    # The month is claimed before sending; a send the backend did not take
    # must not use it up, or admins hear nothing until next month.
    _db(monkeypatch, _key_row("11"), _key_row("11"), _key_row("11"))
    notified.delivered[0] = False
    await budget_alerts.check_virtual_key_budget_alert(3)
    assert notified.redis.keys == {}
    notified.delivered[0] = True
    await budget_alerts.check_virtual_key_budget_alert(3)
    await budget_alerts.check_virtual_key_budget_alert(3)
    assert len(notified.sent) == 2
    assert len(notified.redis.keys) == 1


def _check_columns(awaiting_reset=False):
    # The database's month and the seconds left in it.
    return {"awaiting_reset": awaiting_reset, "alert_month": "2026-12", "ttl": Decimal("1382400")}


def _budget_row(spend, limit="100.00", threshold=80, hard=False, awaiting_reset=False):
    return FakeResult(row={
        "monthly_limit_usd": Decimal(limit), "current_spend_usd": Decimal(spend),
        "alert_threshold_pct": threshold, "is_hard_limit": hard, **_check_columns(awaiting_reset),
    })


def _db(monkeypatch, *results):
    session = FakeSession(list(results))
    monkeypatch.setattr(budget_alerts, "get_db", make_get_db(session))
    return session


async def test_an_unknown_outcome_keeps_the_claim(monkeypatch, notified):
    # No answer in time: the backend may still deliver it, so trying again
    # would repeat the alert every check while it stays slow.
    _db(monkeypatch, _key_row("11"), _key_row("11"))
    notified.delivered[0] = None
    await budget_alerts.check_virtual_key_budget_alert(3)
    await budget_alerts.check_virtual_key_budget_alert(3)
    assert len(notified.sent) == 1
    assert len(notified.redis.keys) == 1


async def test_a_send_cut_off_releases_the_claim(monkeypatch, notified):
    import asyncio

    started = asyncio.Event()

    async def hanging(*_args):
        started.set()
        await asyncio.Event().wait()

    monkeypatch.setattr(budget_alerts, "notify_virtual_key_budget_exhausted", hanging)
    _db(monkeypatch, _key_row("11"))
    task = asyncio.create_task(budget_alerts.check_virtual_key_budget_alert(3))
    await started.wait()
    assert len(notified.redis.keys) == 1
    task.cancel()
    with pytest.raises(asyncio.CancelledError):
        await task
    assert notified.redis.keys == {}


@pytest.mark.parametrize("outcome, expected", [
    ("ok", True),
    ("http_401", False),
    ("http_400", False),
    # A 5xx may come from a proxy after the backend sent it.
    ("http_500", None),
    ("http_502", None),
    # Failed before the backend had the request: try again at the next check.
    ("connect_error", False),
    ("connect_timeout", False),
    ("pool_timeout", False),
    ("unsupported_protocol", False),
    ("proxy_error", False),
    # Cut off while writing: the backend never had the whole request.
    ("write_timeout", False),
    ("write_error", False),
    # Sent, no answer: the backend may still deliver it.
    ("read_timeout", None),
    ("read_error", None),
    ("remote_protocol_error", None),
])
async def test_the_notification_reports_what_is_known(monkeypatch, outcome, expected):
    import httpx
    from utils import notifications

    def handler(request):
        if outcome == "ok":
            return httpx.Response(200, json={"ok": True})
        if outcome.startswith("http_"):
            return httpx.Response(int(outcome[5:]), text="no")
        error = {
            "connect_error": httpx.ConnectError,
            "connect_timeout": httpx.ConnectTimeout,
            "pool_timeout": httpx.PoolTimeout,
            "unsupported_protocol": httpx.UnsupportedProtocol,
            "proxy_error": httpx.ProxyError,
            "read_timeout": httpx.ReadTimeout,
            "read_error": httpx.ReadError,
            "write_timeout": httpx.WriteTimeout,
            "write_error": httpx.WriteError,
            "remote_protocol_error": httpx.RemoteProtocolError,
        }[outcome]
        raise error("boom", request=request)

    real_client = httpx.AsyncClient
    monkeypatch.setattr(
        notifications.httpx, "AsyncClient",
        lambda **kwargs: real_client(transport=httpx.MockTransport(handler), **kwargs),
    )
    assert await notifications._send_notification({"type": "budget_warning"}) is expected


async def test_a_payload_json_cannot_encode_is_not_delivered():
    from utils import notifications

    assert await notifications._send_notification({"budget": Decimal("1")}) is False


async def test_before_the_monthly_reset_nothing_is_sent(monkeypatch, notified):
    # On the 1st, until the reset job ran, the spend is last month's: a
    # warning from it would be stale and use up the new month's alert.
    _db(monkeypatch, _budget_row("95", awaiting_reset=True), _key_row("11", awaiting_reset=True))
    await budget_alerts.check_budget_alert(1)
    await budget_alerts.check_virtual_key_budget_alert(3)
    assert notified.sent == [] and notified.redis.keys == {}


async def test_the_checks_ask_whether_the_reset_has_run(monkeypatch, notified):
    session = _db(monkeypatch, _budget_row("10"), _key_row("1"))
    await budget_alerts.check_budget_alert(1)
    await budget_alerts.check_virtual_key_budget_alert(3)
    org_sql, key_sql = (" ".join(sql.split()) for sql, _ in session.queries)
    # A reset up to a day before the month counts: Node and database clocks may differ.
    assert "AND NOT COALESCE(period_start >= DATE_TRUNC('month', NOW()) - INTERVAL '1 day', false)" in org_sql
    assert "budget_reset_at >= DATE_TRUNC('month', NOW()) - INTERVAL '1 day'" in key_sql
    # The column's default (next month's start) is not a reset.
    assert "budget_reset_at <> DATE_TRUNC('month', budget_reset_at)" in key_sql
    assert "NOW() < DATE_TRUNC('month', NOW()) + INTERVAL '1 day'" in org_sql
    # A row created this month has nothing from last month to wait for.
    for sql in (org_sql, key_sql):
        assert "AND NOT COALESCE(created_at >= DATE_TRUNC('month', NOW()), false)) AS awaiting_reset" in sql
        assert "TO_CHAR(DATE_TRUNC('month', NOW()), 'YYYY-MM') AS alert_month" in sql


async def test_the_reset_jobs_record_that_they_ran(monkeypatch):
    import routers.budget as budget_router
    import database.db as db_module
    import routers.virtual_keys as vk_router

    session = FakeSession()
    monkeypatch.setattr(budget_router, "get_db", make_get_db(session))
    monkeypatch.setattr(db_module, "get_db", make_get_db(session))
    # Scheduled-job calls: no proxy marker header.
    job = SimpleNamespace(headers={})
    await budget_router.reset_all_budgets(job)
    await vk_router.reset_all_virtual_key_budgets(job)
    updates = [" ".join(sql.split()) for sql, _ in session.queries if sql.strip().startswith("UPDATE")]
    # The time, not the month: the job runs on the Node clock.
    assert "SET current_spend_usd = 0, period_start = NOW()" in updates[0]
    assert "SET current_spend_usd = 0, budget_reset_at = NOW()" in updates[1]


async def test_crossing_the_threshold_warns_once_a_month(monkeypatch, notified):
    _db(monkeypatch, _budget_row("85.5"), _budget_row("90"))
    await budget_alerts.check_budget_alert(1)
    await budget_alerts.check_budget_alert(1)

    assert len(notified.sent) == 1
    kind, org, budget = notified.sent[0]
    assert (kind, org) == ("warning", 1)
    # DECIMAL columns are sent as numbers: a Decimal cannot be encoded as JSON,
    # and the notification used to fail on it without a word.
    assert budget == {
        "monthly_limit_usd": 100.0, "current_spend_usd": 85.5,
        "alert_threshold_pct": 80, "is_hard_limit": False,
    }
    # Claimed for the database's month, until its end.
    assert notified.redis.keys == {"gw:alert:warning:1:2026-12": ("1", 1382400)}


async def test_below_the_threshold_nothing_is_sent(monkeypatch, notified):
    _db(monkeypatch, _budget_row("79.99"))
    await budget_alerts.check_budget_alert(1)
    assert notified.sent == [] and notified.redis.keys == {}


@pytest.mark.parametrize("row", [None, {"monthly_limit_usd": Decimal("0"), "current_spend_usd": Decimal("5"),
                                        "alert_threshold_pct": 80, "is_hard_limit": False,
                                        **_check_columns()}])
async def test_no_budget_sends_nothing(monkeypatch, notified, row):
    _db(monkeypatch, FakeResult(row=row))
    await budget_alerts.check_budget_alert(1)
    assert notified.sent == []


async def test_a_hard_limit_reached_sends_the_exhausted_alert(monkeypatch, notified):
    _db(monkeypatch, _budget_row("100", hard=True))
    await budget_alerts.check_budget_alert(1)
    assert [s[0] for s in notified.sent] == ["exhausted"]


async def test_a_soft_limit_passed_still_only_warns(monkeypatch, notified):
    _db(monkeypatch, _budget_row("150", hard=False))
    await budget_alerts.check_budget_alert(1)
    assert [s[0] for s in notified.sent] == ["warning"]


async def test_alert_failures_are_not_raised(monkeypatch, notified):
    async def broken():
        raise RuntimeError("redis down")

    monkeypatch.setattr(budget_alerts, "get_redis", broken)
    _db(monkeypatch, _budget_row("90"), _key_row("2", limit="1"))
    await budget_alerts.check_budget_alert(1)
    await budget_alerts.check_virtual_key_budget_alert(3)
    assert notified.sent == []


def _key_row(spend, limit="10.0000", awaiting_reset=False):
    return FakeResult(row={
        "organization_id": 1, "name": "Analytics app",
        "max_budget_usd": None if limit is None else Decimal(limit), "current_spend_usd": Decimal(spend),
        **_check_columns(awaiting_reset),
    })


async def test_a_key_out_of_budget_alerts_once_a_month(monkeypatch, notified):
    _db(monkeypatch, _key_row("10.00000001"), _key_row("11"))
    await budget_alerts.check_virtual_key_budget_alert(3)
    await budget_alerts.check_virtual_key_budget_alert(3)
    assert notified.sent == [("key_exhausted", 1, "Analytics app", 10.00000001, 10.0)]
    assert [k.startswith("gw:alert:vk_exhausted:3:") for k in notified.redis.keys] == [True]


@pytest.mark.parametrize("row", [_key_row("9.99"), _key_row("50", limit=None), FakeResult(row=None)])
async def test_a_key_within_or_without_a_budget_sends_nothing(monkeypatch, notified, row):
    _db(monkeypatch, row)
    await budget_alerts.check_virtual_key_budget_alert(3)
    assert notified.sent == []


@pytest.fixture
def checks(monkeypatch):
    checked = []

    async def org_check(org):
        checked.append(("org", org))

    async def key_check(vk):
        checked.append(("vk", vk))

    monkeypatch.setattr(budget_alerts, "check_budget_alert", org_check)
    monkeypatch.setattr(budget_alerts, "check_virtual_key_budget_alert", key_check)
    monkeypatch.setattr(budget_alerts, "_last_checked", {})
    monkeypatch.setattr(budget_alerts, "_pending", {})
    monkeypatch.setattr(budget_alerts, "ALERT_CHECK_INTERVAL", 0.2)
    return checked


async def test_after_spend_checks_each_org_and_key_now_the_first_time(checks):
    real_after_spend(1, 3)
    real_after_spend(2, None)
    await budget_alerts.wait_for_alerts()
    assert sorted(checks) == [("org", 1), ("org", 2), ("vk", 3)]


async def test_spend_inside_the_interval_is_checked_once_it_ends(checks):
    real_after_spend(1, 3)
    await budget_alerts.wait_for_alerts()
    started = time.monotonic()
    # The call that crosses the limit may be the key's last: the next one is
    # refused before it spends. Its check must still run.
    real_after_spend(1, 3)
    real_after_spend(1, 3)
    real_after_spend(1, 3)
    await budget_alerts.wait_for_alerts()
    assert time.monotonic() - started >= 0.15
    assert sorted(checks) == [("org", 1), ("org", 1), ("vk", 3), ("vk", 3)]


async def test_spend_during_a_waiting_check_needs_no_second_one(checks):
    real_after_spend(1, None)
    await budget_alerts.wait_for_alerts()
    real_after_spend(1, None)
    assert ("org", 1) in budget_alerts._pending
    real_after_spend(1, None)
    await budget_alerts.wait_for_alerts()
    assert checks == [("org", 1), ("org", 1)]
    assert budget_alerts._pending == {}


async def test_flush_runs_waiting_checks_at_once(checks, monkeypatch):
    monkeypatch.setattr(budget_alerts, "ALERT_CHECK_INTERVAL", 60.0)
    real_after_spend(1, None)
    await budget_alerts.wait_for_alerts()
    real_after_spend(1, None)  # waits up to 60 s
    started = time.monotonic()
    assert await budget_alerts.flush(timeout=5) is True
    assert time.monotonic() - started < 1
    assert checks == [("org", 1), ("org", 1)]
    # Flushing is over: a later check waits for its interval again.
    assert not budget_alerts._run_now_event().is_set()


async def test_a_cancelled_waiting_check_frees_its_place(checks, monkeypatch):
    monkeypatch.setattr(budget_alerts, "ALERT_CHECK_INTERVAL", 60.0)
    real_after_spend(1, None)
    await budget_alerts.wait_for_alerts()
    real_after_spend(1, None)
    [task] = list(budget_alerts._background)
    task.cancel()
    await budget_alerts.wait_for_alerts()
    assert budget_alerts._pending == {}


async def test_a_check_ending_leaves_the_next_waiting_one_in_place(checks, monkeypatch):
    import asyncio
    release = asyncio.Event()

    async def slow_check(org):
        checks.append(("org", org))
        await release.wait()

    monkeypatch.setattr(budget_alerts, "check_budget_alert", slow_check)
    monkeypatch.setattr(budget_alerts, "ALERT_CHECK_INTERVAL", 60.0)
    real_after_spend(1, None)
    await asyncio.sleep(0)  # the first check is running
    real_after_spend(1, None)  # spend during it: a second check waits
    waiting = budget_alerts._pending[("org", 1)]
    release.set()
    await asyncio.sleep(0.01)  # the first check ends
    assert budget_alerts._pending.get(("org", 1)) is waiting
    real_after_spend(1, None)  # still one waiting check, not two
    assert len(budget_alerts._background) == 1
    waiting.cancel()
    await budget_alerts.wait_for_alerts()


async def test_a_check_that_could_not_send_runs_again_without_new_spend(checks, monkeypatch):
    # The call that took a key past its budget is often its last: the next
    # is refused before it spends, so no spend would bring another check.
    outcomes = [True, True, False]
    waits = []

    async def failing_check(vk):
        checks.append(("vk", vk))
        return outcomes.pop(0)

    real_schedule = budget_alerts._schedule

    def recording_schedule(kind, entity_id, check, wait=None):
        waits.append(wait)
        real_schedule(kind, entity_id, check, wait=None if wait is None else wait / 1000)

    monkeypatch.setattr(budget_alerts, "_schedule", recording_schedule)
    monkeypatch.setattr(budget_alerts, "_retries", {})
    monkeypatch.setattr(budget_alerts, "ALERT_CHECK_INTERVAL", 30.0)
    budget_alerts._schedule("vk", 3, failing_check)
    await budget_alerts.wait_for_alerts()
    assert checks == [("vk", 3)] * 3
    # Twice as long each time.
    assert waits == [None, 30.0, 60.0]
    assert budget_alerts._pending == {} and budget_alerts._retries == {}


async def test_retries_stop_after_the_last_one(checks, monkeypatch):
    # A backend that keeps refusing (a wrong internal key) is not asked all month.
    async def failing_check(org):
        checks.append(("org", org))
        return True

    real_schedule = budget_alerts._schedule
    monkeypatch.setattr(
        budget_alerts, "_schedule",
        lambda kind, entity_id, check, wait=None: real_schedule(kind, entity_id, check, wait=0.0),
    )
    monkeypatch.setattr(budget_alerts, "_retries", {})
    budget_alerts._schedule("org", 1, failing_check)
    await budget_alerts.wait_for_alerts()
    assert len(checks) == 1 + budget_alerts.MAX_RETRIES
    assert budget_alerts._retries == {}


async def test_no_retry_at_shutdown(checks, monkeypatch):
    async def failing_check(org):
        checks.append(("org", org))
        return True

    monkeypatch.setattr(budget_alerts, "ALERT_CHECK_INTERVAL", 60.0)
    budget_alerts._schedule("org", 1, failing_check)
    assert await budget_alerts.flush(timeout=5) is True
    assert checks == [("org", 1)]
    assert budget_alerts._pending == {}


def test_the_throttle_forgets_the_oldest_when_full(monkeypatch):
    monkeypatch.setattr(budget_alerts, "MAX_TRACKED", 10)
    monkeypatch.setattr(budget_alerts, "_last_checked", {("org", i): float(i) for i in range(10)})
    budget_alerts._remember(("org", 99), 100.0)
    assert len(budget_alerts._last_checked) == 10
    assert ("org", 0) not in budget_alerts._last_checked
    assert ("org", 99) in budget_alerts._last_checked


# ─── spend by user ───────────────────────────────────────────────────────────

async def test_spend_by_user_names_the_key_of_keyed_calls():
    session = FakeSession([FakeResult(rows=[])])
    await get_spend_by_user(session, 1, "2026-12-01", "2026-12-15")
    sql, params = session.queries[0]
    compact = " ".join(sql.split())
    assert "LEFT JOIN ai_gateway_virtual_keys vk ON sl.user_id IS NULL" in compact
    # A key of another organization is never named, whatever the row says.
    assert "vk.organization_id = sl.organization_id" in compact
    assert "vk.name AS virtual_key_name" in compact
    assert "GROUP BY sl.user_id, u.name, u.email, vk.id, vk.name" in compact
    assert params == {"org_id": 1, "start_date": "2026-12-01", "end_date": "2026-12-15"}
