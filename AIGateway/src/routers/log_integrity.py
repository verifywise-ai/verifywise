"""Tamper-evident AI Gateway logs: status, verification and the sealing job.

GET  /log-integrity          what is sealed per log type, and how far the
                             locked copy in the customer's bucket reaches and
                             how far the SIEM export has got
                             (Admin or Auditor)
POST /log-integrity/verify   recompute one log type's seals (Admin or Auditor);
                             stops after ~15 s with status "partial" and
                             next_seq, and the caller calls again from there
POST /log-integrity/seal     seal settled rows of every organization and copy
                             the new seals to LOG_SEAL_ANCHOR_DATABASE_URL when
                             set; only for the backend's job (require_internal_job)
"""

import logging

from fastapi import APIRouter, Request
from pydantic import BaseModel, Field

from crud import log_seal_anchor, log_seals, siem_export
from utils.auth import get_org_id, require_admin_or_auditor, require_internal_job

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/log-integrity", tags=["Log integrity"])

class VerifyRequest(BaseModel):
    log_type: str = Field(..., pattern="^(spend|guardrail|agent_control|raw_prompt)$")
    from_seq: int = Field(1, ge=1)


@router.get("")
async def get_log_integrity(request: Request):
    require_admin_or_auditor(request)
    org_id = get_org_id(request)
    status = await log_seals.get_status(org_id)
    try:
        siem = await siem_export.siem_status(org_id)
    except Exception:
        # The seals and the locked copy still show when the SIEM status cannot
        # be read. It only reads the database when the export is on.
        logger.exception("Could not read the SIEM export status of org %s", org_id)
        siem = {"enabled": True, "status_unavailable": True}
    return {
        "data": status["log_types"],
        "copy": status["copy"],
        "export": status["export"],
        "siem": siem,
    }


@router.post("/verify")
async def verify_log_integrity(request: Request, payload: VerifyRequest):
    require_admin_or_auditor(request)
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
    require_internal_job(request)
    summary = await log_seals.seal_all()
    # Copy the new seals to the second database, when one is configured.
    summary["copy"] = await log_seal_anchor.anchor_all()
    return summary
