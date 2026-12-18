"""
Spend limits on /v1 calls (services/spend_limits.py, routers/spend_limits.py)
and their wiring in routers/proxy.py. No database or Redis: FakeSession and
in-memory Redis fakes stand in.
"""

import os
import sys
import time
from datetime import datetime, timezone
from types import SimpleNamespace
from unittest.mock import AsyncMock

import pytest
from fastapi import HTTPException
from pydantic import ValidationError

sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "..", "src"))

from config import settings  # noqa: E402
import routers.proxy as proxy  # noqa: E402
import routers.spend_limits as limits_router  # noqa: E402
from services import spend_limits  # noqa: E402
from services.spend_limits import AppliedLimit, Reservation  # noqa: E402
from utils.rate_limit import RateLimiterUnavailable  # noqa: E402
from conftest import FakeResult, FakeSession, make_get_db  # noqa: E402

PERIOD = datetime(2026, 12, 1, tzinfo=timezone.utc)


def limit(id=1, scope="key", **fields):
    row = {
        "id": id, "name": f"limit {id}", "scope": scope, "virtual_key_id": None,
        "tag_name": None, "tag_value": None, "end_user": None, "period": "month",
        "max_budget_usd": None, "max_tokens": None, "tpm_limit": None, "rpm_limit": None,
    }
    row.update(fields)
    return row


def key(id=7, metadata=None, end_user=None, **call_tags):
    tags = dict(call_tags)
    if end_user is not None:
        tags["end_user"] = end_user
    return {"id": id, "organization_id": 1, "metadata": metadata or {}, "call_tags": tags}


@pytest.fixture(autouse=True)
def _fresh_call():
    spend_limits._call_limits.set(None)
    yield
    spend_limits._call_limits.set(None)


# ─── Which limits apply ──────────────────────────────────────────────────────

def test_a_key_limit_applies_to_its_own_key_only():
    limits = [limit(1, virtual_key_id=7), limit(2, virtual_key_id=8)]
    applied = spend_limits.applicable_limits(limits, key(7))
    assert [a.limit["id"] for a in applied] == [1]
    assert applied[0].subject == ""


def test_a_tag_limit_matches_the_tags_an_admin_set_on_the_key():
    limits = [limit(1, "tag", tag_name="team", tag_value="search")]
    assert spend_limits.applicable_limits(limits, key(metadata={"team": "search"}))
    assert not spend_limits.applicable_limits(limits, key(metadata={"team": "ads"}))


def test_a_tag_the_request_sends_never_counts():
    limits = [limit(1, "tag", tag_name="team", tag_value="search")]
    assert not spend_limits.applicable_limits(limits, key(metadata={}, team="search"))


def test_a_text_key_tag_matches_trimmed():
    limits = [limit(1, "tag", tag_name="t", tag_value="search")]
    assert spend_limits.applicable_limits(limits, key(metadata={"t": "  search "}))


@pytest.mark.parametrize("value", [42, 1.5, True, None, {"a": 1}])
def test_a_key_tag_that_is_not_text_never_matches(value):
    """The form offers text values only; Postgres and Python write numbers
    differently (1.50 vs 1.5), so they are not matched at all."""
    limits = [limit(1, "tag", tag_name="t", tag_value=str(value))]
    assert not spend_limits.applicable_limits(limits, key(metadata={"t": value}))


def test_an_end_user_limit_needs_a_user_on_the_call():
    limits = [limit(1, "end_user")]
    assert not spend_limits.applicable_limits(limits, key())
    assert not spend_limits.applicable_limits(limits, key(end_user="   "))


def test_a_named_end_user_limit_applies_to_that_user_trimmed():
    limits = [limit(1, "end_user", end_user="alice")]
    assert spend_limits.applicable_limits(limits, key(end_user=" alice "))
    assert not spend_limits.applicable_limits(limits, key(end_user="bob"))


def test_end_user_usage_counts_per_key_and_user():
    """An app cannot use up a user's allowance in another app."""
    limits = [limit(1, "end_user")]
    alice_app_a = spend_limits.applicable_limits(limits, key(7, end_user="alice"))[0]
    alice_app_b = spend_limits.applicable_limits(limits, key(8, end_user="alice"))[0]
    bob_app_a = spend_limits.applicable_limits(limits, key(7, end_user="bob"))[0]
    assert len({alice_app_a.subject, alice_app_b.subject, bob_app_a.subject}) == 3
    assert alice_app_a.subject.startswith("7:")
    assert "alice" not in alice_app_a.subject       # the raw user is not stored
    assert len(spend_limits.end_user_subject(7, "x" * 256)) <= 256


# ─── Reserving on USD and token caps ─────────────────────────────────────────

async def test_a_reservation_is_all_or_nothing(monkeypatch):
    session = FakeSession([
        FakeResult(row={"period_start": PERIOD}),
        FakeResult(row=None),                      # the second cap has no room
    ])
    monkeypatch.setattr(spend_limits, "get_db", make_get_db(session))
    applied = [
        AppliedLimit(limit(2, max_tokens=100), ""),
        AppliedLimit(limit(1, max_budget_usd=5.0), ""),
    ]
    with pytest.raises(HTTPException) as refused:
        await spend_limits.reserve_limits(applied, 0.5, 300)
    assert refused.value.status_code == 402
    assert "limit 2" in refused.value.detail
    assert session.rollbacks == 1 and session.commits == 0
    # Taken in limit id order, the order every call locks them in.
    assert [params["limit_id"] for _sql, params in session.queries] == [1, 2]


async def test_a_reservation_adds_the_estimate_to_each_cap(monkeypatch):
    session = FakeSession([FakeResult(row={"period_start": PERIOD})])
    monkeypatch.setattr(spend_limits, "get_db", make_get_db(session))
    applied = [
        AppliedLimit(limit(1, max_budget_usd=5.0, period="week"), ""),
        AppliedLimit(limit(2, rpm_limit=10), ""),   # no period cap: nothing to reserve
    ]
    reservations = await spend_limits.reserve_limits(applied, 0.25, 120)
    assert reservations == [Reservation(1, "", PERIOD, 0.25, 120)]
    params = session.queries[0][1]
    assert params["period"] == "week" and params["max_usd"] == 5.0 and params["max_tokens"] is None
    assert session.commits == 1


async def test_no_period_cap_means_no_database_call(monkeypatch):
    def no_db():
        raise AssertionError("no database call expected")

    monkeypatch.setattr(spend_limits, "get_db", no_db)
    assert await spend_limits.reserve_limits([AppliedLimit(limit(1, rpm_limit=5), "")], 1.0, 10) == []


# ─── Settling the call ───────────────────────────────────────────────────────

async def _checked_call(monkeypatch, session, limits, vk=None, cost=0.5, tokens=1000):
    async def active(organization_id):
        return tuple(limits)

    monkeypatch.setattr(spend_limits, "active_limits", active)
    monkeypatch.setattr(spend_limits, "get_db", make_get_db(session))
    return await spend_limits.check_call(vk or key(), cost, tokens)


def _adjustments(session):
    return [
        (round(params["cost"], 6), params["tokens"])
        for sql, params in session.queries if "UPDATE ai_gateway_spend_limit_usage" in sql
    ]


async def test_no_limit_means_the_call_holds_nothing(monkeypatch):
    session = FakeSession()
    assert await _checked_call(monkeypatch, session, []) is False
    await spend_limits.settle_call(1.0, 100)
    assert session.queries == []


async def test_settling_swaps_the_estimate_for_what_the_call_used(monkeypatch):
    session = FakeSession([FakeResult(row={"period_start": PERIOD})])
    assert await _checked_call(monkeypatch, session, [limit(1, virtual_key_id=7, max_tokens=10_000)])
    await spend_limits.settle_call(0.2, 300)
    assert _adjustments(session) == [(-0.3, -700)]


async def test_a_second_settlement_adds_what_the_fallback_used(monkeypatch):
    session = FakeSession([FakeResult(row={"period_start": PERIOD})])
    await _checked_call(monkeypatch, session, [limit(1, virtual_key_id=7, max_tokens=10_000)])
    await spend_limits.settle_call(0.0, 0)          # the failed attempt
    await spend_limits.settle_call(0.1, 250)        # its fallback
    assert _adjustments(session) == [(-0.5, -1000), (0.1, 250)]


async def test_a_timed_out_call_keeps_its_estimate(monkeypatch):
    session = FakeSession([FakeResult(row={"period_start": PERIOD})])
    await _checked_call(monkeypatch, session, [limit(1, virtual_key_id=7, max_tokens=10_000)])
    await spend_limits.settle_call(0.0, 0, keep_estimate=True)
    assert _adjustments(session) == []


async def test_a_timed_out_call_counts_its_tokens_on_a_tpm_only_limit(monkeypatch, redis):
    """A TPM cap alone reserves nothing in the database; the timed-out call
    still counts its estimated tokens for the minute."""
    session = FakeSession()
    assert await _checked_call(monkeypatch, session, [limit(1, virtual_key_id=7, tpm_limit=50_000)], tokens=40_000)
    await spend_limits.settle_call(0.0, 0, keep_estimate=True)
    assert sum(v for k, v in redis.counters.items() if ":tpm:" in k) == 40_000
    assert session.queries == []


async def test_release_gives_back_the_whole_estimate(monkeypatch):
    session = FakeSession([FakeResult(row={"period_start": PERIOD})])
    await _checked_call(monkeypatch, session, [limit(1, virtual_key_id=7, max_budget_usd=5.0)])
    await spend_limits.release_call()
    await spend_limits.settle_call(1.0, 100)        # nothing held any more
    assert _adjustments(session) == [(-0.5, -1000)]


async def test_settling_never_raises(monkeypatch):
    session = FakeSession([FakeResult(row={"period_start": PERIOD})])
    await _checked_call(monkeypatch, session, [limit(1, virtual_key_id=7, max_tokens=10_000)])

    def broken_db():
        raise RuntimeError("database down")

    monkeypatch.setattr(spend_limits, "get_db", broken_db)
    await spend_limits.settle_call(0.1, 10)


# ─── Per-minute caps (Redis) ─────────────────────────────────────────────────

class FakeCounterRedis:
    """The plain per-minute counters the spend limit rate caps use."""

    def __init__(self):
        self.counters = {}

    async def mget(self, keys):
        return [self.counters.get(k) for k in keys]

    def pipeline(self):
        counters = self.counters
        ops = []

        class Pipe:
            def incrby(self, k, n):
                ops.append((k, n))

            def incr(self, k):
                ops.append((k, 1))

            def decr(self, k):
                ops.append((k, -1))

            def expire(self, k, seconds):
                ops.append((None, 0))

            async def execute(self):
                results = []
                for k, n in ops:
                    if k is None:
                        results.append(True)
                        continue
                    counters[k] = counters.get(k, 0) + n
                    results.append(counters[k])
                return results

        return Pipe()


@pytest.fixture
def redis(monkeypatch):
    fake = FakeCounterRedis()

    async def get():
        return fake

    monkeypatch.setattr(spend_limits, "get_redis", get)
    return fake


def _requests(redis):
    return sum(v for k, v in redis.counters.items() if ":lrpm:" in k)


async def test_rpm_counts_and_refuses_with_429_over_the_cap(redis):
    applied = [AppliedLimit(limit(1, rpm_limit=2), "")]
    await spend_limits.enforce_rate_caps(applied)
    await spend_limits.enforce_rate_caps(applied)
    with pytest.raises(HTTPException) as refused:
        await spend_limits.enforce_rate_caps(applied)
    assert refused.value.status_code == 429 and "requests" in refused.value.detail
    assert _requests(redis) == 2                    # the refused call is taken back


async def test_a_refusal_by_one_limit_takes_back_the_others_requests(redis):
    roomy = AppliedLimit(limit(1, rpm_limit=100), "")
    full = AppliedLimit(limit(2, rpm_limit=1), "")
    await spend_limits.enforce_rate_caps([full])
    with pytest.raises(HTTPException):
        await spend_limits.enforce_rate_caps([roomy, full])
    assert redis.counters[spend_limits._minute_key("lrpm", roomy, int(time.time() // 60))] == 0


async def test_a_call_refused_after_the_rate_check_gives_its_request_back(monkeypatch, redis):
    """A USD cap with no room: the call is refused and uses up no RPM."""
    session = FakeSession([FakeResult(row=None)])
    with pytest.raises(HTTPException) as refused:
        await _checked_call(monkeypatch, session, [limit(1, virtual_key_id=7, rpm_limit=5, max_budget_usd=1.0)])
    assert refused.value.status_code == 402
    assert _requests(redis) == 0


async def test_release_gives_the_request_back_and_settle_keeps_it(monkeypatch, redis):
    capped = [limit(1, virtual_key_id=7, rpm_limit=5)]
    await _checked_call(monkeypatch, FakeSession(), capped)
    await spend_limits.release_call()               # refused by the budget
    assert _requests(redis) == 0
    await _checked_call(monkeypatch, FakeSession(), capped)
    await spend_limits.settle_call(0.1, 10)         # reached the provider
    await spend_limits.release_call()
    assert _requests(redis) == 1


async def test_rpm_counts_each_end_user_on_their_own(redis):
    capped = limit(1, "end_user", rpm_limit=1)
    await spend_limits.enforce_rate_caps([AppliedLimit(capped, "7:a")])
    await spend_limits.enforce_rate_caps([AppliedLimit(capped, "7:b")])


async def test_tpm_counts_tokens_after_the_call_and_refuses_at_the_cap(redis):
    applied = [AppliedLimit(limit(1, tpm_limit=500), "")]
    await spend_limits.enforce_rate_caps(applied)
    await spend_limits._record_tokens(applied, 499)
    await spend_limits.enforce_rate_caps(applied)
    await spend_limits._record_tokens(applied, 1)
    with pytest.raises(HTTPException) as refused:
        await spend_limits.enforce_rate_caps(applied)
    assert refused.value.status_code == 429 and "tokens" in refused.value.detail


@pytest.mark.parametrize("mode, refused", [("closed", True), ("open", False)])
async def test_an_unreachable_redis_follows_the_fail_mode(monkeypatch, mode, refused):
    async def down():
        raise ConnectionError("redis down")

    monkeypatch.setattr(spend_limits, "get_redis", down)
    monkeypatch.setattr(settings, "rate_limit_fail_mode", mode)
    for capped in (limit(1, rpm_limit=5), limit(2, tpm_limit=5)):
        call = spend_limits.enforce_rate_caps([AppliedLimit(capped, "")])
        if refused:
            with pytest.raises(RateLimiterUnavailable) as error:
                await call
            assert error.value.status_code == 503
        else:
            await call


# ─── Wiring in the /v1 proxy ─────────────────────────────────────────────────

async def test_a_budget_refusal_releases_the_limits(monkeypatch):
    release = AsyncMock()
    monkeypatch.setattr(proxy.spend_limits, "check_call", AsyncMock(return_value=True))
    monkeypatch.setattr(proxy.spend_limits, "release_call", release)
    monkeypatch.setattr(proxy, "check_org_budget", AsyncMock(return_value=False))
    with pytest.raises(HTTPException) as refused:
        await proxy._reserve_call(key(), 0.5, 100, "Organization budget limit exceeded")
    assert refused.value.status_code == 402
    release.assert_awaited_once()


async def test_a_budget_check_that_fails_releases_the_limits(monkeypatch):
    release = AsyncMock()
    monkeypatch.setattr(proxy.spend_limits, "check_call", AsyncMock(return_value=True))
    monkeypatch.setattr(proxy.spend_limits, "release_call", release)
    monkeypatch.setattr(proxy, "check_org_budget", AsyncMock(side_effect=RuntimeError("db")))
    with pytest.raises(RuntimeError):
        await proxy._reserve_call(key(), 0.5, 100, "refused")
    release.assert_awaited_once()


async def test_a_call_under_a_limit_settles_before_its_response(monkeypatch):
    monkeypatch.setattr(proxy.spend_limits, "check_call", AsyncMock(return_value=True))
    monkeypatch.setattr(proxy, "check_org_budget", AsyncMock(return_value=True))
    monkeypatch.setattr(proxy, "reserved_against_hard_limit", lambda: False)
    await proxy._reserve_call({**key(), "max_budget_usd": None}, 0.5, 100, "refused")
    assert proxy._settle_before_response.get() is True


async def test_a_blocked_call_gives_back_both_estimates(monkeypatch):
    reconcile = AsyncMock()
    release = AsyncMock()
    monkeypatch.setattr(proxy, "reconcile_budget", reconcile)
    monkeypatch.setattr(proxy.spend_limits, "release_call", release)
    await proxy._release_call(1, 0.5)
    reconcile.assert_awaited_once_with(1, 0.5, 0)
    release.assert_awaited_once()


async def test_a_failed_budget_release_does_not_hide_the_refusal(monkeypatch):
    release = AsyncMock()
    monkeypatch.setattr(proxy, "reconcile_budget", AsyncMock(side_effect=RuntimeError("lock timeout")))
    monkeypatch.setattr(proxy.spend_limits, "release_call", release)
    await proxy._release_call(1, 0.5)               # does not raise
    release.assert_awaited_once()


@pytest.mark.parametrize("metadata, tokens, keep", [
    ({}, 900, False),
    ({"cache_hit": True}, 0, False),
    ({"timed_out": True}, 900, True),
    ({"client_aborted": True, "cost_estimated": True}, 900, True),   # sent, then cancelled
    ({"client_aborted": True}, 900, False),                          # a stream cut off: its usage is known
])
async def test_settle_passes_the_calls_usage_to_the_limits(monkeypatch, metadata, tokens, keep):
    settle = AsyncMock()
    monkeypatch.setattr(proxy.spend_limits, "settle_call", settle)
    monkeypatch.setattr(proxy.spend_writer, "submit", lambda settlement: True)
    proxy._settle_before_response.set(False)
    await proxy._settle(
        0.5, organization_id=1, virtual_key_id=7, cost_usd=0.2, total_tokens=900, metadata=metadata,
    )
    settle.assert_awaited_once_with(0.2, tokens, keep_estimate=keep)


# ─── Router ──────────────────────────────────────────────────────────────────

def body(**fields):
    data = {"name": "Search team", "scope": "tag", "tag_name": "team", "tag_value": "search",
            "max_budget_usd": 100}
    data.update(fields)
    return limits_router.SpendLimitBody(**data)


def test_a_limit_needs_a_cap():
    with pytest.raises(ValidationError):
        body(max_budget_usd=None)


@pytest.mark.parametrize("fields", [
    {"scope": "key"},                                   # no key
    {"tag_name": "bad name"},
    {"tag_name": "end_user"},                           # a name the gateway writes
    {"tag_value": "   "},
    {"name": "  "},
    {"period": "year"},
    {"max_budget_usd": 0},
    {"max_budget_usd": 0.001},                          # rounds to 0 in the column
])
def test_invalid_limits_are_refused(fields):
    with pytest.raises(ValidationError):
        body(**fields)


def test_fields_of_other_scopes_are_dropped_and_text_is_trimmed():
    parsed = body(scope="end_user", end_user=" alice ", virtual_key_id=3)
    assert parsed.end_user == "alice"
    assert parsed.virtual_key_id is None and parsed.tag_name is None and parsed.tag_value is None


def _request(role="Admin"):
    return SimpleNamespace(state=SimpleNamespace(organization_id=1, user_id=5, role=role))


@pytest.mark.parametrize("call", [
    lambda r: limits_router.create_spend_limit(r, body()),
    lambda r: limits_router.update_spend_limit(r, 1, body()),
    lambda r: limits_router.delete_spend_limit(r, 1),
])
async def test_only_admins_write_limits(monkeypatch, call):
    def no_db():
        raise AssertionError("no database call expected")

    monkeypatch.setattr(limits_router, "get_db", no_db)
    with pytest.raises(HTTPException) as refused:
        await call(_request("Editor"))
    assert refused.value.status_code == 403


async def test_a_key_limit_needs_a_key_of_the_organization(monkeypatch):
    session = FakeSession([FakeResult(row=None)])
    monkeypatch.setattr(limits_router, "get_db", make_get_db(session))
    with pytest.raises(HTTPException) as refused:
        await limits_router.create_spend_limit(_request(), body(scope="key", virtual_key_id=99))
    assert refused.value.status_code == 400
    assert session.queries[0][1] == {"id": 99, "org_id": 1}
    assert session.commits == 0


async def test_an_update_of_another_organizations_limit_is_not_found(monkeypatch):
    session = FakeSession([FakeResult(row=None)])
    monkeypatch.setattr(limits_router, "get_db", make_get_db(session))
    with pytest.raises(HTTPException) as refused:
        await limits_router.update_spend_limit(_request(), 3, body())
    assert refused.value.status_code == 404
    assert session.queries[0][1]["org_id"] == 1



def _target(**fields):
    row = {"scope": "tag", "virtual_key_id": None, "tag_name": "team", "tag_value": "search",
           "end_user": None, "period": "month"}
    row.update(fields)
    return FakeResult(row=row)


@pytest.mark.parametrize("before, cleared", [
    ({}, False),                                        # only the caps changed
    ({"tag_value": "ads"}, True),
    ({"period": "day"}, True),
    ({"scope": "end_user", "tag_name": None, "tag_value": None}, True),
])
async def test_an_edit_that_moves_the_limit_starts_its_usage_from_zero(monkeypatch, before, cleared):
    session = FakeSession([_target(**before)])
    monkeypatch.setattr(limits_router, "get_db", make_get_db(session))
    await limits_router.update_spend_limit(_request(), 3, body(max_budget_usd=50))
    deletes = [sql for sql, _ in session.queries if "DELETE FROM ai_gateway_spend_limit_usage" in sql]
    assert bool(deletes) is cleared
    assert session.commits == 1


async def test_the_key_tag_list_leaves_out_names_the_gateway_writes(monkeypatch):
    session = FakeSession([FakeResult(rows=[{"name": "team", "value": "search"}])])
    monkeypatch.setattr(limits_router, "get_db", make_get_db(session))
    result = await limits_router.list_key_tags(_request())
    assert result["data"] == [{"name": "team", "value": "search"}]
    sql, params = session.queries[0]
    assert "jsonb_typeof(t.value) = 'string'" in sql and "t.key ~" in sql
    # Left out in SQL, before the cap, so they never take a listed row.
    assert "NOT (t.key = ANY(:gateway_fields))" in sql
    assert "end_user" in params["gateway_fields"]


async def test_the_key_tag_list_caps_values_per_name_not_overall(monkeypatch):
    """One tag with a value per key must not push the other names off the list."""
    session = FakeSession([FakeResult(rows=[])])
    monkeypatch.setattr(limits_router, "get_db", make_get_db(session))
    await limits_router.list_key_tags(_request())
    sql, params = session.queries[0]
    assert "PARTITION BY name" in sql and "n <= :values_per_name" in sql
    assert params["values_per_name"] == limits_router.KEY_TAG_VALUES_PER_NAME
