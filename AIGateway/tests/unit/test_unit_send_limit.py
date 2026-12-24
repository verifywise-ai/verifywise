"""The middleware that ends a request whose answer is not read in time. That a
stalled reader is cut off is tested where it is used, in
test_unit_raw_prompt_routes.py."""

import asyncio

import pytest

from middlewares.send_limit import SendLimitMiddleware, limit_sending
from starlette.requests import Request

SCOPE = {"type": "http", "headers": []}


async def _call(app):
    await SendLimitMiddleware(app)(dict(SCOPE), None, None)


async def test_a_timeout_of_the_route_itself_is_passed_on():
    async def app(scope, receive, send):
        limit_sending(Request(scope), 60)
        raise TimeoutError("of the route")

    with pytest.raises(TimeoutError, match="of the route"):
        await _call(app)


async def test_the_time_counts_from_when_the_route_sets_it():
    async def app(scope, receive, send):
        await asyncio.sleep(0.05)
        limit_sending(Request(scope), 0.05)
        try:
            await asyncio.Event().wait()
        finally:
            ended.append(True)

    ended = []
    await asyncio.wait_for(_call(app), 5)
    assert ended == [True]
