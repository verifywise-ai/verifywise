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
from pydantic import ValidationError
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


def test_embeddings_take_the_same_fields():
    body = proxy_router.ProxyEmbeddingRequest(model="e", input="x", user="u-1", metadata={"team": "risk"})
    assert (body.user, body.metadata) == ("u-1", {"team": "risk"})


@pytest.mark.parametrize("fields", [
    {"metadata": {f"k{i}": "v" for i in range(17)}},
    {"metadata": {"has space": "v"}},
    {"metadata": {"": "v"}},
    {"metadata": {"k" * 65: "v"}},
    {"metadata": {"team": "v" * 513}},
    {"metadata": {"team": 5}},
    {"metadata": {"team": {"nested": "x"}}},
    {"metadata": ["team"]},
    {"user": ""},
    {"user": "u" * 257},
])
def test_invalid_attribution_is_refused(fields):
    with pytest.raises(ValidationError):
        _body(**fields)


def test_limits_are_inclusive():
    body = _body(user="u" * 256, metadata={**{f"k{i}": "v" for i in range(15)}, "k" * 64: "v" * 512})
    assert len(body.metadata) == 16


# ─── tags on the spend row ───────────────────────────────────────────────────

def test_call_tags_merge_request_key_and_end_user():
    vk = {"id": 3, "metadata": {"team": "risk", "cost_center": "cc-9"}}
    tags = proxy_router._call_tags(vk, _body(user="emp-42", metadata={"project": "chatbot", "team": "growth"}))
    # The key's tags are the admin's word on whose spend it is: the app cannot change them.
    assert tags == {"project": "chatbot", "team": "risk", "cost_center": "cc-9", "end_user": "emp-42"}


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


@pytest.fixture
def notified(monkeypatch):
    sent = []
    redis = FakeRedis()

    async def get_redis():
        return redis

    async def warning(org, budget):
        sent.append(("warning", org, budget))

    async def exhausted(org, budget):
        sent.append(("exhausted", org, budget))

    async def key_exhausted(org, name, spend_usd, limit):
        sent.append(("key_exhausted", org, name, spend_usd, limit))

    monkeypatch.setattr(budget_alerts, "get_redis", get_redis)
    monkeypatch.setattr(budget_alerts, "notify_budget_warning", warning)
    monkeypatch.setattr(budget_alerts, "notify_budget_exhausted", exhausted)
    monkeypatch.setattr(budget_alerts, "notify_virtual_key_budget_exhausted", key_exhausted)
    return SimpleNamespace(sent=sent, redis=redis)


def _budget_row(spend, limit="100.00", threshold=80, hard=False):
    return FakeResult(row={
        "monthly_limit_usd": Decimal(limit), "current_spend_usd": Decimal(spend),
        "alert_threshold_pct": threshold, "is_hard_limit": hard,
    })


def _db(monkeypatch, *results):
    session = FakeSession(list(results))
    monkeypatch.setattr(budget_alerts, "get_db", make_get_db(session))
    return session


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
    [(key, (_value, ttl))] = notified.redis.keys.items()
    assert key.startswith("gw:alert:warning:1:") and 0 < ttl <= 31 * 86400


async def test_below_the_threshold_nothing_is_sent(monkeypatch, notified):
    _db(monkeypatch, _budget_row("79.99"))
    await budget_alerts.check_budget_alert(1)
    assert notified.sent == [] and notified.redis.keys == {}


@pytest.mark.parametrize("row", [None, {"monthly_limit_usd": Decimal("0"), "current_spend_usd": Decimal("5"),
                                        "alert_threshold_pct": 80, "is_hard_limit": False}])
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
    _db(monkeypatch, _budget_row("90"), FakeResult(row={
        "organization_id": 1, "name": "k", "max_budget_usd": Decimal("1"), "current_spend_usd": Decimal("2"),
    }))
    await budget_alerts.check_budget_alert(1)
    await budget_alerts.check_virtual_key_budget_alert(3)
    assert notified.sent == []


def _key_row(spend, limit="10.0000"):
    return FakeResult(row={
        "organization_id": 1, "name": "Analytics app",
        "max_budget_usd": None if limit is None else Decimal(limit), "current_spend_usd": Decimal(spend),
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


async def test_after_spend_checks_each_org_and_key_at_most_every_interval(monkeypatch):
    checked = []

    async def org_check(org):
        checked.append(("org", org))

    async def key_check(vk):
        checked.append(("vk", vk))

    clock = [1000.0]
    monkeypatch.setattr(budget_alerts, "check_budget_alert", org_check)
    monkeypatch.setattr(budget_alerts, "check_virtual_key_budget_alert", key_check)
    monkeypatch.setattr(budget_alerts.time, "monotonic", lambda: clock[0])
    monkeypatch.setattr(budget_alerts, "_last_checked", {})

    real_after_spend(1, 3)
    real_after_spend(1, 3)
    real_after_spend(1, 4)
    clock[0] += budget_alerts.ALERT_CHECK_INTERVAL
    real_after_spend(1, None)
    await budget_alerts.wait_for_alerts()

    assert sorted(checked) == [("org", 1), ("org", 1), ("vk", 3), ("vk", 4)]


def test_the_throttle_forgets_the_oldest_when_full(monkeypatch):
    monkeypatch.setattr(budget_alerts, "MAX_TRACKED", 10)
    monkeypatch.setattr(budget_alerts, "_last_checked", {("org", i): float(i) for i in range(10)})
    assert budget_alerts._due("org", 99, 100.0)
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
