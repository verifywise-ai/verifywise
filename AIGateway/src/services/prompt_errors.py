"""
Errors nothing catches, of requests that carry a prompt.

The server prints their traceback into the application log, with every error they
came from. For an organization that keeps its original prompts it gets an error
without text instead. What the caller receives is the same: a plain 500, or an
answer that is cut off.
"""

from contextlib import aclosing
from contextvars import ContextVar
from typing import AsyncIterator, Optional

from fastapi.routing import APIRoute
from starlette.exceptions import HTTPException

from services.proxy_service import prompt_text_hidden
from utils.error_text import ErrorWithoutText


# The organization of the virtual key of this /v1 request. In-app requests have
# theirs in request.state.
key_organization: ContextVar[Optional[int]] = ContextVar("key_organization", default=None)


class PromptRoute(APIRoute):
    """A route whose request carries a prompt. An HTTPException is an answer and
    is not logged, so it passes. Before the organization is known, nothing has
    sent the prompt anywhere."""

    def get_route_handler(self):
        handler = super().get_route_handler()

        async def handle(request):
            try:
                return await handler(request)
            except HTTPException:
                raise
            except Exception as e:
                organization_id = getattr(request.state, "organization_id", None) or key_organization.get()
                if organization_id is None or not await prompt_text_hidden(organization_id):
                    raise
                failed = ErrorWithoutText(e)
            # Outside the except block, or the error would be its context: "from
            # None" only hides it, and Starlette's middleware raises it again.
            raise failed

        return handle


async def without_error_text(organization_id: Optional[int], stream: AsyncIterator[str]) -> AsyncIterator[str]:
    """The stream of an answer. Once that has begun an HTTPException is no answer
    any more: the server prints it like any other. None: no organization is
    known, so no error keeps its text."""
    async with aclosing(stream):
        try:
            async for chunk in stream:
                yield chunk
            return
        except Exception as e:
            if organization_id is not None and not await prompt_text_hidden(organization_id):
                raise
            failed = ErrorWithoutText(e)
        raise failed
