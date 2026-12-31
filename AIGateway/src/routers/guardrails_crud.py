"""
CRUD router for AI Gateway guardrail rules, settings, logs, and stats.
Handles management operations (create/update/delete rules, settings, purge logs).
NOTE: the "Test guardrails" route lives in routers/guardrails.py — this file is
      guardrails_crud.py to avoid a naming conflict.
"""

import re
from datetime import datetime, timedelta, timezone
from typing import Optional

from fastapi import APIRouter, HTTPException, Query, Request
from services import log_redaction
from utils.auth import came_through_proxy, get_org_id, get_role, get_user_id, require_admin
from utils.change_history import record_guardrail_change
from utils.notifications import config_event, notify_config_change

from crud.guardrails import (
    count_guardrail_logs,
    create_guardrail,
    delete_guardrail,
    get_active_guardrails,
    get_all_guardrails,
    get_guardrail_logs,
    get_guardrail_settings,
    get_guardrail_stats,
    get_guardrail_stats_by_day,
    get_guardrail_stats_by_type,
    purge_guardrail_logs,
    update_guardrail,
    upsert_guardrail_settings_with_previous,
)

router = APIRouter(prefix="/guardrails", tags=["guardrails-crud"])


VALID_GUARDRAIL_TYPES = {"pii", "content_filter"}
VALID_ACTIONS = {"block", "mask"}
# What a rule checks: prompts, answers or both. A tuple, because a request can
# send any JSON value and a list cannot be looked up in a set.
VALID_SCOPES = ("both", "input", "output")


def get_date_range(period: str) -> tuple[datetime, datetime]:
    """Return (start_date, end_date) UTC datetimes for a named period."""
    now = datetime.now(timezone.utc)

    if period == "24h":
        return now - timedelta(hours=24), now
    elif period == "7d":
        return now - timedelta(days=7), now
    elif period == "30d":
        return now - timedelta(days=30), now
    elif period == "90d":
        return now - timedelta(days=90), now
    else:
        # Default: last 30 days
        return now - timedelta(days=30), now


def _validate_regex(pattern: str) -> bool:
    """Return True if pattern is a valid Python/PCRE regex, False otherwise."""
    try:
        re.compile(pattern)
        return True
    except re.error:
        return False


def _validate_scope(body: dict) -> None:
    """400 for a scope that is sent and is none of the three. Left out, a new
    rule checks prompts and a changed one keeps its scope."""
    if "scope" in body and body["scope"] not in VALID_SCOPES:
        raise HTTPException(status_code=400, detail=f"scope must be one of {list(VALID_SCOPES)}")


# ---------------------------------------------------------------------------
# GET /guardrails/  — list all rules
# ---------------------------------------------------------------------------


@router.get("")
async def list_guardrails(request: Request):
    org_id = get_org_id(request)

    rules = await get_all_guardrails(org_id)
    return {"rules": rules}


# ---------------------------------------------------------------------------
# POST /guardrails/  — create rule (admin)
# ---------------------------------------------------------------------------


@router.post("")
async def create_guardrail_rule(request: Request):
    org_id = get_org_id(request)
    user_id = get_user_id(request)
    require_admin(request)

    body = await request.json()

    # Validate guardrail_type
    guardrail_type = body.get("guardrail_type", "")
    if guardrail_type not in VALID_GUARDRAIL_TYPES:
        raise HTTPException(
            status_code=400,
            detail=f"guardrail_type must be one of {sorted(VALID_GUARDRAIL_TYPES)}",
        )

    # Validate action
    action = body.get("action", "block")
    if action not in VALID_ACTIONS:
        raise HTTPException(
            status_code=400,
            detail=f"action must be one of {sorted(VALID_ACTIONS)}",
        )

    _validate_scope(body)

    # Validate regex pattern if content_filter
    if guardrail_type == "content_filter":
        config = body.get("config", {})
        pattern = config.get("pattern") if isinstance(config, dict) else None
        if pattern and not _validate_regex(pattern):
            raise HTTPException(
                status_code=400,
                detail=f"Invalid regex pattern: {pattern!r}",
            )

    rule = await create_guardrail(
        org_id,
        {**body, "created_by": user_id},
    )

    await notify_config_change(
        org_id,
        user_id,
        config_event("guardrail", "created", rule.get("name"), rule.get("id")),
    )

    return {"rule": rule}


# ---------------------------------------------------------------------------
# PATCH /guardrails/{rule_id}  — update rule (admin)
# ---------------------------------------------------------------------------


@router.patch("/{rule_id}")
async def update_guardrail_rule(rule_id: int, request: Request):
    org_id = get_org_id(request)
    user_id = get_user_id(request)
    require_admin(request)

    body = await request.json()

    # Validate action if provided
    if "action" in body and body["action"] not in VALID_ACTIONS:
        raise HTTPException(
            status_code=400,
            detail=f"action must be one of {sorted(VALID_ACTIONS)}",
        )

    _validate_scope(body)

    # Validate regex if config contains a pattern
    config = body.get("config", {})
    if isinstance(config, dict):
        pattern = config.get("pattern")
        if pattern and not _validate_regex(pattern):
            raise HTTPException(
                status_code=400,
                detail=f"Invalid regex pattern: {pattern!r}",
            )

    updated = await update_guardrail(org_id, rule_id, body)

    if updated is None:
        raise HTTPException(status_code=404, detail="Guardrail rule not found")

    # Record change history
    await record_guardrail_change(
        organization_id=org_id,
        guardrail_id=rule_id,
        changed_by=user_id,
        action="updated",
    )

    # Notify on is_active toggle
    if "is_active" in body:
        toggle_label = "enabled" if body["is_active"] else "disabled"
        await notify_config_change(
            org_id,
            user_id,
            config_event("guardrail", toggle_label, updated.get("name"), rule_id),
        )

    return {"rule": updated}


# ---------------------------------------------------------------------------
# DELETE /guardrails/{rule_id}  — delete rule (admin)
# ---------------------------------------------------------------------------


@router.delete("/{rule_id}")
async def delete_guardrail_rule(rule_id: int, request: Request):
    org_id = get_org_id(request)
    user_id = get_user_id(request)
    require_admin(request)

    deleted = await delete_guardrail(org_id, rule_id)

    if not deleted:
        raise HTTPException(status_code=404, detail="Guardrail rule not found")

    await notify_config_change(
        org_id,
        user_id,
        config_event("guardrail", "deleted", deleted["name"], rule_id),
    )

    return {"deleted": True, "rule_id": rule_id}


# Columns of the settings row that are no settings: how many original prompts
# could not be stored, and when. Left out of the answers below, because reading
# the settings needs no role.
_NOT_SETTINGS = ("raw_prompts_not_stored", "raw_prompts_not_stored_at")


def _settings_answer(row: Optional[dict]) -> Optional[dict]:
    if row is None:
        return None
    return {key: value for key, value in row.items() if key not in _NOT_SETTINGS}


# ---------------------------------------------------------------------------
# GET /guardrails/settings  — get settings
# ---------------------------------------------------------------------------


@router.get("/settings")
async def read_guardrail_settings(request: Request):
    org_id = get_org_id(request)

    settings = await get_guardrail_settings(org_id)
    return {"settings": _settings_answer(settings)}


# ---------------------------------------------------------------------------
# PUT /guardrails/settings  — upsert settings (admin)
# ---------------------------------------------------------------------------


# Changing these has to leave an entry in the audit ledger, which the backend's
# own settings route writes. What came through the general proxy has none.
_LEDGER_RECORDED_SETTINGS = ("store_raw_prompts", "raw_prompt_retention_days")


@router.put("/settings")
async def write_guardrail_settings(request: Request):
    org_id = get_org_id(request)
    user_id = get_user_id(request)
    require_admin(request)

    body = await request.json()

    if came_through_proxy(request) and any(key in body for key in _LEDGER_RECORDED_SETTINGS):
        raise HTTPException(
            status_code=403,
            detail="The original prompt settings cannot be changed through the general proxy",
        )

    settings, previous = await upsert_guardrail_settings_with_previous(org_id, body)
    if body.get("store_raw_prompts") and settings.get("store_raw_prompts"):
        # From the next prompt on the logs are redacted: load the model now.
        await log_redaction.ensure_started()

    await notify_config_change(
        org_id,
        user_id,
        config_event("guardrail_settings", "updated"),
    )

    # previous_retention: the retention values this save replaced, read under
    # a row lock in the save's transaction, so the caller can log the change
    # without a separate, racy read. Never null: a missing row is created with
    # the defaults first, so an organization with nothing saved reports them.
    return {"settings": _settings_answer(settings), "previous_retention": previous}


# ---------------------------------------------------------------------------
# GET /guardrails/logs  — get logs (limit/offset query params, max 200)
# ---------------------------------------------------------------------------


@router.get("/logs")
async def read_guardrail_logs(
    request: Request,
    limit: int = Query(default=50, ge=1, le=200),
    offset: int = Query(default=0, ge=0),
):
    org_id = get_org_id(request)

    import asyncio

    # The Logs page builds its pagination from total; without it the page only
    # knew the rows on screen and never offered a second page.
    logs, total = await asyncio.gather(
        get_guardrail_logs(org_id, limit=limit, offset=offset),
        count_guardrail_logs(org_id),
    )
    # The matched text is a piece of the prompt, so like the prompt itself
    # (GET /spend/logs/{id}) only Admins see it.
    matched_text_hidden = get_role(request) != "Admin"
    if matched_text_hidden:
        logs = [{**log, "matched_text": None} for log in logs]
    return {
        "logs": logs, "total": total, "limit": limit, "offset": offset,
        "matched_text_hidden": matched_text_hidden,
    }


# ---------------------------------------------------------------------------
# GET /guardrails/stats  — get stats (period query param)
# ---------------------------------------------------------------------------


@router.get("/stats")
async def read_guardrail_stats(
    request: Request,
    period: str = Query(default="30d"),
):
    org_id = get_org_id(request)

    start_date, end_date = get_date_range(period)

    summary, by_type, by_day = await _gather_stats(org_id, start_date, end_date)

    return {
        "period": period,
        "start_date": start_date.isoformat(),
        "end_date": end_date.isoformat(),
        "summary": summary,
        "byType": by_type,
        "byDay": by_day,
    }


async def _gather_stats(
    org_id: int, start_date: datetime, end_date: datetime
) -> tuple[dict, list[dict], list[dict]]:
    """Fetch all three stat queries concurrently."""
    import asyncio

    summary, by_type, by_day = await asyncio.gather(
        get_guardrail_stats(org_id, start_date, end_date),
        get_guardrail_stats_by_type(org_id, start_date, end_date),
        get_guardrail_stats_by_day(org_id, start_date, end_date),
    )
    return summary, by_type, by_day


# ---------------------------------------------------------------------------
# POST /guardrails/logs/purge  — purge logs (admin, uses settings for retention)
# ---------------------------------------------------------------------------


@router.post("/logs/purge")
async def purge_logs(request: Request):
    org_id = get_org_id(request)
    user_id = get_user_id(request)
    require_admin(request)

    # Read retention_days from settings (fall back to 90 if not configured)
    settings = await get_guardrail_settings(org_id)
    retention_days: int = 90
    if settings and settings.get("log_retention_days") is not None:
        retention_days = int(settings["log_retention_days"])

    purged = await purge_guardrail_logs(org_id, retention_days)
    total_deleted = purged["deleted"]

    await notify_config_change(
        org_id,
        user_id,
        config_event(
            "guardrail_logs",
            "purged",
            detail=f"{total_deleted} entries older than {retention_days} days",
        ),
    )

    return {
        "purged": True,
        "total_deleted": total_deleted,
        "retention_days": retention_days,
    }
