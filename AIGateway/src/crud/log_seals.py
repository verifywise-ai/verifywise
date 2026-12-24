"""Sealed batches of AI Gateway logs: sealing, verification and retention.

The hashes, the sealing itself and the guards live in the database (migrations
a0022 and a0030); this module drives them. See docs/technical/domains/data-retention.md,
"Tamper-evident AI Gateway logs".
"""

import logging
import time
from datetime import datetime
from typing import Optional

from sqlalchemy import text

from config import settings
from crud import log_export, log_seal_anchor, log_types
from crud.purge import PartialPurgeError
from database.db import get_db

logger = logging.getLogger(__name__)

SETTLE = {log_type: spec.settle for log_type, spec in log_types.LOG_TYPES.items()}
LOG_TYPES = tuple(SETTLE)

# Rows per seal (why they differ: crud/log_types.py), and seals per
# organization and log type in one run.
SEAL_MAX_ROWS = {log_type: spec.seal_max_rows for log_type, spec in log_types.LOG_TYPES.items()}
SEAL_MAX_CALLS = 500

# A purge seals at most this many batches itself (it runs inside a request the
# backend proxy times out after 30 s); the job seals the rest.
PRUNE_SEAL_MAX_CALLS = 4

# Types whose committed delete is limited in bytes as well as in rows: an
# original prompt can hold tens of megabytes, and 100 of those would take
# minutes to delete. A batch ends with the row that reaches the limit.
_PRUNE_MAX_BATCH_BYTES = {"raw_prompt": 256 * 1024 * 1024}

# Seals recomputed per query in verify: one, so the time budget is checked
# after every seal (at most SEAL_MAX_ROWS rows of hashing).
VERIFY_PAGE_SEALS = 1

# One verify call stops after this many seconds and says where to go on, so
# it stays inside the backend proxy's 30 second timeout.
VERIFY_BUDGET_SECONDS = 15.0

ZERO_HASH = "0" * 64

# Organizations with rows past their last seal, per log type. Static SQL per
# table: table names never come from a request.
_ORGS_WITH_UNSEALED_SQL = {
    "spend": """
        SELECT o.id FROM organizations o
        WHERE EXISTS (
            SELECT 1 FROM ai_gateway_spend_logs t
            WHERE t.organization_id = o.id AND t.id > COALESCE((
                SELECT s.through_id FROM ai_gateway_log_seals s
                WHERE s.organization_id = o.id AND s.log_type = 'spend'
                ORDER BY s.seq DESC LIMIT 1), 0))
        ORDER BY o.id
    """,
    "guardrail": """
        SELECT o.id FROM organizations o
        WHERE EXISTS (
            SELECT 1 FROM ai_gateway_guardrail_logs t
            WHERE t.organization_id = o.id AND t.id > COALESCE((
                SELECT s.through_id FROM ai_gateway_log_seals s
                WHERE s.organization_id = o.id AND s.log_type = 'guardrail'
                ORDER BY s.seq DESC LIMIT 1), 0))
        ORDER BY o.id
    """,
    "agent_control": """
        SELECT o.id FROM organizations o
        WHERE EXISTS (
            SELECT 1 FROM ai_gateway_mcp_audit_logs t
            WHERE t.organization_id = o.id AND t.id > COALESCE((
                SELECT s.through_id FROM ai_gateway_log_seals s
                WHERE s.organization_id = o.id AND s.log_type = 'agent_control'
                ORDER BY s.seq DESC LIMIT 1), 0))
        ORDER BY o.id
    """,
    "raw_prompt": """
        SELECT o.id FROM organizations o
        WHERE EXISTS (
            SELECT 1 FROM ai_gateway_raw_prompts t
            WHERE t.organization_id = o.id AND t.id > COALESCE((
                SELECT s.through_id FROM ai_gateway_log_seals s
                WHERE s.organization_id = o.id AND s.log_type = 'raw_prompt'
                ORDER BY s.seq DESC LIMIT 1), 0))
        ORDER BY o.id
    """,
}

_UNSEALED_COUNT_SQL = {
    "spend": """
        SELECT count(*) FROM ai_gateway_spend_logs
        WHERE organization_id = :org_id AND id > :after
    """,
    "guardrail": """
        SELECT count(*) FROM ai_gateway_guardrail_logs
        WHERE organization_id = :org_id AND id > :after
    """,
    "agent_control": """
        SELECT count(*) FROM ai_gateway_mcp_audit_logs
        WHERE organization_id = :org_id AND id > :after
    """,
    "raw_prompt": """
        SELECT count(*) FROM ai_gateway_raw_prompts
        WHERE organization_id = :org_id AND id > :after
    """,
}

_PRUNE_DELETE_SQL = {
    "spend": """
        DELETE FROM ai_gateway_spend_logs WHERE id IN (
            SELECT id FROM ai_gateway_spend_logs
            WHERE organization_id = :org_id AND id <= :bound LIMIT :batch_size)
    """,
    "guardrail": """
        DELETE FROM ai_gateway_guardrail_logs WHERE id IN (
            SELECT id FROM ai_gateway_guardrail_logs
            WHERE organization_id = :org_id AND id <= :bound LIMIT :batch_size)
    """,
    "agent_control": """
        DELETE FROM ai_gateway_mcp_audit_logs WHERE id IN (
            SELECT id FROM ai_gateway_mcp_audit_logs
            WHERE organization_id = :org_id AND id <= :bound LIMIT :batch_size)
    """,
    # octet_length reads the size of a stored value without fetching it.
    "raw_prompt": """
        DELETE FROM ai_gateway_raw_prompts WHERE id IN (
            SELECT id FROM (
                SELECT id, sum(size) OVER (ORDER BY id) - size AS bytes_before
                FROM (
                    SELECT id, octet_length(content) AS size FROM ai_gateway_raw_prompts
                    WHERE organization_id = :org_id AND id <= :bound
                    ORDER BY id LIMIT :batch_size
                ) AS next_rows
            ) AS sized
            WHERE bytes_before < :max_batch_bytes)
    """,
}

_PRUNE_REMAIN_SQL = {
    "spend": """
        SELECT EXISTS (SELECT 1 FROM ai_gateway_spend_logs
                       WHERE organization_id = :org_id AND id <= :bound)
    """,
    "guardrail": """
        SELECT EXISTS (SELECT 1 FROM ai_gateway_guardrail_logs
                       WHERE organization_id = :org_id AND id <= :bound)
    """,
    "agent_control": """
        SELECT EXISTS (SELECT 1 FROM ai_gateway_mcp_audit_logs
                       WHERE organization_id = :org_id AND id <= :bound)
    """,
    "raw_prompt": """
        SELECT EXISTS (SELECT 1 FROM ai_gateway_raw_prompts
                       WHERE organization_id = :org_id AND id <= :bound)
    """,
}


def _check_type(log_type: str) -> None:
    if log_type not in SETTLE:
        raise ValueError(f"unknown log type {log_type!r}")


# ---------------------------------------------------------------------------
# Sealing
# ---------------------------------------------------------------------------


async def seal_org(
    org_id: int,
    log_type: str,
    max_calls: int = SEAL_MAX_CALLS,
    deadline: Optional[float] = None,
) -> int:
    """Seal the settled rows of one organization and log type. Each seal is
    its own transaction; no new seal starts after `deadline` (a
    time.monotonic() value). Returns the number of rows sealed."""
    _check_type(log_type)
    max_rows = SEAL_MAX_ROWS[log_type]
    sealed = 0
    async with get_db() as db:
        for _ in range(max_calls):
            if deadline is not None and time.monotonic() > deadline:
                break
            result = await db.execute(
                text("SELECT ai_gateway_seal_logs(:org_id, :log_type, :settle, :max_rows)"),
                {
                    "org_id": org_id,
                    "log_type": log_type,
                    "settle": SETTLE[log_type],
                    "max_rows": max_rows,
                },
            )
            count = result.scalar() or 0
            await db.commit()
            sealed += count
            if count < max_rows:
                break
    return sealed


# One job run stops starting new organizations after this many seconds, inside
# the backend job's 120 s timeout; the next run, 10 minutes later, goes on.
SEAL_ALL_BUDGET_SECONDS = 90.0


async def seal_all() -> dict:
    """Seal settled rows of every organization and log type. One failure is
    logged and does not stop the others. Called by the backend's job;
    "complete" is false when the time budget ran out first."""
    deadline = time.monotonic() + SEAL_ALL_BUDGET_SECONDS
    summary = {"sealed": {t: 0 for t in LOG_TYPES}, "errors": 0, "complete": True}
    for log_type in LOG_TYPES:
        try:
            async with get_db() as db:
                result = await db.execute(text(_ORGS_WITH_UNSEALED_SQL[log_type]))
                org_ids = [row[0] for row in result.fetchall()]
        except Exception as error:
            logger.error("Could not list organizations to seal %s logs: %s", log_type, error)
            summary["errors"] += 1
            continue
        for org_id in org_ids:
            if time.monotonic() > deadline:
                summary["complete"] = False
                return summary
            try:
                summary["sealed"][log_type] += await seal_org(org_id, log_type, deadline=deadline)
            except Exception as error:
                logger.error("Sealing %s logs failed for org %s: %s", log_type, org_id, error)
                summary["errors"] += 1
    return summary


# ---------------------------------------------------------------------------
# Retention
# ---------------------------------------------------------------------------


async def prune_sealed_logs(
    org_id: int,
    log_type: str,
    cutoff: datetime,
    max_batches: int,
    batch_size: int = 1000,
    deadline: Optional[float] = None,
) -> dict:
    """Delete one organization's rows of whole seals older than `cutoff`.

    Settled rows are sealed first (a few batches; the job seals the rest,
    and unsealed rows are never deleted). A checkpoint then records the newest seal
    that, with every earlier one, holds only rows older than the cutoff; rows
    up to that seal are deleted in batches, each committed on its own with
    the 'retention' delete setting the guard trigger checks. A row older than
    the cutoff in a seal that also holds newer rows stays until the whole seal
    is old enough. With LOG_EXPORT_ENABLED, no checkpoint goes past the last
    seal the locked copy holds (crud/log_export.py): rows wait for the copy.
    No new seal or batch starts after `deadline` (a time.monotonic() value),
    but one batch always runs, so that a backlog shrinks with every call.

    Returns {"deleted", "batches", "capped"}; raises PartialPurgeError after a failure
    with the rows already deleted.
    """
    _check_type(log_type)
    stop = {} if deadline is None else {"deadline": deadline}
    await seal_org(org_id, log_type, max_calls=PRUNE_SEAL_MAX_CALLS, **stop)

    async with get_db() as db:
        max_seq = (
            await log_export.exported_through(db, org_id, log_type)
            if settings.log_export_enabled
            else 2147483647
        )
        target = (
            await db.execute(
                text(
                    """
                    SELECT seq, through_id FROM ai_gateway_log_seals
                    WHERE organization_id = :org_id AND log_type = :log_type
                      AND seq <= :max_seq
                      AND seq < COALESCE((
                          SELECT min(seq) FROM ai_gateway_log_seals
                          WHERE organization_id = :org_id AND log_type = :log_type
                            AND last_created_at >= :cutoff), 2147483647)
                    ORDER BY seq DESC LIMIT 1
                    """
                ),
                {"org_id": org_id, "log_type": log_type, "cutoff": cutoff, "max_seq": max_seq},
            )
        ).mappings().first()
        latest = (
            await db.execute(
                text(
                    """
                    SELECT through_seq, through_id FROM ai_gateway_log_prune_checkpoints
                    WHERE organization_id = :org_id AND log_type = :log_type
                    ORDER BY through_seq DESC LIMIT 1
                    """
                ),
                {"org_id": org_id, "log_type": log_type},
            )
        ).mappings().first()

        bound: Optional[int] = latest["through_id"] if latest else None
        if target and (latest is None or target["seq"] > latest["through_seq"]):
            await db.execute(
                text(
                    """
                    INSERT INTO ai_gateway_log_prune_checkpoints
                        (organization_id, log_type, through_seq, through_id, cutoff)
                    VALUES (:org_id, :log_type, :seq, :through_id, :cutoff)
                    """
                ),
                {
                    "org_id": org_id,
                    "log_type": log_type,
                    "seq": target["seq"],
                    "through_id": target["through_id"],
                    "cutoff": cutoff,
                },
            )
            await db.commit()
            bound = target["through_id"]
        else:
            await db.rollback()

    if bound is None:
        return {"deleted": 0, "batches": 0, "capped": False}

    total = 0
    batches = 0
    rows_may_remain = False
    params = {"org_id": org_id, "bound": bound, "batch_size": batch_size}
    max_batch_bytes = _PRUNE_MAX_BATCH_BYTES.get(log_type)
    if max_batch_bytes is not None:
        params["max_batch_bytes"] = max_batch_bytes
    try:
        async with get_db() as db:
            for _ in range(max_batches):
                await db.execute(
                    text("SELECT set_config('verifywise.gateway_log_delete', 'retention', true)")
                )
                result = await db.execute(text(_PRUNE_DELETE_SQL[log_type]), params)
                await db.commit()
                batches += 1
                deleted = result.rowcount or 0
                total += deleted
                # A batch cut short by its bytes says nothing about what is left.
                rows_may_remain = deleted == batch_size or (max_batch_bytes is not None and deleted > 0)
                if not rows_may_remain or (deadline is not None and time.monotonic() > deadline):
                    break
    except Exception as error:
        raise PartialPurgeError(total, error) from error

    capped = False
    if rows_may_remain:
        try:
            async with get_db() as db:
                capped = bool(
                    (await db.execute(text(_PRUNE_REMAIN_SQL[log_type]), params)).scalar()
                )
        except Exception as error:
            logger.warning("Could not check for %s logs left for org %s: %s", log_type, org_id, error)
            capped = True
    return {"deleted": total, "batches": batches, "capped": capped}


# ---------------------------------------------------------------------------
# Status and verification
# ---------------------------------------------------------------------------


def _iso(value) -> Optional[str]:
    return value.isoformat() if value is not None else None


async def _latest_checkpoint(db, org_id: int, log_type: str):
    return (
        await db.execute(
            text(
                """
                SELECT through_seq, through_id, cutoff FROM ai_gateway_log_prune_checkpoints
                WHERE organization_id = :org_id AND log_type = :log_type
                ORDER BY through_seq DESC LIMIT 1
                """
            ),
            {"org_id": org_id, "log_type": log_type},
        )
    ).mappings().first()


async def get_status(org_id: int) -> dict:
    """What is sealed per log type, without recomputing any hash, how far
    the copy in the second database reaches (see crud/log_seal_anchor.py), and
    how far the locked copy in the customer's bucket reaches
    (crud/log_export.py)."""
    out = []
    async with get_db() as db:
        local_latest = {
            r["log_type"]: r["seq"]
            for r in (
                await db.execute(
                    text(
                        """
                        SELECT log_type, max(seq) AS seq FROM ai_gateway_log_seals
                        WHERE organization_id = :org_id GROUP BY log_type
                        """
                    ),
                    {"org_id": org_id},
                )
            ).mappings().all()
        }
        latest_seq = {t: local_latest.get(t, 0) for t in LOG_TYPES}
        anchor = await log_seal_anchor.get_status(org_id, latest_seq)
        export = await log_export.export_status(org_id, latest_seq)
        for log_type in LOG_TYPES:
            last = (
                await db.execute(
                    text(
                        """
                        SELECT seq, through_id, last_created_at, seal_hash, created_at,
                               (SELECT COALESCE(sum(row_count), 0) FROM ai_gateway_log_seals
                                WHERE organization_id = :org_id AND log_type = :log_type) AS sealed_rows
                        FROM ai_gateway_log_seals
                        WHERE organization_id = :org_id AND log_type = :log_type
                        ORDER BY seq DESC LIMIT 1
                        """
                    ),
                    {"org_id": org_id, "log_type": log_type},
                )
            ).mappings().first()
            unsealed = (
                await db.execute(
                    text(_UNSEALED_COUNT_SQL[log_type]),
                    {"org_id": org_id, "after": last["through_id"] if last else 0},
                )
            ).scalar() or 0
            checkpoint = await _latest_checkpoint(db, org_id, log_type)
            removals = await _removals(db, org_id, log_type)
            copied = anchor["by_type"].get(log_type)
            out.append(
                {
                    "log_type": log_type,
                    "seals": last["seq"] if last else 0,
                    "sealed_rows": int(last["sealed_rows"]) if last else 0,
                    "sealed_through": _iso(last["last_created_at"]) if last else None,
                    "last_sealed_at": _iso(last["created_at"]) if last else None,
                    "latest_seal_hash": last["seal_hash"] if last else None,
                    "unsealed_rows": int(unsealed),
                    "pruned_before": _iso(checkpoint["cutoff"]) if checkpoint else None,
                    "removed": removals,
                    "copied_seals": copied["copied"] if copied else 0,
                    "copied_through": _iso(copied["last_created_at"]) if copied else None,
                    "copies_beyond": copied["beyond"] if copied else 0,
                }
            )
    return {"log_types": out, "copy": anchor["status"], "export": export}


async def _removals(db, org_id: int, log_type: str) -> list[dict]:
    rows = (
        await db.execute(
            text(
                """
                SELECT reason, count(*) AS count, max(removed_at) AS last_removed_at
                FROM ai_gateway_log_removals
                WHERE organization_id = :org_id AND log_type = :log_type
                GROUP BY reason ORDER BY reason
                """
            ),
            {"org_id": org_id, "log_type": log_type},
        )
    ).mappings().all()
    return [
        {"reason": r["reason"], "count": int(r["count"]), "last_removed_at": _iso(r["last_removed_at"])}
        for r in rows
    ]


_VERIFY_SEALS_SQL = """
    SELECT s.seq, s.after_id, s.through_id, s.row_count, s.batch_hash,
           s.prev_seal_hash, s.seal_hash, s.first_created_at, s.last_created_at,
           ai_gateway_log_seal_hash(s.prev_seal_hash, s.organization_id, s.log_type,
               s.seq, s.after_id, s.through_id, s.row_count, s.last_created_at,
               s.batch_hash) AS expected_seal_hash,
           b.row_count AS actual_count, b.batch_hash AS actual_hash
    FROM ai_gateway_log_seals s
    LEFT JOIN LATERAL (
        SELECT * FROM ai_gateway_log_batch(s.log_type, s.organization_id, s.after_id, s.through_id)
        WHERE s.seq > :pruned_seq
    ) b ON true
    WHERE s.organization_id = :org_id AND s.log_type = :log_type AND s.seq >= :from_seq
    ORDER BY s.seq
    LIMIT :limit
"""


async def verify(org_id: int, log_type: str, from_seq: int = 1) -> dict:
    """Recompute the seals of one organization and log type from `from_seq`.

    Checks that seals follow each other (seq, id range, prev_seal_hash), that
    each seal's own hash matches its fields, and that the rows of every seal
    not removed by retention (plus the hashes of rows removed with a record)
    still give the seal's row count and batch hash.

    When a second database keeps copies of the seals, each seal is also
    compared with its copy ("copy_mismatch"), and a copied seal that is gone
    here is reported ("seals_missing"). The copies are read before this
    database's snapshot is taken, so a seal copied meanwhile cannot look
    missing.

    Returns status "intact", "compromised", "empty" or "partial" (stopped at
    the time budget: call again with `next_seq`), with "copy": the copy's
    status and how many seals were compared with it.
    """
    _check_type(log_type)
    from_seq = max(1, int(from_seq))
    copy_status, copies = await log_seal_anchor.fetch_hashes(org_id, log_type, from_seq)
    compared = [0]
    result = await _verify(org_id, log_type, from_seq, copies, compared)
    result["copy"] = {"status": copy_status, "seals_compared": compared[0]}
    return result


async def _verify(
    org_id: int,
    log_type: str,
    from_seq: int,
    copies: Optional[dict[int, str]],
    compared: list[int],
) -> dict:
    started = time.monotonic()
    checked = 0
    rows_checked = 0

    async with get_db() as db:
        # One snapshot for the whole call, so a seal or prune committing
        # meanwhile cannot move what is compared.
        await db.execute(text("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY"))
        checkpoint = await _latest_checkpoint(db, org_id, log_type)
        pruned_seq = checkpoint["through_seq"] if checkpoint else 0

        prev = None
        if from_seq > 1:
            prev = (
                await db.execute(
                    text(
                        """
                        SELECT seq, through_id, seal_hash, last_created_at FROM ai_gateway_log_seals
                        WHERE organization_id = :org_id AND log_type = :log_type AND seq = :seq
                        """
                    ),
                    {"org_id": org_id, "log_type": log_type, "seq": from_seq - 1},
                )
            ).mappings().first()
            if prev is None:
                return _broken(from_seq - 1, None, None, "missing_seal", 0, 0, checkpoint)

        while True:
            batch = (
                await db.execute(
                    text(_VERIFY_SEALS_SQL),
                    {
                        "org_id": org_id,
                        "log_type": log_type,
                        "from_seq": from_seq,
                        "pruned_seq": pruned_seq,
                        "limit": VERIFY_PAGE_SEALS,
                    },
                )
            ).mappings().all()
            if not batch:
                break
            for seal in batch:
                expected_seq = prev["seq"] + 1 if prev else 1
                expected_after = prev["through_id"] if prev else 0
                expected_prev_hash = prev["seal_hash"] if prev else ZERO_HASH
                reason = None
                if seal["seq"] != expected_seq:
                    reason = "missing_seal"
                elif seal["after_id"] != expected_after or seal["prev_seal_hash"] != expected_prev_hash:
                    reason = "chain_broken"
                elif seal["seal_hash"] != seal["expected_seal_hash"]:
                    reason = "seal_changed"
                elif seal["seq"] > pruned_seq and (
                    seal["actual_count"] != seal["row_count"]
                    or seal["actual_hash"] != seal["batch_hash"]
                ):
                    reason = "rows_changed"
                elif copies is not None and seal["seq"] in copies:
                    compared[0] += 1
                    if copies[seal["seq"]] != seal["seal_hash"]:
                        reason = "copy_mismatch"
                if reason:
                    return _broken(
                        seal["seq"], seal["first_created_at"], seal["last_created_at"],
                        reason, checked, rows_checked, checkpoint,
                    )
                checked += 1
                if seal["seq"] > pruned_seq:
                    rows_checked += seal["row_count"]
                prev = seal
                from_seq = seal["seq"] + 1
            if time.monotonic() - started > VERIFY_BUDGET_SECONDS:
                return {
                    "status": "partial",
                    "next_seq": from_seq,
                    "seals_checked": checked,
                    "rows_checked": rows_checked,
                    "pruned_before": _iso(checkpoint["cutoff"]) if checkpoint else None,
                }

        # A copied seal past the last seal here: seals (and their rows) were
        # deleted from the end.
        last_seq = prev["seq"] if prev else from_seq - 1
        if copies and max(copies) > last_seq:
            return _broken(last_seq + 1, None, None, "seals_missing", checked, rows_checked, checkpoint)
        if prev is None:
            return {"status": "empty", "seals_checked": 0, "rows_checked": 0, "pruned_before": None}
        return {
            "status": "intact",
            "seals_checked": checked,
            "rows_checked": rows_checked,
            "verified_through": _iso(prev["last_created_at"]),
            "latest_seal_hash": prev["seal_hash"],
            "pruned_before": _iso(checkpoint["cutoff"]) if checkpoint else None,
        }


def _broken(seq, first_at, last_at, reason, checked, rows_checked, checkpoint) -> dict:
    return {
        "status": "compromised",
        "broken_seal": {
            "seq": seq,
            "reason": reason,
            "first_created_at": _iso(first_at),
            "last_created_at": _iso(last_at),
        },
        "seals_checked": checked,
        "rows_checked": rows_checked,
        "pruned_before": _iso(checkpoint["cutoff"]) if checkpoint else None,
    }
