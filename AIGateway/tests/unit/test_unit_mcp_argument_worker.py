"""check_arguments runs argument checks in real worker processes with a hard limit."""

import asyncio
import multiprocessing
import os
import signal
import time

import pytest

from services import mcp_argument_worker as worker_mod
from services.mcp_argument_worker import (
    TIMED_OUT,
    UNAVAILABLE,
    check_arguments,
    shutdown_argument_workers,
)

SCHEMA = {"type": "object", "properties": {"limit": {"type": "integer"}}, "required": ["limit"]}
# About 6 s in-process: 20 allOf branches each walk 100k items.
SLOW_SCHEMA = {"allOf": [{"items": {"type": "integer"}}] * 20}
SLOW_ARGUMENTS = [0] * 100000


@pytest.fixture(autouse=True)
async def _workers(monkeypatch):
    monkeypatch.setenv("MCP_ARGUMENT_CHECK_WORKERS", "1")
    monkeypatch.setattr(worker_mod, "_last_unavailable_log", None)
    yield
    await shutdown_argument_workers()
    assert multiprocessing.active_children() == []


def _pids() -> set[int]:
    return {w.process.pid for w in worker_mod._pool.workers}


def _gone(pid: int) -> bool:
    try:
        os.kill(pid, 0)
    except ProcessLookupError:
        return True
    return False


async def _wait_until(condition, seconds: float = 10.0) -> None:
    end = time.monotonic() + seconds
    while not condition():
        assert time.monotonic() < end, "condition not met in time"
        await asyncio.sleep(0.02)


async def test_valid_call_and_schema_failure():
    assert await check_arguments(1, SCHEMA, {"limit": 3}) is None
    assert await check_arguments(1, SCHEMA, {"limit": "x"}) == "$.limit: type 'integer'"
    assert await check_arguments(1, SCHEMA, {}) == "$: required limit"


async def test_not_checked_warning_is_logged_once_in_the_parent(caplog):
    with caplog.at_level("WARNING"):
        assert await check_arguments(501, {"type": 5}, {"a": 1}) is None
        assert await check_arguments(501, {"type": 5}, {"a": 1}) is None
    assert len([r for r in caplog.records if "not checked" in r.getMessage()]) == 1


async def test_slow_check_times_out_and_next_call_gets_a_fresh_worker(monkeypatch):
    assert await check_arguments(2, SCHEMA, {"limit": 1}) is None  # worker ready
    first = _pids()
    monkeypatch.setattr(worker_mod, "ARGUMENT_CHECK_SECONDS", 0.3)
    start = time.monotonic()
    assert await check_arguments(2, SLOW_SCHEMA, SLOW_ARGUMENTS) == TIMED_OUT
    assert time.monotonic() - start < 1.5
    assert await check_arguments(2, SCHEMA, {"limit": 1}) is None
    assert _pids().isdisjoint(first)
    await _wait_until(lambda: all(_gone(pid) for pid in first))


async def test_worker_killed_while_idle_is_replaced():
    assert await check_arguments(3, SCHEMA, {"limit": 1}) is None
    (worker,) = worker_mod._pool.workers
    pid = worker.process.pid
    os.kill(pid, signal.SIGKILL)
    await _wait_until(lambda: not worker.process.is_alive())
    assert await check_arguments(3, SCHEMA, {"limit": "x"}) == "$.limit: type 'integer'"
    assert pid not in _pids()


async def test_worker_killed_during_a_check_refuses_it():
    assert await check_arguments(4, SCHEMA, {"limit": 1}) is None
    (pid,) = _pids()
    call = asyncio.create_task(check_arguments(4, SLOW_SCHEMA, SLOW_ARGUMENTS))
    await asyncio.sleep(0.2)
    start = time.monotonic()
    os.kill(pid, signal.SIGKILL)
    assert await call == TIMED_OUT
    assert time.monotonic() - start < 1.0
    assert await check_arguments(4, SCHEMA, {"limit": 1}) is None


async def test_parallel_calls_all_get_their_own_answer(monkeypatch):
    monkeypatch.setenv("MCP_ARGUMENT_CHECK_WORKERS", "2")
    calls = [check_arguments(5, SCHEMA, {"limit": i} if i % 2 else {"limit": str(i)}) for i in range(8)]
    results = await asyncio.gather(*calls)
    for i, result in enumerate(results):
        assert result == (None if i % 2 else "$.limit: type 'integer'")
    # Both workers come up even if the first served every call.
    await _wait_until(lambda: len(worker_mod._pool.workers) == 2)


async def test_cancelled_check_does_not_leak_its_worker():
    assert await check_arguments(6, SCHEMA, {"limit": 1}) is None
    (pid,) = _pids()
    call = asyncio.create_task(check_arguments(6, SLOW_SCHEMA, SLOW_ARGUMENTS))
    await asyncio.sleep(0.2)
    call.cancel()
    with pytest.raises(asyncio.CancelledError):
        await call
    await _wait_until(lambda: _gone(pid))
    assert await check_arguments(6, SCHEMA, {"limit": 1}) is None
    assert len(worker_mod._pool.workers) == 1 and pid not in _pids()


async def test_shutdown_leaves_no_live_child_processes(monkeypatch):
    monkeypatch.setenv("MCP_ARGUMENT_CHECK_WORKERS", "2")
    await asyncio.gather(*(check_arguments(7, SCHEMA, {"limit": 1}) for _ in range(2)))
    await _wait_until(lambda: len(worker_mod._pool.workers) == 2)
    pids = _pids()
    await shutdown_argument_workers()
    assert worker_mod._pool is None
    assert multiprocessing.active_children() == []
    assert all(_gone(pid) for pid in pids)


async def test_cheap_checks_refuse_without_starting_a_worker():
    deep = 1
    for _ in range(70):
        deep = [deep]
    assert await check_arguments(8, SCHEMA, deep) == "$: arguments nested deeper than 64 levels"
    big = {"limit": 1, "pad": "x" * (1048576 + 1)}
    assert await check_arguments(8, SCHEMA, big) == "$: arguments larger than 1048576 bytes"
    assert await check_arguments(8, {}, {"limit": "x"}) is None
    assert await check_arguments(8, None, {"limit": "x"}) is None
    assert worker_mod._pool is None


@pytest.mark.parametrize("raw, size", [("", 2), ("0", 2), ("-3", 2), ("abc", 2), ("1", 1), ("4", 4)])
async def test_pool_size_from_env(monkeypatch, raw, size):
    monkeypatch.setenv("MCP_ARGUMENT_CHECK_WORKERS", raw)
    assert worker_mod._pool_size() == size


async def test_shutdown_releases_busy_and_waiting_calls():
    assert await check_arguments(9, SCHEMA, {"limit": 1}) is None
    busy = asyncio.create_task(check_arguments(9, SLOW_SCHEMA, SLOW_ARGUMENTS))
    await asyncio.sleep(0.1)
    waiting = asyncio.create_task(check_arguments(9, SCHEMA, {"limit": 1}))
    await asyncio.sleep(0.05)
    await shutdown_argument_workers()
    assert await asyncio.wait_for(asyncio.gather(busy, waiting), 1) == [TIMED_OUT, TIMED_OUT]


def _unavailable_logs(caplog) -> int:
    return len([r for r in caplog.records if "No MCP argument check worker was free" in r.getMessage()])


async def test_no_free_worker_in_time_is_refused_and_the_pool_recovers(monkeypatch, caplog):
    assert await check_arguments(10, SCHEMA, {"limit": 1}) is None  # worker ready
    monkeypatch.setattr(worker_mod, "IDLE_WAIT_SECONDS", 0.2)
    monkeypatch.setattr(worker_mod, "ARGUMENT_CHECK_SECONDS", 0.6)
    busy = asyncio.create_task(check_arguments(10, SLOW_SCHEMA, SLOW_ARGUMENTS))
    await asyncio.sleep(0.05)
    with caplog.at_level("ERROR"):
        for _ in range(2):
            start = time.monotonic()
            assert await check_arguments(10, SCHEMA, {"limit": 1}) == UNAVAILABLE
            assert time.monotonic() - start < 1.0
    assert _unavailable_logs(caplog) == 1  # at most once per minute
    assert await busy == TIMED_OUT
    # The timed-out waiters left no getter behind to swallow the replacement.
    monkeypatch.setattr(worker_mod, "IDLE_WAIT_SECONDS", 10.0)
    assert await check_arguments(10, SCHEMA, {"limit": "x"}) == "$.limit: type 'integer'"
    assert worker_mod._pool.idle.qsize() == 1


async def test_spawn_failure_is_refused_in_time_and_the_pool_recovers(monkeypatch, caplog):
    real_start = worker_mod._start_worker

    def failing_start():
        raise RuntimeError("cannot start")

    monkeypatch.setattr(worker_mod, "IDLE_WAIT_SECONDS", 0.2)
    monkeypatch.setattr(worker_mod, "RESPAWN_DELAY_SECONDS", 0.05)
    monkeypatch.setattr(worker_mod, "_start_worker", failing_start)
    with caplog.at_level("ERROR"):
        start = time.monotonic()
        assert await check_arguments(11, SCHEMA, {"limit": 1}) == UNAVAILABLE
        assert time.monotonic() - start < 1.0
    assert _unavailable_logs(caplog) == 1
    monkeypatch.setattr(worker_mod, "_start_worker", real_start)
    monkeypatch.setattr(worker_mod, "IDLE_WAIT_SECONDS", 10.0)
    assert await check_arguments(11, SCHEMA, {"limit": 1}) is None
