"""
Spend limits on /v1 calls: per virtual key, per key tag and per end user.

A limit (ai_gateway_spend_limits, migration a0021) applies to a call when:

    scope key       the call uses that virtual key
    scope tag       the key's own metadata, set by an Admin, has tag_name =
                    tag_value. Tags the request sends never count: an app
                    cannot charge another team's limit.
    scope end_user  the request's `user` field (the call's end_user tag) names
                    the limit's end user, or any user when it names none, in
                    which case each user has the cap on their own. Usage counts
                    per key and user: the `user` field is whatever the app
                    sends, so one app must not use up a user's allowance in
                    another app.

Every limit that applies must allow the call; raising one never bypasses
another, the organization budget included.

USD and token caps count per calendar period (day, ISO week, month) on the
database clock. Before the provider call, reserve_limits adds the call's
estimate (the cost and tokens of the prompt plus max_tokens) to the period's
usage, and only while that usage, which counts the calls still running at
their estimate, is under the cap. A cap is therefore passed by at most the
calls let through just before it was reached. When the call finishes,
settle_limits swaps the estimate for what it used. Each period starts a new
usage row, so nothing resets them.

TPM and RPM caps count per clock minute in Redis and follow
RATE_LIMIT_FAIL_MODE, like the endpoint and key rate limits. A request is
counted and checked in one INCR, and taken back when the call is refused
(over a cap, by another limit or the organization budget). Tokens are counted
when a call finishes, and a call is refused while the minute's tokens are at
the cap.
"""

import hashlib
import logging
import time
from contextvars import ContextVar
from dataclasses import dataclass
from datetime import datetime
from typing import Optional

from fastapi import HTTPException
from sqlalchemy import text

from config import settings
from database.db import get_db
from services import lookup_cache
from utils.rate_limit import RateLimiterUnavailable
from utils.redis import get_redis, log_fail_closed, log_fail_open

logger = logging.getLogger("uvicorn")

MINUTE_SECONDS = 60


class SpendLimitExceeded(HTTPException):
    """A USD or token cap has no room left this period: 402 like the budget
    refusals, since it clears with the period, not by retrying soon."""

    def __init__(self, name: str) -> None:
        super().__init__(status_code=402, detail=f"Spend limit reached: {name}")


class SpendLimitRateExceeded(HTTPException):
    def __init__(self, name: str, unit: str) -> None:
        super().__init__(status_code=429, detail=f"Rate limit reached ({unit} per minute): {name}")


@dataclass(frozen=True)
class AppliedLimit:
    """A limit that applies to a call, and whose usage it counts in: for an
    end_user limit '<virtual key id>:<sha256 of the user>', '' otherwise."""

    limit: dict
    subject: str


@dataclass(frozen=True)
class Reservation:
    limit_id: int
    subject: str
    period_start: datetime
    estimated_cost: float
    estimated_tokens: int


# ─── Loading and matching ────────────────────────────────────────────────────

_LOAD = text("""
    SELECT id, name, scope, virtual_key_id, tag_name, tag_value, end_user, period,
           max_budget_usd, max_tokens, tpm_limit, rpm_limit
    FROM ai_gateway_spend_limits
    WHERE organization_id = :org_id AND is_active
    ORDER BY id
""")


async def _load_limits(organization_id: int) -> tuple:
    async with get_db() as db:
        rows = (await db.execute(_LOAD, {"org_id": organization_id})).mappings().fetchall()
    limits = []
    for row in rows:
        limit = dict(row)
        for key in ("max_budget_usd",):
            limit[key] = float(limit[key]) if limit[key] is not None else None
        limits.append(limit)
    return tuple(limits)


async def active_limits(organization_id: int) -> tuple:
    """The organization's active limits, through the lookup cache: every
    writer of ai_gateway_spend_limits carries @lookup_cache.invalidates."""
    return await lookup_cache.fetch("spend_limits", organization_id, lambda: _load_limits(organization_id))


def tag_text(value) -> Optional[str]:
    """A key tag's value as a limit matches it: text values only, trimmed,
    the same ones the limit form offers. Numbers or booleans in a key's tags
    never match: Postgres and Python write them differently (1.50, 1.5)."""
    return value.strip() if isinstance(value, str) else None


def end_user_subject(virtual_key_id: int, end_user: str) -> str:
    """Where an end user's usage counts: per key, hashed, so any text the app
    sends fits the column and the raw user is not stored."""
    return f"{virtual_key_id}:{hashlib.sha256(end_user.encode('utf-8')).hexdigest()}"


def applicable_limits(limits, vk: dict) -> list[AppliedLimit]:
    """The limits a call with this key (and its call_tags) falls under."""
    key_tags = vk.get("metadata") if isinstance(vk.get("metadata"), dict) else {}
    end_user = str((vk.get("call_tags") or {}).get("end_user") or "").strip()
    applied = []
    for limit in limits:
        scope = limit["scope"]
        if scope == "key":
            if limit["virtual_key_id"] == vk["id"]:
                applied.append(AppliedLimit(limit, ""))
        elif scope == "tag":
            value = tag_text(key_tags.get(limit["tag_name"]))
            if value is not None and value == (limit["tag_value"] or "").strip():
                applied.append(AppliedLimit(limit, ""))
        elif scope == "end_user" and end_user:
            if limit["end_user"] is None or limit["end_user"] == end_user:
                applied.append(AppliedLimit(limit, end_user_subject(vk["id"], end_user)))
    return applied


# ─── Rate caps (Redis) ───────────────────────────────────────────────────────

def _subject_key(applied: AppliedLimit) -> str:
    return f"{applied.limit['id']}:{applied.subject or '-'}"


def _minute_key(kind: str, applied: AppliedLimit, minute: int) -> str:
    return f"gw:{kind}:{_subject_key(applied)}:{minute}"


def _fail(action: str, error: Exception) -> None:
    """Redis could not answer: let the call through (fail open) or raise 503."""
    if settings.rate_limit_fail_mode == "open":
        log_fail_open(logger, action, error)
        return
    log_fail_closed(logger, action, error)
    raise RateLimiterUnavailable() from error


async def _uncount(keys: list[str]) -> None:
    """Take back requests counted for a call that was then refused."""
    if not keys:
        return
    try:
        redis = await get_redis()
        pipe = redis.pipeline()
        for key in keys:
            pipe.decr(key)
        await pipe.execute()
    except Exception as e:
        logger.warning(f"Could not take back a refused call's requests per minute: {e}")


async def enforce_rate_caps(applied: list[AppliedLimit]) -> list[str]:
    """Refuse the call (429) when a limit's requests or tokens this minute are
    at their cap. A request is counted and checked in one step (INCR), so
    calls arriving together cannot all pass a requests cap; a refused call's
    requests are taken back. Returns the request counters this call holds,
    for release_call to take back if a later check refuses it."""
    rpm = [item for item in applied if item.limit.get("rpm_limit")]
    tpm = [item for item in applied if item.limit.get("tpm_limit")]
    if not rpm and not tpm:
        return []
    minute = int(time.time() // MINUTE_SECONDS)
    rpm_keys = [_minute_key("lrpm", item, minute) for item in rpm]
    try:
        redis = await get_redis()
        if rpm:
            pipe = redis.pipeline()
            for key in rpm_keys:
                pipe.incr(key)
                pipe.expire(key, MINUTE_SECONDS * 2)
            counts = (await pipe.execute())[0::2]
        tokens = await redis.mget([_minute_key("tpm", item, minute) for item in tpm]) if tpm else []
    except Exception as e:
        _fail("Spend limit rate check", e)
        return []
    if rpm:
        for item, count in zip(rpm, counts):
            if int(count) > item.limit["rpm_limit"]:
                await _uncount(rpm_keys)
                raise SpendLimitRateExceeded(item.limit["name"], "requests")
    for item, count in zip(tpm, tokens):
        if count is not None and int(count) >= item.limit["tpm_limit"]:
            await _uncount(rpm_keys)
            raise SpendLimitRateExceeded(item.limit["name"], "tokens")
    return rpm_keys


async def _count(kind: str, field: str, applied: list[AppliedLimit], amount: int) -> None:
    capped = [item for item in applied if item.limit.get(field)]
    if not capped or amount <= 0:
        return
    minute = int(time.time() // MINUTE_SECONDS)
    try:
        redis = await get_redis()
        pipe = redis.pipeline()
        for item in capped:
            key = _minute_key(kind, item, minute)
            pipe.incrby(key, amount)
            pipe.expire(key, MINUTE_SECONDS * 2)
        await pipe.execute()
    except Exception as e:
        # The call is already let through: nothing to refuse, it goes uncounted.
        logger.warning(f"Could not count a call for spend limit rate caps: {e}")


async def _record_tokens(applied: list[AppliedLimit], tokens: int) -> None:
    await _count("tpm", "tpm_limit", applied, tokens)


# ─── USD and token caps (database) ───────────────────────────────────────────

# Adds the estimate to this period's usage while it is under every cap the
# limit has. A new period's first call inserts the row: 0 is under any cap.
# ON CONFLICT ... WHERE leaves the row and returns nothing when a cap is
# reached. A plain literal on purpose: every value is a bound parameter.
_RESERVE = text("""
    INSERT INTO ai_gateway_spend_limit_usage AS u
        (limit_id, subject, period_start, spend_usd, tokens)
    VALUES (:limit_id, :subject, DATE_TRUNC(:period, NOW()), :cost, :tokens)
    ON CONFLICT (limit_id, subject, period_start) DO UPDATE
    SET spend_usd = u.spend_usd + EXCLUDED.spend_usd,
        tokens = u.tokens + EXCLUDED.tokens,
        updated_at = NOW()
    WHERE (CAST(:max_usd AS NUMERIC) IS NULL OR u.spend_usd < CAST(:max_usd AS NUMERIC))
      AND (CAST(:max_tokens AS BIGINT) IS NULL OR u.tokens < CAST(:max_tokens AS BIGINT))
    RETURNING u.period_start
""")

# The period the call reserved in, not the current one: a call that runs past
# midnight settles in the day it started.
_ADJUST = text("""
    UPDATE ai_gateway_spend_limit_usage
    SET spend_usd = GREATEST(0, spend_usd + :cost),
        tokens = GREATEST(0, tokens + :tokens),
        updated_at = NOW()
    WHERE limit_id = :limit_id AND subject = :subject AND period_start = :period_start
""")


def _has_period_cap(limit: dict) -> bool:
    return limit.get("max_budget_usd") is not None or limit.get("max_tokens") is not None


async def reserve_limits(
    applied: list[AppliedLimit], estimated_cost: float, estimated_tokens: int,
) -> list[Reservation]:
    """Reserve the call's estimate on each USD or token cap that applies.
    All or nothing: a cap with no room raises SpendLimitExceeded and keeps none.
    Rows are locked in limit id order, the order every call takes them in."""
    capped = sorted(
        (item for item in applied if _has_period_cap(item.limit)),
        key=lambda item: (item.limit["id"], item.subject),
    )
    if not capped:
        return []
    cost = max(0.0, estimated_cost)
    tokens = max(0, int(estimated_tokens))
    reservations = []
    async with get_db() as db:
        for item in capped:
            limit = item.limit
            row = (await db.execute(_RESERVE, {
                "limit_id": limit["id"],
                "subject": item.subject,
                "period": limit["period"],
                "cost": cost,
                "tokens": tokens,
                "max_usd": limit.get("max_budget_usd"),
                "max_tokens": limit.get("max_tokens"),
            })).mappings().fetchone()
            if row is None:
                await db.rollback()
                raise SpendLimitExceeded(limit["name"])
            reservations.append(Reservation(
                limit["id"], item.subject, row["period_start"], cost, tokens,
            ))
        await db.commit()
    return reservations


async def _adjust(reservations: list[Reservation], cost_of, tokens_of) -> None:
    changes = [
        (r, cost_of(r), tokens_of(r)) for r in reservations
    ]
    changes = [(r, c, t) for r, c, t in changes if abs(c) >= 0.000001 or t]
    if not changes:
        return
    async with get_db() as db:
        for r, cost, tokens in changes:
            await db.execute(_ADJUST, {
                "limit_id": r.limit_id, "subject": r.subject, "period_start": r.period_start,
                "cost": cost, "tokens": tokens,
            })
        await db.commit()


async def release_limits(reservations: list[Reservation]) -> None:
    """Give back the whole estimate: the call never reached the provider."""
    try:
        await _adjust(reservations, lambda r: -r.estimated_cost, lambda r: -r.estimated_tokens)
    except Exception as e:
        logger.error(f"Failed to release spend limit reservations: {e}")


# ─── The call in progress ────────────────────────────────────────────────────

# What the call in progress holds on the limits; read when it settles. Set in
# the request's task: a stream settles in a task created from it, which
# inherits it.
_call_limits: ContextVar[Optional[tuple]] = ContextVar("spend_limit_call", default=None)


async def check_call(vk: dict, estimated_cost: float, estimated_tokens: int) -> bool:
    """Apply the key's, its tags' and the end user's limits to a call: refuse
    it (402, 429, or 503 when Redis cannot answer and fails closed) or reserve
    its estimate. True when a limit applies, so the call settles before its
    response: the next call is decided on what this one used."""
    _call_limits.set(None)
    applied = applicable_limits(await active_limits(vk["organization_id"]), vk)
    if not applied:
        return False
    rpm_keys = await enforce_rate_caps(applied)
    try:
        reservations = await reserve_limits(applied, estimated_cost, estimated_tokens)
    except BaseException:
        await _uncount(rpm_keys)
        raise
    # The token estimate is kept apart from the reservations: a limit with
    # only a TPM cap reserves nothing, yet a call that times out still counts.
    _call_limits.set((applied, reservations, rpm_keys, max(0, int(estimated_tokens))))
    return True


async def release_call() -> None:
    """The call was refused after check_call (by the organization budget, a
    guardrail): release what it reserved."""
    held = _call_limits.get()
    _call_limits.set(None)
    if held:
        await _uncount(held[2])
        await release_limits(held[1])


async def settle_call(actual_cost: float, actual_tokens: int, keep_estimate: bool = False) -> None:
    """Swap the call's estimate for what it used, and count its tokens for
    the TPM caps. keep_estimate: the outcome is unknown (the call timed out),
    so the estimate stays, as it does on the organization budget. Never raises.

    A call can settle more than once: a failed provider call settles, then its
    fallback settles what it used. After the first, the estimates are zero, so
    each later settlement adds its own usage.
    """
    held = _call_limits.get()
    if not held:
        return
    applied, reservations, _rpm_keys, estimated_tokens = held
    # The call reached the provider: its requests stay counted.
    _call_limits.set((applied, [
        Reservation(r.limit_id, r.subject, r.period_start, 0.0, 0) for r in reservations
    ], [], 0))
    try:
        if keep_estimate:
            await _record_tokens(applied, estimated_tokens)
            return
        await _adjust(
            reservations,
            lambda r: max(0.0, actual_cost) - r.estimated_cost,
            lambda r: max(0, int(actual_tokens)) - r.estimated_tokens,
        )
        await _record_tokens(applied, actual_tokens)
    except Exception as e:
        logger.error(f"Failed to settle spend limits: {e}")
