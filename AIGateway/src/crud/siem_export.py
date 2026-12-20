"""Status of the SIEM export of audit events.

A job in the backend's worker (SIEM_EXPORT_ENABLED, Helm siemExport) sends
audit events as JSON lines to stdout and, when set, an OTLP endpoint. It writes
ai_gateway_siem_export_start and ai_gateway_siem_export_progress (migration
a0025); this module only reads them, for the `siem` block of GET
/log-integrity. Off: {"enabled": False}, without reading the database.

`waiting` counts only rows the worker would already send: older than
SIEM_EXPORT_LAG_SECONDS (the worker's own lag, set on both). Agent Control
seals are final when written, so agent_action_final counts every seal above
the cursor. `oldest_waiting_at` is the time of the first of those rows (the
seal's creation time for agent_action_final), so the card can tell a backlog
that has just become sendable from one the export is not moving.
"""

from typing import Optional

from sqlalchemy import text

from config import settings
from database.db import get_db

SOURCES = (
    "audit_ledger",
    "gateway_call",
    "guardrail_decision",
    "agent_action",
    "agent_action_final",
)

# Rows are counted with LIMIT WAITING_CAP + 1 so a long backlog stays cheap,
# and reported as at most WAITING_CAP.
WAITING_CAP = 10000


def _lagged(table: str, time_column: str) -> tuple[str, str]:
    """Count and first-row queries for a log table: rows of the organization
    above the cursor and older than the lag."""
    return (
        "SELECT count(*) FROM (SELECT 1 FROM " + table
        + " WHERE organization_id = :org_id AND id > :cursor"
        " AND " + time_column + " <= now() - make_interval(secs => :lag)"
        " LIMIT :cap) waiting",
        "SELECT " + time_column + " FROM " + table
        + " WHERE organization_id = :org_id AND id > :cursor"
        " AND " + time_column + " <= now() - make_interval(secs => :lag)"
        " ORDER BY id LIMIT 1",
    )


def _seals(column: str) -> tuple[str, str]:
    """Count and first-row queries for Agent Control seals above the cursor."""
    return (
        "SELECT count(*) FROM (SELECT 1 FROM ai_gateway_log_seals"
        " WHERE organization_id = :org_id AND log_type = 'agent_control'"
        " AND " + column + " > :cursor LIMIT :cap) waiting",
        "SELECT created_at FROM ai_gateway_log_seals"
        " WHERE organization_id = :org_id AND log_type = 'agent_control'"
        " AND " + column + " > :cursor ORDER BY seq LIMIT 1",
    )


# (source, has a progress row) -> (count query, first-row query). Built once
# from fixed table and column names; only values are bound per call.
# agent_action_final counts Agent Control seals: its cursor is a seal seq with
# a progress row, a row id (the seal's through_id) from the start row without.
_QUERIES = {
    **{
        (source, has): _lagged(table, time_column)
        for source, (table, time_column) in {
            "audit_ledger": ("audit_ledger", "occurred_at"),
            "gateway_call": ("ai_gateway_spend_logs", "created_at"),
            "guardrail_decision": ("ai_gateway_guardrail_logs", "created_at"),
            "agent_action": ("ai_gateway_mcp_audit_logs", "created_at"),
        }.items()
        for has in (True, False)
    },
    ("agent_action_final", True): _seals("seq"),
    ("agent_action_final", False): _seals("through_id"),
}


def _iso(value) -> Optional[str]:
    return value.isoformat() if value is not None else None


async def _waiting(
    db, org_id: int, source: str, cursor: Optional[int], has_progress: bool
) -> tuple[Optional[int], Optional[str]]:
    """Settled rows of this organization above the cursor, and the time of the
    first; (None, None) while the export has recorded no starting point for
    the source."""
    if cursor is None:
        return None, None
    count_sql, first_sql = _QUERIES[(source, has_progress)]
    params = {
        "org_id": org_id,
        "cursor": cursor,
        "cap": WAITING_CAP + 1,
        "lag": float(settings.siem_export_lag_seconds),
    }
    count = (await db.execute(text(count_sql), params)).scalar()
    count = min(int(count or 0), WAITING_CAP)
    if not count:
        return 0, None
    first = (await db.execute(text(first_sql), params)).scalar()
    return count, _iso(first)


async def siem_status(org_id: int) -> dict:
    """The export's switches and, per source, how far it has got for this
    organization. Sources without a progress row show nulls."""
    if not settings.siem_export_enabled:
        return {"enabled": False}

    async with get_db() as db:
        # audit_ledger has row-level security: scope the reads to the
        # organization the way the backend does (transaction-local).
        await db.execute(
            text("SELECT set_config('app.current_org', :org, true)"), {"org": str(org_id)}
        )
        progress = {
            r["source"]: r
            for r in (
                await db.execute(
                    text(
                        """
                        SELECT source, exported_through, rows_missing,
                               last_success_at, last_attempt_at, last_error
                        FROM ai_gateway_siem_export_progress
                        WHERE organization_id = :org_id
                        """
                    ),
                    {"org_id": org_id},
                )
            ).mappings().all()
        }
        starts = {
            r["source"]: int(r["start_id"])
            for r in (
                await db.execute(text("SELECT source, start_id FROM ai_gateway_siem_export_start"))
            ).mappings().all()
        }

        sources = []
        for source in SOURCES:
            row = progress.get(source)
            cursor = int(row["exported_through"]) if row else starts.get(source)
            waiting, oldest_waiting_at = await _waiting(db, org_id, source, cursor, row is not None)
            sources.append(
                {
                    "source": source,
                    "last_success_at": _iso(row["last_success_at"]) if row else None,
                    "last_attempt_at": _iso(row["last_attempt_at"]) if row else None,
                    "last_error": row["last_error"] if row else None,
                    "rows_missing": int(row["rows_missing"]) if row else 0,
                    "waiting": waiting,
                    "oldest_waiting_at": oldest_waiting_at,
                }
            )

    return {
        "enabled": True,
        "stdout": settings.siem_export_stdout,
        "otlp": settings.siem_export_otlp,
        "include_prompts": settings.siem_export_include_prompts,
        "sources": sources,
    }
