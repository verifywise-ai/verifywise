"""
Regular check of MCP tool definitions, and the notice about what changed.

``run_tool_check`` is called every 10 minutes by the backend's job
``ai_gateway_mcp_tool_check``. It discovers the tools of every approved server
that has a baseline, in all organizations. ``announce`` tells Admins about new
and changed definitions; every discovery calls it, not only this check.
"""

import asyncio
import logging
import time
from collections import deque
from contextlib import asynccontextmanager
from typing import Optional

from sqlalchemy import text

import crud.mcp_tool_definitions as tool_definitions
from database.db import engine, get_db
from services.mcp_proxy_service import run_discovery
from services.mcp_tool_definitions import block_reason, is_example_host
from utils.agent_run_id import shown_tool_name
from utils.notifications import notify_tool_definitions

logger = logging.getLogger(__name__)

CHECK_CONCURRENCY = 5
# As long as Discover tools has: a server that passes there passes here too.
CHECK_SERVER_SECONDS = 25
# To record the attempt; an Admin's discovery may hold the server's row meanwhile.
CHECK_START_SECONDS = 5
# No server starts after this. One that starts just before has 5 s to record the
# attempt, 25 s to list its tools, mcp_proxy_service.CHECK_STORE_SECONDS (30) to
# have them saved and CHECK_RECORD_SECONDS (10) for the outcome and the notice:
# 290 s at most, inside the 300 s the backend's job waits. The servers left over
# are first in line in the next run.
CHECK_RUN_SECONDS = 220

# After a notice about a server, further changes wait this long, unless an
# Admin has decided on everything before.
NOTICE_QUIET_SECONDS = 86_400
NOTICE_MAX_TOOLS = 10

# One run at a time. The one-key form of advisory locks; the log seals use the
# two-key form (9102, ...), which never meets it.
TOOL_CHECK_LOCK_KEY = 9_104_000_027


@asynccontextmanager
async def _run_lock():
    """Yields whether this run got the lock, and holds it until the end.

    It is a session lock, so it lives on one connection that nothing else uses
    meanwhile, and needs no transaction open for minutes. As for any session
    state, a pooler in transaction mode between the gateway and PostgreSQL would
    break it."""
    async with engine.connect() as connection:
        key = {"key": TOOL_CHECK_LOCK_KEY}
        locked = None  # not known
        try:
            result = await connection.execute(text("SELECT pg_try_advisory_lock(:key)"), key)
            locked = bool(result.scalar())
            await connection.commit()
            yield locked
        finally:
            if locked is None:
                # Broken off while asking: the connection may have the lock.
                await connection.invalidate()
            elif locked:
                try:
                    await connection.execute(text("SELECT pg_advisory_unlock(:key)"), key)
                    await connection.commit()
                except BaseException as error:
                    # Also on cancellation: back in the pool the connection could
                    # keep the lock; closed, it cannot.
                    await connection.invalidate()
                    if not isinstance(error, Exception):
                        raise
                    # The work of the run is done, so it does not fail for this.
                    logger.exception("Could not release the MCP tool check lock")


async def _list_candidates() -> list[dict]:
    """Every server the check covers, the longest untried first. The only
    statement here across organizations; the rest is done per organization."""
    async with get_db() as db:
        result = await db.execute(
            text("""
                SELECT s.organization_id, s.id, s.url
                FROM ai_gateway_mcp_servers s
                JOIN organizations o ON o.id = s.organization_id
                WHERE s.is_active
                  AND s.approval_status = 'active'
                  AND s.baseline_at IS NOT NULL
                ORDER BY s.last_tool_check_attempt_at NULLS FIRST, s.id
            """)
        )
        return [dict(row) for row in result.mappings().all()]


async def _check_server(org_id: int, server_id: int, summary: dict) -> None:
    """Check one server and count the outcome. Never raises."""
    try:
        async with asyncio.timeout(CHECK_START_SECONDS), get_db() as db:
            server = await tool_definitions.start_tool_check(db, org_id, server_id)
            await db.commit()
        if server is None:
            return  # deleted, switched off or rejected since the list was read
        result = await run_discovery(org_id, server, CHECK_SERVER_SECONDS, actor_user_id=None)
    except Exception:  # noqa: BLE001 — one server must not stop the others
        logger.exception("MCP tool check failed for server %s of org %s", server_id, org_id)
        summary["failed"] += 1
        return
    summary["checked" if result["status"] == "success" else "failed"] += 1
    if result.get("notice_sent"):
        summary["notices"] += 1


async def run_tool_check() -> dict:
    """Check the servers of all organizations. ``checked`` counts the servers
    whose tools were read, ``failed`` those that could not be checked,
    ``remaining`` those that were not started in time."""
    summary = {
        "status": "ok", "checked": 0, "failed": 0, "skipped_example": 0, "remaining": 0, "notices": 0,
    }
    async with _run_lock() as locked:
        if not locked:
            return {**summary, "status": "busy"}

        deadline = time.monotonic() + CHECK_RUN_SECONDS
        candidates = await _list_candidates()
        waiting = deque(c for c in candidates if not is_example_host(c["url"]))
        summary["skipped_example"] = len(candidates) - len(waiting)

        async def work() -> None:
            while waiting and time.monotonic() < deadline:
                candidate = waiting.popleft()
                await _check_server(candidate["organization_id"], candidate["id"], summary)

        await asyncio.gather(*(work() for _ in range(CHECK_CONCURRENCY)))
        summary["remaining"] = len(waiting)
    return summary


async def announce(
    org_id: int, server: dict, review: dict, *, exclude_user_id: Optional[int]
) -> bool:
    """Tell the organization's Admins, except ``exclude_user_id``, about the
    definitions in ``review["to_announce"]``. Returns whether a notice was sent.

    Each definition is announced once between two approvals. For a day after a
    notice nothing more is sent about the server, unless a decision of an Admin
    left none of its tools waiting for review; what is held back stays unmarked,
    so a later discovery sends it. Only a notice to all Admins starts that day:
    one that leaves out the Admin who ran the discovery may have reached nobody,
    and must not silence the regular check. The marks are committed before the
    notice goes out and stay if sending fails."""
    names = [str(shown_tool_name(tool["tool_name"])) for tool in review["to_announce"]]
    if not names:
        return False

    async with get_db() as db:
        # Under the lock of the server row, so that of two discoveries with the
        # same finding only the first sends.
        locked = await tool_definitions.lock_server(db, org_id, server["id"])
        if locked is None or await tool_definitions.notice_is_recent(
            db, org_id, server["id"], NOTICE_QUIET_SECONDS
        ):
            return False
        # What is waiting now, which may differ from the review by a decision.
        marked = await tool_definitions.mark_announced(
            db, org_id, server["id"], names, start_quiet_period=exclude_user_id is None
        )
        if not marked:
            return False
        await db.commit()

    tools = [
        {
            "name": tool["tool_name"],
            "state": tool["review_state"],
            "held": block_reason(
                tool["review_state"], tool["hold_on_change"], locked["on_tool_change"]
            ) is not None,
        }
        for tool in sorted(marked, key=lambda tool: tool["tool_name"])
    ]
    await notify_tool_definitions(
        org_id,
        exclude_user_id,
        {
            "server_id": server["id"],
            "server_name": server.get("name") or f"#{server['id']}",
            "tools": tools[:NOTICE_MAX_TOOLS],
            "more": max(0, len(tools) - NOTICE_MAX_TOOLS),
        },
    )
    return True
