"""Original prompts of the restricted store.

GET  /raw-prompts/status      whether the store is on, what is wrong with its
                              key and how many prompts it could not keep. No
                              prompts, so an Admin reads it through the proxy
GET  /raw-prompts             rows without their text, newest first
POST /raw-prompts/{ref}/open  one prompt, decrypted

The last two are for the backend's own routes, which check the permission and
write the audit ledger entry before they pass a text on. They refuse what came
through the general proxy, which does neither.
"""

import asyncio
import json
from contextlib import AsyncExitStack, asynccontextmanager
from typing import AsyncIterator, Literal, Optional
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Query, Request, Response
from fastapi.responses import StreamingResponse
from pydantic import BaseModel, Field

from crud import raw_prompts
from middlewares.send_limit import limit_sending
from services import raw_prompt_crypto
from services.raw_prompt_text import json_pieces
from utils.auth import get_org_id, require_admin, require_internal_job
from utils.dates import parse_when

router = APIRouter(prefix="/raw-prompts", tags=["Original prompts"])

MAX_INT = 2**31 - 1
MAX_BIGINT = 2**63 - 1
NO_STORE = {"Cache-Control": "no-store"}

# Why a prompt is not opened: code -> (status, message).
REFUSALS = {
    "not_stored": (404, "The original was not stored"),
    "removed_by_retention": (404, "This call is older than the originals that are still kept"),
    "store_off": (409, "The store of original prompts is off"),
    "unreadable": (409, "The original does not open with the keys of the AI Gateway"),
}

# A prompt can unpack to 400 MB, so one at a time, until its text has been sent.
_opening = asyncio.Semaphore(1)
# The backend is one hop away and reads the whole answer at once: 400 MB in 30
# seconds is 14 MB/s. It gives a call 60 seconds, so a prompt that waits behind
# a reader that has stalled is still opened in time.
SEND_SECONDS = 30


class OpenRequest(BaseModel):
    # The call's row in the request log. Tells why an original is missing.
    log_id: Optional[int] = Field(None, ge=1, le=MAX_INT)


def _refusal(code: str) -> HTTPException:
    status, message = REFUSALS[code]
    return HTTPException(status_code=status, detail={"message": message, "code": code}, headers=NO_STORE)


@router.get("/status")
async def read_status(request: Request):
    require_admin(request)
    status = await raw_prompts.get_store_status(get_org_id(request))
    return {**status, "key_problem": raw_prompt_crypto.key_problem()}


# As a dependency the check comes before the parameters are looked at.
@router.get("", dependencies=[Depends(require_internal_job)])
async def list_originals(
    request: Request,
    endpoint_id: Optional[int] = Query(None, ge=1, le=MAX_INT),
    outcome: Optional[Literal["allowed", "blocked"]] = None,
    since: Optional[str] = Query(None, alias="from"),
    until: Optional[str] = Query(None, alias="to"),
    before_id: Optional[int] = Query(None, ge=1, le=MAX_BIGINT),
    limit: int = Query(25, ge=1, le=100),
):
    org_id = get_org_id(request)
    rows, next_before_id = await raw_prompts.list_raw_prompts(
        org_id,
        limit=limit,
        before_id=before_id,
        endpoint_id=endpoint_id,
        outcome=outcome,
        since=parse_when(since, "from") if since else None,
        until=parse_when(until, "to", end_of_day=True) if until else None,
    )
    answer = {"rows": rows, "next_before_id": next_before_id}
    if before_id is None:  # the first page also has the choices of the endpoint filter
        answer["endpoints"] = await raw_prompts.list_endpoint_names(org_id)
    return answer


@asynccontextmanager
async def _caller_leaves(request: Request) -> AsyncIterator[asyncio.Task]:
    """A task that is done once the caller has gone. request.is_disconnected()
    never notices it here: it does not wait for the message, and TenantMiddleware
    passes none on without waiting."""

    async def listen() -> None:
        while (await request.receive())["type"] != "http.disconnect":
            pass

    listening = asyncio.create_task(listen())
    try:
        yield listening
    finally:
        listening.cancel()
        await asyncio.wait([listening])


async def _until_sent() -> AsyncIterator[AsyncExitStack]:
    """What a route enters here is left once its answer has been sent, or the
    request has ended in any other way."""
    async with AsyncExitStack() as held:
        yield held


async def _find(org_id: int, ref: UUID, log_id: Optional[int], with_content: bool = False) -> dict:
    """The prompt's row, or the refusal for one that is not there or not to be opened."""
    row = await raw_prompts.get_prompt(org_id, ref, with_content)
    if row is None:
        removed = log_id is not None and await raw_prompts.was_removed_by_retention(org_id, ref, log_id)
        raise _refusal("removed_by_retention" if removed else "not_stored")
    if not row["store_on"]:
        raise _refusal("store_off")
    return row


def _open(org_id: int, row: dict, held: AsyncExitStack) -> StreamingResponse:
    """The answer for one prompt, or RawPromptUnreadable. Runs in a thread."""
    # pop: the encrypted text is let go as soon as it is decoded.
    encoded = raw_prompt_crypto.open_text(org_id, row["ref"], row.pop("content"), row["key_fingerprint"])
    # Emptied, since what is left of an ended request can refer to it for long.
    held.callback(encoded.clear)
    answer = {
        "id": row["id"],
        "ref": str(row["ref"]),
        "requested_at": row["requested_at"].isoformat(),
        "endpoint_id": row["endpoint_id"],
        "endpoint_name": row["endpoint_name"],
        "incomplete": row["incomplete"],
        "guardrail_outcome": row["guardrail_outcome"],
    }
    # The stored text is an object with "messages" and "template_values": it
    # goes on where this one stops, without its opening brace.
    head = json.dumps(answer).encode()[:-1] + b","
    try:
        # A quote inside a string is escaped, so this name is one of a field.
        if not (
            encoded.startswith(b'{"messages":')
            and encoded.rfind(b',"template_values":') > 0
            and encoded.endswith(b"}")
        ):
            raise ValueError("This prompt is not in the form it was stored in")
        # Goes through all of it before the first piece is sent, so that no
        # answer breaks off in the middle.
        size = len(head) + sum(len(piece) for piece in json_pieces(encoded, start=1))
    except ValueError:
        # from None: the cause's text could quote the prompt.
        raise raw_prompt_crypto.RawPromptUnreadable("This prompt is not in the form it was stored in") from None

    async def pieces() -> AsyncIterator[bytes]:
        yield head
        for piece in json_pieces(encoded, start=1):
            yield piece

    return StreamingResponse(
        pieces(), media_type="application/json", headers={**NO_STORE, "Content-Length": str(size)}
    )


@router.post("/{ref}/open", dependencies=[Depends(require_internal_job)])
async def open_original(
    request: Request,
    ref: str,
    payload: Optional[OpenRequest] = None,
    held: AsyncExitStack = Depends(_until_sent),
):
    org_id = get_org_id(request)
    log_id = payload.log_id if payload else None
    try:
        prompt_ref = UUID(ref)
    except ValueError:
        # No row has it: the same answer as for one that is not there.
        raise _refusal("not_stored") from None
    # A refusal does not wait for the prompt that is being opened.
    await _find(org_id, prompt_ref, log_id)
    async with _caller_leaves(request) as gone:
        await held.enter_async_context(_opening)
        if gone.done():
            return Response(status_code=499, headers=NO_STORE)  # nobody reads it
        # Again, since the prompt or the switch can have changed while it waited.
        row = await _find(org_id, prompt_ref, log_id, with_content=True)
        try:
            answer = await asyncio.to_thread(_open, org_id, row, held)
        except raw_prompt_crypto.RawPromptUnreadable:
            raise _refusal("unreadable") from None
    limit_sending(request, SEND_SECONDS)
    return answer
