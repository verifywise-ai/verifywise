"""
Run blocking jobs in spawned worker processes with a hard time limit.

A job that runs over its limit has its worker killed and replaced, so no input
can hold the event loop or a CPU for longer than the limit. The caller gives the
pool a ``start`` function: ``start_worker`` with a module-level target that calls
``serve`` with the job's handler.

Each worker is used by one job at a time: idle workers wait in an
``asyncio.Queue``; waiting for one does not count toward the job's limit, and
ends with ``Outcome.UNAVAILABLE`` after the pool's idle wait. The blocking pipe
calls run on a small thread pool of each pool's own, so the event loop never
blocks on a worker.

A pool is shared by every organization, so one organization holds at most
``size - 1`` workers at a time (its other jobs wait for its own share, within
the same idle wait) and another organization still finds a worker. With a pool
of one worker the organizations take turns, but a long job still delays them all.

Payloads and answers never appear in logs: a failed job is logged by the type of
its exception only.
"""

import asyncio
import logging
import multiprocessing
import signal
import threading
import time
from concurrent.futures import Future, ThreadPoolExecutor
from dataclasses import dataclass
from enum import Enum, auto
from multiprocessing.reduction import ForkingPickler
from typing import Any, Callable, Optional

logger = logging.getLogger("uvicorn")

STOP_GRACE_SECONDS = 0.5

_READY = "ready"


class Outcome(Enum):
    DONE = auto()
    TIMED_OUT = auto()  # over the limit; the worker is replaced
    DIED = auto()  # the worker ended during the job; it is replaced
    CLOSED = auto()  # the pool was shut down
    UNAVAILABLE = auto()  # no worker was free within the idle wait
    UNSENDABLE = auto()  # the payload cannot be pickled
    UNSENDABLE_DEEP = auto()  # the payload is nested too deep to pickle
    FAILED = auto()  # the job raised, or its answer cannot be pickled


@dataclass(frozen=True)
class PoolResult:
    outcome: Outcome
    value: Any = None  # the handler's return value, only for DONE


def serve(
    conn, handle: Callable[[Any], Any], prepare: Optional[Callable[[], None]] = None
) -> None:
    """A worker process's loop: receive a payload, send ``(ok, value)``.

    ``prepare`` runs before the worker reports ready; when it raises, the worker
    ends and the pool tries again. A job that raises, or whose
    payload or answer cannot be pickled or unpickled here, is answered with
    ``(False, None)`` and the loop goes on.
    """
    # Ctrl-C reaches the whole process group; the parent stops its workers.
    signal.signal(signal.SIGINT, signal.SIG_IGN)
    if prepare is not None:
        try:
            prepare()
        except Exception as e:  # its message and traceback could hold data
            logger.error("Worker could not get ready: %s", type(e).__name__)
            return
    conn.send(_READY)
    while True:
        try:
            data = conn.recv_bytes()
        except (EOFError, OSError):
            return
        try:
            # Pickled before anything is written, so a failure leaves the pipe clean.
            answer = ForkingPickler.dumps((True, handle(ForkingPickler.loads(data))))
        except Exception as e:  # never let one job end the loop
            logger.warning("Worker job failed: %s", type(e).__name__)
            answer = ForkingPickler.dumps((False, None))
        conn.send_bytes(answer)


class Worker:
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


def start_worker(target: Callable, startup_seconds: float = 60.0) -> Worker:
    """Spawn one worker running ``target(conn)`` and wait until it is ready (blocking).

    ``target`` is a module-level function that calls ``serve``.
    """
    ctx = multiprocessing.get_context("spawn")
    parent_conn, child_conn = ctx.Pipe()
    process = ctx.Process(target=target, args=(child_conn,), daemon=True)
    process.start()
    # The parent's copy of the child end must go, or a dead worker never
    # gives EOF on the parent end.
    child_conn.close()
    worker = Worker(process, parent_conn)
    try:
        if not parent_conn.poll(startup_seconds) or parent_conn.recv() != _READY:
            raise RuntimeError("worker did not start")
    except BaseException:
        worker.stop()
        raise
    return worker


def _exchange(conn, payload: Any, limit: float) -> PoolResult:
    """Send one job and wait up to ``limit`` seconds for the answer (blocking).

    The payload is pickled before anything is written, so a payload that cannot
    be pickled leaves the worker clean. EOFError and OSError mean the worker died.
    """
    try:
        data = ForkingPickler.dumps(payload)
    except RecursionError:
        return PoolResult(Outcome.UNSENDABLE_DEEP)
    except Exception:
        return PoolResult(Outcome.UNSENDABLE)
    start = time.monotonic()
    conn.send_bytes(data)
    remaining = limit - (time.monotonic() - start)
    if remaining <= 0 or not conn.poll(remaining):
        return PoolResult(Outcome.TIMED_OUT)
    ok, value = conn.recv()
    return PoolResult(Outcome.DONE, value) if ok else PoolResult(Outcome.FAILED)


class _OrgShare:
    """One organization's share of the pool: a semaphore and how many calls
    hold or wait for it, so the entry is dropped when none do."""

    def __init__(self, cap: int):
        self.semaphore = asyncio.Semaphore(cap)
        self.users = 0


class WorkerPool:
    """``label`` names the pool in logs and thread names. ``start`` (blocking)
    returns a ready worker. ``idle_wait`` and ``respawn_delay`` give seconds and
    are read on every use. Create it on a running event loop."""

    def __init__(
        self,
        size: int,
        label: str,
        start: Callable[[], Worker],
        idle_wait: Callable[[], float],
        respawn_delay: Callable[[], float],
    ):
        self.size = size
        self.label = label
        self.start = start
        self.idle_wait = idle_wait
        self.respawn_delay = respawn_delay
        self.org_cap = max(1, size - 1)
        self.org_shares: dict[int, _OrgShare] = {}
        self.idle: asyncio.Queue = asyncio.Queue()
        self.lock = threading.Lock()
        self.workers: set[Worker] = set()  # every live worker, idle or busy
        # Exchanges (one per worker) plus stops and starts of replacements.
        self.threads = ThreadPoolExecutor(
            max_workers=size * 3, thread_name_prefix=label.lower().replace(" ", "-")
        )
        self.tasks: set[asyncio.Task] = set()
        self.closed = False
        for _ in range(size):
            self._spawn_soon()

    def _spawn_soon(self) -> None:
        task = asyncio.get_running_loop().create_task(self._spawn())
        self.tasks.add(task)
        task.add_done_callback(self.tasks.discard)

    def _start_registered(self) -> Optional[Worker]:
        """Start a worker and register it, unless the pool closed meanwhile (blocking)."""
        worker = self.start()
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
                logger.error("Could not start a worker (%s): %s %s", self.label, type(e).__name__, e)
                await asyncio.sleep(self.respawn_delay())
                continue
            if worker is not None:
                self.idle.put_nowait(worker)
            return

    def _replace(self, worker: Worker, in_flight: Optional[Future]) -> None:
        """Stop a worker off the event loop and start a replacement."""
        with self.lock:
            if self.closed:
                return  # shutdown stops it
            self.workers.discard(worker)
            self.threads.submit(worker.stop, in_flight)
        self._spawn_soon()

    async def run(self, org_id: int, payload: Any, limit: float) -> PoolResult:
        """Run one job on a worker for at most ``limit`` seconds."""
        loop = asyncio.get_running_loop()
        deadline = loop.time() + self.idle_wait()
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
                return PoolResult(Outcome.UNAVAILABLE)
            try:
                return await self._run_on_worker(payload, limit, deadline)
            finally:
                share.semaphore.release()
        finally:
            share.users -= 1
            if share.users == 0 and self.org_shares.get(org_id) is share:
                del self.org_shares[org_id]

    async def _run_on_worker(self, payload: Any, limit: float, deadline: float) -> PoolResult:
        loop = asyncio.get_running_loop()
        while True:
            # Waiting for a worker is bounded on its own; the job's limit
            # starts once a worker is taken. On timeout Queue.get removes its
            # getter and passes a worker that just arrived on to the next
            # waiter, so no worker is swallowed.
            try:
                worker = await asyncio.wait_for(self.idle.get(), max(0.0, deadline - loop.time()))
            except asyncio.TimeoutError:
                return PoolResult(Outcome.UNAVAILABLE)
            if worker is None:  # the pool closed: pass the wake-up on
                self.idle.put_nowait(None)
                return PoolResult(Outcome.CLOSED)
            if self.closed:  # shutdown stops this worker, or already has
                return PoolResult(Outcome.CLOSED)
            if worker.process.is_alive():
                break
            self._replace(worker, None)  # died while idle
        future = self.threads.submit(_exchange, worker.conn, payload, limit)
        worker.in_flight = future
        try:
            # The exchange bounds itself; the outer bound covers a send that
            # cannot finish because the worker stopped reading.
            result = await asyncio.wait_for(
                asyncio.wrap_future(future, loop=loop), limit + STOP_GRACE_SECONDS
            )
        except asyncio.CancelledError:
            self._replace(worker, future)
            raise
        except asyncio.TimeoutError:  # a send that never finished
            self._replace(worker, future)
            return PoolResult(Outcome.TIMED_OUT)
        except Exception:  # EOFError, OSError: the worker died
            self._replace(worker, future)
            return PoolResult(Outcome.DIED)
        if result.outcome is Outcome.TIMED_OUT:
            self._replace(worker, future)
            return result
        worker.in_flight = None
        if not self.closed:
            self.idle.put_nowait(worker)
        return result

    def _close(self) -> None:
        """Stop handing out workers and starting new ones (event loop thread)."""
        with self.lock:
            self.closed = True
        for task in list(self.tasks):
            task.cancel()
        self.idle.put_nowait(None)  # wakes callers waiting for an idle worker

    def _stop_all(self) -> None:
        """Stop every worker and wait for pending starts and stops (blocking)."""
        with self.lock:
            workers = list(self.workers)
            self.workers.clear()
        for worker in workers:
            worker.stop(worker.in_flight)
        # Starts still running see the pool closed and stop their own worker;
        # stops already handed over finish before this returns.
        self.threads.shutdown(wait=True)

    async def shutdown(self) -> None:
        """Terminate and join every worker. Running and waiting jobs are answered."""
        self._close()
        await asyncio.get_running_loop().run_in_executor(None, self._stop_all)
        tasks = list(self.tasks)
        for task in tasks:
            task.cancel()
        await asyncio.gather(*tasks, return_exceptions=True)
