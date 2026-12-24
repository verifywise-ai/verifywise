"""Read queries for agent runs — group model calls (spend_logs) and tool calls
(mcp_audit_logs) by agent_run_id within an organization."""

import re

from sqlalchemy import text
from database.db import get_db
from utils.agent_run_id import storable_run_id
from utils.pg_text import storable_text

_DIGEST = re.compile("[0-9a-f]{64}")


async def list_runs(org_id: int, limit: int = 50, offset: int = 0) -> dict:
    """One row per agent_run_id with model/tool counts, denied count, totals.

    would_block_count / would_need_approval_count count monitor-only calls that
    a policy would have stopped; they are not part of denied_count."""
    params = {"org_id": org_id, "limit": limit, "offset": offset}

    count_sql = """
        WITH model_calls AS (
            SELECT agent_run_id,
                   COUNT(*) AS model_count,
                   COALESCE(SUM(total_tokens), 0) AS tokens,
                   COALESCE(SUM(cost_usd) FILTER (WHERE cost_usd <> 'NaN'::numeric), 0) AS cost,
                   MIN(created_at) AS first_at,
                   MAX(created_at) AS last_at
            FROM ai_gateway_spend_logs
            WHERE organization_id = :org_id AND agent_run_id IS NOT NULL
            GROUP BY agent_run_id
        ),
        tool_calls AS (
            SELECT agent_run_id,
                   COUNT(*) AS tool_count,
                   COUNT(*) FILTER (WHERE result_status = 'blocked') AS denied_count,
                   COUNT(*) FILTER (WHERE result_status = 'would_block') AS would_block_count,
                   COUNT(*) FILTER (WHERE result_status = 'would_need_approval') AS would_need_approval_count,
                   MIN(created_at) AS first_at,
                   MAX(created_at) AS last_at,
                   MAX(agent_key_id) AS agent_key_id
            FROM ai_gateway_mcp_audit_logs
            WHERE organization_id = :org_id AND agent_run_id IS NOT NULL
            GROUP BY agent_run_id
        ),
        runs AS (
            SELECT
                COALESCE(m.agent_run_id, t.agent_run_id) AS agent_run_id,
                COALESCE(m.model_count, 0) AS model_count,
                COALESCE(t.tool_count, 0) AS tool_count,
                COALESCE(t.denied_count, 0) AS denied_count,
                COALESCE(t.would_block_count, 0) AS would_block_count,
                COALESCE(t.would_need_approval_count, 0) AS would_need_approval_count,
                COALESCE(m.tokens, 0) AS total_tokens,
                COALESCE(m.cost, 0) AS total_cost,
                t.agent_key_id AS agent_key_id,
                LEAST(COALESCE(m.first_at, t.first_at), COALESCE(t.first_at, m.first_at)) AS started_at,
                GREATEST(COALESCE(m.last_at, t.last_at), COALESCE(t.last_at, m.last_at)) AS last_at
            FROM model_calls m
            FULL OUTER JOIN tool_calls t ON m.agent_run_id = t.agent_run_id
        )
        SELECT COUNT(*) AS total FROM runs
    """

    data_sql = """
        WITH model_calls AS (
            SELECT agent_run_id,
                   COUNT(*) AS model_count,
                   COALESCE(SUM(total_tokens), 0) AS tokens,
                   COALESCE(SUM(cost_usd) FILTER (WHERE cost_usd <> 'NaN'::numeric), 0) AS cost,
                   MIN(created_at) AS first_at,
                   MAX(created_at) AS last_at
            FROM ai_gateway_spend_logs
            WHERE organization_id = :org_id AND agent_run_id IS NOT NULL
            GROUP BY agent_run_id
        ),
        tool_calls AS (
            SELECT agent_run_id,
                   COUNT(*) AS tool_count,
                   COUNT(*) FILTER (WHERE result_status = 'blocked') AS denied_count,
                   COUNT(*) FILTER (WHERE result_status = 'would_block') AS would_block_count,
                   COUNT(*) FILTER (WHERE result_status = 'would_need_approval') AS would_need_approval_count,
                   MIN(created_at) AS first_at,
                   MAX(created_at) AS last_at,
                   MAX(agent_key_id) AS agent_key_id
            FROM ai_gateway_mcp_audit_logs
            WHERE organization_id = :org_id AND agent_run_id IS NOT NULL
            GROUP BY agent_run_id
        ),
        runs AS (
            SELECT
                COALESCE(m.agent_run_id, t.agent_run_id) AS agent_run_id,
                COALESCE(m.model_count, 0) AS model_count,
                COALESCE(t.tool_count, 0) AS tool_count,
                COALESCE(t.denied_count, 0) AS denied_count,
                COALESCE(t.would_block_count, 0) AS would_block_count,
                COALESCE(t.would_need_approval_count, 0) AS would_need_approval_count,
                COALESCE(m.tokens, 0) AS total_tokens,
                COALESCE(m.cost, 0) AS total_cost,
                t.agent_key_id AS agent_key_id,
                LEAST(COALESCE(m.first_at, t.first_at), COALESCE(t.first_at, m.first_at)) AS started_at,
                GREATEST(COALESCE(m.last_at, t.last_at), COALESCE(t.last_at, m.last_at)) AS last_at
            FROM model_calls m
            FULL OUTER JOIN tool_calls t ON m.agent_run_id = t.agent_run_id
        )
        SELECT r.*, ak.name AS agent_key_name
        FROM runs r
        LEFT JOIN ai_gateway_mcp_agent_keys ak ON ak.id = r.agent_key_id
        ORDER BY r.last_at DESC
        LIMIT :limit OFFSET :offset
    """

    async with get_db() as db:
        total = (await db.execute(text(count_sql), {"org_id": org_id})).scalar() or 0
        rows = (await db.execute(text(data_sql), params)).mappings().all()
        data = [dict(r) for r in rows]

    return {"data": data, "total": total, "limit": limit, "offset": offset}


async def get_run(org_id: int, run_id: str) -> dict:
    """Interleaved entries (model + tool) for one run, ordered by created_at.
    run_id: as the agent sent it, or as the rows store it."""
    stored_id = storable_run_id(run_id)
    run_id = storable_text(run_id)
    params = {"org_id": org_id, "run_ids": [run_id, stored_id]}

    model_sql = """
        SELECT 'model' AS kind, created_at, model, provider,
               prompt_tokens, completion_tokens, total_tokens,
               CASE WHEN cost_usd = 'NaN'::numeric THEN 0 ELSE cost_usd END AS cost_usd,
               latency_ms, status_code, request_messages, response_text,
               NULL::int AS agent_key_id
        FROM ai_gateway_spend_logs
        WHERE organization_id = :org_id AND agent_run_id = ANY(:run_ids)
    """
    tool_sql = """
        SELECT 'tool' AS kind, created_at, tool_name AS model, NULL AS provider,
               NULL::int AS prompt_tokens, NULL::int AS completion_tokens,
               NULL::int AS total_tokens, NULL::numeric AS cost_usd,
               latency_ms, NULL::int AS status_code,
               arguments AS request_messages, result_summary AS response_text,
               agent_key_id
        FROM ai_gateway_mcp_audit_logs
        WHERE organization_id = :org_id AND agent_run_id = ANY(:run_ids)
    """

    # Ids were stored whole before they were replaced by their SHA-256.
    whole_sql = """
        SELECT agent_run_id FROM ai_gateway_spend_logs
        WHERE organization_id = :org_id
          AND encode(sha256(convert_to(agent_run_id, 'UTF8')), 'hex') = :digest
        UNION
        SELECT agent_run_id FROM ai_gateway_mcp_audit_logs
        WHERE organization_id = :org_id
          AND encode(sha256(convert_to(agent_run_id, 'UTF8')), 'hex') = :digest
    """

    async with get_db() as db:
        if _DIGEST.fullmatch(run_id):
            whole = await db.execute(text(whole_sql), {"org_id": org_id, "digest": run_id})
            # Not an id that is stored as it is and only happens to have this digest.
            params["run_ids"] += [found for found in whole.scalars() if storable_run_id(found) == run_id]
        model_rows = (await db.execute(text(model_sql), params)).mappings().all()
        tool_rows = (await db.execute(text(tool_sql), params)).mappings().all()

    entries = [dict(r) for r in model_rows] + [dict(r) for r in tool_rows]
    entries.sort(key=lambda e: e["created_at"])
    return {"agent_run_id": run_id, "entries": entries}
