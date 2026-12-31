"""Streams collected for a check (services/collected_stream.py): what is sent
while the caller waits. The wait is a module constant the tests patch, so nothing
sleeps for real."""

import asyncio
import os
import sys

import pytest
from fastapi import HTTPException

sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "src"))

from services import collected_stream  # noqa: E402
from services.collected_stream import respond  # noqa: E402

COMMENT = b": checking\n\n"


@pytest.fixture
def no_wait(monkeypatch):
    """Work that is not done at once is waited for with comments."""
    monkeypatch.setattr(collected_stream, "CHECK_WAIT_SECONDS", 0)


class Client:
    """The caller's end of a response."""

    def __init__(self):
        self.sent, self.gone = [], asyncio.Event()
        self.comment = asyncio.Event()

    async def receive(self):
        await self.gone.wait()
        return {"type": "http.disconnect"}

    async def send(self, message):
        self.sent.append(message)
        if message.get("body") == COMMENT:
            self.comment.set()
        await asyncio.sleep(0)

    async def read(self, response):
        await response({"type": "http", "asgi": {"spec_version": "2.3"}}, self.receive, self.send)
        return b"".join(message.get("body", b"") for message in self.sent)


class Work:
    """Work that waits until it is told how to end."""

    def __init__(self):
        self.end = asyncio.get_running_loop().create_future()
        self.started = self.cancelled = self.closed = False

    async def run(self):
        self.started = True
        try:
            return await self.end
        except asyncio.CancelledError:
            self.cancelled = True
            await asyncio.sleep(0)  # what a settlement does
            self.closed = True
            raise


def _error(error):
    return f"error: {type(error).__name__}\n\n"


async def _done(result):
    return result


async def test_work_done_in_time_is_sent_without_a_comment():
    response = await respond(_done(["a\n\n", b"b\n\n"]), _error)
    assert response.media_type == "text/event-stream"
    assert await Client().read(response) == b"a\n\nb\n\n"


async def test_an_error_in_time_is_raised():
    async def fails():
        raise HTTPException(status_code=400, detail="no")

    with pytest.raises(HTTPException) as refused:
        await respond(fails(), _error)
    assert refused.value.status_code == 400


async def test_late_work_is_waited_for_with_comments(no_wait):
    work, client = Work(), Client()
    reading = asyncio.create_task(client.read(await respond(work.run(), _error)))
    await client.comment.wait()
    client.comment.clear()
    await client.comment.wait()  # and again
    work.end.set_result(["a\n\n"])
    body = await reading
    assert body.endswith(b"a\n\n")
    assert body.replace(COMMENT, b"") == b"a\n\n"


async def test_a_late_error_is_an_event(no_wait):
    work, client = Work(), Client()
    reading = asyncio.create_task(client.read(await respond(work.run(), _error)))
    await client.comment.wait()
    work.end.set_exception(ValueError("quoted text"))
    assert (await reading).replace(COMMENT, b"") == b"error: ValueError\n\n"


async def test_the_wait_and_the_comments_have_the_same_interval(monkeypatch):
    waits, real_wait = [], asyncio.wait
    work, client = Work(), Client()

    async def wait(tasks, timeout=None, **options):
        if timeout is not None:
            waits.append(timeout)
            if len(waits) == 3:
                work.end.set_result(["a\n\n"])
        return await real_wait(tasks, timeout=timeout and 0, **options)

    monkeypatch.setattr(collected_stream.asyncio, "wait", wait)
    await client.read(await respond(work.run(), _error))
    assert collected_stream.CHECK_WAIT_SECONDS == 15
    assert len(waits) >= 3 and set(waits) == {15}


async def test_a_caller_who_leaves_a_waiting_stream_ends_the_work(no_wait):
    work, client = Work(), Client()
    reading = asyncio.create_task(client.read(await respond(work.run(), _error)))
    await client.comment.wait()
    client.gone.set()
    await reading
    assert work.cancelled and work.closed


async def test_a_caller_who_leaves_before_the_wait_is_over_ends_the_work():
    from starlette.requests import Request

    work, client = Work(), Client()
    client.gone.set()
    response = await respond(work.run(), _error, request=Request({"type": "http"}, client.receive))
    assert response.status_code == 499
    assert work.cancelled and work.closed


async def test_a_cancelled_call_ends_the_work():
    work = Work()
    call = asyncio.create_task(respond(work.run(), _error))
    while not work.started:
        await asyncio.sleep(0)
    call.cancel()
    with pytest.raises(asyncio.CancelledError):
        await call
    assert work.cancelled and work.closed


async def test_work_has_begun_when_the_call_is_cancelled_at_once():
    """Work settles its call itself, which it cannot when it never ran."""
    work = Work()
    call = asyncio.create_task(respond(work.run(), _error))
    await asyncio.sleep(0)
    call.cancel()
    await asyncio.wait([call])
    assert work.started and work.closed


async def test_work_ends_when_its_response_is_never_read(no_wait):
    work = Work()
    response = await respond(work.run(), _error)

    async def send(_message):
        raise OSError("gone")

    with pytest.raises(BaseException):
        await response({"type": "http", "asgi": {"spec_version": "2.3"}}, Client().receive, send)
    assert work.closed
