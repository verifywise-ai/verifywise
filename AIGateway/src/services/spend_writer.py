"""
Writes spend rows and settles budgets after the response is sent.

A finished /v1 call is handed to submit() and the response returns. One task
per process takes whatever has queued up since its last write and stores it
in a single transaction: the spend rows, one spend update per virtual key and
one adjustment per organization budget. Under load that is one database round
trip for many calls instead of two transactions for each.

What this trades: a process killed between the response and the write loses
the calls still queued (their spend rows, virtual-key spend and budget
release; the reservation taken before the call stays on the budget). A normal
stop drains the queue first. SPEND_LOG_ASYNC=false keeps every write before
the response.

Nothing is queued when the writer is not running or its queue is full:
submit() returns False and the caller writes inline, as before.
"""

import asyncio
import logging
from collections import defaultdict
from dataclasses import dataclass
from typing import Optional

from config import settings
from database.db import get_db
from services.proxy_service import (
    BUDGET_ADJUST,
    SPEND_INSERT,
    VIRTUAL_KEY_SPEND_UPDATE,
    budget_adjustment,
    log_spend,
    reconcile_budget,
    spend_params,
)

logger = logging.getLogger("uvicorn")

MAX_QUEUED = 10_000
MAX_BATCH = 200


@dataclass
class Settlement:
    """One finished call: its spend row (log_spend's arguments) and the
    estimate reserved on the organization budget before it ran."""

    spend: dict
    estimated_cost: float


_STOP = object()
_queue: Optional[asyncio.Queue] = None
_task: Optional[asyncio.Task] = None


def start() -> None:
    """Start the writer in the running loop (app startup). No-op when
    SPEND_LOG_ASYNC is false or it is already running."""
    global _queue, _task
    if not settings.spend_log_async or _task is not None:
        return
    _queue = asyncio.Queue(maxsize=MAX_QUEUED)
    _task = asyncio.create_task(_run(_queue))


def submit(settlement: Settlement) -> bool:
    """Queue a settlement. False when the caller has to write it itself: the
    writer is not running, is stopping, or has MAX_QUEUED waiting (a database
    slower than the traffic then slows the requests instead of filling memory)."""
    if _queue is None:
        return False
    try:
        _queue.put_nowait(settlement)
    except asyncio.QueueFull:
        return False
    return True


async def stop(timeout: float) -> bool:
    """Write what is queued, then end the writer (app shutdown). False if it
    was still writing after `timeout` seconds; it is left running, never
    cancelled mid-write."""
    global _queue, _task
    queue, task = _queue, _task
    _queue = _task = None  # submit() refuses from here on
    if queue is None or task is None:
        return True
    await queue.put(_STOP)
    done, _pending = await asyncio.wait([task], timeout=timeout)
    return bool(done)


async def _run(queue: asyncio.Queue) -> None:
    while True:
        batch = [await queue.get()]
        while len(batch) < MAX_BATCH:
            try:
                batch.append(queue.get_nowait())
            except asyncio.QueueEmpty:
                break
        # stop() queues _STOP after refusing new work, so it is always last.
        stopping = batch[-1] is _STOP
        if stopping:
            batch.pop()
        if batch:
            try:
                await write(batch)
            except Exception as e:
                logger.error(f"Spend writer failed on a batch of {len(batch)}: {e}")
        if stopping:
            return


async def write(batch: list[Settlement]) -> None:
    """Store a batch in one transaction. If that fails, nothing of it was
    committed and each call is written on its own, so one row the database
    refuses does not cost the others theirs."""
    if len(batch) > 1:
        try:
            await _write_together(batch)
            return
        except Exception as e:
            logger.warning(f"Spend batch of {len(batch)} failed, writing its calls one by one: {e}")
    for settlement in batch:
        await log_spend(**settlement.spend)
        await reconcile_budget(
            settlement.spend["organization_id"], settlement.estimated_cost, settlement.spend["cost_usd"],
        )


async def _write_together(batch: list[Settlement]) -> None:
    rows = []
    key_spend: dict[int, float] = defaultdict(float)
    budget_change: dict[int, float] = defaultdict(float)
    for settlement in batch:
        params = spend_params(**settlement.spend)
        rows.append(params)
        if params["cost_usd"] > 0:
            key_spend[params["vk_id"]] += params["cost_usd"]
        budget_change[params["org_id"]] += budget_adjustment(settlement.estimated_cost, params["cost_usd"])

    async with get_db() as db:
        await db.execute(SPEND_INSERT, rows)
        # Sorted, so two writers updating the same rows take the locks in one order.
        for vk_id in sorted(key_spend):
            await db.execute(VIRTUAL_KEY_SPEND_UPDATE, {"cost": key_spend[vk_id], "vk_id": vk_id})
        for org_id in sorted(budget_change):
            if abs(budget_change[org_id]) >= 0.000001:
                await db.execute(BUDGET_ADJUST, {"org_id": org_id, "adjustment": budget_change[org_id]})
        await db.commit()
