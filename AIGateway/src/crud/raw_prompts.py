"""Original prompts (ai_gateway_raw_prompts)."""

from datetime import datetime, timedelta
from typing import Optional
from uuid import UUID

from sqlalchemy import text

from crud.log_seals import prune_sealed_logs
from crud.purge import retention_cutoff
from database.db import get_db

# A row holds a whole conversation, so one committed delete takes fewer rows
# than for the other logs.
PURGE_BATCH_SIZE = 100

# A call's start is known from its log row only to within a few seconds: an
# in-app row is dated when it is written, which can be after 5 seconds of
# waiting for the redaction.
START_TOLERANCE = timedelta(seconds=10)

# The names an id stands for, only within the prompt's own organization. An id
# of something deleted, or of a person who has left, has no name.
_NAME_JOINS = """
    LEFT JOIN ai_gateway_endpoints ep
           ON ep.id = p.endpoint_id AND ep.organization_id = p.organization_id
    LEFT JOIN ai_gateway_virtual_keys vk
           ON vk.id = p.virtual_key_id AND vk.organization_id = p.organization_id
    LEFT JOIN organization_members om
           ON om.user_id = p.user_id AND om.organization_id = p.organization_id
    LEFT JOIN users u ON u.id = om.user_id
"""


async def purge_raw_prompts(
    org_id: int,
    retention_days: Optional[int],
    max_batches: int,
    deadline: Optional[float] = None,
) -> dict:
    """Delete original prompts older than `retention_days`: whole sealed
    batches only, at most PURGE_BATCH_SIZE rows (fewer when they are large) per
    committed batch, up to max_batches or until `deadline`, and nothing the locked copy does not hold yet (see
    crud.log_seals.prune_sealed_logs). No period keeps the prompts.

    Returns {"deleted": <total>, "capped": <the batch limit or the deadline was
    reached and rows of pruned seals remain>}. A failure after some batches raises
    PartialPurgeError carrying the rows deleted so far.
    """
    if retention_days is None or retention_days <= 0:
        return {"deleted": 0, "capped": False}
    cutoff = retention_cutoff(retention_days)
    if cutoff is None:
        return {"deleted": 0, "capped": False}
    out = await prune_sealed_logs(
        org_id,
        "raw_prompt",
        cutoff,
        max_batches,
        batch_size=PURGE_BATCH_SIZE,
        deadline=deadline,
    )
    return {"deleted": out["deleted"], "capped": out["capped"]}


async def get_store_status(org_id: int) -> dict:
    """Whether the store is on, and how many prompts it could not keep. An
    organization that never saved its settings has the store off."""
    async with get_db() as db:
        row = (
            await db.execute(
                text(
                    """
                    SELECT store_raw_prompts, raw_prompts_not_stored, raw_prompts_not_stored_at
                    FROM ai_gateway_guardrail_settings
                    WHERE organization_id = :org_id
                    """
                ),
                {"org_id": org_id},
            )
        ).mappings().fetchone()
    return {
        "enabled": bool(row and row["store_raw_prompts"]),
        "not_stored": row["raw_prompts_not_stored"] if row else 0,
        "not_stored_at": row["raw_prompts_not_stored_at"] if row else None,
    }


async def list_raw_prompts(
    org_id: int,
    *,
    limit: int,
    before_id: Optional[int] = None,
    endpoint_id: Optional[int] = None,
    outcome: Optional[str] = None,
    since: Optional[datetime] = None,
    until: Optional[datetime] = None,
) -> tuple[list[dict], Optional[int]]:
    """(rows, newest first and without their text; the before_id of the next
    page, or None on the last one)."""
    filters = {
        "before_id": (before_id, "p.id < :before_id"),
        "endpoint_id": (endpoint_id, "p.endpoint_id = :endpoint_id"),
        "outcome": (outcome, "p.guardrail_outcome = :outcome"),
        "from": (since, "p.requested_at >= :from"),
        "to": (until, "p.requested_at <= :to"),
    }
    where = ["p.organization_id = :org_id"]
    params: dict = {"org_id": org_id, "limit": limit + 1}  # one more tells whether a page follows
    for name, (value, condition) in filters.items():
        if value is not None:
            where.append(condition)
            params[name] = value
    async with get_db() as db:
        found = (
            await db.execute(
                # nosemgrep: python.sqlalchemy.security.audit.avoid-sqlalchemy-text.avoid-sqlalchemy-text
                text(
                    f"""
                    SELECT p.id, p.ref, p.requested_at, p.source, p.model, p.agent_run_id,
                           p.guardrail_outcome, p.incomplete,
                           p.endpoint_id, ep.display_name AS endpoint_name,
                           p.virtual_key_id, vk.name AS virtual_key_name,
                           p.user_id, NULLIF(TRIM(CONCAT_WS(' ', u.name, u.surname)), '') AS user_name
                    FROM ai_gateway_raw_prompts p
                    {_NAME_JOINS}
                    WHERE {" AND ".join(where)}
                    ORDER BY p.id DESC
                    LIMIT :limit
                    """
                ),
                params,
            )
        ).mappings().fetchall()
    rows = [dict(row) for row in found[:limit]]
    return rows, rows[-1]["id"] if len(found) > limit else None


async def list_endpoint_names(org_id: int) -> list[dict]:
    """Every endpoint of the organization, to filter the list by. The endpoints
    list leaves out those that a custom role may not call, but whoever reads the
    originals sees the prompts of all of them."""
    async with get_db() as db:
        found = (
            await db.execute(
                text(
                    """
                    SELECT id, display_name AS name FROM ai_gateway_endpoints
                    WHERE organization_id = :org_id ORDER BY display_name, id
                    """
                ),
                {"org_id": org_id},
            )
        ).mappings().fetchall()
    return [dict(row) for row in found]


async def get_prompt(org_id: int, ref: UUID, with_content: bool = False) -> Optional[dict]:
    """One prompt, with store_on: whether the organization's store is on. With
    `with_content` also the encrypted text, which is None while the store is off."""
    content = ", CASE WHEN s.store_raw_prompts THEN p.content END AS content" if with_content else ""
    async with get_db() as db:
        row = (
            await db.execute(
                # nosemgrep: python.sqlalchemy.security.audit.avoid-sqlalchemy-text.avoid-sqlalchemy-text
                text(
                    f"""
                    SELECT p.id, p.ref, p.requested_at, p.guardrail_outcome, p.incomplete,
                           p.key_fingerprint, p.endpoint_id, ep.display_name AS endpoint_name,
                           COALESCE(s.store_raw_prompts, false) AS store_on{content}
                    FROM ai_gateway_raw_prompts p
                    LEFT JOIN ai_gateway_endpoints ep
                           ON ep.id = p.endpoint_id AND ep.organization_id = p.organization_id
                    LEFT JOIN ai_gateway_guardrail_settings s ON s.organization_id = p.organization_id
                    WHERE p.organization_id = :org_id AND p.ref = :ref
                    """
                ),
                {"org_id": org_id, "ref": ref},
            )
        ).mappings().fetchone()
    return dict(row) if row else None


async def was_removed_by_retention(org_id: int, ref: UUID, log_id: int) -> bool:
    """Whether retention removed the original of a call, given that it is gone:
    the call began before the last prompt that retention removed was stored.
    `log_id` is the call's row in the request log, which has to name `ref`."""
    async with get_db() as db:
        row = (
            await db.execute(
                text(
                    """
                    SELECT call.created_at - COALESCE(call.latency_ms, 0) * INTERVAL '1 millisecond'
                               <= seal.last_created_at + :tolerance AS removed
                    FROM ai_gateway_spend_logs call
                    JOIN ai_gateway_log_seals seal
                      ON seal.organization_id = call.organization_id
                     AND seal.log_type = 'raw_prompt'
                     AND seal.seq = (
                         SELECT max(through_seq) FROM ai_gateway_log_prune_checkpoints
                         WHERE organization_id = :org_id AND log_type = 'raw_prompt')
                    WHERE call.organization_id = :org_id AND call.id = :log_id
                      AND call.metadata->>'raw_prompt_ref' = :ref
                    """
                ),
                {"org_id": org_id, "log_id": log_id, "ref": str(ref), "tolerance": START_TOLERANCE},
            )
        ).mappings().fetchone()
    return bool(row and row["removed"])
