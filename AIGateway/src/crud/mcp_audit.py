import logging
from typing import AsyncIterator, Optional

from sqlalchemy import text
from database.db import get_db
from utils.agent_run_id import approval_tool_name
from utils.pg_text import storable_text

logger = logging.getLogger(__name__)

# The proxy logs an open circuit breaker as "blocked" with this summary. It is
# an upstream outage, not a policy denial, so per-agent "denied" counts skip it.
CIRCUIT_BREAKER_SUMMARY = "Circuit breaker open: upstream MCP server unavailable"

# A person's approve or deny of an agent action is logged as its own row
# (written by crud/mcp_approvals.decide_approval).
DECISION_STATUSES = ("approval_approved", "approval_denied")

# Rows about a tool's definition: what a discovery found and what an Admin
# decided (written by crud/mcp_tool_definitions.insert_tool_log).
DEFINITION_STATUSES = (
    "tool_new", "tool_changed", "tool_restored", "tool_approved", "tool_rejected", "tool_removed",
)

# Neither kind is a tool call, so the call counts below leave both out.
NON_CALL_STATUSES = DECISION_STATUSES + DEFINITION_STATUSES


def _audit_logs_where(org_id: int, filters: Optional[dict]) -> tuple[str, dict]:
    """WHERE clause and bind params for the Activity filters. Shared by the
    list and the export, so both always pick the same rows. Only the
    allow-listed clauses below are joined; every value is a bind parameter."""
    filters = filters or {}

    where_clauses = ["al.organization_id = :org_id"]
    params: dict = {"org_id": org_id}

    if filters.get("agent_key_id"):
        where_clauses.append("al.agent_key_id = :agent_key_id")
        params["agent_key_id"] = int(filters["agent_key_id"])

    if filters.get("tool_name"):
        # As the log shows it, or as the agent sent it.
        name = filters["tool_name"]
        where_clauses.append("al.tool_name = ANY(:tool_names)")
        params["tool_names"] = [storable_text(name), approval_tool_name(name)]

    if filters.get("result_status"):
        where_clauses.append("al.result_status = :result_status")
        params["result_status"] = filters["result_status"]

    if filters.get("start_date"):
        where_clauses.append("al.created_at >= :start_date")
        params["start_date"] = filters["start_date"]

    if filters.get("end_date"):
        where_clauses.append("al.created_at <= :end_date")
        params["end_date"] = filters["end_date"]

    return " AND ".join(where_clauses), params


async def get_audit_logs(
    org_id: int,
    limit: int = 50,
    offset: int = 0,
    filters: Optional[dict] = None,
) -> dict:
    """Paginated audit logs with optional filters, joined with agent key name.

    Returns ``{"data": [...], "total": int, "limit": int, "offset": int}``.
    """
    where_sql, params = _audit_logs_where(org_id, filters)
    params.update(limit=limit, offset=offset)

    # Build SQL by concatenating static fragments. The dynamic portion
    # (where_sql) is composed only from the allow-listed clauses above and
    # uses bind parameters for all variable values.
    count_sql = (
        "SELECT COUNT(*) AS total\n"
        "FROM ai_gateway_mcp_audit_logs al\n"
        "WHERE " + where_sql
    )

    data_sql = (
        "SELECT\n"
        "    al.id,\n"
        "    al.organization_id,\n"
        "    al.agent_key_id,\n"
        "    al.server_id,\n"
        "    al.tool_name,\n"
        "    al.arguments,\n"
        "    al.result_status,\n"
        "    al.result_summary,\n"
        "    al.is_error,\n"
        "    al.latency_ms,\n"
        "    al.session_id,\n"
        "    al.metadata,\n"
        "    al.created_at,\n"
        "    ak.name AS agent_key_name\n"
        "FROM ai_gateway_mcp_audit_logs al\n"
        "LEFT JOIN ai_gateway_mcp_agent_keys ak ON ak.id = al.agent_key_id\n"
        "WHERE " + where_sql + "\n"
        "ORDER BY al.created_at DESC\n"
        "LIMIT :limit OFFSET :offset"
    )

    async with get_db() as db:
        count_result = await db.execute(text(count_sql), params)
        total = count_result.scalar() or 0

        result = await db.execute(text(data_sql), params)
        rows = result.mappings().all()
        data = [dict(row) for row in rows]

    return {"data": data, "total": total, "limit": limit, "offset": offset}


# Rows per export batch: one query each, oldest first.
EXPORT_BATCH_SIZE = 1000


async def iter_audit_log_export(
    org_id: int,
    filters: Optional[dict] = None,
    batch_size: int = EXPORT_BATCH_SIZE,
) -> AsyncIterator[list[dict]]:
    """The organization's Agent Control rows for an export, in batches of up
    to ``batch_size``, oldest first, keyset paginated on ``id`` (no OFFSET).
    Same filters as ``get_audit_logs``. Each row carries the seal that covers
    it (``seal_seq``, ``seal_hash``), both null while it is not sealed yet.
    Tool results (``result_response``) are left out on purpose.

    The seal join only looks at the organization's Agent Control seals that
    overlap the batch's id range, so it stays cheap however many seals there
    are. Each batch uses its own session, so no connection is held while the
    client reads the stream.
    """
    where_sql, base_params = _audit_logs_where(org_id, filters)
    sql = (
        "WITH b AS (\n"
        "    SELECT al.id, al.created_at, al.agent_key_id, al.server_id,\n"
        "           al.tool_name, al.tool_use_id, al.result_status,\n"
        "           al.result_summary, al.is_error, al.latency_ms,\n"
        "           al.session_id, al.matched_rule_name, al.arguments\n"
        "    FROM ai_gateway_mcp_audit_logs al\n"
        "    WHERE " + where_sql + " AND al.id > :after_id\n"
        "    ORDER BY al.id\n"
        "    LIMIT :batch_size\n"
        "), s AS (\n"
        "    SELECT s.seq, s.after_id, s.through_id, s.seal_hash\n"
        "    FROM ai_gateway_log_seals s\n"
        "    WHERE s.organization_id = :org_id AND s.log_type = 'agent_control'\n"
        "      AND s.through_id >= (SELECT MIN(id) FROM b)\n"
        "      AND s.after_id < (SELECT MAX(id) FROM b)\n"
        ")\n"
        "SELECT b.id, b.created_at, b.agent_key_id, ak.name AS agent_key_name,\n"
        "       b.server_id, b.tool_name, b.tool_use_id, b.result_status,\n"
        "       b.result_summary, b.is_error, b.latency_ms, b.session_id,\n"
        "       b.matched_rule_name, b.arguments,\n"
        "       s.seq AS seal_seq, s.seal_hash\n"
        "FROM b\n"
        "LEFT JOIN ai_gateway_mcp_agent_keys ak ON ak.id = b.agent_key_id\n"
        "LEFT JOIN s ON b.id > s.after_id AND b.id <= s.through_id\n"
        "ORDER BY b.id"
    )

    after_id = 0
    while True:
        params = {**base_params, "after_id": after_id, "batch_size": batch_size}
        async with get_db() as db:
            result = await db.execute(text(sql), params)
            rows = [dict(row) for row in result.mappings().all()]
        if not rows:
            return
        yield rows
        if len(rows) < batch_size:
            return
        after_id = rows[-1]["id"]


async def get_audit_stats(org_id: int, days: int = 7) -> dict:
    """Aggregate audit stats for the given org over the last N days."""
    sql = """
        SELECT
            COUNT(*) AS total_calls,
            COUNT(*) FILTER (WHERE is_error) AS error_count,
            COALESCE(AVG(latency_ms), 0) AS avg_latency_ms,
            COUNT(DISTINCT tool_name) AS unique_tools,
            COUNT(DISTINCT agent_key_id) AS unique_agents
        FROM ai_gateway_mcp_audit_logs
        WHERE organization_id = :org_id
          AND created_at >= NOW() - INTERVAL '1 day' * :days
          AND result_status <> ALL(:non_call_statuses)
    """

    async with get_db() as db:
        result = await db.execute(text(sql), {"org_id": org_id, "days": int(days), "non_call_statuses": list(NON_CALL_STATUSES)})
        row = result.mappings().first()
        if row is None:
            return {
                "total_calls": 0,
                "error_count": 0,
                "avg_latency_ms": 0,
                "unique_tools": 0,
                "unique_agents": 0,
            }
        return {
            "total_calls": row["total_calls"],
            "error_count": row["error_count"],
            "avg_latency_ms": round(float(row["avg_latency_ms"]), 2),
            "unique_tools": row["unique_tools"],
            "unique_agents": row["unique_agents"],
        }


async def get_audit_stats_by_tool(org_id: int, days: int = 7) -> list[dict]:
    """Audit stats grouped by tool_name over the last N days."""
    sql = """
        SELECT
            tool_name,
            COUNT(*) AS count,
            COUNT(*) FILTER (WHERE is_error) AS error_count,
            COALESCE(AVG(latency_ms), 0) AS avg_latency_ms
        FROM ai_gateway_mcp_audit_logs
        WHERE organization_id = :org_id
          AND created_at >= NOW() - INTERVAL '1 day' * :days
          AND result_status <> ALL(:non_call_statuses)
        GROUP BY tool_name
        ORDER BY count DESC
    """

    async with get_db() as db:
        result = await db.execute(text(sql), {"org_id": org_id, "days": int(days), "non_call_statuses": list(NON_CALL_STATUSES)})
        rows = result.mappings().all()
        return [
            {
                "tool_name": row["tool_name"],
                "count": row["count"],
                "error_count": row["error_count"],
                "avg_latency_ms": round(float(row["avg_latency_ms"]), 2),
            }
            for row in rows
        ]


async def get_audit_stats_by_agent(org_id: int, days: int = 7) -> list[dict]:
    """Audit stats grouped by agent key over the last N days."""
    sql = """
        SELECT
            al.agent_key_id,
            ak.name AS agent_key_name,
            COUNT(*) AS count,
            COUNT(*) FILTER (WHERE al.is_error) AS error_count,
            COALESCE(AVG(al.latency_ms), 0) AS avg_latency_ms
        FROM ai_gateway_mcp_audit_logs al
        LEFT JOIN ai_gateway_mcp_agent_keys ak ON ak.id = al.agent_key_id
        WHERE al.organization_id = :org_id
          AND al.created_at >= NOW() - INTERVAL '1 day' * :days
          AND al.result_status <> ALL(:non_call_statuses)
        GROUP BY al.agent_key_id, ak.name
        ORDER BY count DESC
    """

    async with get_db() as db:
        result = await db.execute(text(sql), {"org_id": org_id, "days": int(days), "non_call_statuses": list(NON_CALL_STATUSES)})
        rows = result.mappings().all()
        return [
            {
                "agent_key_id": row["agent_key_id"],
                "agent_key_name": row["agent_key_name"],
                "count": row["count"],
                "error_count": row["error_count"],
                "avg_latency_ms": round(float(row["avg_latency_ms"]), 2),
            }
            for row in rows
        ]


async def get_agent_activity(org_id: int, agent_key_id: int, days: int = 30) -> dict:
    """Everything one agent has been doing over the last N days: a summary
    (calls, runs, denials, approvals, monitor-only would-block / would-need-approval
    counts, errors, avg latency, last active) plus the tools
    it used and its most recent tool calls. Powers the per-agent activity view."""
    params = {
        "org_id": org_id,
        "akid": agent_key_id,
        "days": int(days),
        "circuit_breaker": CIRCUIT_BREAKER_SUMMARY,
        "non_call_statuses": list(NON_CALL_STATUSES),
    }

    async with get_db() as db:
        summary = (await db.execute(
            text("""
                SELECT
                    COUNT(*) AS total_calls,
                    COUNT(*) FILTER (
                        WHERE result_status = 'blocked'
                          AND result_summary IS DISTINCT FROM :circuit_breaker
                    ) AS denied,
                    COUNT(*) FILTER (WHERE result_status = 'approval_required') AS approvals,
                    -- Monitor-only keys: what would have been denied / held for
                    -- approval. Kept apart from denied and approvals above.
                    COUNT(*) FILTER (WHERE result_status = 'would_block') AS would_block_count,
                    COUNT(*) FILTER (
                        WHERE result_status = 'would_need_approval'
                    ) AS would_need_approval_count,
                    COUNT(*) FILTER (WHERE is_error) AS errors,
                    COUNT(DISTINCT agent_run_id) AS runs,
                    COALESCE(AVG(latency_ms), 0) AS avg_latency_ms,
                    MAX(created_at) AS last_active
                FROM ai_gateway_mcp_audit_logs
                WHERE organization_id = :org_id AND agent_key_id = :akid
                  AND created_at >= NOW() - INTERVAL '1 day' * :days
                  AND result_status <> ALL(:non_call_statuses)
            """),
            params,
        )).mappings().fetchone()

        by_tool = (await db.execute(
            text("""
                SELECT tool_name, COUNT(*) AS count,
                       COUNT(*) FILTER (
                        WHERE result_status = 'blocked'
                          AND result_summary IS DISTINCT FROM :circuit_breaker
                    ) AS denied,
                       COUNT(*) FILTER (WHERE result_status = 'would_block') AS would_block_count,
                       COUNT(*) FILTER (
                        WHERE result_status = 'would_need_approval') AS would_need_approval_count
                FROM ai_gateway_mcp_audit_logs
                WHERE organization_id = :org_id AND agent_key_id = :akid
                  AND created_at >= NOW() - INTERVAL '1 day' * :days
                  AND result_status <> ALL(:non_call_statuses)
                GROUP BY tool_name ORDER BY count DESC
            """),
            params,
        )).mappings().all()

        recent = (await db.execute(
            text("""
                SELECT id, tool_name, result_status, matched_rule_name,
                       latency_ms, created_at
                FROM ai_gateway_mcp_audit_logs
                WHERE organization_id = :org_id AND agent_key_id = :akid
                  AND created_at >= NOW() - INTERVAL '1 day' * :days
                  AND result_status <> ALL(:non_call_statuses)
                ORDER BY created_at DESC LIMIT 50
            """),
            params,
        )).mappings().all()

    s = dict(summary) if summary else {}
    return {
        "summary": {
            "total_calls": s.get("total_calls", 0),
            "denied": s.get("denied", 0),
            "approvals": s.get("approvals", 0),
            "would_block_count": s.get("would_block_count", 0),
            "would_need_approval_count": s.get("would_need_approval_count", 0),
            "errors": s.get("errors", 0),
            "runs": s.get("runs", 0),
            "avg_latency_ms": round(float(s.get("avg_latency_ms", 0) or 0), 2),
            "last_active": s.get("last_active"),
        },
        "by_tool": [dict(r) for r in by_tool],
        "recent": [dict(r) for r in recent],
    }


async def get_audit_log_by_id(org_id: int, log_id: int) -> dict | None:
    async with get_db() as db:
        row = (await db.execute(
            text("""
                SELECT al.id, al.agent_key_id, al.server_id, al.tool_name, al.arguments,
                       al.result_status, al.result_summary, al.is_error, al.latency_ms,
                       al.session_id, al.tool_use_id, al.result_response, al.result_truncated,
                       al.events, al.created_at, al.agent_run_path AS agent_path,
                       al.metadata->>'called_agent' AS called_agent,
                       al.matched_rule_id, al.matched_rule_name,
                       ak.name AS agent_key_name
                FROM ai_gateway_mcp_audit_logs al
                LEFT JOIN ai_gateway_mcp_agent_keys ak ON ak.id = al.agent_key_id
                WHERE al.organization_id = :org_id AND al.id = :log_id
            """),
            {"org_id": org_id, "log_id": log_id},
        )).mappings().fetchone()
        return dict(row) if row else None


# Organizations with Agent Control logs and the period each is cut at: its
# own value raised to the floor, or the deployment default. With a default of
# 0 or less, organizations without their own period keep everything; an
# organization whose own period is 0 keeps everything too.
_AUDIT_RETENTION_ORGS_SQL = """
    SELECT o.id AS organization_id,
           CASE WHEN s.mcp_audit_retention_days IS NULL THEN :default_days
                ELSE GREATEST(s.mcp_audit_retention_days, :min_days) END AS days
    FROM organizations o
    LEFT JOIN ai_gateway_guardrail_settings s ON s.organization_id = o.id
    WHERE (s.mcp_audit_retention_days IS NOT NULL OR :default_days > 0)
      AND s.mcp_audit_retention_days IS DISTINCT FROM 0
      AND EXISTS (SELECT 1 FROM ai_gateway_mcp_audit_logs l WHERE l.organization_id = o.id)
    ORDER BY o.id
"""

# Batches per organization in one cleanup run; a capped organization goes on
# the next day.
AUDIT_PRUNE_MAX_BATCHES = 500


async def delete_expired_audit_logs(
    default_days: int, min_days: int, batch_size: int = 5000
) -> int:
    """Delete Agent Control logs older than each organization's retention
    period: whole sealed batches only (crud.log_seals.prune_sealed_logs).
    One organization's failure is logged and does not stop the others.
    Returns the number of rows deleted."""
    from crud.log_seals import prune_sealed_logs
    from crud.purge import PartialPurgeError, retention_cutoff

    async with get_db() as db:
        orgs = (
            await db.execute(
                text(_AUDIT_RETENTION_ORGS_SQL),
                {"default_days": int(default_days), "min_days": int(min_days)},
            )
        ).mappings().all()

    total = 0
    for org in orgs:
        cutoff = retention_cutoff(int(org["days"]))
        if cutoff is None:
            continue
        try:
            out = await prune_sealed_logs(
                org["organization_id"], "agent_control", cutoff,
                max_batches=AUDIT_PRUNE_MAX_BATCHES, batch_size=batch_size,
            )
            total += out["deleted"]
        except PartialPurgeError as error:
            total += error.deleted
            logger.error(
                "Agent Control log cleanup failed for org %s: %s", org["organization_id"], error
            )
        except Exception as error:
            logger.error(
                "Agent Control log cleanup failed for org %s: %s", org["organization_id"], error
            )
    return total
