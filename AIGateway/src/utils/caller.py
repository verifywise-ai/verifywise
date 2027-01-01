"""The app on the other end of a request."""

import asyncio
from contextlib import asynccontextmanager
from typing import AsyncIterator, Optional

from fastapi import Request


@asynccontextmanager
async def caller_leaves(request: Optional[Request]) -> AsyncIterator[asyncio.Task]:
    """A task that is done once the caller has gone, never without a request.
    request.is_disconnected() never notices it here: it does not wait for the
    message, and TenantMiddleware passes none on without waiting."""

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
