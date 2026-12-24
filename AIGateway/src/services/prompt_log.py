"""
What the spend rows of one chat request store of its prompt.

With the restricted store off: the messages as the guardrails left them, if the
organization logs bodies. With it on: the reference of the original, and
redacted text in place of the messages. The redaction runs beside the provider
call, and whoever writes the row waits for it (redacted()).
"""

import asyncio
from dataclasses import dataclass, field
from typing import Awaitable, Optional

from services import log_redaction, raw_prompt_writer
from services.log_redaction import NOT_REDACTED, PendingRedaction
from services.raw_prompt_writer import RawPrompt


@dataclass(frozen=True)
class PromptLog:
    """Shared by every spend row of a request: failed attempts, fallbacks, a
    cache hit and a cancelled call."""

    # metadata.raw_prompt_ref of the rows; None with the store off
    ref: Optional[str] = None
    # None when bodies are not logged
    request_messages: list | PendingRedaction | None = field(default=None, repr=False)


NOTHING_LOGGED = PromptLog()


async def keep_original(original: Optional[RawPrompt], guardrails: Awaitable[list]) -> list:
    """Run the guardrails of a request and store its original (capture()'s) with
    their outcome. Returns the messages they let through; an error of theirs
    refuses the call and is passed on. A request whose client leaves during the
    scan is not stored."""
    try:
        messages = await guardrails
    except Exception:
        if original is not None:
            await raw_prompt_writer.store(original, "blocked")
        raise
    if original is not None:
        await raw_prompt_writer.store(original, "allowed")
    return messages


def start(original: Optional[RawPrompt], messages: list, config: tuple[list, dict], log_body: bool) -> PromptLog:
    """What to log of a request the guardrails let through as `messages`. config
    is get_guardrail_config's. Starts the redaction if its result will be stored."""
    if original is None:
        return PromptLog(request_messages=messages if log_body else None)
    if not log_body:
        return PromptLog(ref=str(original.ref))
    return PromptLog(str(original.ref), log_redaction.start(original.organization_id, messages, *config))


async def redacted(pending: PendingRedaction) -> list | str:
    """The redacted messages, or NOT_REDACTED for all of them. Never raises, not
    even when it is cancelled: the row is written all the same."""
    try:
        return await pending.messages()
    except (Exception, asyncio.CancelledError):
        return NOT_REDACTED
