"""Unit tests for utils.rate_limit when Redis cannot answer (RATE_LIMIT_FAIL_MODE).

Redis is replaced by a get_redis that raises; no live services.
"""

import logging
import os
import sys

import pytest
from fastapi import HTTPException
from pydantic import ValidationError

sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "..", "src"))

import services.mcp_proxy_service as mcp_proxy_service  # noqa: E402
import services.proxy_service as proxy_service  # noqa: E402
import utils.rate_limit as rate_limit  # noqa: E402
from config import Settings  # noqa: E402
from utils.redis import REDIS_RETRY_AFTER_SECONDS, RedisUnavailableError  # noqa: E402

ENDPOINT = {"id": 3, "rate_limit_rpm": 60}
VK = {"id": 9, "rate_limit_rpm": 10}
AGENT_KEY = {"id": 5, "rate_limit_rpm": 30}


@pytest.fixture
def redis_down(monkeypatch):
    async def boom():
        raise ConnectionError("redis down")

    monkeypatch.setattr(rate_limit, "get_redis", boom)


@pytest.fixture
def fail_mode(monkeypatch):
    def set_mode(mode):
        monkeypatch.setattr(rate_limit.settings, "rate_limit_fail_mode", mode)

    return set_mode


# ─── RATE_LIMIT_FAIL_MODE setting ────────────────────────────────────────────


def test_fail_mode_defaults_to_closed(monkeypatch):
    monkeypatch.delenv("RATE_LIMIT_FAIL_MODE", raising=False)
    assert Settings().rate_limit_fail_mode == "closed"


@pytest.mark.parametrize("raw, expected", [("open", "open"), (" Open ", "open"), ("CLOSED", "closed")])
def test_fail_mode_is_read_case_insensitively(monkeypatch, raw, expected):
    monkeypatch.setenv("RATE_LIMIT_FAIL_MODE", raw)
    assert Settings().rate_limit_fail_mode == expected


def test_an_empty_fail_mode_means_the_default(monkeypatch):
    # Compose passes an unset ${RATE_LIMIT_FAIL_MODE:-} as "".
    monkeypatch.setenv("RATE_LIMIT_FAIL_MODE", "")
    assert Settings().rate_limit_fail_mode == "closed"


def test_an_unknown_fail_mode_stops_startup(monkeypatch):
    # A typo must not quietly pick a mode.
    monkeypatch.setenv("RATE_LIMIT_FAIL_MODE", "opne")
    with pytest.raises(ValidationError):
        Settings()


# ─── check_rate_limit ────────────────────────────────────────────────────────


async def test_fails_closed_by_default_with_a_503(redis_down, fail_mode):
    fail_mode("closed")

    with pytest.raises(rate_limit.RateLimiterUnavailable) as exc_info:
        await rate_limit.check_rate_limit("ep:1", 10)

    error = exc_info.value
    assert isinstance(error, HTTPException)
    assert error.status_code == 503
    assert error.detail == rate_limit.RATE_LIMITER_UNAVAILABLE_DETAIL
    assert error.headers == {"Retry-After": str(REDIS_RETRY_AFTER_SECONDS)}


async def test_open_mode_lets_the_request_through(redis_down, fail_mode):
    fail_mode("open")
    assert await rate_limit.check_rate_limit("ep:1", 10) is True


async def test_fail_open_false_overrides_open_mode(redis_down, fail_mode):
    fail_mode("open")
    with pytest.raises(rate_limit.RateLimiterUnavailable):
        await rate_limit.check_rate_limit("ep:1", 10, fail_open=False)


async def test_fail_open_true_overrides_closed_mode(redis_down, fail_mode):
    fail_mode("closed")
    assert await rate_limit.check_rate_limit("ep:1", 10, fail_open=True) is True


async def test_no_limit_needs_no_redis_in_either_mode(redis_down, fail_mode):
    fail_mode("closed")
    assert await rate_limit.check_rate_limit("ep:1", 0) is True


async def test_refuses_at_once_while_redis_is_marked_down(monkeypatch, fail_mode, caplog):
    # The fast path in utils.redis: no connect attempt, and no log per request
    # (the outage was logged once when Redis was marked down).
    async def marked_down():
        raise RedisUnavailableError("Redis unreachable (retrying shortly)")

    monkeypatch.setattr(rate_limit, "get_redis", marked_down)
    fail_mode("closed")

    with caplog.at_level(logging.WARNING, logger="uvicorn"):
        with pytest.raises(rate_limit.RateLimiterUnavailable):
            await rate_limit.check_rate_limit("ep:1", 10)
    assert not [r for r in caplog.records if "Rate limit check" in r.getMessage()]


async def test_logs_a_refusal_caused_by_another_redis_error(redis_down, fail_mode, caplog):
    fail_mode("closed")

    with caplog.at_level(logging.WARNING, logger="uvicorn"):
        with pytest.raises(rate_limit.RateLimiterUnavailable):
            await rate_limit.check_rate_limit("ep:1", 10)
    assert any(
        "Rate limit check failed (fail-closed, request refused): redis down" in r.getMessage()
        for r in caplog.records
    )


# ─── Callers ─────────────────────────────────────────────────────────────────


async def test_the_llm_proxy_answers_503_not_429(redis_down, fail_mode):
    fail_mode("closed")

    with pytest.raises(HTTPException) as exc_info:
        await proxy_service.enforce_rate_limits(ENDPOINT, VK)

    assert exc_info.value.status_code == 503
    assert exc_info.value.headers == {"Retry-After": str(REDIS_RETRY_AFTER_SECONDS)}


async def test_the_llm_proxy_follows_open_mode(redis_down, fail_mode):
    fail_mode("open")
    await proxy_service.enforce_rate_limits(ENDPOINT, VK)


async def test_the_mcp_proxy_follows_the_mode(redis_down, fail_mode):
    fail_mode("open")
    await mcp_proxy_service.enforce_mcp_rate_limits(AGENT_KEY, "tool")

    fail_mode("closed")
    with pytest.raises(rate_limit.RateLimiterUnavailable):
        await mcp_proxy_service.enforce_mcp_rate_limits(AGENT_KEY, "tool")


async def test_the_mcp_limit_can_be_forced_closed(redis_down, fail_mode):
    # What the Agent Control hook does.
    fail_mode("open")
    with pytest.raises(rate_limit.RateLimiterUnavailable):
        await mcp_proxy_service.enforce_mcp_rate_limits(AGENT_KEY, "tool", fail_open=False)
