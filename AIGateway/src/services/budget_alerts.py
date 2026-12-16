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
import logging
import time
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
# A check that could not send its alert runs again after ALERT_CHECK_INTERVAL,
# then twice as long each time, up to MAX_RETRIES times (about half an hour):
# a backend that keeps refusing, such as one with the wrong internal key,
# must not be asked every 30 s all month.
MAX_RETRIES = 6
# Bound on the throttle's memory: past it, the oldest entries are dropped.
MAX_TRACKED = 10_000

_last_checked: dict[tuple[str, int], float] = {}
# Retries made so far for an entity whose alert could not be sent.
_retries: dict[tuple[str, int], int] = {}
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


# Every month decision is taken on the database clock, the one the monthly
# reset writes: which month an alert is claimed for (alert_month, ttl) and
# whether this month's reset has run.
#
# awaiting_reset: on the 1st, until the monthly reset job has run (it records
# when on the row: period_start, budget_reset_at), the spend is last month's.
# An alert from it would be stale and would use up the new month's alert. A
# reset from the last day of the month before counts: the job runs on the
# Node clock, which may be up to a day apart from the database's. A row
# created this month has nothing from last month; one the job has never reset
# waits only that day.
_ORG_BUDGET = text("""
    SELECT monthly_limit_usd, current_spend_usd, alert_threshold_pct, is_hard_limit,
           (NOW() < DATE_TRUNC('month', NOW()) + INTERVAL '1 day'
            AND NOT COALESCE(period_start >= DATE_TRUNC('month', NOW()) - INTERVAL '1 day', false)
            AND NOT COALESCE(created_at >= DATE_TRUNC('month', NOW()), false)) AS awaiting_reset,
           TO_CHAR(DATE_TRUNC('month', NOW()), 'YYYY-MM') AS alert_month,
           CEIL(EXTRACT(EPOCH FROM DATE_TRUNC('month', NOW()) + INTERVAL '1 month' - NOW())) AS ttl
    FROM ai_gateway_budgets WHERE organization_id = :org_id
""")

_KEY_BUDGET = text("""
    SELECT organization_id, name, max_budget_usd, current_spend_usd,
           (NOW() < DATE_TRUNC('month', NOW()) + INTERVAL '1 day'
            -- The column's default is the next month's start, a time no reset writes.
            AND NOT COALESCE(budget_reset_at >= DATE_TRUNC('month', NOW()) - INTERVAL '1 day'
                             AND budget_reset_at <> DATE_TRUNC('month', budget_reset_at), false)
            AND NOT COALESCE(created_at >= DATE_TRUNC('month', NOW()), false)) AS awaiting_reset,
           TO_CHAR(DATE_TRUNC('month', NOW()), 'YYYY-MM') AS alert_month,
           CEIL(EXTRACT(EPOCH FROM DATE_TRUNC('month', NOW()) + INTERVAL '1 month' - NOW())) AS ttl
    FROM ai_gateway_virtual_keys WHERE id = :vk_id
""")

# Columns that steer the check, not part of the alert.
_CHECK_COLUMNS = ("awaiting_reset", "alert_month", "ttl")


def _plain(row) -> dict[str, Any]:
    """The alert's part of a row, in a shape the notification payload can
    carry: DECIMAL columns come back as Decimal, which JSON cannot encode."""
    return {
        k: float(v) if hasattr(v, "is_finite") else v
        for k, v in row.items() if k not in _CHECK_COLUMNS
    }


async def _send_once_this_month(key: str, row, send) -> bool:
    """Send an alert unless it was sent this month. True when it has to be
    tried again: it was not delivered.

    The month is claimed first, so two processes never both send it. The
    claim is released when the alert was not delivered or the send was cut
    off (shutdown): a lost alert is worse than a repeated one. It is kept when
    the outcome is unknown (no answer in time), because the backend may still
    deliver it and a slow backend would otherwise repeat it every check."""
    claim = f"{key}:{row['alert_month']}"
    r = await get_redis()
    if not await r.set(claim, "1", ex=max(60, int(row["ttl"])), nx=True):
        return False
    try:
        delivered = await send()
    except BaseException:
        await r.delete(claim)
        raise
    if delivered is False:
        await r.delete(claim)
        return True
    return False


async def check_budget_alert(organization_id: int) -> bool:
    """Send the organization's budget warning or exhausted alert if its spend
    has crossed the threshold. Never raises (failures are logged). True when
    the check has to run again: the alert could not be sent."""
    try:
        async with get_db() as db:
            result = await db.execute(_ORG_BUDGET, {"org_id": organization_id})
            row = result.mappings().fetchone()

        if not row or not row["monthly_limit_usd"] or row["awaiting_reset"]:
            return False
        budget = _plain(row)
        limit = budget["monthly_limit_usd"]
        if limit <= 0:
            return False
        spend_pct = budget["current_spend_usd"] / limit * 100
        if spend_pct < (budget["alert_threshold_pct"] or 80):
            return False

        if spend_pct >= 100 and budget["is_hard_limit"]:
            return await _send_once_this_month(
                f"gw:alert:exhausted:{organization_id}", row,
                lambda: notify_budget_exhausted(organization_id, budget),
            )
        return await _send_once_this_month(
            f"gw:alert:warning:{organization_id}", row,
            lambda: notify_budget_warning(organization_id, budget),
        )
    except Exception as e:
        logger.error(f"Budget alert check failed: {e}")
        return True


async def check_virtual_key_budget_alert(virtual_key_id: int) -> bool:
    """Send the virtual key's budget exhausted alert if its spend has reached
    its budget. Never raises (failures are logged). True when the check has
    to run again: the alert could not be sent."""
    try:
        async with get_db() as db:
            result = await db.execute(_KEY_BUDGET, {"vk_id": virtual_key_id})
            row = result.mappings().fetchone()

        if not row or row["max_budget_usd"] is None or row["awaiting_reset"]:
            return False
        key = _plain(row)
        if key["current_spend_usd"] < key["max_budget_usd"]:
            return False
        return await _send_once_this_month(
            f"gw:alert:vk_exhausted:{virtual_key_id}", row,
            lambda: notify_virtual_key_budget_exhausted(
                key["organization_id"], key["name"], key["current_spend_usd"], key["max_budget_usd"],
            ),
        )
    except Exception as e:
        logger.error(f"Virtual key budget alert check failed: {e}")
        return True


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
    # A check that could not send its alert runs again: the call that
    # crossed a limit is often the last, so no later spend would bring
    # another check. Not at shutdown, where it would only spin.
    if await check(entity[1]) is not True:
        _retries.pop(entity, None)
        return
    attempt = _retries.get(entity, 0)
    if attempt >= MAX_RETRIES or run_now.is_set():
        _retries.pop(entity, None)
        return
    _retries[entity] = attempt + 1
    _schedule(entity[0], entity[1], check, wait=ALERT_CHECK_INTERVAL * 2 ** attempt)


def _release(entity: tuple[str, int], task) -> None:
    if _pending.get(entity) is task:
        del _pending[entity]


def _schedule(kind: str, entity_id: int, check, wait: Optional[float] = None) -> None:
    """Check the entity now, or, if it was checked less than
    ALERT_CHECK_INTERVAL ago, once the interval is over. Every spend is
    followed by a check: a call that takes a key or organization past its
    limit may be the last one it makes, since the next is refused before it
    spends. One check at a time waits per entity."""
    entity = (kind, entity_id)
    if entity in _pending:
        return
    if wait is None:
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
