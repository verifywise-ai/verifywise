"""Progress of the nightly locked copy of sealed logs in the customer's bucket.

The backend's log export job (Helm logExport) writes ai_gateway_log_exports
after an upload succeeded; this module only reads it. Two uses: the database
cleanup of the gateway logs never goes past the last copied seal while
LOG_EXPORT_ENABLED is on (crud/log_seals.py, prune_sealed_logs), and the
status shows how far the copy reaches. The audit ledger's row in the same
table is read by the backend.
"""

from typing import Optional

from sqlalchemy import text

from config import settings
from crud.log_types import LOG_TYPES
from database.db import get_db

# The gateway's own log types; "audit_ledger" belongs to the backend.
GATEWAY_LOG_TYPES = tuple(LOG_TYPES)


def _iso(value) -> Optional[str]:
    return value.isoformat() if value is not None else None


async def exported_through(db, org_id: int, log_type: str) -> int:
    """The last seal seq the copy holds for this organization and log type;
    0 when the job has recorded nothing yet."""
    value = (
        await db.execute(
            text(
                """
                SELECT exported_through FROM ai_gateway_log_exports
                WHERE organization_id = :org_id AND log_type = :log_type
                """
            ),
            {"org_id": org_id, "log_type": log_type},
        )
    ).scalar()
    return int(value or 0)


async def export_status(org_id: int, latest_seq: dict[str, int]) -> dict:
    """How far the copy reaches per gateway log type, against the newest seal
    here (`latest_seq`). `copied_through_time` is the time of the newest row
    in the last copied seal. Off: {"enabled": False, "bucket_url": "",
    "log_types": {}}, without reading the database."""
    if not settings.log_export_enabled:
        return {"enabled": False, "bucket_url": "", "log_types": {}}

    async with get_db() as db:
        rows = (
            await db.execute(
                text(
                    """
                    SELECT e.log_type, e.exported_through, e.rows_pruned_before_copy,
                           e.last_success_at, e.last_attempt_at, e.last_error,
                           s.last_created_at AS copied_through_time
                    FROM ai_gateway_log_exports e
                    LEFT JOIN ai_gateway_log_seals s
                      ON s.organization_id = e.organization_id
                     AND s.log_type = e.log_type
                     AND s.seq = e.exported_through
                    WHERE e.organization_id = :org_id
                      AND e.log_type IN ('spend', 'guardrail', 'agent_control', 'raw_prompt')
                    """
                ),
                {"org_id": org_id},
            )
        ).mappings().all()
    by_type = {r["log_type"]: r for r in rows}

    log_types = {}
    for log_type in GATEWAY_LOG_TYPES:
        row = by_type.get(log_type)
        through = int(row["exported_through"]) if row else 0
        latest = int(latest_seq.get(log_type, 0))
        log_types[log_type] = {
            "exported_through": through,
            "latest_seq": latest,
            "waiting": max(0, latest - through),
            "last_success_at": _iso(row["last_success_at"]) if row else None,
            "last_attempt_at": _iso(row["last_attempt_at"]) if row else None,
            "last_error": row["last_error"] if row else None,
            "rows_pruned_before_copy": int(row["rows_pruned_before_copy"]) if row else 0,
            "copied_through_time": _iso(row["copied_through_time"]) if row else None,
        }
    return {
        "enabled": True,
        "bucket_url": settings.log_export_bucket_url,
        "log_types": log_types,
    }
