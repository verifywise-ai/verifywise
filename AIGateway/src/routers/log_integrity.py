"""Tamper-evident AI Gateway logs: status, verification and the sealing job.

GET  /log-integrity          what is sealed per log type (Admin or Auditor)
POST /log-integrity/verify   recompute one log type's seals (Admin or Auditor);
                             stops after ~15 s with status "partial" and
                             next_seq, and the caller calls again from there
POST /log-integrity/seal     seal settled rows of every organization; only for
                             the backend's job, so a request carrying tenant
                             headers (every browser request through the
                             backend proxy does) is refused
"""

import logging

from fastapi import APIRouter, HTTPException, Request
from pydantic import BaseModel, Field

from crud import log_seals
from utils.auth import get_org_id, get_role

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/log-integrity", tags=["Log integrity"])

READ_ROLES = ("Admin", "Auditor")


def _require_reader(request: Request) -> None:
    if get_role(request) not in READ_ROLES:
        raise HTTPException(status_code=403, detail="Admin or Auditor access required")


class VerifyRequest(BaseModel):
    log_type: str = Field(..., pattern="^(spend|guardrail|agent_control)$")
    from_seq: int = Field(1, ge=1)


@router.get("")
async def get_log_integrity(request: Request):
    _require_reader(request)
    org_id = get_org_id(request)
    return {"data": await log_seals.get_status(org_id)}


@router.post("/verify")
async def verify_log_integrity(request: Request, payload: VerifyRequest):
    _require_reader(request)
    org_id = get_org_id(request)
    result = await log_seals.verify(org_id, payload.log_type, payload.from_seq)
    if result["status"] == "compromised":
        logger.warning(
            "AI Gateway %s logs of org %s failed verification at seal %s (%s)",
            payload.log_type,
            org_id,
            result["broken_seal"]["seq"],
            result["broken_seal"]["reason"],
        )
    return {"data": {"log_type": payload.log_type, **result}}


@router.post("/seal")
async def seal_logs(request: Request):
    if request.headers.get("x-organization-id") or request.headers.get("x-user-id"):
        raise HTTPException(status_code=403, detail="Sealing runs from the scheduled job only")
    return await log_seals.seal_all()
