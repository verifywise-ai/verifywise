"""
Run MCP tool argument checks in worker processes with a hard time limit.

The schema comes from the upstream MCP server and the arguments from the agent,
so both are hostile, and pure-Python JSON Schema validation has superlinear
paths. ``check_arguments`` runs the cheap checks here, then sends the rest of
``argument_problem`` to a small pool of spawned processes. A check that runs over
``ARGUMENT_CHECK_SECONDS`` is refused and its worker is killed and replaced, so
no input can hold the event loop or a CPU for longer than the limit.

The processes, the limit and the fairness between organizations are those of
``worker_pool.WorkerPool``. Waiting for a worker does not count toward the limit,
and is refused with ``"$: argument check unavailable"`` after
``IDLE_WAIT_SECONDS``.

One organization holds at most ``pool size - 1`` workers at a time, so run at
least two. After a check for a tool times out, that tool's calls are refused at
once for ``COOLDOWN_SECONDS`` without taking a worker, so repeated slow calls
cannot keep the pool busy.
"""

import logging
import os
import time
from typing import Any, Optional

from services import mcp_argument_schema as schema_checks
from services.worker_pool import Outcome, Worker, WorkerPool, serve, start_worker

logger = logging.getLogger("uvicorn")

ARGUMENT_CHECK_SECONDS = 2.0
IDLE_WAIT_SECONDS = 10.0
UNAVAILABLE_LOG_SECONDS = 60.0
DEFAULT_WORKERS = 2
STARTUP_SECONDS = 60.0
RESPAWN_DELAY_SECONDS = 1.0
COOLDOWN_SECONDS = 30.0
MAX_COOLDOWNS = 10000

TIMED_OUT = "$: argument check timed out"
TOO_DEEP = "$: argument check too deep"
FAILED = "$: argument check failed"
UNAVAILABLE = "$: argument check unavailable"

_last_unavailable_log: Optional[float] = None

# tool id -> monotonic time its cool-down ends. Insertion order is expiry
# order, since every entry lasts COOLDOWN_SECONDS.
_cooldowns: dict[int, float] = {}


def _cooling_down(tool_id: int) -> bool:
    until = _cooldowns.get(tool_id)
    if until is None:
        return False
    if time.monotonic() < until:
        return True
    del _cooldowns[tool_id]
    return False


def _start_cooldown(tool_id: int) -> None:
    """Refuse this tool's calls for COOLDOWN_SECONDS; drop expired entries."""
    now = time.monotonic()
    for key in [k for k, until in _cooldowns.items() if until <= now]:
        del _cooldowns[key]
    _cooldowns.pop(tool_id, None)
    while len(_cooldowns) >= MAX_COOLDOWNS:
        del _cooldowns[next(iter(_cooldowns))]  # the one that ends first
    _cooldowns[tool_id] = now + COOLDOWN_SECONDS
    logger.warning(
        "MCP argument check for tool %s timed out: its calls are refused for %.0f s",
        tool_id,
        COOLDOWN_SECONDS,
    )


def _log_unavailable() -> None:
    """Error log when no worker was free in time, at most once per minute."""
    global _last_unavailable_log
    now = time.monotonic()
    if _last_unavailable_log is not None and now - _last_unavailable_log < UNAVAILABLE_LOG_SECONDS:
        return
    _last_unavailable_log = now
    logger.error(
        "No MCP argument check worker was free within %.0f s: calls are refused", IDLE_WAIT_SECONDS
    )


def _check(payload) -> tuple[Optional[str], Optional[str]]:
    """In the worker: ``(tool_id, schema, arguments)`` to ``(problem, warning)``."""
    _tool_id, schema, arguments = payload
    try:
        return schema_checks.validate_arguments(schema, arguments)
    except RecursionError:
        return TOO_DEEP, None
    except Exception as e:
        return FAILED, f"argument check raised {type(e).__name__}"


def _worker_main(conn) -> None:
    serve(conn, _check)


def _pool_size() -> int:
    raw = os.environ.get("MCP_ARGUMENT_CHECK_WORKERS", "")
    try:
        size = int(raw)
    except ValueError:
        return DEFAULT_WORKERS
    return size if size >= 1 else DEFAULT_WORKERS


def _start_worker() -> Worker:
    """Spawn one worker and wait until it has imported the checker (blocking)."""
    return start_worker(_worker_main, STARTUP_SECONDS)


def _new_pool() -> WorkerPool:
    return WorkerPool(
        _pool_size(),
        "MCP argument check",
        start=lambda: _start_worker(),
        idle_wait=lambda: IDLE_WAIT_SECONDS,
        respawn_delay=lambda: RESPAWN_DELAY_SECONDS,
    )


async def _run_check(
    pool: WorkerPool, org_id: int, tool_id: int, schema: Any, arguments: Any
) -> tuple[Optional[str], Optional[str]]:
    """Run the check on a worker and return ``(problem, warning)``."""
    result = await pool.run(org_id, (tool_id, schema, arguments), ARGUMENT_CHECK_SECONDS)
    outcome = result.outcome
    if outcome is Outcome.DONE:
        return result.value
    if outcome is Outcome.TIMED_OUT:
        _start_cooldown(tool_id)
        return TIMED_OUT, None
    if outcome in (Outcome.DIED, Outcome.CLOSED):  # not the tool's doing: no cool-down
        return TIMED_OUT, None
    if outcome is Outcome.UNAVAILABLE:
        _log_unavailable()
        return UNAVAILABLE, None
    if outcome is Outcome.UNSENDABLE_DEEP:
        return TOO_DEEP, None
    if outcome is Outcome.UNSENDABLE:
        return FAILED, "arguments or schema cannot be sent to the worker"
    return FAILED, "argument check raised an error"


_pool: Optional[WorkerPool] = None


async def check_arguments(org_id: int, tool_id: int, schema: Any, arguments: Any) -> Optional[str]:
    """Return ``"{path}: {what failed}"`` or None when valid or not checked.

    A check that does not finish within ``ARGUMENT_CHECK_SECONDS``, or whose
    worker dies, is refused with ``"$: argument check timed out"``; after a
    time-out the tool's calls get the same answer for ``COOLDOWN_SECONDS``
    without taking a worker. ``org_id`` is the calling key's organization,
    for its share of the pool.
    """
    global _pool
    done, problem = schema_checks.cheap_problem(schema, arguments)
    if done:
        return problem
    if _cooling_down(tool_id):
        return TIMED_OUT
    if _pool is None:
        _pool = _new_pool()
    problem, warning = await _run_check(_pool, org_id, tool_id, schema, arguments)
    schema_checks.warn_not_checked(tool_id, warning)
    return problem


async def shutdown_argument_workers() -> None:
    """Terminate and join every worker (app shutdown)."""
    global _pool
    pool, _pool = _pool, None
    if pool is not None:
        await pool.shutdown()
