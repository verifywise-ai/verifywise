"""
Per-organization AI spend quota tiers.

A quota is a monthly spend ceiling the deployment sets for an organization. The
organization's own budget (ai_gateway_budgets, set by its Admin) applies as well,
but cannot raise it: the quota is always a hard limit.

Tiers and their ceilings come from configuration (AI_GATEWAY_QUOTA_TIERS, plus
AI_GATEWAY_DEFAULT_QUOTA_TIER for organizations with no tier assigned). With no
tiers configured, quotas are off and nothing here touches the database. An
organization's row in ai_gateway_org_quotas holds its tier, an optional ceiling
of its own, and its spend this month. Its ceiling is the first of:

    its own monthly_ceiling_usd
    the ceiling of its tier          (a tier no longer configured is skipped)
    the ceiling of the default tier
    none: spend is counted, not capped

Reservations go through check_org_budget (services/proxy_service.py), in the same
transaction as the organization's budget, so a request one of them refuses holds
nothing back in the other. Spend belongs to the month in period_start; the first
reservation of a new month starts from zero, so no reset job is needed and no
budget reset (POST /internal/budget/reset) clears a quota.
"""

import json
from dataclasses import dataclass
from typing import Optional

from fastapi import HTTPException
from sqlalchemy import text

from config import settings

ORG_SPEND_QUOTA_EXCEEDED_DETAIL = "Organization AI spend quota reached for this month"


class OrgSpendQuotaExceeded(HTTPException):
    """The request would take the organization past its monthly spend quota.

    402 like the /v1 budget refusal: a monthly ceiling does not clear by retrying
    soon, which a 429 would suggest.
    """

    def __init__(self) -> None:
        super().__init__(status_code=402, detail=ORG_SPEND_QUOTA_EXCEEDED_DETAIL)


@dataclass(frozen=True)
class QuotaTiers:
    ceilings: dict[str, float]
    default_tier: str


def active_quota_tiers() -> Optional[QuotaTiers]:
    """The configured tiers, or None when quotas are off (no tiers configured)."""
    if not settings.ai_gateway_quota_tiers:
        return None
    return QuotaTiers(
        ceilings=dict(settings.ai_gateway_quota_tiers),
        default_tier=settings.ai_gateway_default_quota_tier,
    )


# Adds :cost to this month's spend unless that would pass the ceiling. FOR UPDATE
# makes concurrent reservations for one organization queue on its row, each
# seeing the spend the one before it committed.
#
# spend: what is stored, unless period_start is an earlier month.
# ceiling: as listed in the module docstring. A tier that is not in :tiers (or a
# NULL tier) reads as NULL and falls through to the default.
#
# A plain literal on purpose: every value is a bound parameter, and Semgrep's
# avoid-sqlalchemy-text rule flags text() given anything but a literal.
_RESERVE = text("""
    UPDATE ai_gateway_org_quotas AS q
    SET current_spend_usd = s.spend + :cost,
        period_start = DATE_TRUNC('month', NOW()),
        updated_at = NOW()
    FROM (
        SELECT
            organization_id,
            CASE WHEN period_start < DATE_TRUNC('month', NOW()) THEN 0
                 ELSE current_spend_usd END AS spend,
            COALESCE(
                monthly_ceiling_usd,
                CAST(CAST(:tiers AS JSONB) ->> tier AS NUMERIC),
                CAST(CAST(:tiers AS JSONB) ->> CAST(:default_tier AS TEXT) AS NUMERIC)
            ) AS ceiling
        FROM ai_gateway_org_quotas
        WHERE organization_id = :org_id
        FOR UPDATE
    ) AS s
    WHERE q.organization_id = s.organization_id
      AND (s.ceiling IS NULL OR s.spend + :cost <= s.ceiling)
    RETURNING q.id, (s.ceiling IS NOT NULL) AS capped
""")

_ENSURE_ROW = text("""
    INSERT INTO ai_gateway_org_quotas (organization_id)
    VALUES (:org_id)
    ON CONFLICT (organization_id) DO NOTHING
""")

# Only this month's spend is adjusted: an estimate reserved last month was
# already dropped when the new month started.
_RECONCILE = text("""
    UPDATE ai_gateway_org_quotas
    SET current_spend_usd = GREATEST(0, current_spend_usd + :adjustment),
        updated_at = NOW()
    WHERE organization_id = :org_id
      AND period_start >= DATE_TRUNC('month', NOW())
""")


@dataclass(frozen=True)
class QuotaReservation:
    """An estimate added to an organization's spend this month. `capped` says
    whether a ceiling applies to that spend, or it is only counted."""

    capped: bool


async def reserve_org_quota(
    db, organization_id: int, cost: float, tiers: QuotaTiers,
) -> Optional[QuotaReservation]:
    """Add `cost` to the organization's spend this month if its ceiling allows.

    Runs in the caller's transaction and does not commit. None means the
    ceiling refused it, and nothing was added.
    """
    params = {
        "org_id": organization_id,
        "cost": cost,
        "tiers": json.dumps(tiers.ceilings),
        "default_tier": tiers.default_tier,
    }
    row = (await db.execute(_RESERVE, params)).mappings().fetchone()
    if row is None:
        # No row matched: either the ceiling refused it, or the organization has
        # no row yet. Create one if missing (a concurrent first request may be
        # creating it too; DO NOTHING waits for that one) and try once more.
        await db.execute(_ENSURE_ROW, {"org_id": organization_id})
        row = (await db.execute(_RESERVE, params)).mappings().fetchone()
    return QuotaReservation(capped=bool(row["capped"])) if row is not None else None


async def reconcile_org_quota(db, organization_id: int, adjustment: float) -> None:
    """Swap a reserved estimate for the actual cost. Does not commit.

    Callers that also adjust the organization's budget in the same transaction
    do this first: check_org_budget locks the quota row and then the budget
    row, and every other path must take them in that order.
    """
    await db.execute(_RECONCILE, {"org_id": organization_id, "adjustment": adjustment})
