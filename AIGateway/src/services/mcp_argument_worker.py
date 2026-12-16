"""
Run MCP tool argument checks in worker processes with a hard time limit.

The schema comes from the upstream MCP server and the arguments from the agent,
so both are hostile, and pure-Python JSON Schema validation has superlinear
paths. ``check_arguments`` runs the cheap checks here, then sends the rest of
``argument_problem`` to a small pool of spawned processes. A check that runs over
``ARGUMENT_CHECK_SECONDS`` is refused and its worker is killed and replaced, so
no input can hold the event loop or a CPU for longer than the limit.

Each worker is used by one request at a time: idle workers wait in an
``asyncio.Queue``; waiting for one does not count toward the limit, and is
refused with ``"$: argument check unavailable"`` after ``IDLE_WAIT_SECONDS``. The
blocking pipe calls run on a small thread pool of this module's own, so the
event loop never blocks on a worker.

The pool is shared by every organization, so one organization holds at most
``pool size - 1`` workers at a time (its other calls wait for its own share,
within the same ``IDLE_WAIT_SECONDS``) and another organization still finds a
worker. With a pool of one worker that share is the whole pool: no fairness is
possible, so run at least two workers. After a check for a tool times out, that
tool's calls are refused at once for ``COOLDOWN_SECONDS`` without taking a
worker, so repeated slow calls cannot keep the pool busy.
"""

import asyncio
import logging
import multiprocessing
import os
import signal
import threading
import time
from concurrent.futures import Future, ThreadPoolExecutor
from multiprocessing.reduction import ForkingPickler
from typing import Any, Optional

from services import mcp_argument_schema as schema_checks

logger = logging.getLogger("uvicorn")

ARGUMENT_CHECK_SECONDS = 2.0
IDLE_WAIT_SECONDS = 10.0
UNAVAILABLE_LOG_SECONDS = 60.0
DEFAULT_WORKERS = 2
STOP_GRACE_SECONDS = 0.5
STARTUP_SECONDS = 60.0
RESPAWN_DELAY_SECONDS = 1.0
COOLDOWN_SECONDS = 30.0
MAX_COOLDOWNS = 10000

TIMED_OUT = "$: argument check timed out"
TOO_DEEP = "$: argument check too deep"
FAILED = "$: argument check failed"
UNAVAILABLE = "$: argument check unavailable"

_READY = "ready"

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


def _worker_main(conn) -> None:
    """Worker loop: receive ``(tool_id, schema, arguments)``, send ``(problem, warning)``."""
    # Ctrl-C reaches the whole process group; the parent stops its workers.
    signal.signal(signal.SIGINT, signal.SIG_IGN)
    conn.send(_READY)
    while True:
        try:
            _tool_id, schema, arguments = conn.recv()
        except (EOFError, OSError):
            return
        try:
            result = schema_checks.validate_arguments(schema, arguments)
        except RecursionError:
            result = (TOO_DEEP, None)
        except Exception as e:  # never let one call end the loop
            result = (FAILED, f"argument check raised {type(e).__name__}")
        conn.send(result)


def _pool_size() -> int:
    raw = os.environ.get("MCP_ARGUMENT_CHECK_WORKERS", "")
    try:
        size = int(raw)
    except ValueError:
        return DEFAULT_WORKERS
    return size if size >= 1 else DEFAULT_WORKERS


class _Worker:
    def __init__(self, process, conn):
        self.process = process
        self.conn = conn
        self.in_flight: Optional[Future] = None

    def stop(self, in_flight: Optional[Future] = None) -> None:
        """Terminate, kill if still alive after the grace period, join, close.

        ``in_flight`` is a pipe exchange still running on a thread; it ends once
        the process is gone (the pipe breaks), and the pipe is closed only after
        it, so no thread reads a closed or reused descriptor.
        """
        if self.process.is_alive():
            self.process.terminate()
            self.process.join(STOP_GRACE_SECONDS)
            if self.process.is_alive():
                self.process.kill()
        self.process.join()
        if in_flight is not None:
            try:
                in_flight.result()
            except BaseException:  # noqa: BLE001 - the exchange's outcome no longer matters
                pass
        self.conn.close()
        self.process.close()


def _start_worker() -> _Worker:
    """Spawn one worker and wait until it has imported the checker (blocking)."""
    ctx = multiprocessing.get_context("spawn")
    parent_conn, child_conn = ctx.Pipe()
    process = ctx.Process(target=_worker_main, args=(child_conn,), daemon=True)
    process.start()
    # The parent's copy of the child end must go, or a dead worker never
    # gives EOF on the parent end.
    child_conn.close()
    worker = _Worker(process, parent_conn)
    try:
        if not parent_conn.poll(STARTUP_SECONDS) or parent_conn.recv() != _READY:
            raise RuntimeError("worker did not start")
    except BaseException:
        worker.stop()
        raise
    return worker


# _exchange results that are not an answer from the worker.
_NO_ANSWER = "no answer"
_UNSENDABLE_DEEP = "unsendable: too deep"
_UNSENDABLE = "unsendable"


def _exchange(conn, payload, limit: float):
    """Send one request and wait up to ``limit`` seconds for the answer (blocking).

    The payload is pickled before anything is written, so a payload that cannot
    be pickled leaves the worker clean. EOFError and OSError mean the worker died.
    """
    try:
        data = ForkingPickler.dumps(payload)
    except RecursionError:
        return _UNSENDABLE_DEEP
    except Exception:
        return _UNSENDABLE
    start = time.monotonic()
    conn.send_bytes(data)
    remaining = limit - (time.monotonic() - start)
    if remaining <= 0 or not conn.poll(remaining):
        return _NO_ANSWER
    return conn.recv()


class _OrgShare:
    """One organization's share of the pool: a semaphore and how many calls
    hold or wait for it, so the entry is dropped when none do."""

    def __init__(self, cap: int):
        self.semaphore = asyncio.Semaphore(cap)
        self.users = 0


class _Pool:
    def __init__(self, size: int):
        self.size = size
        self.org_cap = max(1, size - 1)
        self.org_shares: dict[int, _OrgShare] = {}
        self.idle: asyncio.Queue = asyncio.Queue()
        self.lock = threading.Lock()
        self.workers: set[_Worker] = set()  # every live worker, idle or busy
        # Exchanges (one per worker) plus stops and starts of replacements.
        self.threads = ThreadPoolExecutor(
            max_workers=size * 3, thread_name_prefix="mcp-argument-check"
        )
        self.tasks: set[asyncio.Task] = set()
        self.closed = False
        for _ in range(size):
            self._spawn_soon()

    def _spawn_soon(self) -> None:
        task = asyncio.get_running_loop().create_task(self._spawn())
        self.tasks.add(task)
        task.add_done_callback(self.tasks.discard)

    def _start_registered(self) -> Optional[_Worker]:
        """Start a worker and register it, unless the pool closed meanwhile (blocking)."""
        worker = _start_worker()
        with self.lock:
            if not self.closed:
                self.workers.add(worker)
                return worker
        worker.stop()
        return None

    async def _spawn(self) -> None:
        loop = asyncio.get_running_loop()
        while not self.closed:
            try:
                worker = await loop.run_in_executor(self.threads, self._start_registered)
            except Exception as e:
                logger.error("Could not start an MCP argument check worker: %s", e)
                await asyncio.sleep(RESPAWN_DELAY_SECONDS)
                continue
            if worker is not None:
                self.idle.put_nowait(worker)
            return

    def _replace(self, worker: _Worker, in_flight: Optional[Future]) -> None:
        """Stop a worker off the event loop and start a replacement."""
        with self.lock:
            if self.closed:
                return  # shutdown stops it
            self.workers.discard(worker)
            self.threads.submit(worker.stop, in_flight)
        self._spawn_soon()

    async def run(self, org_id: int, tool_id: int, payload) -> tuple[Optional[str], Optional[str]]:
        loop = asyncio.get_running_loop()
        deadline = loop.time() + IDLE_WAIT_SECONDS
        share = self.org_shares.get(org_id)
        if share is None:
            share = self.org_shares[org_id] = _OrgShare(self.org_cap)
        share.users += 1
        try:
            # Waiting for the organization's share counts toward the same
            # idle-wait bound as waiting for a worker.
            try:
                await asyncio.wait_for(
                    share.semaphore.acquire(), max(0.0, deadline - loop.time())
                )
            except asyncio.TimeoutError:
                _log_unavailable()
                return UNAVAILABLE, None
            try:
                return await self._run_on_worker(tool_id, payload, deadline)
            finally:
                share.semaphore.release()
        finally:
            share.users -= 1
            if share.users == 0 and self.org_shares.get(org_id) is share:
                del self.org_shares[org_id]

    async def _run_on_worker(
        self, tool_id: int, payload, deadline: float
    ) -> tuple[Optional[str], Optional[str]]:
        loop = asyncio.get_running_loop()
        while True:
            # Waiting for a worker is bounded on its own; the check's limit
            # starts once a worker is taken. On timeout Queue.get removes its
            # getter and passes a worker that just arrived on to the next
            # waiter, so no worker is swallowed.
            try:
                worker = await asyncio.wait_for(self.idle.get(), max(0.0, deadline - loop.time()))
            except asyncio.TimeoutError:
                _log_unavailable()
                return UNAVAILABLE, None
            if worker is None:  # the pool closed: pass the wake-up on
                self.idle.put_nowait(None)
                return TIMED_OUT, None
            if worker.process.is_alive():
                break
            self._replace(worker, None)  # died while idle
        future = self.threads.submit(_exchange, worker.conn, payload, ARGUMENT_CHECK_SECONDS)
        worker.in_flight = future
        try:
            # The exchange bounds itself; the outer bound covers a send that
            # cannot finish because the worker stopped reading.
            result = await asyncio.wait_for(
                asyncio.wrap_future(future, loop=loop),
                ARGUMENT_CHECK_SECONDS + STOP_GRACE_SECONDS,
            )
        except asyncio.CancelledError:
            self._replace(worker, future)
            raise
        except asyncio.TimeoutError:  # a send that never finished
            self._replace(worker, future)
            _start_cooldown(tool_id)
            return TIMED_OUT, None
        except Exception:  # EOFError, OSError: the worker died
            self._replace(worker, future)
            return TIMED_OUT, None
        if result == _NO_ANSWER:
            self._replace(worker, future)
            _start_cooldown(tool_id)
            return TIMED_OUT, None
        worker.in_flight = None
        if not self.closed:
            self.idle.put_nowait(worker)
        if result == _UNSENDABLE_DEEP:
            return TOO_DEEP, None
        if result == _UNSENDABLE:
            return FAILED, "arguments or schema cannot be sent to the worker"
        return result

    def close(self) -> None:
        """Stop handing out workers and starting new ones (event loop thread)."""
        with self.lock:
            self.closed = True
        for task in list(self.tasks):
            task.cancel()
        self.idle.put_nowait(None)  # wakes callers waiting for an idle worker

    def stop_all(self) -> None:
        """Stop every worker and wait for pending starts and stops (blocking)."""
        with self.lock:
            workers = list(self.workers)
            self.workers.clear()
        for worker in workers:
            worker.stop(worker.in_flight)
        # Starts still running see the pool closed and stop their own worker;
        # stops already handed over finish before this returns.
        self.threads.shutdown(wait=True)


_pool: Optional[_Pool] = None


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
        _pool = _Pool(_pool_size())
    problem, warning = await _pool.run(org_id, tool_id, (tool_id, schema, arguments))
    schema_checks.warn_not_checked(tool_id, warning)
    return problem


async def shutdown_argument_workers() -> None:
    """Terminate and join every worker (app shutdown)."""
    global _pool
    pool, _pool = _pool, None
    if pool is None:
        return
    pool.close()
    await asyncio.get_running_loop().run_in_executor(None, pool.stop_all)
    tasks = list(pool.tasks)
    for task in tasks:
        task.cancel()
    await asyncio.gather(*tasks, return_exceptions=True)
