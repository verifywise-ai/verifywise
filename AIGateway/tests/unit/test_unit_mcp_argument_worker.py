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
    monkeypatch.setattr(worker_mod, "_cooldowns", {})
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
    assert await check_arguments(1, 1, SCHEMA, {"limit": 3}) is None
    assert await check_arguments(1, 1, SCHEMA, {"limit": "x"}) == "$.limit: type 'integer'"
    assert await check_arguments(1, 1, SCHEMA, {}) == "$: required limit"


async def test_not_checked_warning_is_logged_once_in_the_parent(caplog):
    with caplog.at_level("WARNING"):
        assert await check_arguments(1, 501, {"type": 5}, {"a": 1}) is None
        assert await check_arguments(1, 501, {"type": 5}, {"a": 1}) is None
    assert len([r for r in caplog.records if "not checked" in r.getMessage()]) == 1


async def test_slow_check_times_out_and_next_call_gets_a_fresh_worker(monkeypatch):
    assert await check_arguments(1, 2, SCHEMA, {"limit": 1}) is None  # worker ready
    first = _pids()
    monkeypatch.setattr(worker_mod, "ARGUMENT_CHECK_SECONDS", 0.3)
    start = time.monotonic()
    assert await check_arguments(1, 2, SLOW_SCHEMA, SLOW_ARGUMENTS) == TIMED_OUT
    assert time.monotonic() - start < 1.5
    # Tool 2 now cools down; another tool gets the fresh worker.
    assert await check_arguments(1, 12, SCHEMA, {"limit": 1}) is None
    assert _pids().isdisjoint(first)
    await _wait_until(lambda: all(_gone(pid) for pid in first))


async def test_worker_killed_while_idle_is_replaced():
    assert await check_arguments(1, 3, SCHEMA, {"limit": 1}) is None
    (worker,) = worker_mod._pool.workers
    pid = worker.process.pid
    os.kill(pid, signal.SIGKILL)
    await _wait_until(lambda: not worker.process.is_alive())
    assert await check_arguments(1, 3, SCHEMA, {"limit": "x"}) == "$.limit: type 'integer'"
    assert pid not in _pids()


async def test_worker_killed_during_a_check_refuses_it():
    assert await check_arguments(1, 4, SCHEMA, {"limit": 1}) is None
    (pid,) = _pids()
    call = asyncio.create_task(check_arguments(1, 4, SLOW_SCHEMA, SLOW_ARGUMENTS))
    await asyncio.sleep(0.2)
    start = time.monotonic()
    os.kill(pid, signal.SIGKILL)
    assert await call == TIMED_OUT
    assert time.monotonic() - start < 1.0
    assert await check_arguments(1, 4, SCHEMA, {"limit": 1}) is None


async def test_parallel_calls_all_get_their_own_answer(monkeypatch):
    monkeypatch.setenv("MCP_ARGUMENT_CHECK_WORKERS", "2")
    calls = [check_arguments(1, 5, SCHEMA, {"limit": i} if i % 2 else {"limit": str(i)}) for i in range(8)]
    results = await asyncio.gather(*calls)
    for i, result in enumerate(results):
        assert result == (None if i % 2 else "$.limit: type 'integer'")
    # Both workers come up even if the first served every call.
    await _wait_until(lambda: len(worker_mod._pool.workers) == 2)


async def test_cancelled_check_does_not_leak_its_worker():
    assert await check_arguments(1, 6, SCHEMA, {"limit": 1}) is None
    (pid,) = _pids()
    call = asyncio.create_task(check_arguments(1, 6, SLOW_SCHEMA, SLOW_ARGUMENTS))
    await asyncio.sleep(0.2)
    call.cancel()
    with pytest.raises(asyncio.CancelledError):
        await call
    await _wait_until(lambda: _gone(pid))
    assert await check_arguments(1, 6, SCHEMA, {"limit": 1}) is None
    assert len(worker_mod._pool.workers) == 1 and pid not in _pids()


async def test_shutdown_leaves_no_live_child_processes(monkeypatch):
    monkeypatch.setenv("MCP_ARGUMENT_CHECK_WORKERS", "2")
    await asyncio.gather(*(check_arguments(1, 7, SCHEMA, {"limit": 1}) for _ in range(2)))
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
    assert await check_arguments(1, 8, SCHEMA, deep) == "$: arguments nested deeper than 64 levels"
    big = {"limit": 1, "pad": "x" * (1048576 + 1)}
    assert await check_arguments(1, 8, SCHEMA, big) == "$: arguments larger than 1048576 bytes"
    assert await check_arguments(1, 8, {}, {"limit": "x"}) is None
    assert await check_arguments(1, 8, None, {"limit": "x"}) is None
    assert worker_mod._pool is None


@pytest.mark.parametrize("raw, size", [("", 2), ("0", 2), ("-3", 2), ("abc", 2), ("1", 1), ("4", 4)])
async def test_pool_size_from_env(monkeypatch, raw, size):
    monkeypatch.setenv("MCP_ARGUMENT_CHECK_WORKERS", raw)
    assert worker_mod._pool_size() == size


async def test_shutdown_releases_busy_and_waiting_calls():
    assert await check_arguments(1, 9, SCHEMA, {"limit": 1}) is None
    busy = asyncio.create_task(check_arguments(1, 9, SLOW_SCHEMA, SLOW_ARGUMENTS))
    await asyncio.sleep(0.1)
    waiting = asyncio.create_task(check_arguments(1, 9, SCHEMA, {"limit": 1}))
    await asyncio.sleep(0.05)
    await shutdown_argument_workers()
    assert await asyncio.wait_for(asyncio.gather(busy, waiting), 1) == [TIMED_OUT, TIMED_OUT]


def _unavailable_logs(caplog) -> int:
    return len([r for r in caplog.records if "No MCP argument check worker was free" in r.getMessage()])


async def test_no_free_worker_in_time_is_refused_and_the_pool_recovers(monkeypatch, caplog):
    assert await check_arguments(1, 10, SCHEMA, {"limit": 1}) is None  # worker ready
    monkeypatch.setattr(worker_mod, "IDLE_WAIT_SECONDS", 0.2)
    monkeypatch.setattr(worker_mod, "ARGUMENT_CHECK_SECONDS", 0.6)
    busy = asyncio.create_task(check_arguments(1, 10, SLOW_SCHEMA, SLOW_ARGUMENTS))
    await asyncio.sleep(0.05)
    with caplog.at_level("ERROR"):
        for _ in range(2):
            # Another organization, so the wait is on the idle queue, not on
            # organization 1's share.
            start = time.monotonic()
            assert await check_arguments(2, 13, SCHEMA, {"limit": 1}) == UNAVAILABLE
            assert time.monotonic() - start < 1.0
    assert _unavailable_logs(caplog) == 1  # at most once per minute
    assert await busy == TIMED_OUT
    # The timed-out waiters left no getter behind to swallow the replacement.
    monkeypatch.setattr(worker_mod, "IDLE_WAIT_SECONDS", 10.0)
    assert await check_arguments(2, 13, SCHEMA, {"limit": "x"}) == "$.limit: type 'integer'"
    assert worker_mod._pool.idle.qsize() == 1
    assert worker_mod._pool.org_cap == 1  # a pool of one: the share is the pool
    assert worker_mod._pool.org_shares == {}


async def test_spawn_failure_is_refused_in_time_and_the_pool_recovers(monkeypatch, caplog):
    real_start = worker_mod._start_worker

    def failing_start():
        raise RuntimeError("cannot start")

    monkeypatch.setattr(worker_mod, "IDLE_WAIT_SECONDS", 0.2)
    monkeypatch.setattr(worker_mod, "RESPAWN_DELAY_SECONDS", 0.05)
    monkeypatch.setattr(worker_mod, "_start_worker", failing_start)
    with caplog.at_level("ERROR"):
        start = time.monotonic()
        assert await check_arguments(1, 11, SCHEMA, {"limit": 1}) == UNAVAILABLE
        assert time.monotonic() - start < 1.0
    assert _unavailable_logs(caplog) == 1
    monkeypatch.setattr(worker_mod, "_start_worker", real_start)
    monkeypatch.setattr(worker_mod, "IDLE_WAIT_SECONDS", 10.0)
    assert await check_arguments(1, 11, SCHEMA, {"limit": 1}) is None


async def test_one_organization_cannot_take_every_worker(monkeypatch):
    monkeypatch.setenv("MCP_ARGUMENT_CHECK_WORKERS", "2")
    assert await check_arguments(1, 20, SCHEMA, {"limit": 1}) is None
    await _wait_until(lambda: worker_mod._pool.idle.qsize() == 2)
    assert worker_mod._pool.org_cap == 1
    monkeypatch.setattr(worker_mod, "ARGUMENT_CHECK_SECONDS", 1.5)
    monkeypatch.setattr(worker_mod, "IDLE_WAIT_SECONDS", 0.4)
    first = asyncio.create_task(check_arguments(1, 21, SLOW_SCHEMA, SLOW_ARGUMENTS))
    extra = asyncio.create_task(check_arguments(1, 22, SLOW_SCHEMA, SLOW_ARGUMENTS))
    await asyncio.sleep(0.1)
    # Organization 1 holds its whole share; organization 2 still gets a worker.
    start = time.monotonic()
    assert await check_arguments(2, 30, SCHEMA, {"limit": "x"}) == "$.limit: type 'integer'"
    assert time.monotonic() - start < 1.0
    # Organization 1's extra call waited for its own share, within the idle bound.
    assert await extra == UNAVAILABLE
    assert await first == TIMED_OUT
    assert worker_mod._pool.org_shares == {}


async def test_timed_out_tool_cools_down_without_a_worker_and_recovers(monkeypatch):
    assert await check_arguments(1, 40, SCHEMA, {"limit": 1}) is None
    monkeypatch.setattr(worker_mod, "ARGUMENT_CHECK_SECONDS", 0.3)
    monkeypatch.setattr(worker_mod, "COOLDOWN_SECONDS", 0.6)
    assert await check_arguments(1, 40, SLOW_SCHEMA, SLOW_ARGUMENTS) == TIMED_OUT
    pool = worker_mod._pool
    real_run = pool.run

    async def no_worker(*args):
        raise AssertionError("the cool-down must not take a worker")

    monkeypatch.setattr(pool, "run", no_worker)
    start = time.monotonic()
    assert await check_arguments(1, 40, SCHEMA, {"limit": 1}) == TIMED_OUT
    assert time.monotonic() - start < 0.1
    monkeypatch.setattr(pool, "run", real_run)
    assert await check_arguments(1, 41, SCHEMA, {"limit": 1}) is None  # other tools unaffected
    await asyncio.sleep(0.7)
    assert await check_arguments(1, 40, SCHEMA, {"limit": 1}) is None
    assert 40 not in worker_mod._cooldowns


async def test_cooldowns_are_bounded_and_expired_entries_dropped(monkeypatch):
    monkeypatch.setattr(worker_mod, "MAX_COOLDOWNS", 3)
    for tool_id in range(5):
        worker_mod._start_cooldown(tool_id)
    assert list(worker_mod._cooldowns) == [2, 3, 4]
    monkeypatch.setattr(worker_mod, "COOLDOWN_SECONDS", 0.0)
    worker_mod._cooldowns.clear()
    worker_mod._start_cooldown(7)
    worker_mod._start_cooldown(8)  # 7 has expired and is dropped
    assert list(worker_mod._cooldowns) == [8]
