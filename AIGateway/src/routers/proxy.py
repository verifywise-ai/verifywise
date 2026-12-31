"""
Public proxy endpoints — authenticated via virtual keys (no JWT required).

Employees point their OpenAI SDK here:
    client = OpenAI(base_url="https://gateway.company.com/v1", api_key="sk-vw-xxx")

These endpoints handle the full request lifecycle:
    1. Authenticate virtual key
    2. Resolve endpoint (provider, model, API key)
    3. Check budget + rate limits
    4. Run guardrails on input
    5. Forward to LLM via litellm
    6. Run guardrails on the answer, when a rule covers answers
    7. Log spend + reconcile budget
"""

import asyncio
import json
import logging
import re
import time
from contextvars import ContextVar
from contextlib import aclosing
from datetime import datetime, timezone
from typing import Any, Optional

from fastapi import APIRouter, Request, HTTPException
from fastapi.responses import StreamingResponse, JSONResponse
from pydantic import BaseModel, Field

from services.proxy_service import (
    VIRTUAL_KEY_PREFIX,
    authenticate_virtual_key,
    resolve_endpoint_for_key,
    resolve_endpoint_by_id,
    enforce_model_provider_acls,
    check_org_budget,
    reconcile_budget,
    reserved_against_hard_limit,
    enforce_rate_limits,
    log_spend,
    run_guardrails,
    get_guardrail_config,
    prompt_text_hidden,
)
from services.detached import finish_detached as _finish_detached, start_detached
from services.detached import wait_for_stream_accounting  # noqa: F401 (app.py)
from services.answer_scan import AnswerBlocked, scanner_for
from services.chat_chunks import checked_chat_stream, delta_text as _delta_text
from services.chat_chunks import finished_tool_calls as _finished_tool_calls
from services.chat_chunks import merge_tool_call_deltas as _merge_tool_call_deltas
from services.collected_stream import respond
from services import budget_alerts, lookup_cache, prompt_log, raw_prompt_writer, spend_limits, spend_writer
from services.cache_service import generate_cache_key, check_cache, store_in_cache, is_cache_globally_enabled
from services.cost_service import (
    calculate_stream_cost, estimate_endpoint_prompt_cost, estimate_endpoint_tokens,
    tool_definitions, whole_tokens,
)
from services.llm_service import chat_completion, embedding, is_provider_timeout, stream_chat_completion
from services.log_redaction import PendingRedaction
from services.messages_service import serves_messages
from services.prompt_errors import PromptRoute
from services.prompt_log import NOTHING_LOGGED, PromptLog
from utils.agent_path import extract_agent_path
from utils.agent_run_id import extract_run_id
from utils.error_text import error_for_log
from utils.vertex import VertexRequestError, check_embedding_input, check_messages

logger = logging.getLogger("uvicorn")

router = APIRouter(route_class=PromptRoute)

MAX_FALLBACK_DEPTH = 3


# ─── Request Models ──────────────────────────────────────────────────────────

# What a call's tags keep of the request's `user` and `metadata`: OpenAI's
# limits, and keys the spend-by-tag report can be asked for (routers/spend.py).
MAX_CALL_TAGS = 16
MAX_TAG_VALUE_LENGTH = 512
MAX_END_USER_LENGTH = 256
_TAG_KEY_RE = re.compile(r"^[a-zA-Z0-9_-]{1,64}$")
# Names only the gateway writes on a spend row. A tag with one of these names
# is dropped, so neither an app nor a key can make a paid call look like a
# cache hit, claim another key or end user, or point at another call's original
# prompt.
GATEWAY_FIELDS = frozenset({
    "virtual_key_id", "end_user", "cache_hit", "original_cost_usd",
    "timed_out", "cost_estimated", "client_aborted", "raw_prompt_ref",
    "response_blocked",
})
# What the spend row of a call says whose answer a guardrail refused.
_BLOCKED = {"response_blocked": True}


def _tag_text(value, max_length: int) -> Optional[str]:
    """A tag value the spend row can store, or None to leave it out.

    Postgres refuses NUL and unpaired surrogates in jsonb, and the spend row
    is lost with them (and with it the key's spend), so they are removed."""
    if isinstance(value, bool) or not isinstance(value, (str, int, float)):
        return None
    text_value = str(value).replace("\x00", "")
    text_value = text_value.encode("utf-8", "replace").decode("utf-8")[:max_length]
    return text_value or None


def _request_tags(body: "CallAttribution") -> dict:
    """The tags a request brings. Fields the gateway cannot use are left out,
    never refused: clients send these fields in other shapes, and before
    they were read a call with them always went through."""
    tags = {}
    if isinstance(body.metadata, dict):
        for key, value in body.metadata.items():
            if len(tags) == MAX_CALL_TAGS:
                break
            text_value = _tag_text(value, MAX_TAG_VALUE_LENGTH)
            if (
                isinstance(key, str) and _TAG_KEY_RE.match(key)
                and key not in GATEWAY_FIELDS and text_value is not None
            ):
                tags[key] = text_value
    end_user = _tag_text(body.user, MAX_END_USER_LENGTH) if isinstance(body.user, str) else None
    if end_user:
        tags["end_user"] = end_user
    return tags


class CallAttribution(BaseModel):
    """Who and what a call is for, stored on its spend row. Neither field is
    sent to the provider. Typed loosely on purpose: see _request_tags."""

    # OpenAI's end-user identifier: the person the calling app acts for.
    user: Any = None
    # Tags for spend reports, e.g. {"project": "chatbot"}.
    metadata: Any = None


class ProxyChatRequest(CallAttribution):
    model: str  # endpoint slug
    messages: list[dict]
    stream: bool = False
    temperature: Optional[float] = Field(None, ge=0, le=2)
    max_tokens: Optional[int] = Field(None, ge=1, le=128000)
    top_p: Optional[float] = Field(None, ge=0, le=1)
    # OpenAI tool calling. Without these fields Pydantic drops them silently and
    # the model answers in plain text instead of choosing a tool.
    tools: Optional[list[dict]] = None
    tool_choice: Optional[str | dict] = None
    parallel_tool_calls: Optional[bool] = None
    # The deprecated functions API, still sent by older clients.
    functions: Optional[list[dict]] = None
    function_call: Optional[str | dict] = None


# Request fields forwarded to the provider and hashed into the cache key.
TOOL_PARAMS = ("tools", "tool_choice", "parallel_tool_calls", "functions", "function_call")


def _tool_params(body: ProxyChatRequest) -> dict:
    return {k: getattr(body, k) for k in TOOL_PARAMS if getattr(body, k) is not None}




def _build_llm_kwargs(body: ProxyChatRequest, endpoint: dict) -> dict:
    """Provider-call parameters: the request's, else the endpoint's defaults."""
    kwargs: dict = {}
    if body.temperature is not None or endpoint.get("temperature") is not None:
        kwargs["temperature"] = body.temperature if body.temperature is not None else float(endpoint["temperature"])
    if body.max_tokens is not None or endpoint.get("max_tokens") is not None:
        kwargs["max_tokens"] = body.max_tokens or endpoint["max_tokens"]
    if body.top_p is not None:
        kwargs["top_p"] = body.top_p
    kwargs.update(_tool_params(body))
    return kwargs


def _failed_call_cost(timed_out: bool, estimated_cost: float) -> tuple[float, Optional[dict]]:
    """Cost and spend-log metadata of a failed provider call.

    A call that errored costs nothing. A call the gateway cut off at the
    timeout has an unknown outcome: the provider may have processed the prompt
    and generated output it still bills. Such a call keeps its budget
    reservation, recorded as an estimated cost; recording 0 would let slow
    calls be repeated without ever counting against the budget.

    A timed-out call is marked even when it is free (a custom server), so its
    token reservation on the spend limits stays too.
    """
    if not timed_out:
        return 0, None
    if estimated_cost > 0:
        return estimated_cost, {"timed_out": True, "cost_estimated": True}
    return 0, {"timed_out": True}


def _response_text(message: Optional[dict]) -> Optional[str]:
    """Text to log for a response message: the content, the tool calls the
    model asked for, or both as JSON when the model wrote text alongside a tool
    call. Content parts are stored as JSON so the TEXT column INSERT doesn't
    break."""
    if not isinstance(message, dict):
        return None
    content = message.get("content")
    calls = message.get("tool_calls")
    if not calls and message.get("function_call"):
        # Deprecated functions API: log it in the same list shape as tool_calls.
        calls = [{"type": "function", "function": message["function_call"]}]
    if calls:
        return json.dumps({"content": content, "tool_calls": calls} if content else calls)
    if content is None:
        return None
    return content if isinstance(content, str) else json.dumps(content)


def _first_message(response: dict) -> Optional[dict]:
    try:
        return response["choices"][0]["message"]
    except (KeyError, IndexError, TypeError):
        return None


def _call_tags(vk: dict, body: CallAttribution) -> dict:
    """Tags for the spend rows of a call: the request's tags, overridden by
    the key's own metadata (an admin tags a key to say whose spend it is, so
    an app cannot change them), except end_user, which only the request knows."""
    request_tags = _request_tags(body)
    end_user = request_tags.pop("end_user", None)
    tags = request_tags
    if isinstance(vk.get("metadata"), dict):
        tags.update({k: v for k, v in vk["metadata"].items() if k not in GATEWAY_FIELDS})
    if end_user:
        tags["end_user"] = end_user
    return tags


def _spend_metadata(vk: dict, extra: Optional[dict] = None, log: PromptLog = NOTHING_LOGGED) -> dict:
    """A spend row's metadata: the call's tags, the gateway's own fields
    about the call, the reference of its original prompt, and the key's id,
    which neither can replace."""
    metadata = {**vk.get("call_tags", {}), **(extra or {}), "virtual_key_id": str(vk["id"])}
    if log.ref is not None:
        metadata["raw_prompt_ref"] = log.ref
    return metadata


# True when the next call is allowed or refused on what this one writes.
_settle_before_response: ContextVar[bool] = ContextVar("settle_before_response", default=False)


def _budget_checked(vk: dict, limits_applied: bool = False) -> None:
    """Call once the organization budget check has passed. A call whose
    estimate sits on a hard limit, whose key has a budget, or that a spend
    limit applies to is settled before its response: written later, the
    estimate would still count against the caller's next request and the
    spend would lag a call behind its limit."""
    _settle_before_response.set(
        reserved_against_hard_limit() or vk.get("max_budget_usd") is not None or limits_applied
    )


async def _reserve_call(vk: dict, estimated_cost: float, estimated_tokens: int, refusal: str) -> None:
    """Apply the spend limits, then the organization budget, to a call.
    Raises when either refuses; a budget refusal releases what the limits
    reserved, so a refused call holds nothing."""
    limits_applied = await spend_limits.check_call(vk, estimated_cost, estimated_tokens)
    try:
        allowed = await check_org_budget(vk["organization_id"], estimated_cost)
    except BaseException:
        await spend_limits.release_call()
        raise
    if not allowed:
        await spend_limits.release_call()
        raise HTTPException(status_code=402, detail=refusal)
    _budget_checked(vk, limits_applied)


async def _release_call(organization_id: int, estimated_cost: float) -> None:
    """The call ended after _reserve_call and before the provider (a guardrail
    blocked it, the cache lookup failed): give back its estimate everywhere.
    Never raises, so the caller's own error is what the client sees."""
    await spend_limits.release_call()   # never raises
    try:
        await reconcile_budget(organization_id, estimated_cost, 0)
    except Exception as e:
        logger.error(f"Failed to release the budget estimate of a refused call: {e}")


async def _settle_cancelled(
    estimated_cost: float, start_time: float, org_id: int, vk: dict, endpoint: dict,
    agent_run_id: Optional[str] = None, agent_run_path: Optional[str] = None, log: PromptLog = NOTHING_LOGGED,
) -> None:
    """Settle a call cancelled while it waited for the provider (the client
    went away, the server is stopping). The request was sent and the provider
    usually finishes it, so like a timeout the call keeps its whole estimate:
    settling at the prompt alone would let a client that always disconnects
    run up output the caps never see. Runs detached: the cancellation reaches
    every await here."""
    await _finish_detached(_settle(
        estimated_cost,
        organization_id=org_id, endpoint_id=endpoint["id"],
        virtual_key_id=vk["id"], provider=endpoint["provider"],
        model=endpoint["model"], prompt_tokens=0, completion_tokens=0,
        total_tokens=0, cost_usd=estimated_cost,
        latency_ms=int((time.time() - start_time) * 1000),
        metadata=_spend_metadata(vk, {"client_aborted": True, "cost_estimated": True}, log),
        agent_run_id=agent_run_id, agent_run_path=agent_run_path,
        request_messages=log.request_messages,
    ))


async def _settle(estimated_cost: float, **spend) -> None:
    """Record a finished call: its spend row (log_spend's arguments) and the
    release of the estimate reserved on the organization budget.

    Handed to the spend writer, which stores it after the response is sent.
    Written here, before returning, when the call's spend decides the next
    one (see _budget_checked) or the writer takes nothing: it is not running
    (SPEND_LOG_ASYNC=false), is stopping, or its queue is full.

    When request_messages is a redaction under way, the row and the release
    wait for it in a task of their own. The response waits too only where it
    would have waited for the write. The spend limits do not wait: they count
    what the call used from here on, in this task, which a fallback shares.
    """
    spend.setdefault("created_at", datetime.now(timezone.utc))
    # Never raises. A no-op unless a spend limit applies, and then the call is
    # settled here, before its response (_budget_checked).
    call = spend.get("metadata") or {}
    await spend_limits.settle_call(
        spend.get("cost_usd") or 0,
        # A cache hit never reached the provider: it costs nothing and uses no tokens.
        0 if call.get("cache_hit") else (spend.get("total_tokens") or 0),
        # The outcome is unknown: a timeout, or a non-streamed call cancelled
        # after it was sent (_settle_cancelled).
        keep_estimate=bool(call.get("timed_out") or (call.get("client_aborted") and call.get("cost_estimated"))),
    )
    if not isinstance(spend.get("request_messages"), PendingRedaction):
        await _record(estimated_cost, spend)
        return
    answer_first = not _settle_before_response.get() and spend_writer.has_room()
    # Held from here on, also when the response waits: its client can leave.
    held = spend["request_messages"].body_chars + len(spend.get("response_text") or "")
    spend_writer.hold_room(held)
    recording = start_detached(_record_redacted(estimated_cost, spend, held))
    recording.add_done_callback(_report_failure)
    if not answer_first:
        await asyncio.shield(recording)


async def _record_redacted(estimated_cost: float, spend: dict, held: int) -> None:
    try:
        spend["request_messages"] = await prompt_log.redacted(spend["request_messages"])
    finally:
        spend_writer.release_room(held)
    await _record(estimated_cost, spend)


def _report_failure(recording: asyncio.Task) -> None:
    """Nobody may be waiting for it any more. Its error may quote the row: log its type."""
    error = None if recording.cancelled() else recording.exception()
    if error is not None:
        logger.error("Failed to settle a call after its answer: %s", type(error).__name__)


async def _record(estimated_cost: float, spend: dict) -> None:
    """Hand a finished call to the spend writer, or write it here."""
    if not _settle_before_response.get() and spend_writer.submit(
        spend_writer.Settlement(spend, estimated_cost)
    ):
        return
    await log_spend(**spend)
    await reconcile_budget(spend["organization_id"], estimated_cost, spend["cost_usd"])
    budget_alerts.after_spend(spend["organization_id"], spend["virtual_key_id"])


class ProxyEmbeddingRequest(CallAttribution):
    model: str  # endpoint slug
    input: str | list[str]


# ─── Auth Helper ─────────────────────────────────────────────────────────────

async def _extract_virtual_key(request: Request) -> dict:
    """The virtual key of a request, checked. Anthropic's clients send it as
    x-api-key, and some send a token of their own in the other header."""
    auth = request.headers.get("authorization", "")
    tokens = [auth[7:].strip()] if auth.startswith("Bearer ") else []
    tokens += [key.strip() for key in (request.headers.get("x-api-key"),) if key]
    if not tokens:
        raise HTTPException(status_code=401, detail="Missing Authorization: Bearer <virtual-key>")
    token = next((token for token in tokens if token.startswith(VIRTUAL_KEY_PREFIX)), tokens[0])
    lookup_cache.begin_request()
    try:
        vk = await authenticate_virtual_key(token)
    except ValueError as e:
        raise HTTPException(status_code=401, detail=str(e))
    request.state.organization_id = vk["organization_id"]  # as TenantMiddleware does for in-app calls
    return vk


async def _endpoint_for(vk: dict, slug: str) -> dict:
    """The endpoint a request names as its model, if the key may call it."""
    try:
        endpoint = await resolve_endpoint_for_key(
            vk["organization_id"], slug, vk.get("allowed_endpoint_ids") or [],
        )
    except ValueError as e:
        raise HTTPException(status_code=404, detail=str(e))
    try:
        enforce_model_provider_acls(vk, endpoint)
    except ValueError as e:
        raise HTTPException(status_code=403, detail=str(e))
    return endpoint


# ─── Chat Completions ────────────────────────────────────────────────────────

@router.post("/v1/chat/completions")
async def proxy_chat(request: Request, body: ProxyChatRequest):
    """OpenAI-compatible chat completions endpoint with virtual key auth."""
    vk = await _extract_virtual_key(request)
    vk["call_tags"] = _call_tags(vk, body)
    org_id = vk["organization_id"]
    agent_run_id = extract_run_id(request)
    agent_run_path = extract_agent_path(request)

    # Conversation capture is gated on org-level guardrail settings, not the
    # endpoint (the endpoint dict carries no log_request_body/log_response_body).
    # Fetch the guardrail config once and reuse it for run_guardrails below.
    _gr_config = await get_guardrail_config(org_id)
    _, _gr_settings = _gr_config
    capture_request = bool(_gr_settings.get("log_request_body"))
    capture_response = bool(_gr_settings.get("log_response_body"))

    endpoint = await _endpoint_for(vk, body.model)

    # Rate limit: per-endpoint + per-key
    await enforce_rate_limits(endpoint, vk)

    # Cost estimation + spend limits + budget check
    max_tokens = body.max_tokens or endpoint.get("max_tokens") or 4096
    tools = tool_definitions(_tool_params(body))
    estimated_cost = estimate_endpoint_prompt_cost(
        endpoint, messages=body.messages, max_tokens=max_tokens, tools=tools,
    )
    await _reserve_call(
        vk, estimated_cost,
        estimate_endpoint_tokens(endpoint, body.messages, max_tokens, tools),
        "Organization budget limit exceeded",
    )

    # Everything between the reservation and the provider call: a guardrail
    # block, a failed cache lookup or a client gone mid-way never reaches the
    # provider, so the estimate is given back. A cache hit settles below.
    prompt_hash = None
    cache_hit = None
    blocked = None
    try:
        original = raw_prompt_writer.capture(
            _gr_settings, organization_id=org_id, source="api", messages=body.messages,
            endpoint_id=endpoint["id"], model=endpoint["model"], virtual_key_id=vk["id"], agent_run_id=agent_run_id,
        )
        # Guardrails (reuse the config fetched above)
        scanned_messages = await prompt_log.keep_original(
            original, run_guardrails(org_id, body.messages, endpoint["id"], config=_gr_config),
        )
        # The system prompt added below is text
        if endpoint.get("vertex"):
            check_messages(scanned_messages)
        log = prompt_log.start(original, scanned_messages, _gr_config, capture_request)

        # --- Cache check (exact match, after guardrails for security) ---
        use_cache = (
            endpoint.get("cache_enabled")
            and not body.stream
            and await is_cache_globally_enabled(org_id)
        )
        if use_cache:
            # Include system prompt in hash — it affects the LLM response
            cache_messages = scanned_messages
            if endpoint.get("system_prompt"):
                cache_messages = [{"role": "system", "content": endpoint["system_prompt"]}] + scanned_messages
            prompt_hash = generate_cache_key(
                model=endpoint["model"],
                messages=cache_messages,
                temperature=body.temperature if body.temperature is not None else endpoint.get("temperature"),
                max_tokens=body.max_tokens or endpoint.get("max_tokens"),
                top_p=body.top_p,
                tool_params=_tool_params(body),
            )
            cache_hit = await check_cache(org_id, endpoint["id"], prompt_hash)

        if cache_hit is not None:
            cached_response = json.loads(cache_hit["response_body"])
            # Again with the rules of today, which can be stricter than when it was stored.
            scanner = scanner_for(org_id, endpoint["id"], _gr_config)
            if scanner:
                try:
                    cached_response = await scanner.chat_completion(cached_response)
                except AnswerBlocked as e:
                    blocked = e
            # Capture request/response for the run drawer when the org opts in, so a
            # served-from-cache call doesn't wrongly show "(body logging disabled)".
            cache_resp_text = (
                _response_text(_first_message(cached_response)) if capture_response and not blocked else None
            )
        else:
            # Build final messages (system prompt prepended if configured)
            final_messages = scanned_messages
            if endpoint.get("system_prompt"):
                final_messages = [{"role": "system", "content": endpoint["system_prompt"]}] + scanned_messages
            kwargs = _build_llm_kwargs(body, endpoint)
    except BaseException:
        await _release_call(org_id, estimated_cost)
        raise

    if cache_hit is not None:
        cache_metadata = {"cache_hit": True, "original_cost_usd": float(cache_hit.get("cost_usd", 0))}
        await _settle(
            estimated_cost,  # released in full: a cache hit is free
            organization_id=org_id,
            endpoint_id=endpoint["id"],
            virtual_key_id=vk["id"],
            provider=endpoint["provider"],
            model=cache_hit.get("model", endpoint["model"]),
            prompt_tokens=cache_hit.get("prompt_tokens", 0),
            completion_tokens=cache_hit.get("completion_tokens", 0),
            total_tokens=cache_hit.get("total_tokens", 0),
            cost_usd=0.0,
            latency_ms=0,
            metadata=_spend_metadata(vk, {**cache_metadata, **(_BLOCKED if blocked else {})}, log),
            agent_run_id=agent_run_id, agent_run_path=agent_run_path,
            request_messages=log.request_messages,
            response_text=cache_resp_text,
            **({"status_code": blocked.status_code} if blocked else {}),
        )
        if blocked:
            raise blocked
        return JSONResponse(
            content=cached_response,
            headers={"x-vw-cache": "HIT"},
        )

    start_time = time.time()

    if body.stream:
        return await _handle_stream(
            org_id, vk, endpoint, final_messages, kwargs, estimated_cost, start_time,
            agent_run_id=agent_run_id, agent_run_path=agent_run_path, log=log,
            capture_response=capture_response, guardrail_config=_gr_config, request=request,
        )

    return await _handle_completion(
        org_id, vk, endpoint, final_messages, kwargs, estimated_cost, start_time,
        _prompt_hash=prompt_hash,
        _scanned_messages=scanned_messages if prompt_hash else None,
        agent_run_id=agent_run_id, agent_run_path=agent_run_path, log=log,
        capture_response=capture_response, guardrail_config=_gr_config,
    )


async def _handle_completion(
    org_id: int, vk: dict, endpoint: dict,
    messages: list[dict], kwargs: dict,
    estimated_cost: float, start_time: float,
    _depth: int = 0,
    _prompt_hash: Optional[str] = None,
    _scanned_messages: Optional[list[dict]] = None,
    agent_run_id: Optional[str] = None, agent_run_path: Optional[str] = None,
    log: PromptLog = NOTHING_LOGGED,
    capture_response: bool = False,
    guardrail_config: Optional[tuple] = None,
):
    """Non-streaming completion with fallback support and optional cache store."""
    scanner = scanner_for(org_id, endpoint["id"], guardrail_config) if guardrail_config else None
    answered = False
    checking = False
    blocked = None

    async def settle_answer(extra: Optional[dict] = None, **spend) -> None:
        """Record a call the provider answered, at its own usage and cost."""
        usage = result.get("usage", {})
        await _settle(
            estimated_cost,
            organization_id=org_id,
            endpoint_id=endpoint["id"],
            virtual_key_id=vk["id"],
            provider=endpoint["provider"],
            model=result.get("model", endpoint["model"]),
            prompt_tokens=usage.get("prompt_tokens", 0),
            completion_tokens=usage.get("completion_tokens", 0),
            total_tokens=usage.get("total_tokens", 0),
            cost_usd=result.get("cost_usd", 0),
            latency_ms=latency_ms,
            metadata=_spend_metadata(vk, extra, log),
            agent_run_id=agent_run_id, agent_run_path=agent_run_path,
            request_messages=log.request_messages,
            **spend,
        )

    try:
        result = await chat_completion(
            model=endpoint["model"],
            messages=messages,
            api_key=endpoint["decrypted_key"],
            api_base=endpoint.get("api_base"),
            vertex=endpoint.get("vertex"),
            **kwargs,
        )
        answered = True

        latency_ms = int((time.time() - start_time) * 1000)
        if scanner:
            checking = True
            try:
                result = await scanner.chat_completion(result)
            except AnswerBlocked as e:
                blocked = e
            checking = False
        if blocked is None:
            await settle_answer(response_text=_response_text(_first_message(result)) if capture_response else None)

            # Store in cache if caching enabled. A tool-call response is not cached:
            # replaying it would hand another caller the same tool_call ids, merging
            # unrelated runs in run correlation and agent logs.
            first = _first_message(result)
            usage = result.get("usage", {})
            if _prompt_hash and not (first and (first.get("tool_calls") or first.get("function_call"))):
                await store_in_cache(
                    organization_id=org_id,
                    endpoint_id=endpoint["id"],
                    prompt_hash=_prompt_hash,
                    model=result.get("model", endpoint["model"]),
                    messages=_scanned_messages or messages,
                    response_body=json.dumps(result),
                    prompt_tokens=usage.get("prompt_tokens", 0),
                    completion_tokens=usage.get("completion_tokens", 0),
                    total_tokens=usage.get("total_tokens", 0),
                    cost_usd=result.get("cost_usd", 0),
                    ttl_seconds=endpoint.get("cache_ttl_seconds", 14400),
                    prompt_kept=log.ref is not None,
                )

            return JSONResponse(content=result, headers={"x-vw-cache": "MISS" if _prompt_hash else "DISABLED"})

    except VertexRequestError:
        # Refused before it was sent, as when the fallback is on Vertex AI
        await _release_call(org_id, estimated_cost)
        raise

    except Exception as e:
        latency_ms = int((time.time() - start_time) * 1000)
        timed_out = is_provider_timeout(e)
        failed_cost, failed_metadata = _failed_call_cost(timed_out, estimated_cost)

        # Log failed request
        await _settle(
            estimated_cost,
            organization_id=org_id, endpoint_id=endpoint["id"],
            virtual_key_id=vk["id"], provider=endpoint["provider"],
            model=endpoint["model"], prompt_tokens=0, completion_tokens=0,
            total_tokens=0, cost_usd=failed_cost, latency_ms=latency_ms,
            status_code=504 if timed_out else 500,
            metadata=_spend_metadata(vk, failed_metadata, log),
            agent_run_id=agent_run_id, agent_run_path=agent_run_path,
        )

        # Fallback — don't cache fallback responses against original endpoint
        if endpoint.get("fallback_endpoint_id") and _depth < MAX_FALLBACK_DEPTH:
            fallback = await resolve_endpoint_by_id(org_id, endpoint["fallback_endpoint_id"])
            if fallback and _key_may_use(vk, fallback):
                logger.info(f"Falling back to {fallback['slug']} (depth {_depth + 1})")
                return await _handle_completion(
                    org_id, vk, fallback, messages, kwargs, 0, time.time(), _depth + 1,
                    _prompt_hash=None, _scanned_messages=None,
                    agent_run_id=agent_run_id, agent_run_path=agent_run_path, log=log,
                    capture_response=capture_response, guardrail_config=guardrail_config,
                )

        about = error_for_log(e, log.ref is not None, organization_id=org_id, endpoint_id=endpoint["id"])
        logger.error(f"LLM provider error: {about}")
        raise _provider_failure(timed_out)

    except BaseException:
        # Cancelled while waiting for the provider. After it answered, the
        # call is settled above.
        if not answered:
            await _settle_cancelled(
                estimated_cost, start_time, org_id, vk, endpoint,
                agent_run_id=agent_run_id, agent_run_path=agent_run_path, log=log,
            )
        elif checking:
            await _finish_detached(settle_answer({"client_aborted": True}))
        raise

    # Outside the try: nothing that goes wrong here may lead to a fallback.
    await _finish_detached(settle_answer(_BLOCKED, status_code=blocked.status_code))
    raise blocked


def _key_may_use(vk: dict, endpoint: dict) -> bool:
    """The key's endpoint, model and provider rules, for a fallback endpoint."""
    allowed = vk.get("allowed_endpoint_ids") or []
    if allowed and endpoint["id"] not in allowed:
        return False
    try:
        enforce_model_provider_acls(vk, endpoint)
    except ValueError as e:
        logger.info(f"Fallback {endpoint['slug']} not used: {e}")
        return False
    return True


def _streamed_text(content: list[str], tool_calls: dict[int, dict]) -> str:
    """What the model wrote so far: content plus tool-call names and arguments."""
    parts = list(content)
    for call in _finished_tool_calls(tool_calls):
        fn = call.get("function") or {}
        parts.append(_delta_text(fn.get("name")))
        parts.append(_delta_text(fn.get("arguments")))
    return "".join(parts)


class _StreamUsage:
    """What a stream has given so far, read from its chunks for the spend log."""

    def __init__(self, model: str) -> None:
        self.model = model
        self.prompt_tokens = 0
        self.completion_tokens = 0
        self.cost = 0.0
        # The provider's own cost arrived (the chunk before [DONE]). From then
        # on the stream is paid for exactly, whenever the client leaves.
        self.billed = False
        self.content: list[str] = []
        self.tool_calls: dict[int, dict] = {}

    def read(self, chunk_str: str) -> None:
        if not chunk_str.startswith("data: ") or chunk_str.strip() == "data: [DONE]":
            return
        chunk = json.loads(chunk_str[6:])
        # Usage-only final chunk has "choices": [] (key present but
        # empty) — guard against IndexError so usage/cost/model below
        # still parse for that chunk.
        choices = chunk.get("choices") or []
        delta_obj = (choices[0].get("delta") or {}) if choices else {}
        delta = delta_obj.get("content")
        # Kept for every stream, not only when the response is
        # logged: a cut-off stream is billed from this text.
        if isinstance(delta, str) and delta:
            self.content.append(delta)
        _merge_tool_call_deltas(self.tool_calls, delta_obj.get("tool_calls"))
        if delta_obj.get("function_call"):
            _merge_tool_call_deltas(
                self.tool_calls, [{"function": delta_obj["function_call"]}], legacy=True,
            )
        # The final cost chunk can carry "usage": null or null
        # counts; only whole numbers may reach the spend log sums.
        usage = chunk.get("usage")
        if isinstance(usage, dict):
            self.prompt_tokens = _token_count(usage.get("prompt_tokens"), self.prompt_tokens)
            self.completion_tokens = _token_count(usage.get("completion_tokens"), self.completion_tokens)
        cost_usd = chunk.get("cost_usd")
        # NaN/Infinity from json.loads are dropped by log_spend and
        # reconcile_budget, which both apply _safe_cost.
        if isinstance(cost_usd, (int, float)) and not isinstance(cost_usd, bool):
            self.cost = cost_usd
        if "cost_usd" in chunk:
            self.billed = True
        if isinstance(chunk.get("model"), str):
            self.model = chunk["model"]

    def response_text(self) -> Optional[str]:
        return _response_text({
            "content": "".join(self.content) or None,
            "tool_calls": _finished_tool_calls(self.tool_calls),
        })


async def _handle_stream(
    org_id: int, vk: dict, endpoint: dict,
    messages: list[dict], kwargs: dict,
    estimated_cost: float, start_time: float,
    agent_run_id: Optional[str] = None, agent_run_path: Optional[str] = None,
    log: PromptLog = NOTHING_LOGGED,
    capture_response: bool = False,
    guardrail_config: Optional[tuple] = None,
    request: Optional[Request] = None,
):
    """Streaming completion — returns SSE response. With a rule for answers the
    stream is collected and checked before any of it is sent."""
    scanner = scanner_for(org_id, endpoint["id"], guardrail_config) if guardrail_config else None
    started = False
    usage = _StreamUsage(endpoint["model"])

    def about(error: Exception) -> str:
        return error_for_log(error, log.ref is not None, organization_id=org_id, endpoint_id=endpoint["id"])

    def provider_stream():
        return stream_chat_completion(
            model=endpoint["model"],
            messages=messages,
            api_key=endpoint["decrypted_key"],
            api_base=endpoint.get("api_base"),
            vertex=endpoint.get("vertex"),
            **kwargs,
        )

    def read(chunk_str: str) -> None:
        """Parse SSE for usage data"""
        try:
            usage.read(chunk_str)
        except Exception as parse_err:
            # This side path only feeds the spend log and usage;
            # a chunk it cannot read must never end the client's stream.
            logger.debug(f"Could not parse stream chunk for logging: {about(parse_err)}")

    def count_streamed_part() -> None:
        """The provider's usage and cost come in the last chunks, which
        never arrived. It still bills the prompt and what it generated,
        so count the prompt and the text streamed so far, as for a
        provider that sends no usage. The prompt counts even when
        nothing was streamed yet: otherwise a client that always
        disconnects before the first token would never touch its budget."""
        try:
            usage.cost, counted = calculate_stream_cost(
                endpoint["model"], messages, _streamed_text(usage.content, usage.tool_calls),
                tools=tool_definitions(kwargs),
            )
            usage.prompt_tokens = counted["prompt_tokens"]
            usage.completion_tokens = counted["completion_tokens"]
        except Exception as estimate_err:
            logger.warning(f"Could not estimate the cost of a cut-off stream: {about(estimate_err)}")
        if endpoint.get("api_base"):
            usage.cost = 0.0  # a custom server is never priced

    async def settle(extra: Optional[dict], **spend) -> None:
        await _settle(
            estimated_cost,
            organization_id=org_id, endpoint_id=endpoint["id"],
            virtual_key_id=vk["id"], provider=endpoint["provider"],
            model=usage.model,
            prompt_tokens=usage.prompt_tokens, completion_tokens=usage.completion_tokens,
            total_tokens=usage.prompt_tokens + usage.completion_tokens,
            cost_usd=usage.cost, latency_ms=int((time.time() - start_time) * 1000),
            metadata=_spend_metadata(vk, extra, log),
            agent_run_id=agent_run_id, agent_run_path=agent_run_path,
            request_messages=log.request_messages,
            **spend,
        )

    def log_disconnect() -> None:
        logger.info(
            f"Client disconnected mid-stream: endpoint_id={endpoint['id']} "
            f"completion_tokens={usage.completion_tokens}"
        )

    async def _account(completed: bool, failed: bool) -> None:
        client_aborted = not completed and not failed and not usage.billed
        if client_aborted:
            count_streamed_part()
            log_disconnect()
        await settle(
            {"client_aborted": True} if client_aborted else None,
            response_text=usage.response_text() if capture_response else None,
        )

    async def _if_never_started() -> None:
        # The client left before the generator first ran, so its finally never
        # runs. The generator is what calls the provider: nothing was sent, so
        # the whole estimate is given back.
        if not started:
            await _finish_detached(settle({"client_aborted": True}))

    async def _stream_generator():
        nonlocal started
        started = True
        # How the stream ended. Neither set means it was cut off from outside:
        # the client disconnected and the server cancelled this task.
        completed = False
        failed = False

        try:
            async for chunk_str in provider_stream():
                yield chunk_str
                read(chunk_str)
            completed = True

        except Exception as e:
            failed = True
            logger.error(f"Stream error: {about(e)}")
            yield _STREAM_FAILED
        finally:
            await _finish_detached(_account(completed, failed))

    async def _collect() -> list[str]:
        """The events of the whole stream once checked. Settles the call on
        every way out, and raises what the caller is told."""
        chunks: list[str] = []
        try:
            async with aclosing(provider_stream()) as stream:
                async for chunk_str in stream:
                    chunks.append(chunk_str)
                    read(chunk_str)
            events, checked = await checked_chat_stream(chunks, scanner)
        except AnswerBlocked as e:
            refusal = e
            settlement = settle(_BLOCKED, status_code=e.status_code)
        except VertexRequestError as e:  # before it was sent
            refusal = e
            settlement = _release_call(org_id, estimated_cost)
        except Exception as e:
            logger.error(f"Stream error: {about(e)}")
            timed_out = is_provider_timeout(e)
            refusal = _provider_failure(timed_out)
            settlement = settle(
                count_failed_part(timed_out, bool(chunks)), status_code=504 if timed_out else 500,
            )
        except BaseException:
            if not usage.billed:
                count_streamed_part()
            log_disconnect()
            await _finish_detached(settle({"client_aborted": True}))
            raise
        else:
            refusal = None
            first = checked[min(checked)] if checked else None
            settlement = settle(None, response_text=(_response_text(first) or None) if capture_response else None)
        # Outside the except: the provider's error, which can quote the answer,
        # is not the context of what is raised.
        await _finish_detached(settlement)
        if refusal:
            raise refusal
        return events

    def count_failed_part(timed_out: bool, has_begun: bool) -> Optional[dict]:
        """Charge what the provider streamed before it failed, which nobody
        gets to see, and at least what an unstreamed call would be charged."""
        if usage.billed:
            return None
        least, metadata = _failed_call_cost(timed_out, estimated_cost)
        if has_begun:
            count_streamed_part()
            metadata = {**(metadata or {}), "cost_estimated": True}
        usage.cost = max(usage.cost, least)
        return metadata

    if scanner:
        return await respond(_collect(), _error_event, request)
    return _AccountedStream(_stream_generator(), _if_never_started, media_type="text/event-stream")


_STREAM_FAILED = f"data: {json.dumps({'error': 'LLM provider stream failed'})}\n\n"


def _error_event(error: Exception) -> str:
    """The last event of a stream that began while its answer was collected."""
    if isinstance(error, AnswerBlocked):
        return f"data: {json.dumps({'error': error.detail})}\n\n"
    return _STREAM_FAILED


def _provider_failure(timed_out: bool) -> HTTPException:
    if timed_out:
        return HTTPException(status_code=504, detail="LLM provider timed out")
    return HTTPException(status_code=502, detail="LLM provider request failed")


class _AccountedStream(StreamingResponse):
    """A streaming response that settles its call even when the client leaves
    before the body generator first runs. Starlette then never starts the
    generator (it is cancelled, or the first send fails), so the generator's
    own finally, which settles every other stream, never runs."""

    def __init__(self, content, if_never_started, **kwargs) -> None:
        super().__init__(content, **kwargs)
        self._if_never_started = if_never_started

    async def __call__(self, scope, receive, send) -> None:
        try:
            await super().__call__(scope, receive, send)
        finally:
            await self._if_never_started()


def _token_count(value, fallback: int) -> int:
    """A usage token count, or `fallback` when it is missing or not a whole number."""
    count = whole_tokens(value)
    return fallback if count is None else count


# ─── Embeddings ──────────────────────────────────────────────────────────────

@router.post("/v1/embeddings")
async def proxy_embeddings(request: Request, body: ProxyEmbeddingRequest):
    """OpenAI-compatible embeddings endpoint with virtual key auth."""
    vk = await _extract_virtual_key(request)
    vk["call_tags"] = _call_tags(vk, body)
    org_id = vk["organization_id"]
    agent_run_id = extract_run_id(request)
    agent_run_path = extract_agent_path(request)

    endpoint = await _endpoint_for(vk, body.model)

    # Rate limit
    await enforce_rate_limits(endpoint, vk)

    # Guardrails on embedding input
    input_texts = body.input if isinstance(body.input, list) else [body.input]
    scanned_texts = []
    for text_item in input_texts:
        scanned = await run_guardrails(
            org_id, [{"role": "user", "content": text_item}], endpoint["id"],
        )
        scanned_texts.append(scanned[0].get("content", text_item))

    if endpoint.get("vertex"):
        check_embedding_input(endpoint["model"], scanned_texts)

    # Cost estimation + spend limits + budget
    embedded = [{"role": "user", "content": " ".join(scanned_texts)}]
    estimated_cost = estimate_endpoint_prompt_cost(endpoint, messages=embedded)
    await _reserve_call(
        vk, estimated_cost, estimate_endpoint_tokens(endpoint, embedded, 0),
        "Budget limit exceeded",
    )

    start_time = time.time()
    answered = False

    try:
        result = await embedding(
            model=endpoint["model"],
            input_text=scanned_texts if isinstance(body.input, list) else scanned_texts[0],
            api_key=endpoint["decrypted_key"],
            api_base=endpoint.get("api_base"),
            vertex=endpoint.get("vertex"),
        )
        answered = True

        latency_ms = int((time.time() - start_time) * 1000)
        openai_body = result["response"]
        usage = openai_body.get("usage") or {}
        cost = result.get("cost_usd", 0)

        await _settle(
            estimated_cost,
            organization_id=org_id, endpoint_id=endpoint["id"],
            virtual_key_id=vk["id"], provider=endpoint["provider"],
            model=result.get("model", endpoint["model"]),
            prompt_tokens=usage.get("prompt_tokens", 0), completion_tokens=0,
            total_tokens=usage.get("total_tokens", 0),
            cost_usd=cost, latency_ms=latency_ms,
            metadata=_spend_metadata(vk),
            agent_run_id=agent_run_id, agent_run_path=agent_run_path,
        )

        return JSONResponse(content=openai_body)

    except Exception as e:
        latency_ms = int((time.time() - start_time) * 1000)
        timed_out = is_provider_timeout(e)
        failed_cost, failed_metadata = _failed_call_cost(timed_out, estimated_cost)
        await _settle(
            estimated_cost,
            organization_id=org_id, endpoint_id=endpoint["id"],
            virtual_key_id=vk["id"], provider=endpoint["provider"],
            model=endpoint["model"], prompt_tokens=0, completion_tokens=0,
            total_tokens=0, cost_usd=failed_cost, latency_ms=latency_ms,
            status_code=504 if timed_out else 500,
            metadata=_spend_metadata(vk, failed_metadata),
            agent_run_id=agent_run_id, agent_run_path=agent_run_path,
        )
        about = error_for_log(
            e, await prompt_text_hidden(org_id), organization_id=org_id, endpoint_id=endpoint["id"],
        )
        logger.error(f"Embedding error: {about}")
        if timed_out:
            raise HTTPException(status_code=504, detail="Embedding request timed out")
        raise HTTPException(status_code=502, detail="Embedding request failed")

    except BaseException:
        # Cancelled while waiting for the provider.
        if not answered:
            await _settle_cancelled(estimated_cost, start_time, org_id, vk, endpoint, agent_run_id=agent_run_id, agent_run_path=agent_run_path)
        raise


# ─── Models List ─────────────────────────────────────────────────────────────

@router.get("/v1/models")
async def list_models_for_key(request: Request):
    """List the endpoint slugs this virtual key can actually call.

    Applies the same checks as POST /v1/chat/completions: the key's endpoint
    allowlist, an active endpoint with an active provider key, and the key's
    model/provider ACLs. Anthropic's clients, known by the version they send, get
    the endpoints that answer /v1/messages. Every entry has the fields of both formats.
    """
    vk = await _extract_virtual_key(request)
    from database.db import get_db
    from sqlalchemy import text as sql_text

    allowed = vk.get("allowed_endpoint_ids") or []
    async with get_db() as db:
        result = await db.execute(
            # nosemgrep: python.sqlalchemy.security.audit.avoid-sqlalchemy-text.avoid-sqlalchemy-text
            sql_text("""
                SELECT e.id, e.slug, e.display_name, e.provider, e.model, e.created_at, k.api_base
                FROM ai_gateway_endpoints e
                JOIN ai_gateway_api_keys k ON e.api_key_id = k.id AND k.organization_id = e.organization_id
                WHERE e.organization_id = :org_id
                  AND e.is_active = true
                  AND k.is_active = true
                ORDER BY e.display_name
            """),
            {"org_id": vk["organization_id"]},
        )
        endpoints = [dict(r) for r in result.mappings().fetchall()]

    anthropic_client = "anthropic-version" in request.headers
    callable_endpoints = []
    for endpoint in endpoints:
        if allowed and endpoint["id"] not in allowed:
            continue
        if anthropic_client and not serves_messages(endpoint):
            continue
        try:
            enforce_model_provider_acls(vk, endpoint)
        except ValueError:
            continue
        callable_endpoints.append(endpoint)

    return {
        "object": "list",
        "data": [
            {
                "id": e["slug"], "object": "model", "owned_by": e["provider"],
                "type": "model", "display_name": e["display_name"], "created_at": e["created_at"],
            }
            for e in callable_endpoints
        ],
        "has_more": False,
        "first_id": callable_endpoints[0]["slug"] if callable_endpoints else None,
        "last_id": callable_endpoints[-1]["slug"] if callable_endpoints else None,
    }
