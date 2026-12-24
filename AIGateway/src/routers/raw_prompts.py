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
from typing import Literal, Optional
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Query, Request, Response
from pydantic import BaseModel, Field

from crud import raw_prompts
from services import raw_prompt_crypto
from utils.auth import get_org_id, require_admin, require_internal_job
from utils.dates import parse_when

router = APIRouter(prefix="/raw-prompts", tags=["Original prompts"])

MAX_INT = 2**31 - 1
MAX_BIGINT = 2**63 - 1
NO_STORE = {"Cache-Control": "no-store"}

# Why a prompt is not opened: code -> (status, message).
REFUSALS = {
    "not_stored": (404, "The original was not stored"),
    "removed_by_retention": (404, "The original was removed by the retention period"),
    "store_off": (409, "The store of original prompts is off"),
    "unreadable": (409, "The original does not open with the keys of the AI Gateway"),
}

# Opening takes several times the size of a prompt in memory, so one at a time.
_opening = asyncio.Semaphore(1)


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
    rows, next_before_id = await raw_prompts.list_raw_prompts(
        get_org_id(request),
        limit=limit,
        before_id=before_id,
        endpoint_id=endpoint_id,
        outcome=outcome,
        since=parse_when(since, "from") if since else None,
        until=parse_when(until, "to", end_of_day=True) if until else None,
    )
    return {"rows": rows, "next_before_id": next_before_id}


def _open(org_id: int, row: dict) -> bytes:
    """The answer for one prompt. Runs in a thread."""
    payload = raw_prompt_crypto.open_sealed(org_id, row["ref"], row["content"], row["key_fingerprint"])
    if "messages" not in payload:
        raise raw_prompt_crypto.RawPromptUnreadable("This prompt has no messages")
    answer = {
        "id": row["id"],
        "ref": str(row["ref"]),
        "requested_at": row["requested_at"].isoformat(),
        "endpoint_name": row["endpoint_name"],
        "messages": payload["messages"],
        "template_values": payload.get("template_values"),
        "incomplete": row["incomplete"],
        "guardrail_outcome": row["guardrail_outcome"],
    }
    # Half of a character has no UTF-8. backslashreplace writes it as \udXXX,
    # which is how JSON writes it too.
    return json.dumps(answer, ensure_ascii=False, separators=(",", ":")).encode("utf-8", "backslashreplace")


@router.post("/{ref}/open", dependencies=[Depends(require_internal_job)])
async def open_original(request: Request, ref: str, payload: Optional[OpenRequest] = None):
    org_id = get_org_id(request)
    try:
        prompt_ref = UUID(ref)
    except ValueError:
        # No row has it: the same answer as for one that is not there.
        raise _refusal("not_stored") from None
    async with _opening:
        row = await raw_prompts.get_sealed_prompt(org_id, prompt_ref)
        if row is None:
            log_id = payload.log_id if payload else None
            removed = log_id is not None and await raw_prompts.was_removed_by_retention(org_id, prompt_ref, log_id)
            raise _refusal("removed_by_retention" if removed else "not_stored")
        if not row["store_on"]:
            raise _refusal("store_off")
        try:
            body = await asyncio.to_thread(_open, org_id, row)
        except raw_prompt_crypto.RawPromptUnreadable:
            raise _refusal("unreadable") from None
    return Response(content=body, media_type="application/json", headers=NO_STORE)
