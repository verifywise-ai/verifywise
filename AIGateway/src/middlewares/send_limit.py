"""Lets a route limit how long its answer may take to be sent.

A route cannot do that itself: TenantMiddleware sends the answer in a task of
its own, which stays with a reader that has stalled whatever the route does.
This is plain ASGI and goes around it, so that at the limit the whole request
ends, everything it holds included.
"""

import asyncio
import logging

from starlette.requests import Request
from starlette.types import ASGIApp, Receive, Scope, Send

logger = logging.getLogger("uvicorn")

_LIMIT = "answer_limit"


def limit_sending(request: Request, seconds: float) -> None:
    """Ends the request if its answer is not sent that many seconds from now."""
    request.scope[_LIMIT].reschedule(asyncio.get_running_loop().time() + seconds)


class SendLimitMiddleware:
    def __init__(self, app: ASGIApp) -> None:
        self.app = app

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http":
            await self.app(scope, receive, send)
            return
        limit = scope[_LIMIT] = asyncio.timeout(None)
        try:
            async with limit:
                await self.app(scope, receive, send)
        except TimeoutError:
            if not limit.expired():
                raise
            # The server closes the connection of an answer that has no end.
            logger.warning("An answer was cut off: it was not read in time")
