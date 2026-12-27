"""
MCP Gateway audit service — logs every tool invocation for compliance and observability.
"""

import json
import logging
from typing import Optional

from sqlalchemy import text
from sqlalchemy.exc import IntegrityError
from database.db import get_db
from utils.agent_run_id import storable_run_id
from utils.pg_text import error_name, storable_json, storable_text

logger = logging.getLogger("uvicorn")

MAX_ARGUMENTS_SIZE = 10_240  # 10 KB
SUMMARY_CHARS = 500  # of the column


def _cap_arguments(arguments: dict | None) -> str:
    """Serialize arguments to JSON, truncating to MAX_ARGUMENTS_SIZE."""
    if not arguments:
        return "{}"
    serialized = storable_json(arguments)
    if len(serialized) <= MAX_ARGUMENTS_SIZE:
        return serialized
    original_size = len(serialized)
    return json.dumps({"_truncated": True, "_original_size": original_size})


def _summary(value: Optional[str]) -> Optional[str]:
    value = storable_text(value)
    if value and len(value) > SUMMARY_CHARS:
        return value[: SUMMARY_CHARS - 3] + "..."
    return value


async def log_tool_call(
    organization_id: int,
    agent_key_id: int,
    server_id: Optional[int],
    tool_name: str,
    arguments: Optional[dict],
    # "success", "error", "blocked", "rate_limited", "approval_required", and for
    # monitor-only agent keys (allowed through) "would_block" / "would_need_approval"
    result_status: str,
    result_summary: Optional[str],  # truncated to 500 chars
    is_error: bool,
    latency_ms: int,
    session_id: Optional[str] = None,
    metadata: Optional[dict] = None,
    tool_use_id: Optional[str] = None,
    events: Optional[list] = None,
    matched_rule_id: Optional[int] = None,
    matched_rule_name: Optional[str] = None,
    agent_run_id: Optional[str] = None,
    agent_run_path: Optional[str] = None,
    raise_errors: bool = False,
) -> Optional[int]:
    """Insert an MCP audit log entry. Fire-and-forget with error catch.
    Returns the new row's id, or None when the insert failed. With raise_errors
    the error is the caller's to handle and to log.

    matched_rule_id / matched_rule_name record which guardrail or require_approval
    rule produced a block / approval decision (decision provenance), so the
    Activity log can show *why* a tool call was stopped.

    agent_run_id is the run the call is grouped under; the session id when omitted.
    agent_run_path names the agent that made it (utils/agent_path.py).
    """
    session_id = storable_run_id(session_id)
    tool_use_id = storable_run_id(tool_use_id)
    agent_run_id = storable_run_id(agent_run_id) or session_id
    try:
        async with get_db() as db:
            inserted = await db.execute(
                text("""
                    INSERT INTO ai_gateway_mcp_audit_logs
                        (organization_id, agent_key_id, server_id, tool_name,
                         arguments, result_status, result_summary, is_error,
                         latency_ms, session_id, metadata, tool_use_id, events,
                         agent_run_id, agent_run_path, matched_rule_id, matched_rule_name)
                    VALUES
                        (:org_id, :agent_key_id, :server_id, :tool_name,
                         CAST(:arguments AS jsonb), :result_status, :result_summary, :is_error,
                         :latency_ms, :session_id, CAST(:metadata AS jsonb),
                         :tool_use_id, CAST(:events AS jsonb),
                         :agent_run_id, :agent_run_path, :matched_rule_id, :matched_rule_name)
                    RETURNING id
                """),
                {
                    "org_id": organization_id,
                    "agent_key_id": agent_key_id,
                    "server_id": server_id,
                    "tool_name": tool_name,
                    "arguments": _cap_arguments(arguments),
                    "result_status": result_status,
                    "result_summary": _summary(result_summary),
                    "is_error": is_error,
                    "latency_ms": latency_ms,
                    "session_id": session_id,
                    "metadata": storable_json(metadata or {}),
                    "tool_use_id": tool_use_id,
                    "events": storable_json(events or []),
                    "agent_run_id": agent_run_id,
                    "agent_run_path": agent_run_path,
                    "matched_rule_id": matched_rule_id,
                    "matched_rule_name": storable_text(matched_rule_name),
                },
            )
            row_id = inserted.scalar()
            await db.commit()
            return row_id
    except Exception as e:
        if raise_errors:
            raise
        logger.error(f"Failed to log MCP tool call: {error_name(e)}")
        return None


async def update_tool_call_summary(
    organization_id: int,
    audit_id: int,
    result_summary: Optional[str],
) -> None:
    """Set the result summary of an audit row written earlier (the MCP proxy
    writes the row before replying and the masked summary after). Truncated to
    500 characters like log_tool_call. Errors are logged, not raised."""
    try:
        async with get_db() as db:
            await db.execute(
                text("""
                    UPDATE ai_gateway_mcp_audit_logs
                    SET result_summary = :result_summary
                    WHERE id = :id AND organization_id = :org_id
                """),
                {"result_summary": _summary(result_summary), "id": audit_id, "org_id": organization_id},
            )
            await db.commit()
    except Exception as e:
        logger.error(f"Failed to update MCP audit summary: {error_name(e)}")


async def update_tool_result(
    organization_id: int,
    session_id: str,
    tool_use_id: str,
    agent_key_id: int,
    # None when the result could not be masked: stored as JSON null.
    result_response: Optional[dict],
    result_truncated: bool,
    outcome_event: dict,  # {"type": "...", "at": "...", "detail"?: "..."}
) -> str:
    """Update the audit row for (org, session_id, tool_use_id) with the tool result.
    Flips approval_required -> success (would_block / would_need_approval are kept),
    stores result_response (JSON null when it is None), appends outcome_event.
    Returns: "ok" | "no_match" | "forbidden" | "sealed" (the row is sealed
    and can no longer change) | "error". Fire-and-forget safe."""
    # As log_tool_call stored them, or the result would not find its call.
    session_id = storable_run_id(session_id)
    tool_use_id = storable_run_id(tool_use_id)
    try:
        async with get_db() as db:
            row = (await db.execute(
                text("""
                    SELECT id, agent_key_id, result_status, events
                    FROM ai_gateway_mcp_audit_logs
                    WHERE organization_id = :org_id
                      AND session_id = :session_id
                      AND tool_use_id = :tool_use_id
                    ORDER BY created_at DESC
                    LIMIT 1
                """),
                {"org_id": organization_id, "session_id": session_id, "tool_use_id": tool_use_id},
            )).mappings().fetchone()

            if not row:
                return "no_match"
            if row["agent_key_id"] != agent_key_id:
                return "forbidden"

            existing_events = row["events"] or []
            if isinstance(existing_events, str):
                existing_events = json.loads(existing_events)
            new_events = existing_events + [outcome_event]

            new_status = "success" if row["result_status"] == "approval_required" else row["result_status"]

            await db.execute(
                text("""
                    UPDATE ai_gateway_mcp_audit_logs
                    SET result_response = CAST(:result_response AS jsonb),
                        result_truncated = :result_truncated,
                        result_status = :new_status,
                        events = CAST(:events AS jsonb)
                    WHERE id = :id
                """),
                {
                    "id": row["id"],
                    "result_response": storable_json(result_response),
                    "result_truncated": result_truncated,
                    "new_status": new_status,
                    "events": storable_json(new_events),
                },
            )
            await db.commit()
            return "ok"
    except IntegrityError as e:
        # The row was sealed (migration a0022: Agent Control rows seal 24
        # hours after they are written) and can no longer change.
        if "is sealed" in str(e):
            logger.warning(
                "Tool result for org %s session %s arrived after its audit row was sealed",
                organization_id,
                session_id,
            )
            return "sealed"
        logger.error(f"Failed to update MCP tool result: {error_name(e)}")
        return "error"
    except Exception as e:
        logger.error(f"Failed to update MCP tool result: {error_name(e)}")
        return "error"
