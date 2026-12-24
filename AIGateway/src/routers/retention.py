"""Internal retention endpoints, called by the Express backend's daily job.

Neither route is tenant-scoped: the job runs across organizations, so these
authenticate with the internal key alone, and fail closed: with no internal
key configured they refuse every request. The purge always names one
organization; the job calls it once per opted-in organization.
"""

import logging
import time

from fastapi import APIRouter, Request
from pydantic import BaseModel, StrictInt

from config import settings
from crud import spend as spend_crud
from crud.guardrails import purge_guardrail_logs
from crud.purge import PartialPurgeError
from crud.raw_prompts import PURGE_BATCH_SIZE, purge_raw_prompts
from database.db import get_db
from sqlalchemy import text
from utils.auth import require_internal_job

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/retention", tags=["retention"])

# One call purges one organization and stops after 100 batches of 1,000 rows
# per log type. The caller repeats the call while a type is capped.
ORG_PURGE_MAX_BATCHES = 100
# Original prompts are deleted in smaller batches: as many rows per call.
RAW_PROMPT_PURGE_MAX_BATCHES = ORG_PURGE_MAX_BATCHES * 1000 // PURGE_BATCH_SIZE
# Their cost follows their bytes, not their rows, so they also stop by time:
# no new batch this long after the organization's call began, the other two
# types included. The backend's job waits 300 s for the whole call
# (GATEWAY_PURGE_TIMEOUT_MS), which leaves 180 s for the last batch and answer.
RAW_PROMPT_PURGE_DEADLINE_SECONDS = 120.0


class PurgeRequest(BaseModel):
    organization_id: StrictInt


@router.get("/config")
async def get_retention_config(request: Request):
    return {
        "mcp_audit_retention_days": settings.mcp_audit_retention_days,
        "mcp_audit_retention_min_days": settings.mcp_audit_retention_min_days,
    }


def _deleted_before(error: Exception) -> int:
    """Rows a failed purge had already deleted (its committed batches)."""
    return error.deleted if isinstance(error, PartialPurgeError) else 0


async def _purge_org(org: dict) -> dict:
    org_id = org["organization_id"]
    raw_prompt_deadline = time.monotonic() + RAW_PROMPT_PURGE_DEADLINE_SECONDS
    entry = {
        "organization_id": org_id,
        "guardrail_deleted": 0,
        "guardrail_capped": False,
        "spend_deleted": 0,
        "spend_capped": False,
    }
    # Each log type is purged and reported on its own, so one failure
    # does not mark the other as failed too.
    try:
        guardrail = await purge_guardrail_logs(
            org_id, org["log_retention_days"], max_batches=ORG_PURGE_MAX_BATCHES
        )
        entry["guardrail_deleted"] = guardrail["deleted"]
        entry["guardrail_capped"] = guardrail["capped"]
    except Exception as error:
        logger.error("Guardrail log purge failed for org %s: %s", org_id, error)
        entry["guardrail_deleted"] = _deleted_before(error)
        entry["guardrail_error"] = str(error)
    try:
        async with get_db() as db:
            spend = await spend_crud.purge_spend_logs(
                db,
                org_id,
                org["spend_log_retention_days"],
                max_batches=ORG_PURGE_MAX_BATCHES,
            )
        entry["spend_deleted"] = spend["deleted"]
        entry["spend_capped"] = spend["capped"]
    except Exception as error:
        logger.error("Spend log purge failed for org %s: %s", org_id, error)
        entry["spend_deleted"] = _deleted_before(error)
        entry["spend_error"] = str(error)
    # With no period the prompts are kept, and there is nothing to report.
    raw_prompt_days = org.get("raw_prompt_retention_days")
    if raw_prompt_days is None:
        return entry
    entry["raw_prompt_deleted"] = 0
    entry["raw_prompt_capped"] = False
    try:
        raw = await purge_raw_prompts(
            org_id,
            raw_prompt_days,
            max_batches=RAW_PROMPT_PURGE_MAX_BATCHES,
            deadline=raw_prompt_deadline,
        )
        entry["raw_prompt_deleted"] = raw["deleted"]
        entry["raw_prompt_capped"] = raw["capped"]
    except Exception as error:
        logger.error("Original prompt purge failed for org %s: %s", org_id, error)
        entry["raw_prompt_deleted"] = _deleted_before(error)
        entry["raw_prompt_error"] = str(error)
    return entry


@router.post("/purge")
async def purge_retention(request: Request, payload: PurgeRequest):
    """Purge guardrail logs, spend logs and original prompts for one
    organization, when it opted in, with at most 100,000 rows per log type.
    Original prompts also stop by time (RAW_PROMPT_PURGE_DEADLINE_SECONDS);
    a type that stopped early with rows left is answered as capped."""
    require_internal_job(request)

    async with get_db() as db:
        result = await db.execute(
            text(
                """
                SELECT organization_id, log_retention_days, spend_log_retention_days,
                       raw_prompt_retention_days
                FROM ai_gateway_guardrail_settings
                WHERE auto_purge_enabled AND organization_id = :org_id
                """
            ),
            {"org_id": payload.organization_id},
        )
        org = result.mappings().first()

    # An organization that did not opt in has nothing to purge.
    if org is None:
        return {"results": []}
    return {"results": [await _purge_org(dict(org))]}
