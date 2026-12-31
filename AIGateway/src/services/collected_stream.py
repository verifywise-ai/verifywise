"""
A streamed answer that is collected first, because it must be checked as a whole.

respond() answers the caller once the work is done, and keeps the connection open
while it takes long. The chunks themselves are the matter of services/chat_chunks.py.
"""

import asyncio
from contextlib import asynccontextmanager
from typing import AsyncIterator, Awaitable, Callable, Iterable, Optional

from fastapi import Request
from fastapi.responses import Response, StreamingResponse

from services.detached import finish_detached

# How long the caller waits for a status code, then for each sign of life.
CHECK_WAIT_SECONDS = 15
_COMMENT = ": checking\n\n"


async def respond(
    work: Awaitable[list[bytes | str]],
    error_event: Callable[[Exception], str | bytes],
    request: Optional[Request] = None,
) -> Response:
    """The events that work returns, as a stream.

    Work done within CHECK_WAIT_SECONDS can still fail with a status code: its
    exception is raised. Otherwise the stream starts with comments, which clients
    skip, and an exception becomes error_event(exception).

    A caller who leaves ends the work: it is cancelled and waited for. Before the
    stream has started only the request can tell. Work has always begun when this
    returns or raises, so it can settle its call in a finally of its own."""

    async def run() -> list[bytes | str]:
        return await work

    task = asyncio.Task(run(), loop=asyncio.get_running_loop(), eager_start=True)
    # An error nobody waits for any more would be logged, and may quote the answer.
    task.add_done_callback(lambda done: done.cancelled() or done.exception())
    try:
        async with _caller_leaves(request) as left:
            await asyncio.wait({task, left}, timeout=CHECK_WAIT_SECONDS, return_when=asyncio.FIRST_COMPLETED)
            if left.done() and not task.done():
                await finish_detached(_end(task))
                return Response(status_code=499)  # nobody reads it
    except BaseException:
        await finish_detached(_end(task))
        raise
    if task.done():
        return StreamingResponse(_replay(task.result()), media_type="text/event-stream")
    return _WaitingStream(task, error_event)


class _WaitingStream(StreamingResponse):
    """Comments until the work is done, then its events. The work ends with it,
    also when the caller left before anything was sent."""

    def __init__(self, task: asyncio.Task, error_event: Callable[[Exception], str | bytes]) -> None:
        super().__init__(_wait_for(task, error_event), media_type="text/event-stream")
        self._task = task

    async def __call__(self, scope, receive, send) -> None:
        try:
            await super().__call__(scope, receive, send)
        finally:
            await finish_detached(_end(self._task))


async def _replay(events: Iterable[bytes | str]) -> AsyncIterator[bytes | str]:
    for event in events:
        yield event


async def _wait_for(task: asyncio.Task, error_event: Callable) -> AsyncIterator[bytes | str]:
    while not task.done():
        yield _COMMENT
        await asyncio.wait({task}, timeout=CHECK_WAIT_SECONDS)
    try:
        events = task.result()
    except Exception as e:
        events = [error_event(e)]
    for event in events:
        yield event


async def _end(task: asyncio.Task) -> None:
    task.cancel()
    await asyncio.wait({task})


@asynccontextmanager
async def _caller_leaves(request: Optional[Request]) -> AsyncIterator[asyncio.Task]:
    """A task that is done once the caller has gone, never without a request."""

    async def listen() -> None:
        if request is None:
            await asyncio.Event().wait()
        while (await request.receive())["type"] != "http.disconnect":
            pass

    listening = asyncio.create_task(listen())
    try:
        yield listening
    finally:
        listening.cancel()
        await asyncio.wait({listening})
