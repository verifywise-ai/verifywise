"""
Response cache service for the AI Gateway.

Provides exact-match caching using SHA-256 hash of
(model + messages + temperature + max_tokens + tool parameters) as the cache key.
Cache entries are stored in PostgreSQL with per-endpoint TTL.
"""

import hashlib
import json
import logging
from datetime import datetime, timedelta, timezone
from typing import Optional

from crud.cache import (
    get_cached_response,
    store_cached_response,
    increment_hit_count,
    get_cache_stats,
    get_global_cache_settings,
    get_cache_entry_count,
)
from services import lookup_cache
from services.cost_service import _safe_cost
from utils.error_text import error_for_log

logger = logging.getLogger("uvicorn")


# Message fields of a tool-calling conversation that change the response.
# `name` counts only on tool results (the function it answers); a user
# message's `name` stays out so plain requests keep their existing keys.
_TOOL_MESSAGE_FIELDS = ("tool_calls", "tool_call_id", "function_call")
_TOOL_RESULT_ROLES = ("tool", "function")


def _canonical_message(m: dict) -> dict:
    out = {"role": m.get("role", ""), "content": m.get("content", "")}
    for field in _TOOL_MESSAGE_FIELDS:
        if m.get(field) is not None:
            out[field] = m[field]
    if m.get("role") in _TOOL_RESULT_ROLES and m.get("name") is not None:
        out["name"] = m["name"]
    return out


def generate_cache_key(
    model: str,
    messages: list[dict],
    temperature: Optional[float],
    max_tokens: Optional[int],
    top_p: Optional[float] = None,
    tool_params: Optional[dict] = None,
) -> str:
    """
    Generate a deterministic SHA-256 hash from the request parameters
    that affect the LLM response.

    Includes: model, all messages (role + content, plus tool_calls and
    tool_call_id when present, and a tool result's name), temperature,
    max_tokens, and top_p and the tool parameters (tools, tool_choice,
    parallel_tool_calls, functions, function_call) when sent. These additions
    appear only when present, so a request without them hashes exactly as
    before and existing cache entries still match.
    Excludes: metadata, timestamps, api_key, user info.
    """
    payload: dict = {
        "model": model,
        "messages": [_canonical_message(m) for m in messages],
        # An endpoint's default comes from a DECIMAL column, which json.dumps
        # refuses; as a float it hashes like the same value sent by a client.
        "temperature": float(temperature) if temperature is not None else None,
        "max_tokens": max_tokens,
    }
    if top_p is not None:
        payload["top_p"] = top_p
    for key, value in (tool_params or {}).items():
        if value is not None:
            payload[key] = value
    canonical = json.dumps(payload, sort_keys=True, ensure_ascii=True)
    return hashlib.sha256(canonical.encode("utf-8")).hexdigest()


async def global_cache_settings(organization_id: int) -> dict:
    """The org's global cache settings, through the lookup cache. Shared
    between requests: callers must not change them."""
    return await lookup_cache.fetch(
        "cache_settings", organization_id,
        lambda: get_global_cache_settings(organization_id),
    )


async def is_cache_globally_enabled(organization_id: int) -> bool:
    """Check if caching is globally enabled for the org. Defaults to True if no settings row."""
    settings = await global_cache_settings(organization_id)
    return settings.get("cache_global_enabled", True)


async def check_cache(
    organization_id: int,
    endpoint_id: int,
    prompt_hash: str,
) -> Optional[dict]:
    """
    Look up a cached response by hash. Returns the cached entry
    (with response_body, tokens, cost) or None on miss.
    Increments hit_count on a hit.
    """
    entry = await get_cached_response(organization_id, endpoint_id, prompt_hash)
    if entry is None:
        return None

    # Check expiry (belt-and-suspenders — query already filters, but be safe)
    if entry.get("expires_at") and entry["expires_at"] < datetime.now(timezone.utc):
        return None

    # Increment hit count (fire-and-forget)
    try:
        await increment_hit_count(entry["id"])
    except Exception:
        pass

    logger.info(
        f"Cache HIT for endpoint_id={endpoint_id} hash={prompt_hash[:12]}... "
        f"(hit #{entry.get('hit_count', 0) + 1})"
    )
    return entry


async def store_in_cache(
    organization_id: int,
    endpoint_id: int,
    prompt_hash: str,
    model: str,
    messages: list[dict],
    response_body: str,
    prompt_tokens: int,
    completion_tokens: int,
    total_tokens: int,
    cost_usd: float,
    ttl_seconds: int,
    prompt_kept: bool = False,
) -> None:
    """Store a successful LLM response in the cache. prompt_kept: the original is
    in the restricted store, so the entry gets no preview of it, and one that is
    there already loses its own."""
    # Build a short preview for debugging (first user message, truncated)
    preview = ""
    for m in () if prompt_kept else messages:
        if m.get("role") == "user" and m.get("content"):
            preview = m["content"][:200]
            break

    # Skip caching very large responses (> 500KB)
    if len(response_body) > 500_000:
        logger.info(f"Cache SKIP for endpoint_id={endpoint_id} — response too large ({len(response_body)} bytes)")
        return

    # Check max entries limit
    settings = await global_cache_settings(organization_id)
    max_entries = settings.get("cache_max_entries_per_org", 50000)
    current_count = await get_cache_entry_count(organization_id)
    if current_count >= max_entries:
        logger.info(f"Cache SKIP for endpoint_id={endpoint_id} — max entries reached ({current_count}/{max_entries})")
        return

    expires_at = datetime.now(timezone.utc) + timedelta(seconds=ttl_seconds)

    try:
        await store_cached_response(
            organization_id=organization_id,
            endpoint_id=endpoint_id,
            prompt_hash=prompt_hash,
            model=model,
            prompt_preview=preview,
            response_body=response_body,
            prompt_tokens=prompt_tokens,
            completion_tokens=completion_tokens,
            total_tokens=total_tokens,
            # Sanitize at the cache write boundary: a non-finite original cost
            # would otherwise be read back on a cache hit into spend-log
            # metadata JSON and into the cache-stats aggregate.
            cost_usd=_safe_cost(cost_usd),
            ttl_seconds=ttl_seconds,
            expires_at=expires_at,
        )
        logger.info(f"Cache STORE for endpoint_id={endpoint_id} hash={prompt_hash[:12]}... ttl={ttl_seconds}s")
    except Exception as e:
        about = error_for_log(e, prompt_kept, organization_id=organization_id, endpoint_id=endpoint_id)
        logger.warning(f"Cache store failed (non-fatal): {about}")


async def get_cache_statistics(organization_id: int) -> dict:
    """Return cache stats for the dashboard: total entries, total hits, cost saved."""
    return await get_cache_stats(organization_id)
