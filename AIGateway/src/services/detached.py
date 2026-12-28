"""Accounting that must finish although the call it belongs to was cancelled."""

import asyncio
import time
from typing import Optional

# Accounting still running after its response task ended: of streams, and of
# calls whose log text is still being redacted. The set keeps each task
# referenced until it is done.
_stream_accounting: set[asyncio.Task] = set()


def start_detached(work) -> asyncio.Task:
    """Run accounting in a task of its own, which wait_for_stream_accounting
    waits for."""
    task = asyncio.ensure_future(work)
    _stream_accounting.add(task)
    task.add_done_callback(_stream_accounting.discard)
    return task


async def finish_detached(work) -> None:
    """Run a stream's accounting to the end even if the response task is
    cancelled, as it is when the client disconnects: the cancellation reaches
    every await in the generator's cleanup, so the writes run in a task of
    their own."""
    await asyncio.shield(start_detached(work))


async def wait_for_stream_accounting(timeout: Optional[float] = None) -> bool:
    """Wait for stream accounting that outlived its response (shutdown, tests).

    Returns False if some is still running after `timeout` seconds. The tasks
    are left running, never cancelled: a half-written settlement is worse
    than a late one.
    """
    deadline = None if timeout is None else time.monotonic() + timeout
    while _stream_accounting:
        remaining = None if deadline is None else deadline - time.monotonic()
        if remaining is not None and remaining <= 0:
            return False
        await asyncio.wait(list(_stream_accounting), timeout=remaining)
    return True
