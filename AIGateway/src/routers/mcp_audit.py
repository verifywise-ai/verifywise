import json
import logging
from datetime import date, datetime, time, timezone
from typing import Any, AsyncIterator, Optional

from fastapi import APIRouter, HTTPException, Query, Request, status
from fastapi.responses import StreamingResponse

from crud.mcp_audit import (
    delete_expired_audit_logs,
    get_agent_activity,
    get_audit_log_by_id,
    get_audit_logs,
    get_audit_stats,
    get_audit_stats_by_agent,
    get_audit_stats_by_tool,
    iter_audit_log_export,
)
from utils.auth import get_org_id, require_admin_or_auditor, require_internal_job
from utils.csv_export import CSV_BOM, csv_row

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/mcp/audit", tags=["mcp-audit"])


def _parse_when(value: str, name: str, end_of_day: bool = False) -> datetime:
    """A date filter as a timezone-aware datetime (asyncpg refuses a string
    for a timestamptz parameter). Takes an ISO 8601 date or date-time; a
    date-time without an offset is UTC. A bare date is the start of that day
    in UTC, or its last moment for an end date, so the day is included.
    422 for anything else."""
    text = value.strip()
    try:
        if len(text) == 10:
            day = date.fromisoformat(text)
            return datetime.combine(day, time.max if end_of_day else time.min, timezone.utc)
        when = datetime.fromisoformat(text)
    except ValueError:
        raise HTTPException(
            status_code=422, detail=f"{name} must be an ISO 8601 date or date-time"
        )
    return when if when.tzinfo else when.replace(tzinfo=timezone.utc)


def _filters(
    agent_key_id: Optional[int],
    tool_name: Optional[str],
    result_status: Optional[str],
    start_date: Optional[str],
    end_date: Optional[str],
) -> dict:
    """The Activity filters given in the query string (list and export)."""
    given = {
        "agent_key_id": agent_key_id,
        "tool_name": tool_name,
        "result_status": result_status,
        "start_date": _parse_when(start_date, "start_date") if start_date else None,
        "end_date": _parse_when(end_date, "end_date", end_of_day=True) if end_date else None,
    }
    return {k: v for k, v in given.items() if v is not None}


# ---------------------------------------------------------------------------
# GET /mcp/audit/logs
# ---------------------------------------------------------------------------

@router.get("/logs", status_code=status.HTTP_200_OK)
async def list_audit_logs(
    request: Request,
    limit: int = 50,
    offset: int = 0,
    agent_key_id: Optional[int] = None,
    tool_name: Optional[str] = None,
    result_status: Optional[str] = None,
    start_date: Optional[str] = None,
    end_date: Optional[str] = None,
):
    org_id = get_org_id(request)
    filters = _filters(agent_key_id, tool_name, result_status, start_date, end_date)

    result = await get_audit_logs(org_id, limit=limit, offset=offset, filters=filters)
    return {
        "status": "success",
        "data": result["data"],
        "total": result["total"],
        "limit": result["limit"],
        "offset": result["offset"],
    }


# ---------------------------------------------------------------------------
# GET /mcp/audit/export
# ---------------------------------------------------------------------------

# Export columns, in file order. Masked arguments as stored; tool results
# (result_response) are never exported.
EXPORT_COLUMNS = (
    "id",
    "created_at",
    "agent_key_id",
    "agent_key_name",
    "server_id",
    "tool_name",
    "tool_use_id",
    "result_status",
    "result_summary",
    "matched_rule_name",
    "is_error",
    "latency_ms",
    "session_id",
    "arguments",
    "seal_seq",
    "seal_hash",
)

EXPORT_MEDIA_TYPES = {
    "csv": "text/csv; charset=utf-8",
    "json": "application/json",
}


def _arguments(value: Any) -> Any:
    """Arguments as a JSON value; a driver that hands JSONB back as text is
    decoded, and text that is not JSON is kept as a string."""
    if isinstance(value, str):
        try:
            return json.loads(value)
        except ValueError:
            return value
    return value


def _export_row(row: dict) -> dict:
    out = {col: row.get(col) for col in EXPORT_COLUMNS}
    out["arguments"] = _arguments(out["arguments"])
    if isinstance(out["seal_hash"], str):
        out["seal_hash"] = out["seal_hash"].strip()
    return out


def _json_default(value: Any) -> Any:
    if isinstance(value, (datetime, date)):
        return value.isoformat()
    return str(value)


async def _csv_body(first: list[dict], rest: AsyncIterator[list[dict]]):
    yield CSV_BOM + csv_row(list(EXPORT_COLUMNS))
    batch: Optional[list[dict]] = first
    while batch is not None:
        yield "".join(
            csv_row([r[col] for col in EXPORT_COLUMNS]) for r in map(_export_row, batch)
        )
        batch = await anext(rest, None)


async def _json_body(first: list[dict], rest: AsyncIterator[list[dict]]):
    yield "["
    batch: Optional[list[dict]] = first
    started = False
    while batch is not None:
        parts = []
        for row in batch:
            parts.append(
                ("," if started else "")
                + json.dumps(_export_row(row), default=_json_default, ensure_ascii=False)
            )
            started = True
        yield "".join(parts)
        batch = await anext(rest, None)
    yield "]"


async def _abort_on_error(body: AsyncIterator[str], org_id: int):
    """Pass the body through; a failure after the response started is logged
    and raised again. The server then drops the connection without the final
    chunk, so the client sees a broken download, never a file that ends
    cleanly but misses rows."""
    try:
        async for chunk in body:
            yield chunk
    except Exception:
        logger.exception("Agent Control export of org %s failed mid-stream", org_id)
        raise


def export_stream(
    export_format: str, first: list[dict], rest: AsyncIterator[list[dict]], org_id: int
) -> AsyncIterator[str]:
    body = _csv_body if export_format == "csv" else _json_body
    return _abort_on_error(body(first, rest), org_id)


@router.get("/export", status_code=status.HTTP_200_OK)
async def export_audit_logs(
    request: Request,
    export_format: str = Query("csv", alias="format"),
    agent_key_id: Optional[int] = None,
    tool_name: Optional[str] = None,
    result_status: Optional[str] = None,
    start_date: Optional[str] = None,
    end_date: Optional[str] = None,
):
    """Download the organization's Agent Control activity as CSV or JSON,
    oldest first, with the filters of GET /logs. Admins and Auditors only.
    Each row carries the seal that covers it (seal_seq, seal_hash), so a
    range can be checked against Log integrity."""
    require_admin_or_auditor(request)
    org_id = get_org_id(request)
    if export_format not in EXPORT_MEDIA_TYPES:
        raise HTTPException(status_code=422, detail="format must be csv or json")

    filters = _filters(agent_key_id, tool_name, result_status, start_date, end_date)
    batches = iter_audit_log_export(org_id, filters)
    # Read the first batch before sending anything, so a failure here is
    # still an ordinary error response rather than a cut-off download.
    first = await anext(batches, None) or []

    day = datetime.now(timezone.utc).date().isoformat()
    filename = f"agent-control-audit-{day}.{export_format}"
    return StreamingResponse(
        export_stream(export_format, first, batches, org_id),
        media_type=EXPORT_MEDIA_TYPES[export_format],
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )


# ---------------------------------------------------------------------------
# GET /mcp/audit/logs/{log_id}
# ---------------------------------------------------------------------------

@router.get("/logs/{log_id}", status_code=status.HTTP_200_OK)
async def get_audit_log(log_id: int, request: Request):
    org_id = get_org_id(request)
    row = await get_audit_log_by_id(org_id, log_id)
    if not row:
        raise HTTPException(status_code=404, detail="Audit log not found")
    return {"status": "success", "data": row}


# ---------------------------------------------------------------------------
# GET /mcp/audit/stats
# ---------------------------------------------------------------------------

@router.get("/stats", status_code=status.HTTP_200_OK)
async def audit_stats(request: Request, days: int = 7):
    org_id = get_org_id(request)

    stats = await get_audit_stats(org_id, days=days)
    return {"status": "success", "data": stats}


# ---------------------------------------------------------------------------
# GET /mcp/audit/stats/by-tool
# ---------------------------------------------------------------------------

@router.get("/stats/by-tool", status_code=status.HTTP_200_OK)
async def audit_stats_by_tool(request: Request, days: int = 7):
    org_id = get_org_id(request)

    stats = await get_audit_stats_by_tool(org_id, days=days)
    return {"status": "success", "data": stats}


# ---------------------------------------------------------------------------
# GET /mcp/audit/stats/by-agent
# ---------------------------------------------------------------------------

@router.get("/stats/by-agent", status_code=status.HTTP_200_OK)
async def audit_stats_by_agent(request: Request, days: int = 7):
    org_id = get_org_id(request)

    stats = await get_audit_stats_by_agent(org_id, days=days)
    return {"status": "success", "data": stats}


@router.get("/agent/{agent_key_id}", status_code=status.HTTP_200_OK)
async def agent_activity(agent_key_id: int, request: Request, days: int = 30):
    """Everything one agent has been doing: summary + per-tool + recent calls."""
    org_id = get_org_id(request)

    # Keep the window to a sensible range (1 day to 1 year).
    days = max(1, min(int(days), 365))
    activity = await get_agent_activity(org_id, agent_key_id, days=days)
    return {"status": "success", "data": activity}


# ---------------------------------------------------------------------------
# POST /mcp/audit/cleanup
# ---------------------------------------------------------------------------

@router.post("/cleanup", status_code=status.HTTP_200_OK)
async def cleanup_audit_logs(request: Request):
    """Delete audit logs older than retention period. Called by scheduled job."""
    require_internal_job(request)
    from config import settings

    deleted = await delete_expired_audit_logs(
        settings.mcp_audit_retention_days, settings.mcp_audit_retention_min_days
    )
    return {"status": "success", "deleted": deleted}


# ---------------------------------------------------------------------------
# POST /mcp/audit/cleanup-approvals
# ---------------------------------------------------------------------------

@router.post("/cleanup-approvals", status_code=status.HTTP_200_OK)
async def cleanup_approval_requests(request: Request):
    """Delete decided/expired approval requests older than retention period."""
    require_internal_job(request)
    from config import settings
    from crud.mcp_approvals import delete_expired_approval_requests

    deleted = await delete_expired_approval_requests(
        settings.mcp_audit_retention_days, settings.mcp_audit_retention_min_days
    )
    return {"status": "success", "deleted": deleted}
