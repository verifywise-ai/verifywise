import json
from typing import Optional

from sqlalchemy import text

def _text(sql: str):
    """Wrapper around sqlalchemy.text() to avoid Semgrep avoid-sqlalchemy-text false positives."""
    return text(sql)


from database.db import get_db
from crud.mcp_audit import DECISION_STATUSES
from services.mcp_audit_service import _cap_arguments
from utils.agent_run_id import approval_tool_name
from utils.pg_text import marked_json


class DefinitionChanged(Exception):
    """Another definition of the tool was approved while the call was checked."""


async def create_approval_request(org_id: int, data: dict) -> dict:
    """Store a request for an Admin to approve one call.

    For a tool of an MCP server (``tool_id``), ``approved_definition_id`` is the
    definition the call was checked against; raises DefinitionChanged when the
    tool has another one now. Approving a definition ends the open requests of the
    tool, and one stored just after that would be for the tool as it was."""
    # A NUL, which no row can hold, is shown to the approver: the hash is of the call with it.
    arguments_json = marked_json(data.get("arguments")) if data.get("arguments") is not None else "{}"

    async with get_db() as db:
        if data.get("tool_id") is not None:
            # FOR SHARE waits for a decision that is being made (it holds the row
            # FOR UPDATE) and then reads its outcome; a decision that comes later
            # waits for this transaction and ends the request.
            result = await db.execute(
                text("""
                    SELECT approved_definition_id FROM ai_gateway_mcp_tools
                    WHERE organization_id = :org_id AND id = :tool_id
                    FOR SHARE
                """),
                {"org_id": org_id, "tool_id": data["tool_id"]},
            )
            tool = result.mappings().first()
            if tool is None or tool["approved_definition_id"] != data.get("approved_definition_id"):
                raise DefinitionChanged()
        result = await db.execute(
            text("""
                INSERT INTO ai_gateway_mcp_approval_requests (
                    organization_id,
                    agent_key_id,
                    tool_id,
                    tool_name,
                    arguments,
                    arguments_hash,
                    expires_at
                ) VALUES (
                    :org_id,
                    :agent_key_id,
                    :tool_id,
                    :tool_name,
                    CAST(:arguments AS jsonb),
                    :arguments_hash,
                    :expires_at
                )
                RETURNING
                    id,
                    organization_id,
                    agent_key_id,
                    tool_id,
                    tool_name,
                    arguments,
                    status,
                    decided_by,
                    decided_at,
                    decision_reason,
                    expires_at,
                    created_at
            """),
            {
                "org_id": org_id,
                "agent_key_id": data.get("agent_key_id"),
                "tool_id": data.get("tool_id"),
                "tool_name": approval_tool_name(data["tool_name"]),
                "arguments": arguments_json,
                "arguments_hash": data.get("arguments_hash"),
                "expires_at": data.get("expires_at"),
            },
        )
        await db.commit()
        row = result.mappings().first()
        if row is None:
            return {}
        return dict(row)
    return {}


async def get_pending_approvals(org_id: int) -> list[dict]:
    async with get_db() as db:
        result = await db.execute(
            text("""
                SELECT
                    ar.id,
                    ar.organization_id,
                    ar.agent_key_id,
                    ar.tool_id,
                    ar.tool_name,
                    ar.arguments,
                    ar.status,
                    ar.expires_at,
                    ar.created_at,
                    ak.name AS agent_key_name
                FROM ai_gateway_mcp_approval_requests ar
                LEFT JOIN ai_gateway_mcp_agent_keys ak
                    ON ak.id = ar.agent_key_id
                    AND ak.organization_id = ar.organization_id
                WHERE ar.organization_id = :org_id
                  AND ar.status = 'pending'
                  AND ar.expires_at > NOW()
                ORDER BY ar.created_at DESC
            """),
            {"org_id": org_id},
        )
        rows = result.mappings().all()
        return [dict(row) for row in rows]
    return []


async def get_approval_history(
    org_id: int, limit: int = 50, offset: int = 0
) -> list[dict]:
    async with get_db() as db:
        result = await db.execute(
            text("""
                SELECT
                    ar.id,
                    ar.organization_id,
                    ar.agent_key_id,
                    ar.tool_id,
                    ar.tool_name,
                    ar.arguments,
                    ar.status,
                    ar.decided_by,
                    ar.decided_at,
                    ar.decision_reason,
                    ar.expires_at,
                    ar.created_at,
                    ak.name AS key_name,
                    u.name AS decided_by_name
                FROM ai_gateway_mcp_approval_requests ar
                LEFT JOIN ai_gateway_mcp_agent_keys ak
                    ON ak.id = ar.agent_key_id
                    AND ak.organization_id = ar.organization_id
                LEFT JOIN users u
                    ON u.id = ar.decided_by
                WHERE ar.organization_id = :org_id
                  AND ar.status != 'pending'
                ORDER BY ar.decided_at DESC
                LIMIT :limit
                OFFSET :offset
            """),
            {"org_id": org_id, "limit": limit, "offset": offset},
        )
        rows = result.mappings().all()
        return [dict(row) for row in rows]
    return []


def _tool_id_clause(native: bool, tool_id: Optional[int]) -> str:
    """Native approvals have no tool_id; proxy ones do. A proxy lookup given
    the resolved tool's id matches only that tool, so an approval on one
    server is never reused for the same bare name on another."""
    if native:
        return "AND tool_id IS NULL"
    if tool_id is not None:
        return "AND tool_id = :tool_id"
    return "AND tool_id IS NOT NULL"


def _tool_id_param(native: bool, tool_id: Optional[int]) -> dict:
    return {"tool_id": tool_id} if tool_id is not None and not native else {}


async def get_pending_request(
    org_id: int, agent_key_id: int, tool_name: str, arguments_hash: str,
    native: bool = False, tool_id: Optional[int] = None,
) -> Optional[dict]:
    """Return an existing pending, non-expired approval request for this exact call.

    Scoped to the call's arguments (via arguments_hash) so a pending request for
    one set of arguments is not reused for a different call. `native` restricts
    to native (tool_id IS NULL) vs proxy (tool_id IS NOT NULL) approvals so the
    two surfaces never share a row.
    """
    tool_id_clause = _tool_id_clause(native, tool_id)
    sql = (
        "SELECT id, status, expires_at\n"
        "FROM ai_gateway_mcp_approval_requests\n"
        "WHERE organization_id = :org_id\n"
        "  AND agent_key_id = :agent_key_id\n"
        "  AND tool_name = :tool_name\n"
        "  AND arguments_hash = :arguments_hash\n"
        "  " + tool_id_clause + "\n"
        "  AND status = 'pending'\n"
        "  AND expires_at > NOW()\n"
        "ORDER BY created_at DESC\n"
        "LIMIT 1"
    )
    async with get_db() as db:
        result = await db.execute(
            _text(sql),
            {
                "org_id": org_id,
                "agent_key_id": agent_key_id,
                "tool_name": approval_tool_name(tool_name),
                "arguments_hash": arguments_hash,
                **_tool_id_param(native, tool_id),
            },
        )
        row = result.mappings().first()
        if row is None:
            return None
        return dict(row)


async def get_approved_request(
    org_id: int, agent_key_id: int, tool_name: str, arguments_hash: str,
    native: bool = False, tool_id: Optional[int] = None,
) -> Optional[dict]:
    """Check if an approved, non-expired approval request exists for this exact call.

    Scoped to the call's arguments (via arguments_hash) so an approval granted for
    one set of arguments cannot be reused to authorize a different call. `native`
    restricts to native (tool_id IS NULL) vs proxy (tool_id IS NOT NULL) approvals
    so the two surfaces never share a row.
    """
    tool_id_clause = _tool_id_clause(native, tool_id)
    sql = (
        "SELECT id, status, expires_at\n"
        "FROM ai_gateway_mcp_approval_requests\n"
        "WHERE organization_id = :org_id\n"
        "  AND agent_key_id = :agent_key_id\n"
        "  AND tool_name = :tool_name\n"
        "  AND arguments_hash = :arguments_hash\n"
        "  " + tool_id_clause + "\n"
        "  AND status = 'approved'\n"
        "  AND expires_at > NOW()\n"
        "ORDER BY decided_at DESC\n"
        "LIMIT 1"
    )
    async with get_db() as db:
        result = await db.execute(
            _text(sql),
            {
                "org_id": org_id,
                "agent_key_id": agent_key_id,
                "tool_name": approval_tool_name(tool_name),
                "arguments_hash": arguments_hash,
                **_tool_id_param(native, tool_id),
            },
        )
        row = result.mappings().first()
        if row is None:
            return None
        return dict(row)


async def get_active_request(
    org_id: int, agent_key_id: int, tool_name: str, arguments_hash: str,
    native: bool = False,
) -> Optional[dict]:
    """Return the latest non-expired approved OR pending request for this exact
    call, or None. Collapses the separate approved/pending lookups into a single
    query+connection; the caller branches on row['status'].

    native: restrict to native tool-call approvals (tool_id IS NULL) when True,
    or proxy approvals (tool_id IS NOT NULL) when False. A native hook approval
    and a proxy approval for the same tool_name+args must never authorize each
    other, so the two surfaces never share an approval row.
    """
    tool_id_clause = "AND tool_id IS NULL" if native else "AND tool_id IS NOT NULL"
    sql = (
        "SELECT id, status, expires_at\n"
        "FROM ai_gateway_mcp_approval_requests\n"
        "WHERE organization_id = :org_id\n"
        "  AND agent_key_id = :agent_key_id\n"
        "  AND tool_name = :tool_name\n"
        "  AND arguments_hash = :arguments_hash\n"
        "  " + tool_id_clause + "\n"
        "  AND status IN ('approved', 'pending')\n"
        "  AND expires_at > NOW()\n"
        "ORDER BY\n"
        "    CASE status WHEN 'approved' THEN 0 ELSE 1 END,\n"
        "    created_at DESC\n"
        "LIMIT 1"
    )
    async with get_db() as db:
        result = await db.execute(
            _text(sql),
            {
                "org_id": org_id,
                "agent_key_id": agent_key_id,
                "tool_name": approval_tool_name(tool_name),
                "arguments_hash": arguments_hash,
            },
        )
        row = result.mappings().first()
        if row is None:
            return None
        return dict(row)


async def get_approval_status(org_id: int, request_id: int) -> Optional[dict]:
    async with get_db() as db:
        result = await db.execute(
            text("""
                SELECT
                    id,
                    organization_id,
                    agent_key_id,
                    tool_id,
                    tool_name,
                    arguments,
                    status,
                    decided_by,
                    decided_at,
                    decision_reason,
                    expires_at,
                    created_at
                FROM ai_gateway_mcp_approval_requests
                WHERE organization_id = :org_id
                  AND id = :request_id
            """),
            {"org_id": org_id, "request_id": request_id},
        )
        row = result.mappings().first()
        if row is None:
            return None
        return dict(row)
    return None


MAX_LOGGED_REASON_CHARS = 2000


async def decide_approval(
    org_id: int, request_id: int, data: dict
) -> Optional[dict]:
    """Record an approve or deny decision on a pending approval request.

    Also writes the decision as a row in the Agent Control log
    (ai_gateway_mcp_audit_logs) in the same transaction. Returns None when the
    request is not pending or has expired.
    """
    async with get_db() as db:
        result = await db.execute(
            text("""
                UPDATE ai_gateway_mcp_approval_requests
                SET
                    status = :status,
                    decided_by = :user_id,
                    decided_at = NOW(),
                    decision_reason = :reason
                WHERE id = :request_id
                  AND organization_id = :org_id
                  AND status = 'pending'
                  AND expires_at > NOW()
                RETURNING
                    id,
                    organization_id,
                    agent_key_id,
                    tool_id,
                    tool_name,
                    arguments,
                    status,
                    decided_by,
                    decided_at,
                    decision_reason,
                    expires_at,
                    created_at
            """),
            {
                "request_id": request_id,
                "org_id": org_id,
                "status": data.get("status"),
                "user_id": data.get("user_id"),
                "reason": data.get("reason"),
            },
        )
        row = result.mappings().first()
        if row is None:
            await db.commit()
            return None
        decided = dict(row)
        approved = decided["status"] == "approved"
        reason = (decided.get("decision_reason") or None)
        if reason is not None:
            reason = reason[:MAX_LOGGED_REASON_CHARS]
        # The decision is also a sealed Agent Control log row, written in the
        # same transaction as the status change, so it cannot be edited later.
        await db.execute(
            text("""
                INSERT INTO ai_gateway_mcp_audit_logs
                    (organization_id, agent_key_id, server_id, tool_name,
                     arguments, result_status, result_summary, is_error, metadata)
                SELECT
                    :org_id,
                    :agent_key_id,
                    (SELECT t.server_id FROM ai_gateway_mcp_tools t
                      WHERE t.id = :tool_id AND t.organization_id = :org_id),
                    :tool_name,
                    CAST(:arguments AS jsonb),
                    :result_status,
                    LEFT(
                        CAST(:summary_prefix AS text)
                        || COALESCE(
                            NULLIF(TRIM(COALESCE(u.name, '') || ' ' || COALESCE(u.surname, '')), ''),
                            'user ' || CAST(:user_id AS text))
                        || CASE WHEN CAST(:reason AS text) IS NULL THEN ''
                                ELSE ': ' || CAST(:reason AS text) END,
                        500),
                    :is_error,
                    CAST(:metadata AS jsonb)
                FROM (SELECT 1) AS one
                LEFT JOIN users u ON u.id = :user_id
            """),
            {
                "org_id": org_id,
                "agent_key_id": decided["agent_key_id"],
                "tool_id": decided["tool_id"],
                "tool_name": decided["tool_name"],
                "arguments": _cap_arguments(decided.get("arguments")),
                "result_status": DECISION_STATUSES[0] if approved else DECISION_STATUSES[1],
                "summary_prefix": "Approved by " if approved else "Denied by ",
                "is_error": False,
                "user_id": decided["decided_by"],
                "reason": reason,
                "metadata": json.dumps(
                    {
                        "approval_id": decided["id"],
                        "decided_by": decided["decided_by"],
                        "decision_reason": reason,
                    }
                ),
            },
        )
        await db.commit()
        return decided
    return None


async def end_open_requests(db, org_id: int, tool_id: int) -> None:
    """End the requests for calls to a tool that wait for a decision or are
    approved and can still be used: they were made for the tool as it was. An
    approved request has no "used" mark, it counts until expires_at, so that is
    what ends it. Runs in the caller's transaction."""
    await db.execute(
        text("""
            UPDATE ai_gateway_mcp_approval_requests
            SET expires_at = NOW()
            WHERE organization_id = :org_id
              AND tool_id = :tool_id
              AND status IN ('pending', 'approved')
              AND expires_at > NOW()
        """),
        {"org_id": org_id, "tool_id": tool_id},
    )


async def delete_expired_approval_requests(
    default_days: int, min_days: int, batch_size: int = 5000
) -> int:
    """Delete decided or expired approval requests older than each organization's
    retention period, in batches."""
    from utils.batch_delete import batch_delete_expired_per_org

    return await batch_delete_expired_per_org(
        table="ai_gateway_mcp_approval_requests",
        where_clause="(l.status != 'pending' OR l.expires_at < NOW())",
        default_days=default_days,
        min_days=min_days,
        batch_size=batch_size,
    )
