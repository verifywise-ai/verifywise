"""
Budget alerts: tell an organization's admins when its gateway spend crosses
the alert threshold or the hard limit, and when a virtual key runs out of its
budget. Each alert is sent at most once a month (Redis dedup), the period both
budgets reset on.

The Playground (tenant) flow checks right after each call. A /v1 call checks
in the background after its spend is stored (after_spend), at most once every
ALERT_CHECK_INTERVAL seconds per organization and per key in a process: the
check reads the database, and a busy key must not add that read to every call.
A check skipped for that reason runs when the interval is over, so the call
that crosses a limit is always checked.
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
# The check waiting for each entity, one at most.
_pending: dict[tuple[str, int], asyncio.Task] = {}
# Set at shutdown: waiting checks stop waiting and run. One per event loop:
# an Event belongs to the loop it was first awaited in.
_run_now: Optional[asyncio.Event] = None
_run_now_loop: Optional[asyncio.AbstractEventLoop] = None


def _run_now_event() -> asyncio.Event:
    global _run_now, _run_now_loop
    loop = asyncio.get_running_loop()
    if _run_now is None or _run_now_loop is not loop:
        _run_now, _run_now_loop = asyncio.Event(), loop
    return _run_now
_background: set[asyncio.Task] = set()


def _monthly_alert_ttl() -> tuple[str, int]:
    """Current month (YYYY-MM, UTC) and the seconds left in it."""
    now = datetime.now(timezone.utc)
    days_in_month = calendar.monthrange(now.year, now.month)[1]
    return now.strftime("%Y-%m"), (days_in_month - now.day + 1) * 86400


# awaiting_reset: on the 1st, until the monthly reset job has run (it records
# it on the row: period_start, budget_reset_at), the spend is last month's.
# An alert from it would be stale and would use up the new month's alert. A
# row the job has never reset waits only that day.
_ORG_BUDGET = text("""
    SELECT monthly_limit_usd, current_spend_usd, alert_threshold_pct, is_hard_limit,
           (NOW() < DATE_TRUNC('month', NOW()) + INTERVAL '1 day'
            AND NOT COALESCE(period_start >= DATE_TRUNC('month', NOW()), false)) AS awaiting_reset
    FROM ai_gateway_budgets WHERE organization_id = :org_id
""")

_KEY_BUDGET = text("""
    SELECT organization_id, name, max_budget_usd, current_spend_usd,
           (NOW() < DATE_TRUNC('month', NOW()) + INTERVAL '1 day'
            AND NOT COALESCE(budget_reset_at > DATE_TRUNC('month', NOW()), false)) AS awaiting_reset
    FROM ai_gateway_virtual_keys WHERE id = :vk_id
""")


def _plain(row: dict[str, Any]) -> dict[str, Any]:
    """A row the notification payload can carry: DECIMAL columns come back as
    Decimal, which JSON cannot encode."""
    return {k: float(v) if hasattr(v, "is_finite") else v for k, v in row.items()}


async def _send_once_this_month(key: str, send) -> None:
    """Send an alert unless it was sent this month. The month is claimed
    first, so two processes never both send it. The claim is released, so the
    next check tries again, when the alert was not delivered or the send was
    cut off (shutdown): a lost alert is worse than a repeated one. It is kept
    when the outcome is unknown (no answer in time), because the backend may
    still deliver it and a slow backend would otherwise repeat it every check."""
    month, ttl = _monthly_alert_ttl()
    claim = f"{key}:{month}"
    r = await get_redis()
    if not await r.set(claim, "1", ex=ttl, nx=True):
        return
    try:
        delivered = await send()
    except BaseException:
        await r.delete(claim)
        raise
    if delivered is False:
        await r.delete(claim)


async def check_budget_alert(organization_id: int) -> None:
    """Send the organization's budget warning or exhausted alert if its spend
    has crossed the threshold. Failures are logged, never raised."""
    try:
        async with get_db() as db:
            result = await db.execute(_ORG_BUDGET, {"org_id": organization_id})
            row = result.mappings().fetchone()

        if not row or not row["monthly_limit_usd"] or row["awaiting_reset"]:
            return
        budget = _plain({k: v for k, v in row.items() if k != "awaiting_reset"})
        limit = budget["monthly_limit_usd"]
        if limit <= 0:
            return
        spend_pct = budget["current_spend_usd"] / limit * 100
        if spend_pct < (budget["alert_threshold_pct"] or 80):
            return

        if spend_pct >= 100 and budget["is_hard_limit"]:
            await _send_once_this_month(
                f"gw:alert:exhausted:{organization_id}",
                lambda: notify_budget_exhausted(organization_id, budget),
            )
        else:
            await _send_once_this_month(
                f"gw:alert:warning:{organization_id}",
                lambda: notify_budget_warning(organization_id, budget),
            )
    except Exception as e:
        logger.error(f"Budget alert check failed: {e}")


async def check_virtual_key_budget_alert(virtual_key_id: int) -> None:
    """Send the virtual key's budget exhausted alert if its spend has reached
    its budget. Failures are logged, never raised."""
    try:
        async with get_db() as db:
            result = await db.execute(_KEY_BUDGET, {"vk_id": virtual_key_id})
            row = result.mappings().fetchone()

        if not row or row["max_budget_usd"] is None or row["awaiting_reset"]:
            return
        key = _plain(dict(row))
        if key["current_spend_usd"] < key["max_budget_usd"]:
            return
        await _send_once_this_month(
            f"gw:alert:vk_exhausted:{virtual_key_id}",
            lambda: notify_virtual_key_budget_exhausted(
                key["organization_id"], key["name"], key["current_spend_usd"], key["max_budget_usd"],
            ),
        )
    except Exception as e:
        logger.error(f"Virtual key budget alert check failed: {e}")


def _remember(entity: tuple[str, int], at: float) -> None:
    if entity not in _last_checked and len(_last_checked) >= MAX_TRACKED:
        for stale in sorted(_last_checked, key=_last_checked.get)[: MAX_TRACKED // 10]:
            del _last_checked[stale]
    _last_checked[entity] = at


def _spawn(work) -> asyncio.Task:
    task = asyncio.create_task(work)
    _background.add(task)
    task.add_done_callback(_background.discard)
    return task


async def _check_when_due(entity: tuple[str, int], wait: float, check) -> None:
    run_now = _run_now_event()
    try:
        if wait > 0 and not run_now.is_set():
            await asyncio.wait_for(run_now.wait(), wait)
    except asyncio.TimeoutError:
        pass
    finally:
        # Spend stored from here on needs a check of its own: this one may
        # read the row before that spend reaches it.
        _release(entity, asyncio.current_task())
    _remember(entity, time.monotonic())
    await check(entity[1])


def _release(entity: tuple[str, int], task) -> None:
    if _pending.get(entity) is task:
        del _pending[entity]


def _schedule(kind: str, entity_id: int, check) -> None:
    """Check the entity now, or, if it was checked less than
    ALERT_CHECK_INTERVAL ago, once the interval is over. Every spend is
    followed by a check: a call that takes a key or organization past its
    limit may be the last one it makes, since the next is refused before it
    spends. One check at a time waits per entity."""
    entity = (kind, entity_id)
    if entity in _pending:
        return
    last = _last_checked.get(entity)
    wait = 0.0 if last is None else max(0.0, last + ALERT_CHECK_INTERVAL - time.monotonic())
    task = _spawn(_check_when_due(entity, wait, check))
    _pending[entity] = task
    # Also released if the task is cancelled, even before it starts, or the
    # entity would never be checked again.
    task.add_done_callback(lambda done: _release(entity, done))


def after_spend(organization_id: int, virtual_key_id: Optional[int] = None) -> None:
    """Check the alerts of a /v1 call whose spend has been stored, in the
    background. Returns at once."""
    _schedule("org", organization_id, check_budget_alert)
    if virtual_key_id is not None:
        _schedule("vk", virtual_key_id, check_virtual_key_budget_alert)


async def flush(timeout: float) -> bool:
    """Run the waiting checks now and wait for them (app shutdown): a check
    still waiting when the loop closes is lost, and with it the alert of a
    call that took a budget past its limit. False if they were still running
    after `timeout` seconds."""
    run_now = _run_now_event()
    run_now.set()
    try:
        await asyncio.wait_for(wait_for_alerts(), timeout)
    except asyncio.TimeoutError:
        return False
    finally:
        run_now.clear()
    return True


async def wait_for_alerts() -> None:
    """Wait for the alert checks still running (tests, shutdown)."""
    while _background:
        await asyncio.gather(*list(_background), return_exceptions=True)
