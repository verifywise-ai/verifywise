"""
Writes spend rows and settles budgets after the response is sent.

A finished /v1 call is handed to submit() and the response returns. One task
per process takes whatever has queued up since its last write and stores it
in a single transaction: the spend rows, one spend update per virtual key and
one adjustment per organization budget (and spend quota, when quotas are
on). Under load that is one database round trip for many calls instead of two
transactions for each.

What this trades: a process killed between the response and the write loses
the calls still queued (their spend rows, virtual-key spend and budget
release; the reservation taken before the call stays on the budget). A normal
stop drains the queue first. SPEND_LOG_ASYNC=false keeps every write before
the response. So does a call whose spend decides the next one (a hard budget
limit, a virtual key with a budget): the router never queues those.

Nothing is queued when the writer is not running or its queue is full (by
count, or by the size of the request and response bodies it holds): submit()
returns False and the caller writes inline, as before. A database slower than
the traffic therefore slows the requests instead of filling memory.
"""

import asyncio
import logging
from collections import defaultdict
from dataclasses import dataclass
from typing import Optional

from config import settings
from database.db import get_db
from services import budget_alerts
from services.proxy_service import (
    BUDGET_ADJUST,
    SPEND_INSERT,
    VIRTUAL_KEY_SPEND_UPDATE,
    budget_adjustment,
    log_spend,
    reconcile_budget,
    spend_params,
)
from services.spend_quota import active_quota_tiers, reconcile_org_quota
from utils.error_text import error_for_log
from utils.pg_text import error_name

logger = logging.getLogger("uvicorn")

MAX_QUEUED = 10_000
# Captured request and response bodies ride along with a settlement, so the
# queue is also bounded by what they hold.
MAX_QUEUED_BODY_CHARS = 64_000_000
# Rows per transaction. Their JSON is built on the event loop, so a batch
# stays small enough not to hold up requests.
MAX_BATCH = 50


@dataclass
class Settlement:
    """One finished call: its spend row (log_spend's arguments) and the
    estimate reserved on the organization budget before it ran."""

    spend: dict
    estimated_cost: float

    def body_chars(self) -> int:
        """Rough size of the captured bodies this settlement keeps in memory."""
        size = len(self.spend.get("response_text") or "")
        messages = self.spend.get("request_messages") or ()
        if isinstance(messages, str):  # stands for all of them (services/prompt_log.py)
            messages = (messages,)
        for message in messages:
            content = message.get("content") if isinstance(message, dict) else message
            size += len(content) if isinstance(content, str) else len(str(content))
        return size


class CommitOutcomeUnknown(Exception):
    """A batch's commit raised. The database may have stored the batch (the
    connection dropped before the answer came back), so it is not written
    again."""


_STOP = object()
_queue: Optional[asyncio.Queue] = None
_task: Optional[asyncio.Task] = None
_queued_body_chars = 0
# Calls whose settlement waits for its redacted text, and the size of their bodies.
_waiting = 0
_waiting_body_chars = 0


def start() -> None:
    """Start the writer in the running loop (app startup). No-op when
    SPEND_LOG_ASYNC is false or it is already running."""
    global _queue, _task, _queued_body_chars
    if not settings.spend_log_async or (_task is not None and not _task.done()):
        return
    _queue = asyncio.Queue(maxsize=MAX_QUEUED)
    _queued_body_chars = 0
    _task = asyncio.create_task(_run(_queue))


def _running() -> bool:
    return _queue is not None and _task is not None and not _task.done()


def has_room() -> bool:
    """Whether a call may answer now and submit() its settlement later. The
    calls that wait to do so count like the queued ones, and half of the queue
    is kept free."""
    return (
        _running()
        and _queue.qsize() + _waiting < MAX_QUEUED / 2
        and _queued_body_chars + _waiting_body_chars < MAX_QUEUED_BODY_CHARS / 2
    )


def hold_room(body_chars: int) -> None:
    """Keep room in the queue for a call that waits for its redacted text."""
    global _waiting, _waiting_body_chars
    _waiting += 1
    _waiting_body_chars += body_chars


def release_room(body_chars: int) -> None:
    """Give back what hold_room() was given, right before the call submits."""
    global _waiting, _waiting_body_chars
    _waiting -= 1
    _waiting_body_chars -= body_chars


def submit(settlement: Settlement) -> bool:
    """Queue a settlement. False when the caller has to write it itself: the
    writer is not running (never started, stopping, or its task ended), or
    its queue is full, with the room held for calls that wait."""
    global _queued_body_chars
    if not _running():
        return False
    size = settlement.body_chars()
    if _queued_body_chars + _waiting_body_chars + size > MAX_QUEUED_BODY_CHARS:
        return False
    if _queue.qsize() + _waiting >= MAX_QUEUED:
        return False
    try:
        _queue.put_nowait(settlement)
    except asyncio.QueueFull:
        return False
    _queued_body_chars += size
    return True


async def stop(timeout: float) -> bool:
    """Write what is queued, then end the writer (app shutdown). False if it
    was still writing after `timeout` seconds. It is not cancelled here; the
    loop closing after shutdown ends it, and what it had not written is lost."""
    global _queue, _task
    queue, task = _queue, _task
    _queue = _task = None  # submit() refuses from here on
    if queue is None or task is None or task.done():
        return True

    async def finish() -> None:
        await queue.put(_STOP)  # waits for room when the queue is full
        await asyncio.shield(task)

    try:
        await asyncio.wait_for(finish(), timeout)
    except asyncio.TimeoutError:
        return False
    return True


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
        _released(batch)
        if batch:
            try:
                await write(batch)
            except Exception as e:
                logger.error(f"Spend writer failed on a batch of {len(batch)}: {error_name(e)}")
            _check_alerts(batch)
        if stopping:
            return


def _check_alerts(batch: list[Settlement]) -> None:
    """Check the budget alerts of the organizations and keys a batch spent on."""
    for org_id, vk_id in {(s.spend["organization_id"], s.spend.get("virtual_key_id")) for s in batch}:
        budget_alerts.after_spend(org_id, vk_id)


def _released(batch: list[Settlement]) -> None:
    global _queued_body_chars
    _queued_body_chars = max(0, _queued_body_chars - sum(s.body_chars() for s in batch))


async def write(batch: list[Settlement]) -> None:
    """Store a batch in one transaction. If a statement fails, nothing of it
    was committed and each call is written on its own, so one row the
    database refuses does not cost the others theirs. If the commit itself
    fails the batch may already be stored: writing it again would count its
    spend twice, so it is reported and left."""
    if len(batch) > 1:
        try:
            await _write_together(batch)
            return
        except CommitOutcomeUnknown as e:
            logger.error(f"Spend batch of {len(batch)} may not have been stored, commit failed: {e.__cause__}")
            return
        except Exception as e:
            logger.warning(f"Spend batch of {len(batch)} failed, writing its calls one by one: {error_name(e)}")
    for settlement in batch:
        # log_spend logs its own failures. One call's budget write failing
        # must not cost the calls after it theirs.
        await log_spend(**settlement.spend)
        try:
            await reconcile_budget(
                settlement.spend["organization_id"], settlement.estimated_cost, settlement.spend["cost_usd"],
            )
        except Exception as e:
            spend = settlement.spend
            kept = bool((spend.get("metadata") or {}).get("raw_prompt_ref"))
            about = error_for_log(e, kept, organization_id=spend["organization_id"])
            logger.error(f"Failed to settle the budget of a call: {about}")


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
        changed = [org_id for org_id in sorted(budget_change) if abs(budget_change[org_id]) >= 0.000001]
        # Quota rows before budget rows, the order check_org_budget locks them in.
        if active_quota_tiers() is not None:
            for org_id in changed:
                await reconcile_org_quota(db, org_id, budget_change[org_id])
        for org_id in changed:
            await db.execute(BUDGET_ADJUST, {"org_id": org_id, "adjustment": budget_change[org_id]})
        try:
            await db.commit()
        except Exception as e:
            raise CommitOutcomeUnknown() from e
