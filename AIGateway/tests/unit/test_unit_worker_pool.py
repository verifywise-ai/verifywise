"""WorkerPool runs jobs in real worker processes with a hard limit."""

import asyncio
import multiprocessing
import os
import time

import pytest

from services.worker_pool import Outcome, PoolResult, WorkerPool, serve, start_worker

_prepared = None


def _handle(payload):
    if payload == "raise":
        raise ValueError("secret text")
    if payload == "slow":
        time.sleep(30)
    if payload == "unpicklable":
        return lambda: 0
    if payload == "die":
        os._exit(1)
    return ("echo", payload)


def _worker_main(conn):
    serve(conn, _handle)


def _prepare():
    global _prepared
    _prepared = "prepared"


def _handle_prepared(_payload):
    return _prepared


def _prepared_worker_main(conn):
    serve(conn, _handle_prepared, prepare=_prepare)


def _raise_on_load():
    raise ValueError("secret text")


class _Unloadable:
    """Pickles in the parent, raises when the worker unpickles it."""

    def __reduce__(self):
        return _raise_on_load, ()


def _new_pool(size=1, target=_worker_main) -> WorkerPool:
    return WorkerPool(
        size,
        "test job",
        start=lambda: start_worker(target),
        idle_wait=lambda: 10.0,
        respawn_delay=lambda: 0.05,
    )


@pytest.fixture
async def pool():
    pool = _new_pool()
    # The worker is up, so a test can compare process ids.
    assert (await pool.run(1, "ready", 5.0)).outcome is Outcome.DONE
    yield pool
    await pool.shutdown()
    assert multiprocessing.active_children() == []


def _pids(pool) -> set[int]:
    return {w.process.pid for w in pool.workers}


async def test_returns_the_handlers_value(pool):
    assert await pool.run(1, "a", 5.0) == PoolResult(Outcome.DONE, ("echo", "a"))


@pytest.mark.parametrize("payload", ["raise", _Unloadable()], ids=["handler", "unpickling"])
async def test_a_job_that_raises_is_reported_and_the_worker_stays(pool, payload):
    before = _pids(pool)
    assert await pool.run(1, payload, 5.0) == PoolResult(Outcome.FAILED)
    assert (await pool.run(1, "a", 5.0)).outcome is Outcome.DONE
    assert _pids(pool) == before


async def test_the_worker_logs_only_the_type_of_a_jobs_exception(capfd):
    # Started here, not in a fixture: capfd's stderr during setup is another file.
    pool = _new_pool()
    try:
        for payload in ("raise", _Unloadable()):
            assert (await pool.run(1, payload, 5.0)).outcome is Outcome.FAILED
    finally:
        await pool.shutdown()
    worker_log = capfd.readouterr().err
    assert worker_log.count("Worker job failed: ValueError") == 2
    assert "secret text" not in worker_log


async def test_a_slow_job_is_stopped_and_its_worker_replaced(pool):
    before = _pids(pool)
    assert (await pool.run(1, "slow", 0.3)).outcome is Outcome.TIMED_OUT
    assert (await pool.run(1, "a", 5.0)).outcome is Outcome.DONE
    assert _pids(pool).isdisjoint(before)


async def test_a_payload_that_cannot_be_sent_leaves_the_worker_usable(pool):
    before = _pids(pool)
    assert (await pool.run(1, lambda: 0, 5.0)).outcome is Outcome.UNSENDABLE
    assert (await pool.run(1, "a", 5.0)).outcome is Outcome.DONE
    assert _pids(pool) == before


async def test_a_payload_nested_too_deep_to_send_leaves_the_worker_usable(pool):
    before = _pids(pool)
    deep: list = []
    for _ in range(100000):
        deep = [deep]
    assert (await pool.run(1, deep, 5.0)).outcome is Outcome.UNSENDABLE_DEEP
    assert (await pool.run(1, "a", 5.0)).outcome is Outcome.DONE
    assert _pids(pool) == before


async def test_an_answer_that_cannot_be_sent_back_is_a_failure(pool):
    before = _pids(pool)
    assert (await pool.run(1, "unpicklable", 5.0)).outcome is Outcome.FAILED
    assert (await pool.run(1, "a", 5.0)).outcome is Outcome.DONE
    assert _pids(pool) == before


async def test_a_worker_that_dies_during_a_job_is_replaced(pool):
    before = _pids(pool)
    assert (await pool.run(1, "die", 5.0)).outcome is Outcome.DIED
    assert (await pool.run(1, "a", 5.0)).outcome is Outcome.DONE
    assert _pids(pool).isdisjoint(before)


async def test_prepare_runs_before_the_worker_is_ready():
    prepared_pool = _new_pool(target=_prepared_worker_main)
    try:
        assert (await prepared_pool.run(1, "x", 5.0)).value == "prepared"
    finally:
        await prepared_pool.shutdown()


def _raise_in_prepare():
    raise ValueError("secret text")


def _failing_worker_main(conn):
    serve(conn, _handle, _raise_in_prepare)


def test_a_worker_that_cannot_get_ready_ends_and_logs_only_the_type(capfd):
    with pytest.raises(EOFError):
        start_worker(_failing_worker_main)
    worker_log = capfd.readouterr().err
    assert "Worker could not get ready: ValueError" in worker_log
    assert "secret text" not in worker_log


async def test_two_pools_do_not_share_workers_and_stop_separately():
    first, second = _new_pool(), _new_pool()
    try:
        results = await asyncio.gather(first.run(1, "a", 5.0), second.run(1, "b", 5.0))
        assert [r.value for r in results] == [("echo", "a"), ("echo", "b")]
        assert _pids(first).isdisjoint(_pids(second))
        await first.shutdown()
        assert (await second.run(1, "c", 5.0)).outcome is Outcome.DONE
    finally:
        await first.shutdown()
        await second.shutdown()
    assert multiprocessing.active_children() == []


async def test_a_call_waiting_for_its_share_is_answered_when_the_pool_stops():
    """The idle worker it would take next is already stopped by then."""
    pool = _new_pool(size=2)
    try:
        assert (await pool.run(1, "a", 5.0)).outcome is Outcome.DONE
        while pool.idle.qsize() < 2:
            await asyncio.sleep(0.02)
        busy = asyncio.create_task(pool.run(1, "slow", 5.0))
        await asyncio.sleep(0.1)
        waiting = asyncio.create_task(pool.run(1, "a", 5.0))
        await asyncio.sleep(0.05)
    finally:
        await pool.shutdown()
    assert (await asyncio.wait_for(busy, 1)).outcome is Outcome.DIED
    assert (await asyncio.wait_for(waiting, 1)).outcome is Outcome.CLOSED
    assert (await pool.run(1, "a", 5.0)).outcome is Outcome.CLOSED
    assert pool.org_shares == {}


async def test_shutdown_during_a_spawn_leaves_no_worker():
    pool = _new_pool(size=2)
    await asyncio.sleep(0.05)  # both spawns are running
    await pool.shutdown()
    assert pool.workers == set()
    assert multiprocessing.active_children() == []
