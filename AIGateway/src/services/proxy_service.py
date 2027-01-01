"""
Proxy service — virtual key authentication, endpoint resolution, budget enforcement,
rate limiting, spend logging, and guardrail scanning for the AI Gateway.

This is the core orchestration layer that enables employees to use the gateway
directly with virtual keys — no VerifyWise account required.
"""

import hashlib
import logging
import time
from contextvars import ContextVar
from datetime import datetime, timezone
from typing import Optional

from fastapi import HTTPException
from sqlalchemy import text

from config import settings
from database.db import get_db
from services import lookup_cache
from services.cost_service import _safe_cost
from services.guardrail_service import ScanResult, replacement_for, run_on_scan_thread, scan_numbers, scan_text_async
from services.spend_quota import (
    OrgSpendQuotaExceeded,
    active_quota_tiers,
    reconcile_org_quota,
    reserve_org_quota,
)
from utils.agent_run_id import storable_run_id
from utils.encryption import decrypt as decrypt_api_key  # noqa: F401 — re-export
from utils.redis import get_redis as _get_redis
from utils.error_text import error_for_log, prompts_kept
from utils.pg_text import error_name, refused_for_its_data, storable_json, storable_text
from utils.rate_limit import check_rate_limit
from utils.vertex import VERTEX_PROVIDER, VertexConfigError, service_account_email

logger = logging.getLogger("uvicorn")

VIRTUAL_KEY_PREFIX = "sk-vw-"


# ─── Virtual Key Authentication ──────────────────────────────────────────────

def hash_virtual_key(plain_key: str) -> str:
    """SHA-256 hash a virtual key (matches the Node.js hashVirtualKey function)."""
    return hashlib.sha256(plain_key.encode("utf-8")).hexdigest()


def _check_not_expired(key: dict) -> None:
    if key["expires_at"] and key["expires_at"] < datetime.now(timezone.utc):
        raise ValueError("Virtual key has expired")


async def _load_virtual_key(key_hash: str) -> dict:
    """Read a virtual key and check it may be used. Raises ValueError if not."""
    async with get_db() as db:
        result = await db.execute(
            text("""
                SELECT id, organization_id, name, allowed_endpoint_ids,
                       allowed_models, blocked_models,
                       allowed_providers, blocked_providers,
                       max_budget_usd, current_spend_usd, rate_limit_rpm,
                       is_active, revoked_at, expires_at, metadata
                FROM ai_gateway_virtual_keys
                WHERE key_hash = :key_hash
            """),
            {"key_hash": key_hash},
        )
        row = result.mappings().fetchone()
        if not row:
            raise ValueError("Virtual key not found")
        if not row["is_active"]:
            raise ValueError("Virtual key is inactive")
        if row["revoked_at"]:
            raise ValueError("Virtual key has been revoked")
        _check_not_expired(row)
        if row["max_budget_usd"] is not None:
            if float(row["current_spend_usd"]) >= float(row["max_budget_usd"]):
                raise ValueError("Virtual key budget exhausted")
        return dict(row)


async def authenticate_virtual_key(bearer_token: str) -> dict:
    """
    Validate a virtual key and return its metadata.
    Raises ValueError if invalid.

    A key without a budget is read through the lookup cache. A key with one
    is read from the database every time: its spend decides whether it may
    be used, and that changes with each call.
    """
    if not bearer_token.startswith(VIRTUAL_KEY_PREFIX):
        raise ValueError("Invalid virtual key format")

    key_hash = hash_virtual_key(bearer_token)
    key = await lookup_cache.fetch(
        "virtual_key", key_hash,
        lambda: _load_virtual_key(key_hash),
        cacheable=lambda loaded: loaded["max_budget_usd"] is None,
    )
    # The expiry passes with time, not with a change that invalidates the cache.
    _check_not_expired(key)
    return dict(key)


# ─── Model / Provider ACL Enforcement ────────────────────────────────────────

def _matches_acl(value: str, patterns: list[str]) -> bool:
    """Check if a value matches any pattern in the list. Supports trailing wildcard (e.g. 'gpt-4o*')."""
    for pattern in patterns:
        if pattern.endswith("*"):
            if value.startswith(pattern[:-1]):
                return True
        elif value == pattern:
            return True
    return False


def enforce_model_provider_acls(vk: dict, endpoint: dict):
    """
    Check virtual key model/provider ACLs against the resolved endpoint.
    Raises ValueError if the request is denied.
    """
    provider = endpoint.get("provider", "")
    model = endpoint.get("model", "")

    allowed_providers = vk.get("allowed_providers") or []
    if allowed_providers and not _matches_acl(provider, allowed_providers):
        raise ValueError(f"Virtual key does not allow provider: {provider}")

    blocked_providers = vk.get("blocked_providers") or []
    if blocked_providers and _matches_acl(provider, blocked_providers):
        raise ValueError(f"Virtual key blocks provider: {provider}")

    allowed_models = vk.get("allowed_models") or []
    if allowed_models and not _matches_acl(model, allowed_models):
        raise ValueError(f"Virtual key does not allow model: {model}")

    blocked_models = vk.get("blocked_models") or []
    if blocked_models and _matches_acl(model, blocked_models):
        raise ValueError(f"Virtual key blocks model: {model}")


# ─── Endpoint Resolution ─────────────────────────────────────────────────────

def decrypt_endpoint_key(encrypted_key: Optional[str]) -> str:
    """The provider key for a resolved endpoint; "" for a keyless custom server.

    A custom server's key row may store no key (NULL), and decrypt raises on
    empty input, so a missing key is never passed to it.
    """
    return decrypt_api_key(encrypted_key) if encrypted_key else ""


def _vertex_credentials(encrypted_key: Optional[str]) -> Optional[str]:
    """The service account key of a Vertex key row; None means the gateway's
    own Google Cloud identity.

    Only a NULL column means that. An empty or unreadable value is an error,
    so a damaged key never falls back to the gateway's identity.
    """
    if encrypted_key is None:
        if not settings.vertex_server_identity_enabled:
            raise VertexConfigError(
                "This deployment does not allow the gateway's own Google Cloud identity."
            )
        return None
    try:
        stored = decrypt_api_key(encrypted_key)
        service_account_email(stored)
        return stored
    except Exception:
        raise VertexConfigError("The stored service account key cannot be read.") from None


def provider_access(row) -> dict:
    """The credentials part of a resolved endpoint, from its provider key row:
    `decrypted_key`, and `vertex`, which is None for every other provider.

    Raises VertexConfigError (a ValueError) for a Vertex key that cannot be used.
    """
    if row.get("key_provider") != VERTEX_PROVIDER:
        return {"decrypted_key": decrypt_endpoint_key(row["encrypted_key"]), "vertex": None}
    return {
        "decrypted_key": "",
        "vertex": {
            "project": row["vertex_project"],
            "location": row["vertex_location"],
            "credentials": _vertex_credentials(row["encrypted_key"]),
        },
    }


def fallback_endpoint(row) -> Optional[dict]:
    """A fallback endpoint with its credentials, or None to skip it: a Vertex
    key that cannot be used counts like an inactive one."""
    try:
        return {**dict(row), **provider_access(row)}
    except VertexConfigError as error:
        logger.warning("Fallback endpoint %s skipped: %s", row["slug"], error)
        return None


async def _load_endpoint(organization_id: int, endpoint_slug: str) -> dict:
    """Read an active endpoint and its provider key row. Raises ValueError if
    it does not exist or is not active."""
    async with get_db() as db:
        result = await db.execute(
            text("""
                SELECT e.id, e.slug, e.display_name, e.provider, e.model,
                       e.max_tokens, e.temperature, e.system_prompt,
                       e.rate_limit_rpm, e.prompt_id, e.prompt_label,
                       e.fallback_endpoint_id, e.is_active,
                       e.cache_enabled, e.cache_ttl_seconds,
                       k.encrypted_key, k.api_base, k.is_active AS key_is_active,
                       k.provider AS key_provider, k.vertex_project, k.vertex_location
                FROM ai_gateway_endpoints e
                JOIN ai_gateway_api_keys k ON e.api_key_id = k.id AND k.organization_id = e.organization_id
                WHERE e.organization_id = :org_id AND e.slug = :slug
            """),
            {"org_id": organization_id, "slug": endpoint_slug},
        )
        row = result.mappings().fetchone()
        if not row:
            raise ValueError(f"Endpoint not found: {endpoint_slug}")
        if not row["is_active"]:
            raise ValueError(f"Endpoint is inactive: {endpoint_slug}")
        if not row["key_is_active"]:
            raise ValueError(f"API key is inactive for endpoint: {endpoint_slug}")
        return dict(row)


async def resolve_endpoint_for_key(
    organization_id: int,
    endpoint_slug: str,
    allowed_endpoint_ids: list[int],
) -> dict:
    """Resolve an endpoint by slug, verify access, and decrypt the provider API key.

    The row comes through the lookup cache with the provider key still
    encrypted; it is decrypted for each request, so no plaintext key is kept.
    """
    row = await lookup_cache.fetch(
        "endpoint", (organization_id, endpoint_slug),
        lambda: _load_endpoint(organization_id, endpoint_slug),
    )
    if allowed_endpoint_ids and row["id"] not in allowed_endpoint_ids:
        raise ValueError(f"Virtual key does not have access to endpoint: {endpoint_slug}")
    return {**row, **provider_access(row)}


async def resolve_endpoint_by_id(organization_id: int, endpoint_id: int) -> Optional[dict]:
    """Resolve an endpoint by ID (for fallback chains)."""
    async with get_db() as db:
        result = await db.execute(
            text("""
                SELECT e.id, e.slug, e.display_name, e.provider, e.model,
                       e.is_active, e.fallback_endpoint_id,
                       e.cache_enabled, e.cache_ttl_seconds,
                       k.encrypted_key, k.api_base, k.is_active AS key_is_active,
                       k.provider AS key_provider, k.vertex_project, k.vertex_location
                FROM ai_gateway_endpoints e
                JOIN ai_gateway_api_keys k ON e.api_key_id = k.id AND k.organization_id = e.organization_id
                WHERE e.organization_id = :org_id AND e.id = :id
            """),
            {"org_id": organization_id, "id": endpoint_id},
        )
        row = result.mappings().fetchone()
        if not row or not row["is_active"] or not row["key_is_active"]:
            return None
        return fallback_endpoint(row)


# ─── Budget Enforcement ──────────────────────────────────────────────────────

# True once the request in progress has reserved its estimate against a hard
# limit: until that estimate is released, it counts against the next request.
_hard_limit_reserved: ContextVar[bool] = ContextVar("org_budget_hard_limit_reserved", default=False)


def reserved_against_hard_limit() -> bool:
    """Whether check_org_budget reserved this request's estimate on a budget
    with a hard limit or on a spend quota with a ceiling."""
    return _hard_limit_reserved.get()


async def check_org_budget(organization_id: int, estimated_cost: float) -> bool:
    """Reserve the estimate against the org's spend quota and its budget.

    Atomic UPDATEs prevent TOCTOU, and both reservations share one transaction:
    when either refuses, neither is kept. Returns False when a hard budget
    refuses; raises OrgSpendQuotaExceeded (402) when the quota does.
    """
    _hard_limit_reserved.set(False)
    # Mirror reconcile_budget: never let a non-finite estimate mutate the
    # current_spend_usd counter (a NaN there defeats hard-limit enforcement).
    estimated_cost = _safe_cost(estimated_cost)
    if estimated_cost <= 0:
        return True

    tiers = active_quota_tiers()
    async with get_db() as db:
        # The quota row is locked before the budget row. Every path that
        # writes both (reconcile_budget, the spend writer) keeps this order.
        quota = None
        if tiers is not None:
            quota = await reserve_org_quota(db, organization_id, estimated_cost, tiers)
            if quota is None:
                await db.rollback()
                raise OrgSpendQuotaExceeded()

        # One statement reserves the estimate and reports why it could not: a
        # request is refused only when a hard limit exists and has no room left.
        # No budget row, or a soft limit, lets it through.
        result = await db.execute(
            text("""
                WITH reserved AS (
                    UPDATE ai_gateway_budgets
                    SET current_spend_usd = current_spend_usd + :cost, updated_at = NOW()
                    WHERE organization_id = :org_id
                      AND (NOT is_hard_limit OR current_spend_usd + :cost <= monthly_limit_usd)
                    RETURNING id
                )
                SELECT EXISTS (SELECT 1 FROM reserved) AS reserved,
                       COALESCE((
                           SELECT bool_or(is_hard_limit) FROM ai_gateway_budgets
                           WHERE organization_id = :org_id
                       ), false) AS has_hard_limit
            """),
            {"org_id": organization_id, "cost": estimated_cost},
        )
        row = result.mappings().fetchone()
        if not row["reserved"] and row["has_hard_limit"]:
            # Also drops the quota reservation made above.
            await db.rollback()
            return False
        await db.commit()
        # A quota ceiling is a hard limit too: the estimate held on it counts
        # against the organization's next request until it is released.
        _hard_limit_reserved.set(
            (bool(row["reserved"]) and bool(row["has_hard_limit"]))
            or (quota is not None and quota.capped)
        )
        return True


async def reconcile_budget(organization_id: int, estimated_cost: float, actual_cost: float):
    """Adjust budget after request completes: remove estimate, add actual."""
    adjustment = budget_adjustment(estimated_cost, actual_cost)
    if not adjustment:
        return
    async with get_db() as db:
        if active_quota_tiers() is not None:
            await reconcile_org_quota(db, organization_id, adjustment)
        await db.execute(BUDGET_ADJUST, {"org_id": organization_id, "adjustment": adjustment})
        await db.commit()


# ─── Rate Limiting ───────────────────────────────────────────────────────────


async def enforce_rate_limits(endpoint: dict, vk: dict):
    """Check both endpoint and virtual key rate limits. Raises HTTPException(429) if exceeded."""
    if endpoint.get("rate_limit_rpm") and endpoint["rate_limit_rpm"] > 0:
        if not await check_rate_limit(f"ep:{endpoint['id']}", endpoint["rate_limit_rpm"]):
            raise HTTPException(status_code=429, detail="Endpoint rate limit exceeded")
    if vk.get("rate_limit_rpm") and vk["rate_limit_rpm"] > 0:
        if not await check_rate_limit(f"vk:{vk['id']}", vk["rate_limit_rpm"]):
            raise HTTPException(status_code=429, detail="Virtual key rate limit exceeded")


# ─── Spend Logging ───────────────────────────────────────────────────────────

MODEL_CHARS = 255  # of the columns
PROVIDER_CHARS = 100

# The endpoint and the virtual key are looked up as the row is written: one
# deleted since the call was made is stored as NULL, as ON DELETE SET NULL
# leaves the rows written before the delete. Inserting the id would violate
# the foreign key and lose the row.
#
# created_at is when the call finished, not when its row is written: the spend
# writer stores rows after the response, several in one transaction, and the
# agent run timeline orders model and tool calls by this column.
SPEND_INSERT = text("""
    INSERT INTO ai_gateway_spend_logs
        (organization_id, endpoint_id, provider, model,
         prompt_tokens, completion_tokens, total_tokens,
         cost_usd, latency_ms, status_code, metadata, virtual_key_id,
         agent_run_id, agent_run_path, request_messages, response_text, created_at)
    VALUES
        (:org_id,
         (SELECT id FROM ai_gateway_endpoints WHERE id = :endpoint_id),
         :provider, :model,
         :prompt_tokens, :completion_tokens, :total_tokens,
         :cost_usd, :latency_ms, :status_code, CAST(:metadata AS jsonb),
         (SELECT id FROM ai_gateway_virtual_keys WHERE id = :vk_id),
         :agent_run_id, :agent_run_path, CAST(:request_messages AS jsonb), :response_text,
         COALESCE(CAST(:created_at AS timestamptz), NOW()))
""")

VIRTUAL_KEY_SPEND_UPDATE = text("""
    UPDATE ai_gateway_virtual_keys
    SET current_spend_usd = current_spend_usd + :cost, updated_at = NOW()
    WHERE id = :vk_id
""")

BUDGET_ADJUST = text("""
    UPDATE ai_gateway_budgets
    SET current_spend_usd = GREATEST(0, current_spend_usd + :adjustment), updated_at = NOW()
    WHERE organization_id = :org_id
""")


def spend_params(
    organization_id: int,
    endpoint_id: int,
    virtual_key_id: int,
    provider: str,
    model: str,
    prompt_tokens: int,
    completion_tokens: int,
    total_tokens: int,
    cost_usd: float,
    latency_ms: int,
    status_code: int = 200,
    metadata: Optional[dict] = None,
    agent_run_id: Optional[str] = None,
    agent_run_path: Optional[str] = None,
    request_messages: Optional[list] = None,
    response_text: Optional[str] = None,
    created_at: Optional[datetime] = None,
) -> dict:
    """SPEND_INSERT's parameters for one call.

    The cost is sanitized here, at the write boundary: every cost producer
    (streaming and non-streaming completions, embeddings, cache hits) comes
    through, and litellm's cost helpers can return NaN without raising for
    models it can't price. A NaN persisted to cost_usd breaks the spend
    dashboards and, via the virtual-key/budget counters, silently defeats
    budget enforcement.

    So is what the caller and the provider filled in: PostgreSQL refuses some
    characters and numbers, and text too long for a column or an index.
    """
    return {
        "org_id": organization_id,
        "endpoint_id": endpoint_id,
        "provider": storable_text(provider)[:PROVIDER_CHARS],
        "model": storable_text(model)[:MODEL_CHARS],
        "prompt_tokens": prompt_tokens,
        "completion_tokens": completion_tokens,
        "total_tokens": total_tokens,
        "cost_usd": _safe_cost(cost_usd),
        "latency_ms": latency_ms,
        "status_code": status_code,
        "metadata": storable_json(metadata or {}),
        "vk_id": virtual_key_id,
        "agent_run_id": storable_run_id(agent_run_id),
        "agent_run_path": agent_run_path,
        "request_messages": storable_json(request_messages) if request_messages is not None else None,
        "response_text": storable_text(response_text),
        "created_at": created_at,
    }


def budget_adjustment(estimated_cost: float, actual_cost: float) -> float:
    """What a finished call adds to the budget counter: its cost, less the
    estimate reserved for it. 0.0 when the two match.

    Non-finite costs count as 0.0 so a NaN never reaches current_spend_usd:
    GREATEST(0, current_spend_usd + NaN) yields NaN in Postgres (NaN sorts as
    the greatest numeric), which would permanently corrupt the counter and
    make hard budget checks (nan >= limit -> False) stop blocking requests.
    """
    adjustment = _safe_cost(actual_cost) - _safe_cost(estimated_cost)
    return adjustment if abs(adjustment) >= 0.000001 else 0.0


async def log_spend(**spend):
    """Insert a spend log entry and update virtual key spend. Takes
    spend_params' arguments. A failure is logged, never raised.

    A row refused for the values in it does not take the spend with it: it is
    stored without the content of the call, and if that is refused too, the key
    is charged without a row."""
    for attempt in (_as_it_is, _without_content, None):
        try:
            params = spend_params(**attempt(spend)) if attempt else None
            cost = _safe_cost(spend["cost_usd"])
            async with get_db() as db:
                if params:
                    await db.execute(SPEND_INSERT, params)
                if cost > 0:
                    await db.execute(VIRTUAL_KEY_SPEND_UPDATE, {"cost": cost, "vk_id": spend["virtual_key_id"]})
                await db.commit()
            return
        except Exception as e:
            if attempt is None or not refused_for_its_data(e):
                logger.error(f"Failed to log spend: {error_name(e)}")
                return
            instead = "storing it without its content" if attempt is _as_it_is else "counting only its spend"
            logger.warning(f"Spend row refused ({error_name(e)}), {instead}")


# Names only the gateway writes on a spend row. A tag with one of these names
# is dropped, so neither an app nor a key can make a paid call look like a
# cache hit, claim another key or end user, or point at another call's original
# prompt.
GATEWAY_FIELDS = frozenset({
    "virtual_key_id", "end_user", "cache_hit", "original_cost_usd",
    "timed_out", "cost_estimated", "client_aborted", "raw_prompt_ref",
    "response_blocked",
})


def _as_it_is(spend: dict) -> dict:
    return spend


def _without_content(spend: dict) -> dict:
    """The row without what the caller and the provider wrote: of the metadata
    only the gateway's own fields stay."""
    metadata = {key: value for key, value in (spend.get("metadata") or {}).items() if key in GATEWAY_FIELDS}
    return {**spend, "metadata": metadata, "request_messages": None, "response_text": None}


# ─── Guardrail Scanning ─────────────────────────────────────────────────────

async def get_guardrail_config(organization_id: int) -> tuple[list, dict]:
    """Active guardrail rules and settings for an org, through the lookup
    cache. Shared between requests: callers must not change them."""
    return await lookup_cache.fetch(
        "guardrail_config", organization_id,
        lambda: _load_guardrail_config(organization_id),
    )


async def _load_guardrail_config(organization_id: int) -> tuple[list, dict]:
    async with get_db() as db:
        rules_result = await db.execute(
            text("""
                SELECT id, guardrail_type, name, config, scope, action, is_active
                FROM ai_gateway_guardrails
                WHERE organization_id = :org_id AND is_active = true
                ORDER BY guardrail_type, created_at
            """),
            {"org_id": organization_id},
        )
        rules = [dict(r) for r in rules_result.mappings().fetchall()]

        settings_result = await db.execute(
            text("""
                SELECT pii_on_error, content_filter_on_error,
                       pii_replacement_format, content_filter_replacement,
                       log_retention_days, log_request_body, log_response_body,
                       store_raw_prompts
                FROM ai_gateway_guardrail_settings
                WHERE organization_id = :org_id
            """),
            {"org_id": organization_id},
        )
        settings_row = settings_result.mappings().fetchone()
        return rules, dict(settings_row) if settings_row else {}


async def prompt_text_hidden(organization_id: int) -> bool:
    """Whether the application log may not quote what an organization sent: it
    keeps its original prompts in the restricted store, or that is not known."""
    try:
        _rules, guardrail_settings = await get_guardrail_config(organization_id)
        return prompts_kept(guardrail_settings)
    except Exception:
        return True


async def _log_guardrail_detection(
    organization_id: int,
    guardrail_id: Optional[int],
    endpoint_id: int,
    guardrail_type: str,
    action_taken: str,
    matched_text: str,
    entity_type: str,
    execution_time_ms: int,
    prompt_kept: bool = False,
    direction: str = "input",
):
    """Log a single guardrail detection. prompt_kept: of an organization with the
    restricted store on, whose matched_text is a placeholder. direction: "input"
    (found in a prompt) or "output" (in an answer, which no log line may quote)."""
    try:
        async with get_db() as db:
            await db.execute(
                text("""
                    INSERT INTO ai_gateway_guardrail_logs
                        (organization_id, guardrail_id, endpoint_id,
                         guardrail_type, action_taken, matched_text,
                         entity_type, execution_time_ms, direction)
                    VALUES
                        (:org_id, :guardrail_id, :endpoint_id,
                         :guardrail_type, :action_taken, :matched_text,
                         :entity_type, :exec_time, :direction)
                """),
                {
                    "org_id": organization_id,
                    "guardrail_id": guardrail_id,
                    "endpoint_id": endpoint_id,
                    "guardrail_type": guardrail_type,
                    "action_taken": action_taken,
                    "matched_text": matched_text,
                    "entity_type": entity_type,
                    "exec_time": execution_time_ms,
                    "direction": direction,
                },
            )
            await db.commit()
    except Exception as e:
        hidden = prompt_kept or direction == "output"
        about = error_for_log(e, hidden, organization_id=organization_id, endpoint_id=endpoint_id)
        logger.error(f"Failed to log guardrail detection: {about}")


# The one role that is not scanned: the model's own output. Every other role,
# known or not, is text the caller wrote or a tool returned.
_UNSCANNED_ROLE = "assistant"

# A detection's rule action ("block" | "mask") as stored in action_taken, the
# values the guardrail stats count. A blocked message is never masked, so every
# detection in it is stored as "blocked": its matched text was stopped with it.
_ACTION_TAKEN = {"block": "blocked", "mask": "masked"}


def _action_taken(action: str, message_blocked: bool) -> str:
    if message_blocked:
        return "blocked"
    return _ACTION_TAKEN.get(action, action or "allowed")


def rules_for(rules: list[dict], direction: str) -> list[dict]:
    """The rules that check this side of a call: "input" (prompts) or "output"
    (answers). A rule without a scope checks prompts."""
    if direction not in ("input", "output"):
        raise ValueError(f"unknown direction: {direction}")
    return [r for r in rules if (r.get("scope") or "input") in (direction, "both")]


def _as_scanned(rules: list[dict]) -> list[dict]:
    return [
        {"guardrail_type": r["guardrail_type"], "config": r["config"],
         "action": r["action"], "is_active": True, "id": r["id"], "name": r["name"]}
        for r in rules
    ]


async def scan_answer_numbers(numbers: list[tuple[str, tuple[str, ...]]], rules: list[dict], settings: dict) -> ScanResult:
    """scan_numbers for an answer, on the scan thread. rules: as for scan_with."""
    return await run_on_scan_thread(scan_numbers, numbers, _as_scanned(rules), settings, hide_text=True)


async def scan_with(
    text: str, rules: list[dict], settings: dict, direction: str = "input", **options,
) -> ScanResult:
    """Scan one text with the given rules, all of them: choose them with
    rules_for first. options go to scan_text_async."""
    guardrail_rules = _as_scanned(rules)
    if direction == "output":
        options["hide_text"] = True  # no log line may quote an answer
    return await scan_text_async(text=text, guardrail_rules=guardrail_rules, settings=settings, **options)


async def scan_and_log(
    organization_id: int,
    endpoint_id: int,
    text: str,
    rules: list[dict],
    settings: dict,
    direction: str = "input",
    **options,
) -> ScanResult:
    """scan_with, and log each detection with its direction. A block is in the
    result, not raised."""
    result = await scan_with(text, rules, settings, direction, **options)
    await log_detections(organization_id, endpoint_id, result, settings, direction)
    return result


async def log_detections(
    organization_id: int, endpoint_id: int, result: ScanResult, settings: dict, direction: str,
) -> None:
    """Store each detection of a scan in the guardrail log."""
    prompt_kept = prompts_kept(settings)

    def logged_match(detection) -> str:
        """The match, or what the redacted log shows in its place. An error's text
        is the gateway's own."""
        if prompt_kept and not getattr(detection, "error", False):
            return replacement_for(detection.guardrail_type, detection.entity_type, settings)
        return getattr(detection, "matched_text", "")

    for detection in (result.detections or []):
        await _log_guardrail_detection(
            organization_id=organization_id,
            guardrail_id=getattr(detection, "guardrail_id", None),
            endpoint_id=endpoint_id,
            guardrail_type=getattr(detection, "guardrail_type", ""),
            action_taken=_action_taken(getattr(detection, "action", ""), result.blocked),
            matched_text=logged_match(detection),
            entity_type=getattr(detection, "entity_type", ""),
            execution_time_ms=result.execution_time_ms or 0,
            prompt_kept=prompt_kept,
            direction=direction,
        )


async def run_guardrails(
    organization_id: int,
    messages: list[dict],
    endpoint_id: int,
    config: Optional[tuple] = None,
    within: Optional[list[list[tuple[int, int]]]] = None,
) -> list[dict]:
    """
    Scan every message but the assistant's through the guardrail rules that check
    prompts (scope "input" or "both"). Returns possibly-masked messages. Raises
    HTTPException(400) if any message is blocked.

    System and developer messages are scanned because the caller writes them and
    often fills them with customer data. Tool results (role "tool", or "function" from the deprecated functions API)
    are scanned because that is where an agent's tools bring customer data into
    the conversation. Content may be a string or a list of content parts; each
    text part is scanned. Assistant turns, including their tool_calls, are the
    model's own output and pass through.

    `config` is an optional pre-fetched (rules, settings) tuple so the caller can
    avoid a redundant get_guardrail_config fetch.

    `within`, one list of (start, end) spans per message (string content), marks
    values filled into a trusted text: only what they cause counts.
    """
    rules, guardrail_settings = config if config is not None else await get_guardrail_config(organization_id)
    rules = rules_for(rules, "input")
    if not rules:
        return messages

    async def scan(text: str, **options) -> str:
        """Scan one text; log detections, raise on block, return the text to send."""
        result = await scan_and_log(organization_id, endpoint_id, text, rules, guardrail_settings, **options)

        if result.blocked:
            raise HTTPException(
                status_code=400,
                detail=f"Request blocked by guardrail: {result.block_reason or 'policy violation'}",
            )
        # An empty masked result is still a mask; never fall back to the original.
        return result.masked_text if result.masked_text is not None else text

    updated = list(messages)
    for i, msg in enumerate(updated):
        if msg.get("role") == _UNSCANNED_ROLE:
            continue
        content = msg.get("content")

        if isinstance(content, str):
            scanned = await (scan(content) if within is None else scan(content, within=within[i]))
            if scanned != content:
                updated[i] = {**msg, "content": scanned}
        elif isinstance(content, list):
            parts = []
            for part in content:
                if isinstance(part, dict) and part.get("type") == "text" and isinstance(part.get("text"), str):
                    part = {**part, "text": await scan(part["text"])}
                parts.append(part)
            if parts != content:
                updated[i] = {**msg, "content": parts}

    return updated
