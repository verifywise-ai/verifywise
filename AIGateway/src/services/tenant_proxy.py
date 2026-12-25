"""
Tenant proxy service — orchestrates the chat/embedding flow for JWT-authenticated
requests proxied from Express.

This is the counterpart to proxy_service.py (which handles virtual key auth).
Both share the same underlying functions: endpoint resolution, guardrails,
budget, rate limiting, spend logging.

Flow:
  1. Resolve endpoint by slug (check role access)
  2. Rate limit check (Redis)
  3. Guardrail pre-scan (mask/block)
  4. Prompt template resolution
  5. Cost estimation + budget reservation
  6. LLM call (LiteLLM)
  7. Spend logging + budget reconciliation
  8. Budget alert check (Redis dedup)
"""

import asyncio
import json
import logging
import re
import time
from contextlib import aclosing
from typing import AsyncIterator, Optional

from fastapi import HTTPException
from sqlalchemy import text

from config import settings
from database.db import get_db
from services.cost_service import (
    _safe_cost, calculate_stream_cost, estimate_endpoint_prompt_cost, whole_tokens,
)
from services.detached import finish_detached
from services.llm_service import chat_completion, embedding, stream_chat_completion
from services.proxy_service import (
    check_org_budget,
    check_rate_limit,
    fallback_endpoint,
    log_spend,
    provider_access,
    reconcile_budget,
    run_guardrails,
)
from services import budget_alerts
from utils.vertex import VertexConfigError, VertexRequestError, check_embedding_input, check_messages

logger = logging.getLogger("uvicorn")

MAX_FALLBACK_DEPTH = 3
MAX_LOG_TEXT_LENGTH = 2048
# A custom server's error text can carry internal hosts, paths or bodies, so callers get this instead.
CUSTOM_SERVER_ERROR = "The model server returned an error."


def _provider_error_detail(endpoint: dict, error: Exception) -> str:
    """The 502 detail: a hosted provider's error text, or a fixed message for a custom server."""
    return CUSTOM_SERVER_ERROR if endpoint.get("api_base") else str(error)


# ─── Endpoint Resolution ─────────────────────────────────────────────────────

def _role_may_use(role_id: Optional[int], endpoint) -> bool:
    """An empty or NULL allowed_role_ids is open to every role."""
    return not endpoint.get("allowed_role_ids") or role_id in endpoint["allowed_role_ids"]


async def resolve_endpoint(
    organization_id: int,
    endpoint_slug: str,
    role_id: Optional[int] = None,
) -> dict:
    """Resolve endpoint by slug, check role access, decrypt API key."""
    async with get_db() as db:
        result = await db.execute(
            text("""
                SELECT e.id, e.slug, e.display_name, e.provider, e.model,
                       e.max_tokens, e.temperature, e.system_prompt,
                       e.rate_limit_rpm, e.prompt_id, e.prompt_label,
                       e.fallback_endpoint_id, e.is_active,
                       e.allowed_role_ids,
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
        raise HTTPException(status_code=404, detail=f"Endpoint not found: {endpoint_slug}")
    if not row["is_active"]:
        raise HTTPException(status_code=400, detail=f"Endpoint is inactive: {endpoint_slug}")
    if not row["key_is_active"]:
        raise HTTPException(status_code=400, detail=f"API key is inactive for endpoint: {endpoint_slug}")

    if not _role_may_use(role_id, row):
        raise HTTPException(
            status_code=403,
            detail=f"Your role does not have access to endpoint: {endpoint_slug}",
        )

    try:
        return {**dict(row), **provider_access(row)}
    except VertexConfigError as error:
        raise HTTPException(status_code=400, detail=str(error))


async def resolve_endpoint_by_id(organization_id: int, endpoint_id: int) -> Optional[dict]:
    """Resolve endpoint by ID (for fallback chains)."""
    async with get_db() as db:
        result = await db.execute(
            text("""
                SELECT e.id, e.slug, e.display_name, e.provider, e.model,
                       e.max_tokens, e.temperature, e.system_prompt,
                       e.rate_limit_rpm, e.prompt_id, e.prompt_label,
                       e.fallback_endpoint_id, e.is_active,
                       e.allowed_role_ids,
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


# ─── Prompt Template Resolution ───────────────────────────────────────────────

def _placeholder(key: str) -> str:
    return f"{{{{{key}}}}}"


def _used_variables(messages: list[dict], variables: dict) -> dict:
    """The variables whose {{variable}} placeholder is in the messages."""
    contents = [m["content"] for m in messages if isinstance(m.get("content"), str)]
    return {k: v for k, v in variables.items() if any(_placeholder(k) in c for c in contents)}


def _fill(content: str, variables: dict) -> tuple[str, list[tuple[int, int]]]:
    """content with its {{variable}} placeholders replaced, and where the values are.

    In one pass: a placeholder inside a value stays as it is, so a value can
    never bring in another one."""
    values = {_placeholder(key): str(value) for key, value in variables.items()}
    parts, spans, pos, length = [], [], 0, 0
    for match in re.finditer("|".join(map(re.escape, values)), content):
        value = values[match.group()]
        parts += [content[pos:match.start()], value]
        length += match.start() - pos + len(value)
        spans.append((length - len(value), length))
        pos = match.end()
    return "".join([*parts, content[pos:]]), spans


async def _fill_template(
    organization_id: int, endpoint_id: int, template: list[dict], variables: dict,
) -> list[dict]:
    """The template's messages with the variables filled in and scanned.
    Raises HTTPException(400) if a value is blocked.

    A value is scanned on its own and where it stands. The template's own text
    is the organization's: it never blocks a call and is never masked."""
    messages = [{**msg, "content": msg.get("content", "")} for msg in template]
    if not variables:
        return messages
    filled = {}
    for i, msg in enumerate(messages):
        if isinstance(msg["content"], str):
            content, spans = _fill(msg["content"], variables)
            if spans:
                filled[i] = (content, spans)
    scanned = await run_guardrails(
        organization_id,
        # Whatever the message's role: values in an assistant message are the caller's too.
        [{"role": "user", "content": content} for content, _ in filled.values()],
        endpoint_id,
        within=[spans for _, spans in filled.values()],
    )
    for i, msg in zip(filled, scanned):
        messages[i]["content"] = msg["content"]
    return messages


async def _resolve_prompt_by_label(
    organization_id: int, prompt_id: int, label: str
) -> Optional[dict]:
    """Resolve a prompt version by label, falling back to published."""
    async with get_db() as db:
        # Try label first
        result = await db.execute(
            text("""
                SELECT pv.id, pv.version, pv.content, pv.model AS model_override
                FROM ai_gateway_prompt_labels pl
                JOIN ai_gateway_prompt_versions pv
                    ON pv.prompt_id = pl.prompt_id AND pv.id = pl.version_id
                WHERE pl.prompt_id = :prompt_id
                  AND pl.organization_id = :org_id
                  AND pl.label_name = :label
            """),
            {"prompt_id": prompt_id, "org_id": organization_id, "label": label},
        )
        row = result.mappings().fetchone()
        if row:
            content = row["content"]
            if isinstance(content, str):
                content = json.loads(content)
            return {"content": content, "model_override": row["model_override"]}

        # Fallback to published version
        result = await db.execute(
            text("""
                SELECT id, version, content, model AS model_override
                FROM ai_gateway_prompt_versions
                WHERE prompt_id = :prompt_id
                  AND organization_id = :org_id
                  AND status = 'published'
                ORDER BY version DESC LIMIT 1
            """),
            {"prompt_id": prompt_id, "org_id": organization_id},
        )
        row = result.mappings().fetchone()
        if row:
            content = row["content"]
            if isinstance(content, str):
                content = json.loads(content)
            return {"content": content, "model_override": row["model_override"]}

    return None


async def _resolve_prompt_references(
    organization_id: int, messages: list[dict]
) -> list[dict]:
    """Resolve @prompt:slug composability references in message content."""
    pattern = re.compile(r"@prompt:([a-z0-9][a-z0-9-]*)")
    resolved = []
    for msg in messages:
        content = msg.get("content", "")
        if not isinstance(content, str) or "@prompt:" not in content:
            resolved.append(msg)
            continue
        slugs = pattern.findall(content)
        for slug in slugs:
            async with get_db() as db:
                result = await db.execute(
                    text("""
                        SELECT pv.content
                        FROM ai_gateway_prompts p
                        JOIN ai_gateway_prompt_versions pv
                            ON pv.prompt_id = p.id AND pv.status = 'published'
                        WHERE p.organization_id = :org_id AND p.slug = :slug
                        ORDER BY pv.version DESC LIMIT 1
                    """),
                    {"org_id": organization_id, "slug": slug},
                )
                row = result.mappings().fetchone()
            if row:
                ref_content = row["content"]
                if isinstance(ref_content, str):
                    ref_content = json.loads(ref_content)
                # Flatten referenced prompt messages into text
                ref_text = "\n".join(
                    m.get("content", "") for m in ref_content if isinstance(m, dict)
                )
                content = content.replace(f"@prompt:{slug}", ref_text)
        resolved.append({**msg, "content": content})
    return resolved


async def build_final_messages(
    organization_id: int,
    endpoint: dict,
    scanned_messages: list[dict],
    metadata: Optional[dict] = None,
) -> tuple[list[dict], dict]:
    """The messages to send, with the endpoint's prompt template or system
    prompt in front, and the metadata to store with the call.

    The request's metadata fills the template's {{variables}}. Those values
    are prompt text: they are scanned (_fill_template), and left out of the
    stored metadata. When the endpoint has a prompt that gives no template (no
    published version, or it cannot be read), which values were meant for it is
    unknown and none is stored."""
    metadata = metadata if isinstance(metadata, dict) else {}
    template = None
    if endpoint.get("prompt_id"):
        try:
            label = endpoint.get("prompt_label") or "production"
            prompt_data = await _resolve_prompt_by_label(organization_id, endpoint["prompt_id"], label)
            template = (prompt_data or {}).get("content") or None
            # Resolve @prompt:slug composability
            if template and any(
                "@prompt:" in (m.get("content", "") if isinstance(m, dict) else "") for m in template
            ):
                template = await _resolve_prompt_references(organization_id, template)
            used = _used_variables(template or [], metadata)
        except Exception as e:
            logger.error(f"Failed to resolve prompt template: {e}")
            template = None
        if template:
            # Outside the try: a blocked value must refuse the call.
            filled = await _fill_template(organization_id, endpoint["id"], template, used)
            stored = {k: v for k, v in metadata.items() if k not in used}
            return [*filled, *scanned_messages], stored
        # No template to use: fall through to the system prompt
        metadata = {}

    if endpoint.get("system_prompt"):
        return [{"role": "system", "content": endpoint["system_prompt"]}, *scanned_messages], metadata
    return scanned_messages, metadata


# ─── Spend Logging ────────────────────────────────────────────────────────────

def _truncate_log_text(text_str: str, max_len: int = MAX_LOG_TEXT_LENGTH) -> str:
    if not text_str or len(text_str) <= max_len:
        return text_str
    start = int(max_len * 0.8)
    end = max(0, max_len - start - 60)
    skipped = len(text_str) - start - end
    return f"{text_str[:start]} ... (truncated {skipped} chars) ... {text_str[-end:]}" if end > 0 else text_str[:start]


async def _finalize_spend(
    organization_id: int,
    endpoint_id: int,
    user_id: int,
    provider: str,
    model: str,
    usage: dict,
    cost_usd: float,
    latency_ms: int,
    status_code: int,
    estimated_cost: float,
    metadata: Optional[dict] = None,
    request_messages: Optional[list] = None,
    response_text: Optional[str] = None,
    error_message: Optional[str] = None,
):
    """Log spend and reconcile budget after request completes."""
    # Second spend-log write path (tenant/JWT flow), parallel to
    # proxy_service.log_spend — sanitize cost here too so a non-finite cost can
    # never be persisted to cost_usd or reconciled into the budget counter.
    cost_usd = _safe_cost(cost_usd)
    try:
        # Get log settings
        log_bodies = {"request": False, "response": False}
        try:
            async with get_db() as db:
                result = await db.execute(
                    text("""
                        SELECT log_request_body, log_response_body
                        FROM ai_gateway_guardrail_settings
                        WHERE organization_id = :org_id
                    """),
                    {"org_id": organization_id},
                )
                settings_row = result.mappings().fetchone()
                if settings_row:
                    log_bodies["request"] = settings_row["log_request_body"] is True
                    log_bodies["response"] = settings_row["log_response_body"] is True
        except Exception:
            pass

        # Truncate messages for logging
        req_msgs = None
        if log_bodies["request"] and request_messages:
            last_n = request_messages[-3:]
            req_msgs = [
                {**m, "content": _truncate_log_text(m.get("content", "")) if isinstance(m.get("content"), str) else m.get("content")}
                for m in last_n
            ]

        resp_text = None
        if log_bodies["response"] and response_text:
            resp_text = _truncate_log_text(response_text)

        err_msg = _truncate_log_text(error_message, 500) if error_message else None

        async with get_db() as db:
            await db.execute(
                text("""
                    INSERT INTO ai_gateway_spend_logs
                        (organization_id, endpoint_id, user_id, provider, model,
                         prompt_tokens, completion_tokens, total_tokens,
                         cost_usd, latency_ms, status_code, metadata,
                         request_messages, response_text, error_message)
                    VALUES
                        (:org_id, :endpoint_id, :user_id, :provider, :model,
                         :prompt_tokens, :completion_tokens, :total_tokens,
                         :cost_usd, :latency_ms, :status_code, CAST(:metadata AS jsonb),
                         CAST(:request_messages AS jsonb), :response_text, :error_message)
                """),
                {
                    "org_id": organization_id,
                    "endpoint_id": endpoint_id,
                    "user_id": user_id,
                    "provider": provider,
                    "model": model,
                    "prompt_tokens": usage.get("prompt_tokens", 0),
                    "completion_tokens": usage.get("completion_tokens", 0),
                    "total_tokens": usage.get("total_tokens", 0),
                    "cost_usd": cost_usd,
                    "latency_ms": latency_ms,
                    "status_code": status_code,
                    "metadata": json.dumps(metadata or {}),
                    "request_messages": json.dumps(req_msgs) if req_msgs else None,
                    "response_text": resp_text,
                    "error_message": err_msg,
                },
            )
            await db.commit()
    except Exception as e:
        logger.error(f"Failed to log spend: {e}")

    # Reconcile budget
    try:
        await reconcile_budget(organization_id, estimated_cost, cost_usd)
    except Exception as e:
        logger.error(f"Failed to reconcile budget: {e}")

    # Budget alert (non-blocking)
    budget_alerts.after_spend(organization_id)


async def _finalize_cancelled(
    organization_id: int, endpoint: dict, user_id: int, estimated_cost: float, start_time: float,
    metadata: Optional[dict] = None, request_messages: Optional[list] = None,
) -> None:
    """Record a call cancelled while it waited for the provider. The provider
    usually finishes it, so it keeps its whole estimate, as on /v1
    (routers/proxy.py, _settle_cancelled)."""
    await finish_detached(_finalize_spend(
        organization_id, endpoint["id"], user_id,
        endpoint["provider"], endpoint["model"],
        {"prompt_tokens": 0, "completion_tokens": 0, "total_tokens": 0},
        estimated_cost, int((time.time() - start_time) * 1000), 200, estimated_cost,
        metadata={**(metadata or {}), "client_aborted": True, "cost_estimated": True},
        request_messages=request_messages,
    ))


# ─── Chat Completion ──────────────────────────────────────────────────────────

async def tenant_chat_completion(
    organization_id: int,
    endpoint_slug: str,
    messages: list[dict],
    user_id: int,
    role_id: Optional[int] = None,
    max_tokens: Optional[int] = None,
    temperature: Optional[float] = None,
    top_p: Optional[float] = None,
    metadata: Optional[dict] = None,
    _fallback_depth: int = 0,
    _prompt_keys: frozenset = frozenset(),
) -> dict:
    """Proxy a tenant-authenticated chat completion through the full pipeline."""
    endpoint = await resolve_endpoint(organization_id, endpoint_slug, role_id)

    # Rate limit
    if endpoint.get("rate_limit_rpm") and endpoint["rate_limit_rpm"] > 0:
        if not await check_rate_limit(f"ep:{endpoint['id']}", endpoint["rate_limit_rpm"]):
            raise HTTPException(status_code=429, detail=f"Rate limit exceeded for endpoint {endpoint_slug}")

    # Guardrails
    scanned_messages = await run_guardrails(organization_id, messages, endpoint["id"])

    # Prompt template resolution
    final_messages, stored_metadata = await build_final_messages(
        organization_id, endpoint, scanned_messages, metadata
    )
    # A value an earlier endpoint's template used is prompt text here too.
    stored_metadata = {k: v for k, v in stored_metadata.items() if k not in _prompt_keys}
    if endpoint.get("vertex"):
        check_messages(final_messages)

    # Cost estimation + budget
    estimated_cost = 0.0
    try:
        estimated_cost = estimate_endpoint_prompt_cost(
            endpoint, final_messages,
            max_tokens=whole_tokens(max_tokens) or whole_tokens(endpoint.get("max_tokens")) or 4096,
        )
    except Exception:
        pass

    budget_ok = await check_org_budget(organization_id, estimated_cost)
    if not budget_ok:
        raise HTTPException(status_code=429, detail="Monthly budget limit exceeded")

    start_time = time.time()
    status_code = 200
    settled = False  # the call's accounting has started

    try:
        result = await chat_completion(
            model=endpoint["model"],
            messages=final_messages,
            api_key=endpoint["decrypted_key"],
            api_base=endpoint.get("api_base"),
            vertex=endpoint.get("vertex"),
            max_tokens=max_tokens or endpoint.get("max_tokens"),
            temperature=temperature if temperature is not None else endpoint.get("temperature"),
            top_p=top_p,
        )

        latency_ms = int((time.time() - start_time) * 1000)
        usage = result.get("usage", {"prompt_tokens": 0, "completion_tokens": 0, "total_tokens": 0})
        cost_usd = result.get("cost_usd", 0)

        settled = True
        await finish_detached(_finalize_spend(
            organization_id, endpoint["id"], user_id,
            endpoint["provider"], result.get("model", endpoint["model"]),
            usage, cost_usd, latency_ms, status_code, estimated_cost,
            metadata=stored_metadata, request_messages=final_messages,
            response_text=result.get("choices", [{}])[0].get("message", {}).get("content"),
        ))

        return result

    except asyncio.CancelledError:
        if not settled:
            await _finalize_cancelled(
                organization_id, endpoint, user_id, estimated_cost, start_time, stored_metadata, final_messages,
            )
        raise
    except HTTPException:
        raise
    except Exception as e:
        latency_ms = int((time.time() - start_time) * 1000)
        await finish_detached(_finalize_spend(
            organization_id, endpoint["id"], user_id,
            endpoint["provider"], endpoint["model"],
            {"prompt_tokens": 0, "completion_tokens": 0, "total_tokens": 0},
            0, latency_ms, 500, estimated_cost,
            request_messages=final_messages, error_message=str(e)[:500],
        ))

        # Fallback chain
        prompt_keys = frozenset(metadata if isinstance(metadata, dict) else ()) - stored_metadata.keys()
        if (
            endpoint.get("fallback_endpoint_id")
            and _fallback_depth < MAX_FALLBACK_DEPTH
        ):
            fallback = await resolve_endpoint_by_id(
                organization_id, endpoint["fallback_endpoint_id"]
            )
            if fallback and _role_may_use(role_id, fallback):
                logger.info(
                    f"Falling back from {endpoint_slug} to {fallback['slug']} "
                    f"(depth {_fallback_depth + 1}/{MAX_FALLBACK_DEPTH})"
                )
                return await tenant_chat_completion(
                    organization_id, fallback["slug"], scanned_messages,
                    user_id, role_id, max_tokens, temperature, top_p,
                    metadata, _fallback_depth + 1, prompt_keys,
                )

        raise HTTPException(status_code=502, detail=_provider_error_detail(endpoint, e))


# ─── Streaming Chat Completion ────────────────────────────────────────────────

async def check_before_stream(
    organization_id: int, endpoint_slug: str, messages: list[dict], role_id: Optional[int] = None,
) -> None:
    """Refuse a request Vertex AI must not get while the answer can still be a
    400: tenant_stream_completion runs after the response has started. Only a
    refused message costs a look at the endpoint."""
    try:
        check_messages(messages)
    except VertexRequestError:
        if (await resolve_endpoint(organization_id, endpoint_slug, role_id)).get("vertex"):
            raise


async def tenant_stream_completion(
    organization_id: int,
    endpoint_slug: str,
    messages: list[dict],
    user_id: int,
    role_id: Optional[int] = None,
    max_tokens: Optional[int] = None,
    temperature: Optional[float] = None,
    top_p: Optional[float] = None,
    metadata: Optional[dict] = None,
    _fallback_depth: int = 0,
    _prompt_keys: frozenset = frozenset(),
    use_endpoint_prompt: bool = True,
) -> AsyncIterator[str]:
    """Proxy a tenant-authenticated streaming chat completion.

    use_endpoint_prompt=False sends the messages without the endpoint's prompt
    template or system prompt: a prompt test must send only what is tested."""
    endpoint = await resolve_endpoint(organization_id, endpoint_slug, role_id)

    # Rate limit
    if endpoint.get("rate_limit_rpm") and endpoint["rate_limit_rpm"] > 0:
        if not await check_rate_limit(f"ep:{endpoint['id']}", endpoint["rate_limit_rpm"]):
            raise HTTPException(status_code=429, detail=f"Rate limit exceeded for endpoint {endpoint_slug}")

    # Guardrails
    scanned_messages = await run_guardrails(organization_id, messages, endpoint["id"])

    # Prompt template resolution
    final_messages, stored_metadata = scanned_messages, metadata or {}
    if use_endpoint_prompt:
        final_messages, stored_metadata = await build_final_messages(
            organization_id, endpoint, scanned_messages, metadata
        )
    # A value an earlier endpoint's template used is prompt text here too.
    stored_metadata = {k: v for k, v in stored_metadata.items() if k not in _prompt_keys}
    if endpoint.get("vertex"):
        check_messages(final_messages)

    # Cost estimation + budget
    estimated_cost = 0.0
    try:
        estimated_cost = estimate_endpoint_prompt_cost(
            endpoint, final_messages,
            max_tokens=whole_tokens(max_tokens) or whole_tokens(endpoint.get("max_tokens")) or 4096,
        )
    except Exception:
        pass

    budget_ok = await check_org_budget(organization_id, estimated_cost)
    if not budget_ok:
        raise HTTPException(status_code=429, detail="Monthly budget limit exceeded")

    start_time = time.time()
    total_cost = 0.0
    total_usage = {"prompt_tokens": 0, "completion_tokens": 0, "total_tokens": 0}
    final_model = endpoint["model"]
    streamed: list[str] = []
    billed = False  # the provider's own cost arrived, in one of the last chunks
    settled = False  # the call's accounting has started

    try:
        stream = stream_chat_completion(
            model=endpoint["model"],
            messages=final_messages,
            api_key=endpoint["decrypted_key"],
            api_base=endpoint.get("api_base"),
            vertex=endpoint.get("vertex"),
            max_tokens=max_tokens or endpoint.get("max_tokens"),
            temperature=temperature if temperature is not None else endpoint.get("temperature"),
            top_p=top_p,
        )

        async for chunk in stream:
            # Parse SSE for text, usage and cost. Before the yield: the caller
            # may leave there.
            if chunk.startswith("data: ") and chunk.strip() != "data: [DONE]":
                try:
                    data = json.loads(chunk[6:])
                    if data.get("usage"):
                        total_usage = data["usage"]
                    if data.get("cost_usd") is not None:
                        # is not None (not truthiness): keep a legitimate 0.0
                        # cost, and _safe_cost at finalize neutralizes any NaN.
                        total_cost = data["cost_usd"]
                        billed = True
                    if data.get("model"):
                        final_model = data["model"]
                    for choice in data.get("choices") or []:
                        delta = (choice.get("delta") or {}).get("content")
                        if isinstance(delta, str):
                            streamed.append(delta)
                except Exception as parse_err:
                    # Only feeds the spend log; never ends the caller's stream.
                    logger.debug(f"Could not parse stream chunk for logging: {parse_err}")
            yield chunk

        settled = True
        await finish_detached(_finalize_spend(
            organization_id, endpoint["id"], user_id,
            endpoint["provider"], final_model,
            total_usage, total_cost, int((time.time() - start_time) * 1000), 200, estimated_cost,
            metadata=stored_metadata, request_messages=final_messages,
        ))

    except (asyncio.CancelledError, GeneratorExit):
        # The caller stopped the stream. The provider still bills the prompt
        # and what it generated, so unless its own cost already arrived, count
        # the prompt and the text streamed so far, as on /v1.
        if not settled:
            if not billed:
                stored_metadata = {**stored_metadata, "client_aborted": True}
                try:
                    total_cost, total_usage = calculate_stream_cost(
                        endpoint["model"], final_messages, "".join(streamed),
                    )
                except Exception as estimate_err:
                    logger.warning(f"Could not estimate the cost of a cut-off stream: {estimate_err}")
                if endpoint.get("api_base"):
                    total_cost = 0.0  # a custom server is never priced
            await finish_detached(_finalize_spend(
                organization_id, endpoint["id"], user_id,
                endpoint["provider"], final_model,
                total_usage, total_cost, int((time.time() - start_time) * 1000), 200, estimated_cost,
                metadata=stored_metadata, request_messages=final_messages,
            ))
        raise
    except HTTPException:
        raise
    except Exception as e:
        latency_ms = int((time.time() - start_time) * 1000)
        await finish_detached(_finalize_spend(
            organization_id, endpoint["id"], user_id,
            endpoint["provider"], endpoint["model"],
            {"prompt_tokens": 0, "completion_tokens": 0, "total_tokens": 0},
            0, latency_ms, 500, estimated_cost,
            request_messages=final_messages, error_message=str(e)[:500],
        ))

        # Fallback chain
        prompt_keys = frozenset(metadata if isinstance(metadata, dict) else ()) - stored_metadata.keys()
        if (
            endpoint.get("fallback_endpoint_id")
            and _fallback_depth < MAX_FALLBACK_DEPTH
        ):
            fallback = await resolve_endpoint_by_id(
                organization_id, endpoint["fallback_endpoint_id"]
            )
            if fallback and _role_may_use(role_id, fallback):
                logger.info(
                    f"Stream falling back from {endpoint_slug} to {fallback['slug']} "
                    f"(depth {_fallback_depth + 1}/{MAX_FALLBACK_DEPTH})"
                )
                # Closed with this one, so a caller who leaves settles it too.
                async with aclosing(tenant_stream_completion(
                    organization_id, fallback["slug"], scanned_messages,
                    user_id, role_id, max_tokens, temperature, top_p,
                    metadata, _fallback_depth + 1, prompt_keys, use_endpoint_prompt,
                )) as fallback_stream:
                    async for chunk in fallback_stream:
                        yield chunk
                return

        raise HTTPException(status_code=502, detail=_provider_error_detail(endpoint, e))


# ─── Embedding ────────────────────────────────────────────────────────────────

async def tenant_embedding(
    organization_id: int,
    endpoint_slug: str,
    input_data: str | list[str],
    user_id: int,
    role_id: Optional[int] = None,
) -> dict:
    """Proxy a tenant-authenticated embedding request."""
    endpoint = await resolve_endpoint(organization_id, endpoint_slug, role_id)

    if endpoint.get("vertex"):
        check_embedding_input(endpoint["model"], input_data)

    # Guardrails on input
    if isinstance(input_data, list):
        scanned_items = []
        for item in input_data:
            msgs = await run_guardrails(
                organization_id, [{"role": "user", "content": item}], endpoint["id"]
            )
            scanned_items.append(msgs[0].get("content", item))
        final_input = scanned_items
    else:
        msgs = await run_guardrails(
            organization_id, [{"role": "user", "content": input_data}], endpoint["id"]
        )
        final_input = msgs[0].get("content", input_data)

    # Cost estimation + budget
    cost_text = " ".join(final_input) if isinstance(final_input, list) else final_input
    estimated_cost = 0.0
    try:
        estimated_cost = estimate_endpoint_prompt_cost(
            endpoint, [{"role": "user", "content": cost_text}]
        )
    except Exception:
        pass

    budget_ok = await check_org_budget(organization_id, estimated_cost)
    if not budget_ok:
        raise HTTPException(status_code=429, detail="Monthly budget limit exceeded")

    start_time = time.time()
    status_code = 200
    settled = False  # the call's accounting has started

    try:
        input_list = final_input if isinstance(final_input, list) else [final_input]
        result = await embedding(
            model=endpoint["model"],
            input_text=input_list,
            api_key=endpoint["decrypted_key"],
            api_base=endpoint.get("api_base"),
            vertex=endpoint.get("vertex"),
        )

        latency_ms = int((time.time() - start_time) * 1000)
        usage = result.get("response", {}).get("usage", {})
        cost_usd = result.get("cost_usd", 0)

        settled = True
        await finish_detached(_finalize_spend(
            organization_id, endpoint["id"], user_id,
            endpoint["provider"], result.get("model", endpoint["model"]),
            {
                "prompt_tokens": usage.get("prompt_tokens", 0),
                "completion_tokens": 0,
                "total_tokens": usage.get("total_tokens", 0),
            },
            cost_usd, latency_ms, status_code, estimated_cost,
        ))

        return result

    except asyncio.CancelledError:
        if not settled:
            await _finalize_cancelled(
                organization_id, endpoint, user_id, estimated_cost, start_time,
            )
        raise
    except HTTPException:
        raise
    except Exception as e:
        latency_ms = int((time.time() - start_time) * 1000)
        await finish_detached(_finalize_spend(
            organization_id, endpoint["id"], user_id,
            endpoint["provider"], endpoint["model"],
            {"prompt_tokens": 0, "completion_tokens": 0, "total_tokens": 0},
            0, latency_ms, 500, estimated_cost,
        ))
        raise HTTPException(status_code=502, detail=_provider_error_detail(endpoint, e))
