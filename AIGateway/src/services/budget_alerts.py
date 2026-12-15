"""
Budget alerts: tell an organization's admins when its gateway spend crosses
the alert threshold or the hard limit, and when a virtual key runs out of its
budget. Each alert is sent at most once a month (Redis dedup), the period both
budgets reset on.

The Playground (tenant) flow checks right after each call. A /v1 call checks
in the background after its spend is stored (after_spend), at most once every
ALERT_CHECK_INTERVAL seconds per organization and per key in a process: the
check reads the database, and a busy key must not add that read to every call.
"""

import asyncio
import calendar
import logging
import time
from datetime import datetime, timezone
from typing import Any, Optional

from sqlalchemy import text

from database.db import get_db
from utils.notifications import (
    notify_budget_exhausted,
    notify_budget_warning,
    notify_virtual_key_budget_exhausted,
)
from utils.redis import get_redis

logger = logging.getLogger("uvicorn")

ALERT_CHECK_INTERVAL = 30.0
# Bound on the throttle's memory: past it, the oldest entries are dropped.
MAX_TRACKED = 10_000

_last_checked: dict[tuple[str, int], float] = {}
_background: set[asyncio.Task] = set()


def _monthly_alert_ttl() -> tuple[str, int]:
    """Current month (YYYY-MM, UTC) and the seconds left in it."""
    now = datetime.now(timezone.utc)
    days_in_month = calendar.monthrange(now.year, now.month)[1]
    return now.strftime("%Y-%m"), (days_in_month - now.day + 1) * 86400


def _plain(row: dict[str, Any]) -> dict[str, Any]:
    """A row the notification payload can carry: DECIMAL columns come back as
    Decimal, which JSON cannot encode."""
    return {k: float(v) if hasattr(v, "is_finite") else v for k, v in row.items()}


async def _first_time_this_month(key: str) -> bool:
    """Claim an alert for this month. False when it was already sent."""
    month, ttl = _monthly_alert_ttl()
    r = await get_redis()
    return bool(await r.set(f"{key}:{month}", "1", ex=ttl, nx=True))


async def check_budget_alert(organization_id: int) -> None:
    """Send the organization's budget warning or exhausted alert if its spend
    has crossed the threshold. Failures are logged, never raised."""
    try:
        async with get_db() as db:
            result = await db.execute(
                text("""
                    SELECT monthly_limit_usd, current_spend_usd,
                           alert_threshold_pct, is_hard_limit
                    FROM ai_gateway_budgets WHERE organization_id = :org_id
                """),
                {"org_id": organization_id},
            )
            row = result.mappings().fetchone()

        if not row or not row["monthly_limit_usd"]:
            return
        budget = _plain(dict(row))
        limit = budget["monthly_limit_usd"]
        if limit <= 0:
            return
        spend_pct = budget["current_spend_usd"] / limit * 100
        if spend_pct < (budget["alert_threshold_pct"] or 80):
            return

        if spend_pct >= 100 and budget["is_hard_limit"]:
            if await _first_time_this_month(f"gw:alert:exhausted:{organization_id}"):
                await notify_budget_exhausted(organization_id, budget)
        elif await _first_time_this_month(f"gw:alert:warning:{organization_id}"):
            await notify_budget_warning(organization_id, budget)
    except Exception as e:
        logger.error(f"Budget alert check failed: {e}")


async def check_virtual_key_budget_alert(virtual_key_id: int) -> None:
    """Send the virtual key's budget exhausted alert if its spend has reached
    its budget. Failures are logged, never raised."""
    try:
        async with get_db() as db:
            result = await db.execute(
                text("""
                    SELECT organization_id, name, max_budget_usd, current_spend_usd
                    FROM ai_gateway_virtual_keys WHERE id = :vk_id
                """),
                {"vk_id": virtual_key_id},
            )
            row = result.mappings().fetchone()

        if not row or row["max_budget_usd"] is None:
            return
        key = _plain(dict(row))
        if key["current_spend_usd"] < key["max_budget_usd"]:
            return
        if await _first_time_this_month(f"gw:alert:vk_exhausted:{virtual_key_id}"):
            await notify_virtual_key_budget_exhausted(
                key["organization_id"], key["name"], key["current_spend_usd"], key["max_budget_usd"],
            )
    except Exception as e:
        logger.error(f"Virtual key budget alert check failed: {e}")


def _due(kind: str, entity_id: int, now: float) -> bool:
    """Whether this process should check the entity now, and if so mark it."""
    last = _last_checked.get((kind, entity_id))
    if last is not None and now - last < ALERT_CHECK_INTERVAL:
        return False
    if len(_last_checked) >= MAX_TRACKED:
        for stale in sorted(_last_checked, key=_last_checked.get)[: MAX_TRACKED // 10]:
            del _last_checked[stale]
    _last_checked[(kind, entity_id)] = now
    return True


def _spawn(work) -> None:
    task = asyncio.create_task(work)
    _background.add(task)
    task.add_done_callback(_background.discard)


def after_spend(organization_id: int, virtual_key_id: Optional[int] = None) -> None:
    """Check the alerts of a /v1 call whose spend has been stored, in the
    background. Returns at once."""
    now = time.monotonic()
    if _due("org", organization_id, now):
        _spawn(check_budget_alert(organization_id))
    if virtual_key_id is not None and _due("vk", virtual_key_id, now):
        _spawn(check_virtual_key_budget_alert(virtual_key_id))


async def wait_for_alerts() -> None:
    """Wait for the alert checks still running (tests, shutdown)."""
    while _background:
        await asyncio.gather(*list(_background), return_exceptions=True)
