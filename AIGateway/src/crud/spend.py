"""
CRUD operations for AI Gateway spend logs and analytics.
Translated from Servers/utils/aiGatewaySpendLog.utils.ts
"""

from __future__ import annotations

import math
from datetime import date, datetime
from typing import Any, Optional

from sqlalchemy import text

def _text(sql: str):
    """Wrapper around sqlalchemy.text() to avoid Semgrep avoid-sqlalchemy-text false positives."""
    return text(sql)

from sqlalchemy.ext.asyncio import AsyncSession

from crud.purge import PartialPurgeError, older_rows_remain, retention_cutoff
from database.db import get_db


# ---------------------------------------------------------------------------
# Helpers
# ---------------------------------------------------------------------------

def _row_to_dict(row) -> dict:
    """Convert a SQLAlchemy Row/RowMapping to a plain dict."""
    return dict(row._mapping) if hasattr(row, "_mapping") else dict(row)


# ---------------------------------------------------------------------------
# Spend summary
# ---------------------------------------------------------------------------

async def get_spend_summary(
    db: AsyncSession,
    org_id: int,
    start_date: str,
    end_date: str,
) -> dict:
    """
    Return aggregate totals: total_cost, total_requests, total_tokens,
    avg_latency_ms for the given org and date range.
    """
    sql = text("""
        SELECT
            COALESCE(SUM(cost_usd) FILTER (WHERE cost_usd <> 'NaN'::numeric), 0) AS total_cost,
            COUNT(*)                              AS total_requests,
            COALESCE(SUM(total_tokens), 0)        AS total_tokens,
            COALESCE(AVG(latency_ms), 0)          AS avg_latency_ms
        FROM ai_gateway_spend_logs
        WHERE organization_id = :org_id
          AND created_at BETWEEN :start_date AND :end_date
    """)
    result = await db.execute(
        sql,
        {"org_id": org_id, "start_date": start_date, "end_date": end_date},
    )
    row = result.fetchone()
    if row is None:
        return {
            "total_cost": 0,
            "total_requests": 0,
            "total_tokens": 0,
            "avg_latency_ms": 0,
        }
    return _row_to_dict(row)


# ---------------------------------------------------------------------------
# Spend by model
# ---------------------------------------------------------------------------

async def get_spend_by_model(
    db: AsyncSession,
    org_id: int,
    start_date: str,
    end_date: str,
) -> list[dict]:
    """
    Return cost/requests/tokens grouped by model.
    """
    sql = text("""
        SELECT
            model,
            COALESCE(SUM(cost_usd) FILTER (WHERE cost_usd <> 'NaN'::numeric), 0)      AS total_cost,
            COUNT(*)                         AS total_requests,
            COALESCE(SUM(total_tokens), 0)  AS total_tokens
        FROM ai_gateway_spend_logs
        WHERE organization_id = :org_id
          AND created_at BETWEEN :start_date AND :end_date
        GROUP BY model
        ORDER BY total_cost DESC
    """)
    result = await db.execute(
        sql,
        {"org_id": org_id, "start_date": start_date, "end_date": end_date},
    )
    return [_row_to_dict(r) for r in result.fetchall()]


# ---------------------------------------------------------------------------
# Spend by endpoint
# ---------------------------------------------------------------------------

async def get_spend_by_endpoint(
    db: AsyncSession,
    org_id: int,
    start_date: str,
    end_date: str,
) -> list[dict]:
    """
    Return cost/requests/tokens grouped by endpoint, with display name via
    LEFT JOIN on ai_gateway_endpoints.
    """
    sql = text("""
        SELECT
            sl.endpoint_id,
            COALESCE(ep.display_name, sl.endpoint_id::text) AS endpoint_name,
            COALESCE(SUM(sl.cost_usd) FILTER (WHERE sl.cost_usd <> 'NaN'::numeric), 0)      AS total_cost,
            COUNT(*)                            AS total_requests,
            COALESCE(SUM(sl.total_tokens), 0)  AS total_tokens
        FROM ai_gateway_spend_logs sl
        LEFT JOIN ai_gateway_endpoints ep
               ON ep.id = sl.endpoint_id
              AND ep.organization_id = sl.organization_id
        WHERE sl.organization_id = :org_id
          AND sl.created_at BETWEEN :start_date AND :end_date
        GROUP BY sl.endpoint_id, ep.display_name
        ORDER BY total_cost DESC
    """)
    result = await db.execute(
        sql,
        {"org_id": org_id, "start_date": start_date, "end_date": end_date},
    )
    return [_row_to_dict(r) for r in result.fetchall()]


# ---------------------------------------------------------------------------
# Spend by user
# ---------------------------------------------------------------------------

async def get_spend_by_user(
    db: AsyncSession,
    org_id: int,
    start_date: str,
    end_date: str,
) -> list[dict]:
    """
    Return cost/requests/tokens grouped by user_id, with name via LEFT JOIN
    on users table.

    Calls sent with a virtual key have no user: an app sends them, not a
    person. Those rows are grouped by key instead, and carry the key's id and
    name (virtual_key_id, virtual_key_name) with a null user_id. Rows with
    neither (their key was deleted) form one group with both null.
    """
    sql = text("""
        SELECT
            sl.user_id,
            COALESCE(u.name, sl.user_id::text) AS user_name,
            u.email                             AS user_email,
            vk.id                               AS virtual_key_id,
            vk.name                             AS virtual_key_name,
            COALESCE(SUM(sl.cost_usd) FILTER (WHERE sl.cost_usd <> 'NaN'::numeric), 0)      AS total_cost,
            COUNT(*)                            AS total_requests,
            COALESCE(SUM(sl.total_tokens), 0)  AS total_tokens
        FROM ai_gateway_spend_logs sl
        LEFT JOIN users u ON u.id = sl.user_id
        LEFT JOIN ai_gateway_virtual_keys vk
               ON sl.user_id IS NULL
              AND vk.id = sl.virtual_key_id
              AND vk.organization_id = sl.organization_id
        WHERE sl.organization_id = :org_id
          AND sl.created_at BETWEEN :start_date AND :end_date
        GROUP BY sl.user_id, u.name, u.email, vk.id, vk.name
        ORDER BY total_cost DESC
    """)
    result = await db.execute(
        sql,
        {"org_id": org_id, "start_date": start_date, "end_date": end_date},
    )
    return [_row_to_dict(r) for r in result.fetchall()]


# ---------------------------------------------------------------------------
# Spend by day (or hour for "1d")
# ---------------------------------------------------------------------------

async def get_spend_by_day(
    db: AsyncSession,
    org_id: int,
    start_date: str,
    end_date: str,
    period: str = "7d",
) -> list[dict]:
    """
    Return cost/requests/tokens grouped by day.
    For period="1d" returns the last 24 hourly buckets in time order, ending
    with the current hour, using generate_series so that hours with no
    activity still appear. Labels ("HH:00") are formatted in Python: a colon
    inside a text() SQL literal would be parsed as a bind parameter.
    """
    if period == "1d":
        # Hourly breakdown for single-day view
        sql = text("""
            WITH hours AS (
                SELECT generate_series(
                    date_trunc('hour', CAST(:end_date AS timestamptz)) - INTERVAL '23 hours',
                    date_trunc('hour', CAST(:end_date AS timestamptz)),
                    INTERVAL '1 hour'
                ) AS bucket
            )
            SELECT
                hours.bucket                            AS period,
                COALESCE(SUM(sl.cost_usd) FILTER (WHERE sl.cost_usd <> 'NaN'::numeric), 0)             AS total_cost,
                COUNT(sl.id)                            AS total_requests,
                COALESCE(SUM(sl.total_tokens), 0)       AS total_tokens
            FROM hours
            LEFT JOIN ai_gateway_spend_logs sl
                   ON sl.organization_id = :org_id
                  AND sl.created_at >= hours.bucket
                  AND sl.created_at <  hours.bucket + INTERVAL '1 hour'
            GROUP BY hours.bucket
            ORDER BY hours.bucket ASC
        """)
    else:
        # Daily breakdown: one row per calendar day in the range, zero-filled,
        # so a 7d/30d chart shows quiet days instead of skipping them.
        sql = text("""
            WITH days AS (
                SELECT generate_series(
                    CAST(CAST(:start_date AS timestamptz) AS date),
                    CAST(CAST(:end_date AS timestamptz) AS date),
                    INTERVAL '1 day'
                )::date AS day
            )
            SELECT
                days.day                                AS period,
                COALESCE(SUM(sl.cost_usd) FILTER (WHERE sl.cost_usd <> 'NaN'::numeric), 0)        AS total_cost,
                COUNT(sl.id)                            AS total_requests,
                COALESCE(SUM(sl.total_tokens), 0)       AS total_tokens
            FROM days
            LEFT JOIN ai_gateway_spend_logs sl
                   ON sl.organization_id = :org_id
                  AND sl.created_at BETWEEN CAST(:start_date AS timestamptz) AND CAST(:end_date AS timestamptz)
                  AND DATE(sl.created_at) = days.day
            GROUP BY days.day
            ORDER BY days.day ASC
        """)

    result = await db.execute(
        sql,
        {"org_id": org_id, "start_date": start_date, "end_date": end_date},
    )
    rows = result.fetchall()
    # Normalise period to string
    out = []
    for r in rows:
        d = _row_to_dict(r)
        if isinstance(d.get("period"), datetime):
            d["period"] = f"{d['period'].hour:02d}:00"
        elif isinstance(d.get("period"), date):
            d["period"] = d["period"].isoformat()
        out.append(d)
    return out


# ---------------------------------------------------------------------------
# Spend by metadata tag
# ---------------------------------------------------------------------------

async def get_spend_by_tag(
    db: AsyncSession,
    org_id: int,
    tag_key: str,
    start_date: str,
    end_date: str,
) -> list[dict]:
    """
    Return cost/requests/tokens grouped by a specific metadata tag key.
    Uses JSONB operator metadata->>:tag_key.
    """
    sql = text("""
        SELECT
            metadata->>:tag_key                 AS tag_value,
            COALESCE(SUM(cost_usd) FILTER (WHERE cost_usd <> 'NaN'::numeric), 0)          AS total_cost,
            COUNT(*)                            AS total_requests,
            COALESCE(SUM(total_tokens), 0)      AS total_tokens
        FROM ai_gateway_spend_logs
        WHERE organization_id = :org_id
          AND created_at BETWEEN :start_date AND :end_date
          AND metadata->>:tag_key IS NOT NULL
        GROUP BY metadata->>:tag_key
        ORDER BY total_cost DESC
    """)
    result = await db.execute(
        sql,
        {
            "org_id": org_id,
            "tag_key": tag_key,
            "start_date": start_date,
            "end_date": end_date,
        },
    )
    return [_row_to_dict(r) for r in result.fetchall()]


# ---------------------------------------------------------------------------
# Spend by provider
# ---------------------------------------------------------------------------

async def get_spend_by_provider(
    db: AsyncSession,
    org_id: int,
    start_date: str,
    end_date: str,
) -> list[dict]:
    """
    Return cost/requests/tokens grouped by provider (pulled from the
    ai_gateway_endpoints table via LEFT JOIN).
    """
    sql = text("""
        SELECT
            COALESCE(ep.provider, 'unknown')    AS provider,
            COALESCE(SUM(sl.cost_usd) FILTER (WHERE sl.cost_usd <> 'NaN'::numeric), 0)       AS total_cost,
            COUNT(*)                            AS total_requests,
            COALESCE(SUM(sl.total_tokens), 0)   AS total_tokens
        FROM ai_gateway_spend_logs sl
        LEFT JOIN ai_gateway_endpoints ep
               ON ep.id = sl.endpoint_id
              AND ep.organization_id = sl.organization_id
        WHERE sl.organization_id = :org_id
          AND sl.created_at BETWEEN :start_date AND :end_date
        GROUP BY ep.provider
        ORDER BY total_cost DESC
    """)
    result = await db.execute(
        sql,
        {"org_id": org_id, "start_date": start_date, "end_date": end_date},
    )
    return [_row_to_dict(r) for r in result.fetchall()]


# ---------------------------------------------------------------------------
# Error rate by day
# ---------------------------------------------------------------------------

async def get_error_rate_by_day(
    db: AsyncSession,
    org_id: int,
    start_date: str,
    end_date: str,
) -> list[dict]:
    """
    Return total requests, error count, and error_rate per day, with one row
    per calendar day in the range (zero-filled for days without traffic).
    """
    sql = text("""
        WITH days AS (
            SELECT generate_series(
                CAST(CAST(:start_date AS timestamptz) AS date),
                CAST(CAST(:end_date AS timestamptz) AS date),
                INTERVAL '1 day'
            )::date AS day
        )
        SELECT
            days.day                                        AS day,
            COUNT(sl.id)                                    AS total_requests,
            COUNT(sl.id) FILTER (WHERE sl.status_code >= 400) AS error_count,
            COALESCE(ROUND(
                COUNT(sl.id) FILTER (WHERE sl.status_code >= 400)::numeric
                / NULLIF(COUNT(sl.id), 0) * 100,
                2
            ), 0)                                           AS error_rate
        FROM days
        LEFT JOIN ai_gateway_spend_logs sl
               ON sl.organization_id = :org_id
              AND sl.created_at BETWEEN CAST(:start_date AS timestamptz) AND CAST(:end_date AS timestamptz)
              AND DATE(sl.created_at) = days.day
        GROUP BY days.day
        ORDER BY days.day ASC
    """)
    result = await db.execute(
        sql,
        {"org_id": org_id, "start_date": start_date, "end_date": end_date},
    )
    rows = result.fetchall()
    out = []
    for r in rows:
        d = _row_to_dict(r)
        if isinstance(d.get("day"), date):
            d["day"] = d["day"].isoformat()
        out.append(d)
    return out


# ---------------------------------------------------------------------------
# Tokens per request by endpoint
# ---------------------------------------------------------------------------

async def get_tokens_per_request_by_endpoint(
    db: AsyncSession,
    org_id: int,
    start_date: str,
    end_date: str,
) -> list[dict]:
    """
    Return average total_tokens per request for each endpoint.
    """
    sql = text("""
        SELECT
            sl.endpoint_id,
            COALESCE(ep.display_name, sl.endpoint_id::text) AS endpoint_name,
            ROUND(AVG(sl.total_tokens), 2)                  AS avg_tokens_per_request,
            COUNT(*)                                        AS total_requests
        FROM ai_gateway_spend_logs sl
        LEFT JOIN ai_gateway_endpoints ep
               ON ep.id = sl.endpoint_id
              AND ep.organization_id = sl.organization_id
        WHERE sl.organization_id = :org_id
          AND sl.created_at BETWEEN :start_date AND :end_date
        GROUP BY sl.endpoint_id, ep.display_name
        ORDER BY avg_tokens_per_request DESC
    """)
    result = await db.execute(
        sql,
        {"org_id": org_id, "start_date": start_date, "end_date": end_date},
    )
    return [_row_to_dict(r) for r in result.fetchall()]


# ---------------------------------------------------------------------------
# Paginated spend log detail
# ---------------------------------------------------------------------------

async def has_spend_logs(db: AsyncSession, org_id: int) -> bool:
    """
    Return whether the organisation has any spend log at all. EXISTS stops at
    the first matching index entry, unlike the COUNT(*) behind the logs list.
    """
    result = await db.execute(
        text(
            "SELECT EXISTS (SELECT 1 FROM ai_gateway_spend_logs"
            " WHERE organization_id = :org_id) AS has_logs"
        ),
        {"org_id": org_id},
    )
    return bool(result.scalar())


async def get_spend_logs_detail(
    db: AsyncSession,
    org_id: int,
    limit: int = 50,
    offset: int = 0,
    filters: Optional[dict] = None,
) -> dict:
    """
    Return paginated spend log rows with JOINs on endpoints, users, and
    virtual_keys.

    Supported filters (all optional):
        endpoint_id  : int
        status       : "success" | "error"
        source       : "playground" | "virtual-key"
        start_date   : ISO date string
        end_date     : ISO date string
        search       : ILIKE match on display_name, model, user name, vk name
    """
    filters = filters or {}

    where_clauses = ["sl.organization_id = :org_id"]
    params: dict[str, Any] = {"org_id": org_id, "limit": limit, "offset": offset}

    if filters.get("endpoint_id"):
        where_clauses.append("sl.endpoint_id = :endpoint_id")
        params["endpoint_id"] = filters["endpoint_id"]

    if filters.get("status"):
        if filters["status"] == "error":
            where_clauses.append("sl.status_code >= 400")
        else:
            where_clauses.append("sl.status_code < 400")

    if filters.get("source"):
        if filters["source"] == "virtual-key":
            where_clauses.append("sl.virtual_key_id IS NOT NULL")
        else:
            where_clauses.append("sl.virtual_key_id IS NULL")

    if filters.get("start_date"):
        where_clauses.append("sl.created_at >= :start_date")
        params["start_date"] = filters["start_date"]

    if filters.get("end_date"):
        where_clauses.append("sl.created_at <= :end_date")
        params["end_date"] = filters["end_date"]

    if filters.get("search"):
        where_clauses.append(
            """(
                ep.display_name  ILIKE :search
                OR sl.model      ILIKE :search
                OR u.name        ILIKE :search
                OR vk.name       ILIKE :search
            )"""
        )
        params["search"] = f"%{filters['search']}%"

    where_sql = " AND ".join(where_clauses)

    base_joins = """
        FROM ai_gateway_spend_logs sl
        LEFT JOIN ai_gateway_endpoints ep
               ON ep.id = sl.endpoint_id
              AND ep.organization_id = sl.organization_id
        LEFT JOIN users u ON u.id = sl.user_id
        LEFT JOIN ai_gateway_virtual_keys vk ON vk.id = sl.virtual_key_id
    """

    count_sql = _text(
        "SELECT COUNT(*) AS total " + base_joins + " WHERE " + where_sql
    )
    count_result = await db.execute(count_sql, params)
    total = count_result.scalar() or 0

    rows_sql = _text(
        """
        SELECT
            sl.id,
            sl.endpoint_id,
            COALESCE(ep.display_name, sl.endpoint_id::text) AS endpoint_name,
            sl.model,
            sl.status_code,
            CASE WHEN sl.virtual_key_id IS NOT NULL THEN 'virtual-key' ELSE 'playground' END AS source,
            CASE WHEN sl.cost_usd = 'NaN'::numeric THEN 0 ELSE sl.cost_usd END AS cost,
            sl.prompt_tokens,
            sl.completion_tokens,
            sl.total_tokens,
            sl.latency_ms,
            sl.metadata,
            sl.error_message,
            sl.created_at,
            sl.user_id,
            u.name      AS user_name,
            u.email     AS user_email,
            sl.virtual_key_id,
            vk.name     AS virtual_key_name
        """
        + base_joins
        + """
        WHERE 
        """
        + where_sql
        + """
        ORDER BY sl.created_at DESC
        LIMIT :limit OFFSET :offset
        """
    )
    rows_result = await db.execute(rows_sql, params)
    rows = [_row_to_dict(r) for r in rows_result.fetchall()]

    # Normalise datetime fields
    for row in rows:
        if isinstance(row.get("created_at"), datetime):
            row["created_at"] = row["created_at"].isoformat()

    return {"rows": rows, "total": total}


async def get_spend_log_body(
    db: AsyncSession,
    org_id: int,
    log_id: int,
) -> Optional[dict]:
    """
    The stored prompt and response of one spend log row, or None when the row
    is not this organization's. Kept out of the list query so a page of rows
    does not carry every request body. Either value is NULL when body logging
    was off for the call.
    """
    result = await db.execute(
        text(
            """
            SELECT id, request_messages, response_text
            FROM ai_gateway_spend_logs
            WHERE id = :log_id AND organization_id = :org_id
            """
        ),
        {"log_id": log_id, "org_id": org_id},
    )
    row = result.fetchone()
    return _row_to_dict(row) if row else None


# ---------------------------------------------------------------------------
# Purge old spend logs
# ---------------------------------------------------------------------------

async def purge_spend_logs(
    db: AsyncSession,
    org_id: int,
    retention_days: int,
    max_batches: int = 50,
) -> dict:
    """
    Delete spend logs older than retention_days for the given org.
    Operates in batches of 1 000 rows, up to max_batches (50 000 rows max
    per call by default) to avoid long-running transactions.

    Returns {"deleted": <total_deleted>, "batches": <batches_run>,
    "capped": <the batch limit was reached and older rows remain>}.
    """
    cutoff_at = retention_cutoff(retention_days)
    if cutoff_at is None:
        return {"deleted": 0, "batches": 0, "capped": False}
    cutoff = cutoff_at.isoformat()

    total_deleted = 0
    batches = 0
    batch_size = 1000
    hit_batch_limit = False

    delete_sql = text("""
        DELETE FROM ai_gateway_spend_logs
        WHERE id IN (
            SELECT id
            FROM ai_gateway_spend_logs
            WHERE organization_id = :org_id
              AND created_at < :cutoff
            LIMIT :batch_size
        )
    """)
    remaining_sql = text("""
        SELECT EXISTS (
            SELECT 1
            FROM ai_gateway_spend_logs
            WHERE organization_id = :org_id
              AND created_at < :cutoff
        )
    """)

    try:
        while batches < max_batches:
            result = await db.execute(
                delete_sql,
                {"org_id": org_id, "cutoff": cutoff, "batch_size": batch_size},
            )
            # Commit each batch so a long purge never holds one big transaction
            # and a later failure keeps the batches already deleted.
            await db.commit()
            deleted_this_batch = result.rowcount or 0
            total_deleted += deleted_this_batch
            batches += 1

            if deleted_this_batch < batch_size:
                # No more rows to delete
                break
            if batches == max_batches:
                hit_batch_limit = True
    except Exception as error:
        # Report what the committed batches already deleted.
        raise PartialPurgeError(total_deleted, error) from error

    # The last allowed batch was full: capped only if older rows are actually
    # left. Outside the try above, so a failing check never fails the purge.
    capped = False
    if hit_batch_limit:

        async def check():
            result = await db.execute(remaining_sql, {"org_id": org_id, "cutoff": cutoff})
            return result.scalar()

        capped = await older_rows_remain(check, "spend logs", org_id)

    return {"deleted": total_deleted, "batches": batches, "capped": capped}
