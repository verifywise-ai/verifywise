"""
Shared rate limiter — Redis sorted-set sliding window.
Used by both LLM proxy and MCP Gateway.

When Redis cannot answer, the check fails closed by default: it raises
RateLimiterUnavailable, a 503 HTTPException, so every caller that already lets
HTTPExceptions through (the 429 path) answers 503 with Retry-After unchanged.
RATE_LIMIT_FAIL_MODE=open lets such requests through uncounted instead; a caller
that must never fail open (the Agent Control hook) passes fail_open=False.
"""

import logging
import time
import uuid
from typing import Optional

from fastapi import HTTPException

from config import settings
from utils.redis import REDIS_RETRY_AFTER_SECONDS, get_redis, log_fail_closed, log_fail_open

logger = logging.getLogger("uvicorn")

RATE_LIMIT_WINDOW = 60  # seconds

RATE_LIMITER_UNAVAILABLE_DETAIL = "Rate limiter unavailable, please retry shortly"


class RateLimiterUnavailable(HTTPException):
    """Redis could not answer a rate limit check, and the check fails closed.

    A 503, not a 429: the client is not over its limit, the limit just cannot be
    checked. Retry-After matches how long Redis is treated as down after a
    failed connect (utils.redis.REDIS_RETRY_AFTER_SECONDS).
    """

    def __init__(self) -> None:
        super().__init__(
            status_code=503,
            detail=RATE_LIMITER_UNAVAILABLE_DETAIL,
            headers={"Retry-After": str(REDIS_RETRY_AFTER_SECONDS)},
        )


async def check_rate_limit(key: str, rpm: int, *, fail_open: Optional[bool] = None) -> bool:
    """Check RPM rate limit using Redis sorted set. Returns True if allowed.

    On a Redis error it returns True when failing open, and raises
    RateLimiterUnavailable when failing closed. fail_open=None follows
    RATE_LIMIT_FAIL_MODE (settings.rate_limit_fail_mode).
    """
    if rpm <= 0:
        return True
    try:
        r = await get_redis()
        redis_key = f"gw:rate:{key}"
        now = time.time()
        window_start = now - RATE_LIMIT_WINDOW

        pipe = r.pipeline()
        pipe.zremrangebyscore(redis_key, 0, window_start)
        pipe.zcard(redis_key)
        member = f"{now}:{uuid.uuid4().hex}"  # calls of the same moment count one by one
        pipe.zadd(redis_key, {member: now})
        pipe.expire(redis_key, RATE_LIMIT_WINDOW + 10)
        results = await pipe.execute()

        allowed = results[1] < rpm
    except Exception as e:
        if fail_open is None:
            fail_open = settings.rate_limit_fail_mode == "open"
        if fail_open:
            log_fail_open(logger, "Rate limit check", e)
            return True
        log_fail_closed(logger, "Rate limit check", e)
        raise RateLimiterUnavailable() from e

    if not allowed:
        # A refused call does not count: a caller slightly above its limit still
        # gets its number of calls a minute, not none.
        try:
            await r.zrem(redis_key, member)
        except Exception as e:
            logger.warning("Rate limit: a refused call stays counted: %s", type(e).__name__)
    return allowed
