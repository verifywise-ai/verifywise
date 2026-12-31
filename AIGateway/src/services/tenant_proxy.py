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
from dataclasses import dataclass
from typing import Any, AsyncIterator, Awaitable, Optional, Sequence

from fastapi import HTTPException, Request
from fastapi.responses import Response
from sqlalchemy import text

from config import settings
from database.db import get_db
from services.answer_scan import BLOCKED, AnswerBlocked, scanner_for
from services.chat_chunks import checked_chat_stream
from services.collected_stream import respond
from services.cost_service import (
    _safe_cost, calculate_stream_cost, estimate_endpoint_prompt_cost, failed_stream_cost, whole_tokens,
)
from services.detached import finish_detached, start_detached
from services.llm_service import (
    ProviderCallError, chat_completion, embedding, is_provider_timeout, stream_chat_completion,
)
from services.log_redaction import NOT_REDACTED
from services.mcp_guardrail_service import clean_cut
from services.proxy_service import (
    MODEL_CHARS,
    PROVIDER_CHARS,
    check_org_budget,
    check_rate_limit,
    fallback_endpoint,
    get_guardrail_config,
    log_spend,
    provider_access,
    reconcile_budget,
    rules_for,
    run_guardrails,
)
from services import budget_alerts, log_redaction, prompt_log, raw_prompt_writer
from services.raw_prompt_writer import RawPrompt
from utils.error_text import error_for_log, error_type, prompts_kept
from utils.pg_text import error_name, storable_json, storable_text
from utils.vertex import VertexConfigError, VertexRequestError, check_embedding_input, check_messages

logger = logging.getLogger("uvicorn")

MAX_FALLBACK_DEPTH = 3
MAX_LOG_TEXT_LENGTH = 2048
MAX_ERROR_LENGTH = 500
# A custom server's error text can carry internal hosts, paths or bodies, so callers get this instead.
CUSTOM_SERVER_ERROR = "The model server returned an error."


def _provider_error_detail(endpoint: dict, error: Exception) -> str:
    """The 502 detail: a hosted provider's error text, or a fixed message for a custom server."""
    return CUSTOM_SERVER_ERROR if endpoint.get("api_base") else str(error)


class _UnquotedError(ProviderCallError):
    """The failure of a provider whose answer was to be checked. Its text can
    quote that answer, so it is kept only when the provider refused the request
    or it was never sent: then there is no answer."""

    def __init__(self, cause: Exception, has_begun: bool):
        super().__init__(cause)
        cause = cause.cause if isinstance(cause, ProviderCallError) else cause
        status = getattr(cause, "status_code", None)
        refused = isinstance(status, int) and 400 <= status < 500 or isinstance(cause, VertexConfigError)
        if has_begun or not refused:
            self.args = (f"The model provider failed ({error_type(cause)}).",)


async def _unquoted(call: Awaitable, chunks: Sequence[str] = ()) -> Any:
    """The provider's answer, or an _UnquotedError. chunks: what it streamed, as
    the call adds to them."""
    try:
        return await call
    except HTTPException:
        raise
    except Exception as e:
        failure = _UnquotedError(e, bool(chunks))
    raise failure  # outside the except, or the provider's error would be its context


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
    organization_id: int, endpoint_id: int, template: list[dict], variables: dict, config: Optional[tuple] = None,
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
        config=config,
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
    template_values: Optional[dict] = None,
    config: Optional[tuple] = None,
) -> tuple[list[dict], dict]:
    """The messages to send, with the endpoint's prompt template or system
    prompt in front, and the metadata to store with the call.

    The request's metadata fills the template's {{variables}}. Those values
    are prompt text: they are scanned (_fill_template), and left out of the
    stored metadata. When the endpoint has a prompt that gives no template (no
    published version, or it cannot be read), which values were meant for it is
    unknown and none is stored.

    template_values, when given, holds the metadata that may be prompt text. It
    is reduced to the values that filled the template once that is known, before
    they are scanned. config: run_guardrails' own."""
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
            kept = prompts_kept(config[1] if config else None)
            about = error_for_log(e, kept, organization_id=organization_id, endpoint_id=endpoint["id"])
            logger.error(f"Failed to resolve prompt template: {about}")
            template = None
        if template:
            if template_values is not None:
                template_values.clear()
                template_values.update(used)
            # Outside the try: a blocked value must refuse the call.
            filled = await _fill_template(organization_id, endpoint["id"], template, used, config)
            stored = {k: v for k, v in metadata.items() if k not in used}
            return [*filled, *scanned_messages], stored
        # No template to use: fall through to the system prompt
        metadata = {}

    if endpoint.get("system_prompt"):
        return [{"role": "system", "content": endpoint["system_prompt"]}, *scanned_messages], metadata
    return scanned_messages, metadata


# ─── Spend Logging ────────────────────────────────────────────────────────────

# A redacted text is cut at the end of a word when one is this close.
_WORD_END_CHARS = 100


def _off_placeholders(text_str: str, at: int, step: int, redacted_with: tuple[list[dict], dict]) -> int:
    """at, moved out of a placeholder that it would cut in two: to its beginning
    (step -1) or its end (step 1). In a row of them, text that only reads like
    one can overlap the next, so this goes on until at is in none."""
    while cut_in_two := log_redaction.placeholders_near(text_str, at, at, *redacted_with):
        at = min(start for start, _ in cut_in_two) if step < 0 else max(end for _, end in cut_in_two)
    return at


def _truncate_log_text(
    text_str: str, max_len: int = MAX_LOG_TEXT_LENGTH,
    redacted_with: Optional[tuple[list[dict], dict]] = None,
) -> str:
    """The beginning and the end of a text over max_len. redacted_with: the
    guardrail rules and settings a redacted text was redacted with, so that no
    placeholder is cut in two."""
    if not text_str or len(text_str) <= max_len:
        return text_str
    start = int(max_len * 0.8)
    end = max(0, max_len - start - 60)
    head, tail_start = text_str[:start], len(text_str) - end
    if redacted_with is not None:
        start = _off_placeholders(text_str, start, -1, redacted_with)
        tail_start = _off_placeholders(text_str, tail_start, 1, redacted_with)
        near = log_redaction.placeholders_near(text_str, start - _WORD_END_CHARS, start, *redacted_with)
        head = clean_cut(text_str, near, start)
        if start - len(head) > _WORD_END_CHARS:  # text without spaces
            head = text_str[:start]
    skipped = tail_start - len(head)
    return f"{head} ... (truncated {skipped} chars) ... {text_str[tail_start:]}" if end > 0 else head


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
    request_messages: list | str | None = None,
    response_text: Optional[str] = None,
    error_message: Optional[str] = None,
    redacted_with: Optional[tuple[list[dict], dict]] = None,
    settle: bool = True,
):
    """Log spend and reconcile budget after request completes.

    redacted_with: the guardrail rules and settings that request_messages and
    error_message were redacted with. One text can then stand for all messages
    (services/prompt_log.py).
    settle: False when the budget is settled apart from the row."""
    def cut(value: str, max_len: int = MAX_LOG_TEXT_LENGTH) -> str:
        return _truncate_log_text(value, max_len, redacted_with)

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
        if log_bodies["request"] and isinstance(request_messages, str):
            req_msgs = request_messages
        elif log_bodies["request"] and request_messages:
            last_n = request_messages[-3:]
            req_msgs = [
                m if redacted_with is not None and not isinstance(m, dict) else
                {**m, "content": cut(m.get("content", "")) if isinstance(m.get("content"), str) else m.get("content")}
                for m in last_n
            ]

        resp_text = None
        if log_bodies["response"] and response_text:
            resp_text = _truncate_log_text(response_text)

        err_msg = cut(error_message, MAX_ERROR_LENGTH) if error_message else None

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
                    "provider": storable_text(provider)[:PROVIDER_CHARS],
                    "model": storable_text(model)[:MODEL_CHARS],
                    "prompt_tokens": usage.get("prompt_tokens", 0),
                    "completion_tokens": usage.get("completion_tokens", 0),
                    "total_tokens": usage.get("total_tokens", 0),
                    "cost_usd": cost_usd,
                    "latency_ms": latency_ms,
                    "status_code": status_code,
                    "metadata": storable_json(metadata or {}),
                    "request_messages": storable_json(req_msgs) if req_msgs else None,
                    "response_text": storable_text(resp_text),
                    "error_message": storable_text(err_msg),
                },
            )
            await db.commit()
    except Exception as e:
        logger.error(f"Failed to log spend: {error_name(e)}")

    if settle:
        await _settle_budget(organization_id, estimated_cost, cost_usd, prompt_kept=redacted_with is not None)


async def _settle_budget(
    organization_id: int, estimated_cost: float, cost_usd: float, prompt_kept: bool = False,
) -> None:
    """Replace the estimate held on the budget with the cost."""
    try:
        await reconcile_budget(organization_id, estimated_cost, cost_usd)
    except Exception as e:
        logger.error(f"Failed to reconcile budget: {error_for_log(e, prompt_kept, organization_id=organization_id)}")

    # Budget alert (non-blocking)
    budget_alerts.after_spend(organization_id)


async def _reserve_budget(organization_id: int, estimated_cost: float) -> None:
    """Hold the estimate on the budget. Raises when that is refused. A caller who
    leaves meanwhile holds nothing: the reservation ends, and is given back."""
    reserving = start_detached(check_org_budget(organization_id, estimated_cost))
    try:
        allowed = await asyncio.shield(reserving)
    except asyncio.CancelledError:
        start_detached(_give_back(reserving, organization_id, estimated_cost))
        raise
    if not allowed:
        raise HTTPException(status_code=429, detail="Monthly budget limit exceeded")


async def _give_back(reserving: Awaitable[bool], organization_id: int, estimated_cost: float) -> None:
    try:
        reserved = await reserving
    except Exception:
        return  # refused, or the database failed
    if reserved:
        await _settle_budget(organization_id, estimated_cost, 0, prompt_kept=True)


async def _finalize_call(row: Awaitable[dict], *spend, **more) -> None:
    """_finalize_spend with what a _CallLog says about the call. The budget waits
    with it, unless settle is False: until then it counts the estimate."""
    await _finalize_spend(*spend, **more, **await row)


async def _finalize_cancelled(
    organization_id: int, endpoint: dict, user_id: int, estimated_cost: float, start_time: float,
    log: Optional["_CallLog"] = None,
) -> None:
    """Record a call cancelled while it waited for the provider. The provider
    usually finishes it, so it keeps its whole estimate, as on /v1
    (routers/proxy.py, _settle_cancelled)."""
    await finish_detached(_finalize_call(
        (log or _CallLog(None, None, {})).row(client_aborted=True, cost_estimated=True),
        organization_id, endpoint["id"], user_id,
        endpoint["provider"], endpoint["model"],
        {"prompt_tokens": 0, "completion_tokens": 0, "total_tokens": 0},
        estimated_cost, int((time.time() - start_time) * 1000), 200, estimated_cost,
    ))


# ─── Original Prompts ─────────────────────────────────────────────────────────

@dataclass(frozen=True)
class _Request:
    """What the first attempt found out for itself and its fallbacks: the
    guardrail config, and the original in the restricted store (None when the
    store is off)."""

    config: tuple[list, dict]
    original: Optional[RawPrompt]


class _CallLog:
    """What the spend row of one attempt says about its messages, metadata and
    error. With the restricted store off: as they are. With it on: redacted,
    with the reference of the original. The redaction runs beside the provider
    call, and the row waits for it."""

    def __init__(self, request: Optional[_Request], messages: Optional[list], metadata: dict):
        self._messages, self._metadata = messages, metadata
        self.original = request.original if request else None
        if self.original is not None:
            self._config = request.config
            self._messages = prompt_log.start(
                self.original, messages, self._config, bool(self._config[1].get("log_request_body")),
            ).request_messages
            if metadata:
                self._metadata = log_redaction.start_values(self.original.organization_id, metadata, *self._config)

    async def row(self, **about_the_call: Any) -> dict:
        """_finalize_spend's arguments for a call that did not fail."""
        if self.original is None:
            return {"metadata": {**self._metadata, **about_the_call}, "request_messages": self._messages}
        messages, metadata = await prompt_log.all_redacted(self._messages, self._metadata)
        if not isinstance(metadata, dict):
            metadata = {NOT_REDACTED: NOT_REDACTED}
        return self._redacted({**metadata, **about_the_call}, messages)

    async def failed(self, error: Exception, **about_the_call: Any) -> dict:
        """_finalize_spend's arguments for a provider failure."""
        if self.original is None:
            return {
                "metadata": about_the_call or None, "request_messages": self._messages,
                "error_message": str(error)[:MAX_ERROR_LENGTH],
            }
        messages, error_message = await prompt_log.all_redacted(
            self._messages,
            log_redaction.start_text(self.original.organization_id, str(error), *self._config),
        )
        return {**self._redacted(about_the_call, messages), "error_message": error_message}

    def about(self, error: Exception, organization_id: int, endpoint_id: int) -> str:
        """What the application log says of an error of this call."""
        return error_for_log(
            error, self.original is not None, organization_id=organization_id, endpoint_id=endpoint_id,
        )

    def _redacted(self, metadata: dict, messages: list | str | None) -> dict:
        return {
            "metadata": {**metadata, "raw_prompt_ref": str(self.original.ref)},
            "request_messages": messages,
            "redacted_with": self._config,
        }


async def _finalize_failed(
    organization_id: int, endpoint: dict, user_id: int, estimated_cost: float, start_time: float,
    log: _CallLog, error: Exception, usage: Optional[dict] = None, cost_usd: float = 0, status_code: int = 500,
    **about_the_call: Any,
) -> None:
    """Record an attempt the provider failed. Its estimate is released before
    this returns, so that a fallback has the room this attempt had. A row that
    waits for redaction is written later: only the attempt that answers waits.
    usage, cost_usd: of a stream that was collected up to the failure."""
    spend = (
        organization_id, endpoint["id"], user_id,
        endpoint["provider"], endpoint["model"],
        usage or {"prompt_tokens": 0, "completion_tokens": 0, "total_tokens": 0},
        cost_usd, int((time.time() - start_time) * 1000), status_code, estimated_cost,
    )
    if log.original is None:
        await finish_detached(_finalize_call(log.failed(error, **about_the_call), *spend))
        return
    # No await between the two: both are under way whatever happens to this call.
    start_detached(_finalize_call(log.failed(error, **about_the_call), *spend, settle=False))
    await finish_detached(_settle_budget(organization_id, estimated_cost, cost_usd, prompt_kept=True))


def _is_reference(key: str) -> bool:
    """raw_prompt_ref is the gateway's own. The row is stored without NUL."""
    return storable_text(key) == "raw_prompt_ref"


async def _checked_messages(
    organization_id: int, endpoint: dict, messages: list[dict], metadata: Optional[dict], user_id: int,
    request: Optional[_Request], prompt_keys: frozenset, use_endpoint_prompt: bool = True,
    config: Optional[tuple] = None,
) -> tuple[list[dict], list[dict], dict, _Request]:
    """Run the guardrails and build the messages to send. Returns the scanned
    messages, those to send, the metadata to store, and what the fallbacks need.
    Raises when the call is refused, also when the guardrail config cannot be
    read: whether the original must be kept is then unknown.

    request is None for the first attempt. Only that one stores the original: a
    fallback starts from messages that are masked already.

    Without the endpoint's prompt no template is filled, so no metadata is
    prompt text. config: the first attempt's guardrail config, when the caller
    has read it already."""
    original, template_values = None, None
    if request is None:
        config = config or await get_guardrail_config(organization_id)
        kept = None
        if use_endpoint_prompt and isinstance(metadata, dict):
            if endpoint.get("fallback_endpoint_id"):
                # A fallback's template may use any of it, and is not known yet.
                kept = {k: v for k, v in metadata.items() if not _is_reference(k)}
            elif endpoint.get("prompt_id"):
                # Any of it, until the template is read.
                kept = template_values = dict(metadata)
        original = raw_prompt_writer.capture(
            config[1], organization_id=organization_id, source="app", messages=messages, template_values=kept,
            endpoint_id=endpoint["id"], model=endpoint["model"], user_id=user_id,
        )
        request = _Request(config, original)

    async def guardrails() -> tuple[list[dict], list[dict], dict]:
        scanned = await run_guardrails(organization_id, messages, endpoint["id"], config=request.config)
        if not use_endpoint_prompt:
            return scanned, scanned, metadata or {}
        final, stored = await build_final_messages(
            organization_id, endpoint, scanned, metadata, template_values=template_values, config=request.config,
        )
        return scanned, final, stored

    # The outcome is that of the first attempt. It stays "allowed" when a
    # fallback's template is blocked later: the row is sealed, this attempt was
    # let through, and the guardrail log has the refusal.
    scanned_messages, final_messages, stored_metadata = await prompt_log.keep_original(original, guardrails())
    stored_metadata = {
        k: v for k, v in stored_metadata.items()
        # A value an earlier endpoint's template used is prompt text here too.
        if k not in prompt_keys and not _is_reference(k)
    }
    if endpoint.get("vertex"):
        check_messages(final_messages)
    return scanned_messages, final_messages, stored_metadata, request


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
    _request: Optional[_Request] = None,
) -> dict:
    """Proxy a tenant-authenticated chat completion through the full pipeline."""
    endpoint = await resolve_endpoint(organization_id, endpoint_slug, role_id)

    # Rate limit
    if endpoint.get("rate_limit_rpm") and endpoint["rate_limit_rpm"] > 0:
        if not await check_rate_limit(f"ep:{endpoint['id']}", endpoint["rate_limit_rpm"]):
            raise HTTPException(status_code=429, detail=f"Rate limit exceeded for endpoint {endpoint_slug}")

    # Guardrails, prompt template resolution
    scanned_messages, final_messages, stored_metadata, _request = await _checked_messages(
        organization_id, endpoint, messages, metadata, user_id, _request, _prompt_keys,
    )

    # Cost estimation + budget
    estimated_cost = 0.0
    try:
        estimated_cost = estimate_endpoint_prompt_cost(
            endpoint, final_messages,
            max_tokens=whole_tokens(max_tokens) or whole_tokens(endpoint.get("max_tokens")) or 4096,
        )
    except Exception:
        pass

    await _reserve_budget(organization_id, estimated_cost)

    start_time = time.time()
    settled = False  # the call's accounting has started
    answered = False  # and is being checked
    scanner = scanner_for(organization_id, endpoint["id"], _request.config)
    log = _CallLog(_request, final_messages, stored_metadata)

    async def settle(status_code: int = 200, response_text: Optional[str] = None, **about_the_call: Any) -> None:
        """Record a call the provider answered, at its own usage and cost."""
        await finish_detached(_finalize_call(
            log.row(**about_the_call), organization_id, endpoint["id"], user_id,
            endpoint["provider"], result.get("model", endpoint["model"]),
            result.get("usage", {"prompt_tokens": 0, "completion_tokens": 0, "total_tokens": 0}),
            result.get("cost_usd", 0), latency_ms, status_code, estimated_cost,
            response_text=response_text,
        ))

    try:
        call = chat_completion(
            model=endpoint["model"],
            messages=final_messages,
            api_key=endpoint["decrypted_key"],
            api_base=endpoint.get("api_base"),
            vertex=endpoint.get("vertex"),
            max_tokens=max_tokens or endpoint.get("max_tokens"),
            temperature=temperature if temperature is not None else endpoint.get("temperature"),
            top_p=top_p,
        )
        result = await (_unquoted(call) if scanner else call)

        latency_ms = int((time.time() - start_time) * 1000)
        if scanner:
            answered = True
            result = await scanner.chat_completion(result)

        settled = True
        await settle(response_text=result.get("choices", [{}])[0].get("message", {}).get("content"))

        return result

    except asyncio.CancelledError:
        if not settled and answered:
            await settle(client_aborted=True)
        elif not settled:
            await _finalize_cancelled(
                organization_id, endpoint, user_id, estimated_cost, start_time, log,
            )
        raise
    except AnswerBlocked as e:
        # The provider answered, so there is no fallback, and its cost is charged.
        await settle(e.status_code, **BLOCKED)
        raise
    except VertexRequestError:  # before it was sent
        await finish_detached(_settle_budget(organization_id, estimated_cost, 0, prompt_kept=True))
        raise
    except HTTPException:
        raise
    except Exception as e:
        await _finalize_failed(organization_id, endpoint, user_id, estimated_cost, start_time, log, e)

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
                    metadata, _fallback_depth + 1, prompt_keys, _request,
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
    _request: Optional[_Request] = None,
    guardrail_config: Optional[tuple] = None,
) -> AsyncIterator[str]:
    """Proxy a tenant-authenticated streaming chat completion. With a rule for
    answers nothing is yielded before the whole answer was checked; see
    respond_checked.

    guardrail_config: from stream_guardrail_config, when the caller has read it.

    use_endpoint_prompt=False sends the messages without the endpoint's prompt
    template or system prompt: a prompt test must send only what is tested."""
    endpoint = await resolve_endpoint(organization_id, endpoint_slug, role_id)

    # Rate limit
    if endpoint.get("rate_limit_rpm") and endpoint["rate_limit_rpm"] > 0:
        if not await check_rate_limit(f"ep:{endpoint['id']}", endpoint["rate_limit_rpm"]):
            raise HTTPException(status_code=429, detail=f"Rate limit exceeded for endpoint {endpoint_slug}")

    # Guardrails, prompt template resolution
    scanned_messages, final_messages, stored_metadata, _request = await _checked_messages(
        organization_id, endpoint, messages, metadata, user_id, _request, _prompt_keys, use_endpoint_prompt,
        guardrail_config,
    )

    # Cost estimation + budget
    estimated_cost = 0.0
    try:
        estimated_cost = estimate_endpoint_prompt_cost(
            endpoint, final_messages,
            max_tokens=whole_tokens(max_tokens) or whole_tokens(endpoint.get("max_tokens")) or 4096,
        )
    except Exception:
        pass

    await _reserve_budget(organization_id, estimated_cost)

    start_time = time.time()
    total_cost = 0.0
    total_usage = {"prompt_tokens": 0, "completion_tokens": 0, "total_tokens": 0}
    final_model = endpoint["model"]
    streamed: list[str] = []
    billed = False  # the provider's own cost arrived, in one of the last chunks
    settled = False  # the call's accounting has started
    scanner = scanner_for(organization_id, endpoint["id"], _request.config)
    chunks: list[str] = []  # of an answer that must be checked
    log = _CallLog(_request, final_messages, stored_metadata)

    def read(chunk: str) -> None:
        """Parse SSE for text, usage and cost."""
        nonlocal total_cost, total_usage, final_model, billed
        if not chunk.startswith("data: ") or chunk.strip() == "data: [DONE]":
            return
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
            about = log.about(parse_err, organization_id, endpoint["id"])
            logger.debug(f"Could not parse stream chunk for logging: {about}")

    async def collect() -> None:
        async with aclosing(stream):
            async for chunk in stream:
                chunks.append(chunk)
                read(chunk)

    def count_streamed_part() -> None:
        """The provider still bills the prompt and what it generated, so unless
        its own cost already arrived, count the prompt and the text streamed so
        far, as on /v1."""
        nonlocal total_cost, total_usage
        if billed:
            return
        try:
            total_cost, total_usage = calculate_stream_cost(
                endpoint["model"], final_messages, "".join(streamed),
            )
        except Exception as estimate_err:
            about = log.about(estimate_err, organization_id, endpoint["id"])
            logger.warning(f"Could not estimate the cost of a cut-off stream: {about}")
        if endpoint.get("api_base"):
            total_cost = 0.0  # a custom server is never priced

    async def settle(status_code: int = 200, **about_the_call: Any) -> None:
        await finish_detached(_finalize_call(
            log.row(**about_the_call), organization_id, endpoint["id"], user_id,
            endpoint["provider"], final_model,
            total_usage, total_cost, int((time.time() - start_time) * 1000), status_code, estimated_cost,
        ))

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

        events: list[str] = []
        if scanner:
            await _unquoted(collect(), chunks)
            events, _messages = await checked_chat_stream(chunks, scanner)
        else:
            async for chunk in stream:
                read(chunk)  # before the yield: the caller may leave there
                yield chunk

        settled = True
        await settle()
        for event in events:
            yield event

    except (asyncio.CancelledError, GeneratorExit):
        # The caller stopped the stream. One who leaves while the answer is
        # checked got nothing of it, also when its cost had arrived.
        if not settled:
            count_streamed_part()
            await settle(**({} if billed and not scanner else {"client_aborted": True}))
        raise
    except AnswerBlocked as e:
        # The provider answered, so there is no fallback, and its cost is charged.
        await settle(e.status_code, **BLOCKED)
        raise
    except VertexRequestError:  # before it was sent
        await finish_detached(_settle_budget(organization_id, estimated_cost, 0, prompt_kept=True))
        raise
    except HTTPException:
        raise
    except Exception as e:
        charge: dict[str, Any] = {}
        if scanner:
            # Nobody gets to see what was streamed, but the provider bills it.
            timed_out = is_provider_timeout(e)
            if chunks:
                count_streamed_part()
            if not billed:
                total_cost, about = failed_stream_cost(timed_out, estimated_cost, total_cost if chunks else None)
                charge = about or {}
            charge = {**charge, "usage": total_usage, "cost_usd": total_cost, "status_code": 504 if timed_out else 500}
        await _finalize_failed(organization_id, endpoint, user_id, estimated_cost, start_time, log, e, **charge)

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
                    metadata, _fallback_depth + 1, prompt_keys, use_endpoint_prompt, _request,
                )) as fallback_stream:
                    async for chunk in fallback_stream:
                        yield chunk
                return

        raise HTTPException(status_code=502, detail=_provider_error_detail(endpoint, e))


STREAM_FAILED = "Stream failed. Please try again."


async def stream_guardrail_config(organization_id: int) -> Optional[tuple]:
    """The guardrail config, read before a stream starts. None when it cannot be
    read: the stream then tries itself, and fails the way it does."""
    try:
        return await get_guardrail_config(organization_id)
    except Exception:
        return None


def checks_answers(config: Optional[tuple]) -> bool:
    """Whether a stream with this config is checked before it is sent."""
    return config is not None and bool(rules_for(config[0], "output"))


def stream_error_event(error: Exception) -> str:
    """The event for an error of a stream that has begun. The detail of a 5xx
    can carry the provider's error text."""
    is_own = isinstance(error, HTTPException) and error.status_code < 500
    return f"data: {json.dumps({'error': error.detail if is_own else STREAM_FAILED})}\n\n"


async def respond_checked(
    request: Request, organization_id: int, stream: AsyncIterator[str], end: str = "",
) -> Response:
    """The response for a tenant_stream_completion whose answer is checked. An
    error in the first seconds is raised, so it can have a status code; a later
    one is an event, followed by end. Settled when the caller leaves."""

    async def events() -> list[str]:
        async with aclosing(stream):
            return [event async for event in stream]

    def error_event(error: Exception) -> str:
        if not isinstance(error, HTTPException):
            about = error_for_log(error, True, organization_id=organization_id)
            logger.error(f"In-app stream failed: {about}")
        return stream_error_event(error) + end

    return await respond(events(), error_event, request)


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
