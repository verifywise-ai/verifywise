"""Unit tests for per-organization AI spend quota tiers (services.spend_quota) and
their place in check_org_budget / reconcile_budget.

The database is FakeSession: these pin which statements run, in which order, and
what is committed or rolled back. The SQL itself was checked against PostgreSQL
16 (ceilings, tier fallback, month rollover, concurrent reservations).
"""

import json
import os
import re
import sys

import pytest
from fastapi import HTTPException
from pydantic import ValidationError

sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "..", "src"))

import services.proxy_service as proxy_service  # noqa: E402
import services.spend_quota as spend_quota  # noqa: E402
from config import Settings  # noqa: E402
from conftest import FakeResult, FakeSession, make_get_db  # noqa: E402

TIERS = {"standard": 10.0, "enterprise": 1000.0}


@pytest.fixture
def quotas(monkeypatch):
    """Turns quotas on with TIERS and a default tier of "standard"."""
    monkeypatch.setattr(spend_quota.settings, "ai_gateway_quota_tiers", dict(TIERS))
    monkeypatch.setattr(spend_quota.settings, "ai_gateway_default_quota_tier", "standard")


@pytest.fixture
def no_quotas(monkeypatch):
    monkeypatch.setattr(spend_quota.settings, "ai_gateway_quota_tiers", {})
    monkeypatch.setattr(spend_quota.settings, "ai_gateway_default_quota_tier", "")


def _use(monkeypatch, session):
    monkeypatch.setattr(proxy_service, "get_db", make_get_db(session))
    return session


def _touches_quotas(session):
    return [sql for sql, _ in session.queries if "ai_gateway_org_quotas" in sql]


# ─── Settings ────────────────────────────────────────────────────────────────


def test_quotas_are_off_by_default(monkeypatch):
    monkeypatch.delenv("AI_GATEWAY_QUOTA_TIERS", raising=False)
    monkeypatch.delenv("AI_GATEWAY_DEFAULT_QUOTA_TIER", raising=False)
    settings = Settings()
    assert settings.ai_gateway_quota_tiers == {}
    assert settings.ai_gateway_default_quota_tier == ""


def test_tiers_are_read_from_json(monkeypatch):
    monkeypatch.setenv("AI_GATEWAY_QUOTA_TIERS", json.dumps(TIERS))
    monkeypatch.setenv("AI_GATEWAY_DEFAULT_QUOTA_TIER", " standard ")
    settings = Settings()
    assert settings.ai_gateway_quota_tiers == TIERS
    assert settings.ai_gateway_default_quota_tier == "standard"


@pytest.mark.parametrize("raw", ["", "   "])
def test_empty_tiers_mean_quotas_off(monkeypatch, raw):
    # Compose passes an unset ${AI_GATEWAY_QUOTA_TIERS:-} as "".
    monkeypatch.setenv("AI_GATEWAY_QUOTA_TIERS", raw)
    monkeypatch.setenv("AI_GATEWAY_DEFAULT_QUOTA_TIER", "")
    assert Settings().ai_gateway_quota_tiers == {}


def test_tiers_that_are_not_json_stop_startup_with_a_readable_error(monkeypatch):
    monkeypatch.setenv("AI_GATEWAY_QUOTA_TIERS", "standard=500")
    monkeypatch.delenv("AI_GATEWAY_DEFAULT_QUOTA_TIER", raising=False)
    with pytest.raises(ValidationError, match="AI_GATEWAY_QUOTA_TIERS must be JSON"):
        Settings()


@pytest.mark.parametrize(
    "tiers",
    ['{"free": 0}', '{"free": -5}', '{"free": "Infinity"}', '{" ": 5}'],
)
def test_a_tier_without_a_positive_ceiling_stops_startup(monkeypatch, tiers):
    monkeypatch.setenv("AI_GATEWAY_QUOTA_TIERS", tiers)
    monkeypatch.delenv("AI_GATEWAY_DEFAULT_QUOTA_TIER", raising=False)
    with pytest.raises(ValidationError):
        Settings()


def test_an_undefined_default_tier_stops_startup(monkeypatch):
    # It would leave every organization uncapped, the opposite of what was asked.
    monkeypatch.setenv("AI_GATEWAY_QUOTA_TIERS", json.dumps(TIERS))
    monkeypatch.setenv("AI_GATEWAY_DEFAULT_QUOTA_TIER", "premium")
    with pytest.raises(ValidationError):
        Settings()


def test_active_quota_tiers(quotas):
    tiers = spend_quota.active_quota_tiers()
    assert tiers == spend_quota.QuotaTiers(ceilings=TIERS, default_tier="standard")


def test_no_tiers_means_quotas_off(no_quotas):
    assert spend_quota.active_quota_tiers() is None


# ─── check_org_budget ────────────────────────────────────────────────────────

CAPPED = {"id": 1, "capped": True}
UNCAPPED = {"id": 1, "capped": False}


def _budget(reserved: bool, has_hard_limit: bool):
    return FakeResult(row={"reserved": reserved, "has_hard_limit": has_hard_limit})


async def test_quotas_off_leave_the_budget_check_as_it_was(monkeypatch, no_quotas):
    session = _use(monkeypatch, FakeSession([_budget(reserved=True, has_hard_limit=False)]))

    assert await proxy_service.check_org_budget(7, 5.0) is True

    assert _touches_quotas(session) == []
    assert len(session.queries) == 1
    assert session.commits == 1
    assert proxy_service.reserved_against_hard_limit() is False


async def test_reserves_the_quota_then_the_budget_and_commits_once(monkeypatch, quotas):
    session = _use(monkeypatch, FakeSession([
        FakeResult(row=CAPPED),                        # quota reservation
        _budget(reserved=True, has_hard_limit=False),  # budget
    ]))

    assert await proxy_service.check_org_budget(7, 5.0) is True

    (reserve_sql, params), (budget_sql, _) = session.queries
    assert "UPDATE ai_gateway_org_quotas" in reserve_sql
    assert "FOR UPDATE" in reserve_sql
    assert params == {
        "org_id": 7,
        "cost": 5.0,
        "tiers": json.dumps(TIERS),
        "default_tier": "standard",
    }
    assert "UPDATE ai_gateway_budgets" in budget_sql
    assert (session.commits, session.rollbacks) == (1, 0)


async def test_creates_the_row_on_the_first_request(monkeypatch, quotas):
    session = _use(monkeypatch, FakeSession([
        FakeResult(row=None),                          # no row yet
        FakeResult(),                                  # INSERT ... ON CONFLICT DO NOTHING
        FakeResult(row=CAPPED),                        # reservation on the new row
        _budget(reserved=False, has_hard_limit=False),  # no budget row
    ]))

    assert await proxy_service.check_org_budget(7, 5.0) is True

    statements = [sql for sql, _ in session.queries]
    assert "INSERT INTO ai_gateway_org_quotas" in statements[1]
    assert "ON CONFLICT (organization_id) DO NOTHING" in statements[1]
    assert "UPDATE ai_gateway_org_quotas" in statements[2]
    assert session.commits == 1


async def test_a_refused_quota_raises_402_and_keeps_nothing(monkeypatch, quotas):
    session = _use(monkeypatch, FakeSession([
        FakeResult(row=None),  # refused (or no row)
        FakeResult(),          # row exists already: nothing inserted
        FakeResult(row=None),  # refused again: over the ceiling
    ]))

    with pytest.raises(spend_quota.OrgSpendQuotaExceeded) as exc_info:
        await proxy_service.check_org_budget(7, 5.0)

    error = exc_info.value
    assert isinstance(error, HTTPException)
    assert error.status_code == 402
    assert error.detail == spend_quota.ORG_SPEND_QUOTA_EXCEEDED_DETAIL
    # The budget is never asked, and nothing is committed.
    assert not [sql for sql, _ in session.queries if "ai_gateway_budgets" in sql]
    assert (session.commits, session.rollbacks) == (0, 1)
    assert proxy_service.reserved_against_hard_limit() is False


async def test_a_refusing_hard_budget_rolls_the_quota_back(monkeypatch, quotas):
    session = _use(monkeypatch, FakeSession([
        FakeResult(row=CAPPED),                        # quota allows
        _budget(reserved=False, has_hard_limit=True),  # hard budget refuses
    ]))

    assert await proxy_service.check_org_budget(7, 5.0) is False
    assert (session.commits, session.rollbacks) == (0, 1)
    assert proxy_service.reserved_against_hard_limit() is False


async def test_a_soft_budget_keeps_the_quota_reservation(monkeypatch, quotas):
    session = _use(monkeypatch, FakeSession([
        FakeResult(row=CAPPED),
        _budget(reserved=False, has_hard_limit=False),
    ]))

    assert await proxy_service.check_org_budget(7, 5.0) is True
    assert (session.commits, session.rollbacks) == (1, 0)


@pytest.mark.parametrize("quota_row, reserved, has_hard_limit, expected", [
    (CAPPED, False, False, True),    # a ceiling, no budget: the quota alone decides
    (CAPPED, True, False, True),     # a ceiling and a soft budget
    (UNCAPPED, True, False, False),  # spend only counted, soft budget: nothing to enforce
    (UNCAPPED, True, True, True),    # no ceiling, but a hard budget
])
async def test_an_estimate_held_on_a_ceiling_is_settled_before_the_response(
    monkeypatch, quotas, quota_row, reserved, has_hard_limit, expected,
):
    # reserved_against_hard_limit() is what makes the router settle a call
    # inline instead of queueing it: an estimate left on a ceiling would count
    # against the organization's next request.
    _use(monkeypatch, FakeSession([
        FakeResult(row=quota_row), _budget(reserved=reserved, has_hard_limit=has_hard_limit),
    ]))

    assert await proxy_service.check_org_budget(7, 5.0) is True
    assert proxy_service.reserved_against_hard_limit() is expected


@pytest.mark.parametrize("cost", [0.0, float("nan"), float("inf")])
async def test_a_free_or_non_finite_estimate_never_touches_the_quota(monkeypatch, quotas, cost):
    session = _use(monkeypatch, FakeSession())

    assert await proxy_service.check_org_budget(7, cost) is True
    assert session.queries == []


# ─── reconcile_budget ────────────────────────────────────────────────────────


async def test_reconcile_adjusts_the_quota_in_the_same_commit(monkeypatch, quotas):
    session = _use(monkeypatch, FakeSession([FakeResult(), FakeResult()]))

    await proxy_service.reconcile_budget(7, 0.10, 0.04)

    # Quota first, then budget: the order check_org_budget locks the rows in.
    (quota_sql, quota_params), (budget_sql, _) = session.queries
    assert "UPDATE ai_gateway_org_quotas" in quota_sql
    assert "UPDATE ai_gateway_budgets" in budget_sql
    # Only this month's spend: last month's estimate was dropped at the rollover.
    assert "period_start >= DATE_TRUNC('month', NOW())" in quota_sql
    assert quota_params["adjustment"] == pytest.approx(-0.06)
    assert session.commits == 1


async def test_reconcile_with_quotas_off_touches_only_the_budget(monkeypatch, no_quotas):
    session = _use(monkeypatch, FakeSession([FakeResult()]))

    await proxy_service.reconcile_budget(7, 0.10, 0.04)

    assert _touches_quotas(session) == []


def test_spend_column_holds_any_ceiling_the_table_accepts():
    """A spend column with fewer whole digits than the ceiling column overflows
    ("numeric field overflow", a 500) before the ceiling can refuse a request."""
    migration = os.path.join(
        os.path.dirname(__file__), "..", "..", "src", "database", "migrations",
        "versions", "a0020_org_spend_quotas.py",
    )
    with open(migration) as f:
        ddl = f.read()

    def whole_digits(column: str) -> int:
        precision, scale = re.search(rf"{column} DECIMAL\((\d+),(\d+)\)", ddl).groups()
        return int(precision) - int(scale)

    assert whole_digits("current_spend_usd") > whole_digits("monthly_ceiling_usd")
