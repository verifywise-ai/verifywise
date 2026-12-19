"""Status of the SIEM export of audit events.

A job in the backend's worker (SIEM_EXPORT_ENABLED, Helm siemExport) sends
audit events as JSON lines to stdout and, when set, an OTLP endpoint. It writes
ai_gateway_siem_export_start and ai_gateway_siem_export_progress (migration
a0025); this module only reads them, for the `siem` block of GET
/log-integrity. Off: {"enabled": False}, without reading the database.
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

# Source -> the table whose rows are counted, by id. agent_action_final counts
# Agent Control seals instead (its cursor is a seal seq).
_SOURCE_TABLES = {
    "audit_ledger": "audit_ledger",
    "gateway_call": "ai_gateway_spend_logs",
    "guardrail_decision": "ai_gateway_guardrail_logs",
    "agent_action": "ai_gateway_mcp_audit_logs",
}

# Rows are counted with LIMIT WAITING_CAP + 1 so a long backlog stays cheap,
# and reported as at most WAITING_CAP.
WAITING_CAP = 10000


def _iso(value) -> Optional[str]:
    return value.isoformat() if value is not None else None


async def _waiting(db, org_id: int, source: str, cursor: Optional[int], has_progress: bool) -> Optional[int]:
    """Rows of this organization above the cursor; None while the export has
    recorded no starting point for the source."""
    if cursor is None:
        return None
    if source == "agent_action_final":
        # The cursor is a seal seq with a progress row, a row id (the seal's
        # through_id) from the start row without one.
        column = "seq" if has_progress else "through_id"
        sql = f"""
            SELECT count(*) FROM (
                SELECT 1 FROM ai_gateway_log_seals
                WHERE organization_id = :org_id AND log_type = 'agent_control'
                  AND {column} > :cursor
                LIMIT {WAITING_CAP + 1}
            ) waiting
        """
    else:
        sql = f"""
            SELECT count(*) FROM (
                SELECT 1 FROM {_SOURCE_TABLES[source]}
                WHERE organization_id = :org_id AND id > :cursor
                LIMIT {WAITING_CAP + 1}
            ) waiting
        """
    count = (await db.execute(text(sql), {"org_id": org_id, "cursor": cursor})).scalar()
    return min(int(count or 0), WAITING_CAP)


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
            sources.append(
                {
                    "source": source,
                    "last_success_at": _iso(row["last_success_at"]) if row else None,
                    "last_attempt_at": _iso(row["last_attempt_at"]) if row else None,
                    "last_error": row["last_error"] if row else None,
                    "rows_missing": int(row["rows_missing"]) if row else 0,
                    "waiting": await _waiting(db, org_id, source, cursor, row is not None),
                }
            )

    return {
        "enabled": True,
        "stdout": settings.siem_export_stdout,
        "otlp": settings.siem_export_otlp,
        "include_prompts": settings.siem_export_include_prompts,
        "sources": sources,
    }
