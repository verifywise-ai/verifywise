"""Copies of the log seals in a second database (LOG_SEAL_ANCHOR_DATABASE_URL).

The seals in this deployment's database show a change made through the
application, but someone who can change that database could rewrite the logs
and their seals together. The seal job therefore copies each new seal's hash
into log_seal_anchors in a second database, where the gateway's role may only
insert and read (set up with scripts/log_seal_anchor.sql). Verification
compares each local seal with its copy, and reports seals that were copied but
are gone here.

A seal is copied up to 10 minutes after it is made, so the newest seals have no
copy yet. Off when the setting is empty: every call here then answers "off".
"""

import logging
from typing import Optional

import asyncpg
from sqlalchemy import text

from config import settings
from database.db import get_db

logger = logging.getLogger(__name__)

CONNECT_TIMEOUT_SECONDS = 5
COMMAND_TIMEOUT_SECONDS = 10

# Seals copied in one run; the next run goes on.
ANCHOR_MAX_SEALS = 5_000

# What the card shows about the copy.
OFF = "off"  # no second database configured
OK = "ok"
WRITABLE = "writable"  # the gateway's role could change or delete copies
UNAVAILABLE = "unavailable"  # configured, but could not be read

_LATEST_LOCAL_SQL = """
    SELECT organization_id, log_type, max(seq) AS seq
    FROM ai_gateway_log_seals GROUP BY organization_id, log_type
"""

_SEALS_AFTER_SQL = """
    SELECT organization_id, log_type, seq, seal_hash, last_created_at
    FROM ai_gateway_log_seals
    WHERE organization_id = :org_id AND log_type = :log_type AND seq > :after
    ORDER BY seq
    LIMIT :limit
"""


def configured() -> bool:
    return bool(settings.log_seal_anchor_database_url)


async def _connect() -> asyncpg.Connection:
    return await asyncpg.connect(
        settings.log_seal_anchor_database_url,
        timeout=CONNECT_TIMEOUT_SECONDS,
        command_timeout=COMMAND_TIMEOUT_SECONDS,
    )


async def anchor_all() -> dict:
    """Copy every seal not copied yet (at most ANCHOR_MAX_SEALS per run).

    Called by the seal job after sealing. A seal already copied is never
    overwritten (ON CONFLICT DO NOTHING), so a seal rewritten here keeps its
    original copy and verification reports the difference.
    """
    if not configured():
        return {"status": OFF, "anchored": 0}
    try:
        conn = await _connect()
    except Exception as error:
        logger.error("Could not reach the log seal copy database: %s", type(error).__name__)
        return {"status": UNAVAILABLE, "anchored": 0}
    try:
        copied = {
            (r["organization_id"], r["log_type"]): r["seq"]
            for r in await conn.fetch(
                "SELECT organization_id, log_type, max(seq) AS seq "
                "FROM log_seal_anchors GROUP BY organization_id, log_type"
            )
        }
        pending: list[tuple] = []
        async with get_db() as db:
            latest = (await db.execute(text(_LATEST_LOCAL_SQL))).mappings().all()
            for row in latest:
                key = (row["organization_id"], row["log_type"])
                after = copied.get(key, 0)
                if row["seq"] <= after:
                    continue
                seals = (
                    await db.execute(
                        text(_SEALS_AFTER_SQL),
                        {
                            "org_id": key[0],
                            "log_type": key[1],
                            "after": after,
                            "limit": ANCHOR_MAX_SEALS - len(pending),
                        },
                    )
                ).mappings().all()
                pending.extend(
                    (s["organization_id"], s["log_type"], s["seq"], s["seal_hash"], s["last_created_at"])
                    for s in seals
                )
                if len(pending) >= ANCHOR_MAX_SEALS:
                    break
        if pending:
            async with conn.transaction():
                await conn.executemany(
                    "INSERT INTO log_seal_anchors "
                    "(organization_id, log_type, seq, seal_hash, last_created_at) "
                    "VALUES ($1, $2, $3, $4, $5) ON CONFLICT DO NOTHING",
                    pending,
                )
        return {"status": OK, "anchored": len(pending)}
    except Exception as error:
        logger.error("Copying log seals failed: %s", error)
        return {"status": UNAVAILABLE, "anchored": 0}
    finally:
        await conn.close()


async def fetch_hashes(org_id: int, log_type: str, from_seq: int) -> tuple[str, Optional[dict[int, str]]]:
    """The copied seal hashes of one organization and log type from `from_seq`,
    by seq. Returns (status, hashes); hashes is None unless status is OK or
    WRITABLE."""
    if not configured():
        return OFF, None
    try:
        conn = await _connect()
    except Exception as error:
        logger.error("Could not reach the log seal copy database: %s", type(error).__name__)
        return UNAVAILABLE, None
    try:
        rows = await conn.fetch(
            "SELECT seq, seal_hash FROM log_seal_anchors "
            "WHERE organization_id = $1 AND log_type = $2 AND seq >= $3",
            org_id,
            log_type,
            from_seq,
        )
        status = WRITABLE if await _writable(conn) else OK
        return status, {r["seq"]: r["seal_hash"] for r in rows}
    except Exception as error:
        logger.error("Reading log seal copies failed: %s", error)
        return UNAVAILABLE, None
    finally:
        await conn.close()


async def get_status(org_id: int) -> dict:
    """The copy's state and, per log type, the newest copied seal."""
    if not configured():
        return {"status": OFF, "by_type": {}}
    try:
        conn = await _connect()
    except Exception as error:
        logger.error("Could not reach the log seal copy database: %s", type(error).__name__)
        return {"status": UNAVAILABLE, "by_type": {}}
    try:
        rows = await conn.fetch(
            "SELECT DISTINCT ON (log_type) log_type, seq, last_created_at, anchored_at "
            "FROM log_seal_anchors WHERE organization_id = $1 "
            "ORDER BY log_type, seq DESC",
            org_id,
        )
        status = WRITABLE if await _writable(conn) else OK
        return {
            "status": status,
            "by_type": {
                r["log_type"]: {
                    "seq": r["seq"],
                    "last_created_at": r["last_created_at"],
                    "anchored_at": r["anchored_at"],
                }
                for r in rows
            },
        }
    except Exception as error:
        logger.error("Reading log seal copies failed: %s", error)
        return {"status": UNAVAILABLE, "by_type": {}}
    finally:
        await conn.close()


async def _writable(conn: asyncpg.Connection) -> bool:
    """Whether the gateway's role could change or delete copies (it owns the
    table, or was granted more than SELECT and INSERT)."""
    return bool(
        await conn.fetchval(
            "SELECT has_table_privilege('log_seal_anchors', 'UPDATE') "
            "OR has_table_privilege('log_seal_anchors', 'DELETE') "
            "OR has_table_privilege('log_seal_anchors', 'TRUNCATE') "
            "OR pg_get_userbyid(c.relowner) = current_user "
            "FROM pg_class c WHERE c.oid = 'log_seal_anchors'::regclass"
        )
    )
