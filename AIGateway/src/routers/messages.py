"""
POST /v1/messages: Anthropic's Messages API with a virtual key, for clients that
speak only that format.

    client = Anthropic(base_url="https://gateway.company.com", api_key="sk-vw-xxx")

The rules are those of /v1/chat/completions, applied by the same code. Only
Claude models can be called, at Anthropic or on Vertex AI.
"""

import asyncio
import json
import logging
import time
from contextlib import suppress
from dataclasses import dataclass
from typing import Any, Optional

from fastapi import APIRouter, HTTPException, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from pydantic import BaseModel, ConfigDict, Field
from starlette.exceptions import HTTPException as StarletteHTTPException

from routers import proxy
from services import messages_service, prompt_log, raw_prompt_writer
from services.cost_service import count_text_tokens, failed_call_cost, price_of
from services.detached import finish_detached
from services.messages_service import MessagesCallError, cost_of, prompt_tokens, serves_messages
from services.prompt_errors import PromptRoute
from services.prompt_log import PromptLog
from utils.agent_path import extract_agent_path
from utils.agent_run_id import extract_run_id
from utils.error_text import error_for_log
from utils.messages_format import (
    MODEL_PARAMS, Prompt, StreamedAnswer, as_chat_message, check_request, countable, error_body,
    forwarded_headers, scan,
)
from utils.vertex import VertexRequestError, check_messages

logger = logging.getLogger("uvicorn")

# Closing the connection to the provider must not hold up the accounting for longer
CLOSE_SECONDS = 5
# About the speed of the faster Claude models
THINKING_TOKENS_PER_SECOND = 150


class MessagesRoute(PromptRoute):
    """Answers errors in the form the clients of this format read."""

    def get_route_handler(self):
        handler = super().get_route_handler()

        async def handle(request):
            try:
                return await handler(request)
            except StarletteHTTPException as e:
                message = e.detail if isinstance(e.detail, str) else json.dumps(e.detail)
                return JSONResponse(error_body(e.status_code, message), e.status_code, headers=e.headers)
            except RequestValidationError as e:
                # Not what was sent, which can be a prompt
                problems = [f"{'.'.join(str(at) for at in p['loc'][1:])}: {p['msg']}" for p in e.errors()[:5]]
                return JSONResponse(error_body(400, "; ".join(problems)), 400)

        return handle


router = APIRouter(route_class=MessagesRoute)


class MessagesRequest(BaseModel):
    """The fields the gateway reads. The provider checks the rest."""

    model_config = ConfigDict(extra="allow")

    model: str  # endpoint slug
    messages: list[dict[str, Any]] = Field(min_length=1)
    max_tokens: Optional[int] = Field(default=None, ge=0, le=1_000_000)
    system: Optional[str | list[dict[str, Any]]] = None
    tools: Optional[list[dict[str, Any]]] = None
    metadata: Optional[dict[str, Any]] = None
    stream: bool = False


@dataclass
class _Call:
    """One request on its way through the endpoints that may answer it."""

    vk: dict
    endpoint: dict
    estimated_cost: float  # still reserved on the budget; 0 once an attempt was settled
    prompt_tokens: int
    log: PromptLog
    capture_response: bool
    agent_run_id: Optional[str]
    agent_run_path: Optional[str]
    start_time: float = 0.0

    async def settle(self, *, tokens: tuple[int, int] = (0, 0), cost: float = 0.0, extra: Optional[dict] = None,
                     model: Optional[str] = None, answer: Optional[list] = None, **spend) -> None:
        await proxy._settle(
            self.estimated_cost,
            organization_id=self.vk["organization_id"], endpoint_id=self.endpoint["id"],
            virtual_key_id=self.vk["id"], provider=self.endpoint["provider"],
            model=model or self.endpoint["model"],
            prompt_tokens=tokens[0], completion_tokens=tokens[1], total_tokens=sum(tokens),
            cost_usd=cost, latency_ms=int((time.time() - self.start_time) * 1000),
            metadata=proxy._spend_metadata(self.vk, extra, self.log),
            agent_run_id=self.agent_run_id, agent_run_path=self.agent_run_path,
            response_text=proxy._response_text(as_chat_message(answer))
            if answer is not None and self.capture_response else None,
            **spend,
        )

    def about(self, error: Exception) -> str:
        return error_for_log(
            error, self.log.ref is not None,
            organization_id=self.vk["organization_id"], endpoint_id=self.endpoint["id"],
        )


@router.post("/v1/messages")
async def create_message(request: Request, body: MessagesRequest):
    vk = await proxy._extract_virtual_key(request)
    org_id = vk["organization_id"]
    given = {**(body.model_extra or {}), "messages": body.messages, "system": body.system, "tools": body.tools}
    check_request(given)
    vk["call_tags"] = proxy._call_tags(vk, proxy.CallAttribution(user=_end_user(request, body)))
    agent_run_id = extract_run_id(request)

    guardrail_config = await proxy.get_guardrail_config(org_id)
    guardrail_settings = guardrail_config[1]

    endpoint = await proxy._endpoint_for(vk, body.model)
    if not serves_messages(endpoint):
        raise HTTPException(
            status_code=400,
            detail=f"The endpoint '{body.model}' does not support /v1/messages, which serves Claude models on an "
                   "Anthropic or Google Vertex AI key. Use /v1/chat/completions",
        )
    await proxy.enforce_rate_limits(endpoint, vk)

    prompt = Prompt(body.system, body.messages)
    params = _params(given, body.max_tokens, endpoint)
    counted, estimated_cost = await _estimate(endpoint, prompt, params)
    await proxy._reserve_call(
        vk, estimated_cost, counted + params["max_tokens"], "Organization budget limit exceeded",
    )
    # A call that ends in here never reached the provider: its estimate is given back
    try:
        original = raw_prompt_writer.capture(
            guardrail_settings, organization_id=org_id, source="api", messages=prompt.as_messages(),
            endpoint_id=endpoint["id"], model=endpoint["model"], virtual_key_id=vk["id"], agent_run_id=agent_run_id,
        )
        scanned = await prompt_log.keep_original(original, scan(
            prompt, lambda messages: proxy.run_guardrails(org_id, messages, endpoint["id"], config=guardrail_config),
        ))
        log = prompt_log.start(
            original, scanned.as_messages(), guardrail_config, bool(guardrail_settings.get("log_request_body")),
        )
    except BaseException:
        await proxy._release_call(org_id, estimated_cost)
        raise

    call = _Call(
        vk, endpoint, estimated_cost, counted, log, bool(guardrail_settings.get("log_response_body")),
        agent_run_id, extract_agent_path(request),
    )
    answer = await _send(call, scanned.with_system(endpoint.get("system_prompt")), params, request.headers, body.stream)
    if body.stream:
        return _streamed(call, answer, params)

    usage = messages_service.billed(answer.get("usage"))
    await call.settle(
        tokens=(prompt_tokens(usage), messages_service.output_tokens(usage)), cost=cost_of(call.endpoint, usage),
        model=answer.get("model"), answer=answer.get("content") or [], request_messages=log.request_messages,
    )
    return JSONResponse(answer)


def _end_user(request: Request, body: MessagesRequest) -> Optional[str]:
    """metadata.user_id, except Claude Code's: that is another name for the session."""
    user = (body.metadata or {}).get("user_id")
    return user if isinstance(user, str) and "x-claude-code-session-id" not in request.headers else None


def _params(given: dict, max_tokens: Optional[int], endpoint: dict) -> dict:
    """What goes to the provider besides the prompt. Fields that are not listed are left out."""
    params = {name: given[name] for name in MODEL_PARAMS if given.get(name) is not None}
    params["max_tokens"] = max_tokens if max_tokens is not None else endpoint.get("max_tokens") or 4096
    # The provider refuses a temperature next to either of these
    if endpoint.get("temperature") is not None and not params.keys() & {"temperature", "top_p", "thinking"}:
        params["temperature"] = endpoint["temperature"]
    return params


async def _estimate(endpoint: dict, prompt: Prompt, params: dict) -> tuple[int, float]:
    """(prompt tokens, the most the call can cost), counted beside the other requests."""
    def count() -> tuple[int, float]:
        text, files = countable(prompt)
        tokens = files + count_text_tokens(endpoint["model"], text, params.get("tools"))
        return tokens, price_of(endpoint["model"], tokens, params["max_tokens"])

    return await asyncio.to_thread(count)


async def _send(call: _Call, prompt: Prompt, params: dict, headers, stream: bool) -> Any:
    """The answer of the endpoint, or of the first fallback that gives one. Every
    attempt that fails is settled; the caller settles the one that answers."""
    org_id = call.vk["organization_id"]
    for attempt in range(proxy.MAX_FALLBACK_DEPTH + 1):
        vertex = bool(call.endpoint.get("vertex"))
        call.start_time = time.time()
        try:
            if vertex:
                check_messages(prompt.sources())
            # A copy: LiteLLM may change what it is given, and a fallback needs it as it was
            return await messages_service.send(
                call.endpoint, prompt.copy(), params, forwarded_headers(headers, vertex), stream,
            )
        except VertexRequestError:
            await proxy._release_call(org_id, call.estimated_cost)
            raise
        except MessagesCallError as e:
            error = e
        except BaseException:
            await proxy._settle_cancelled(
                call.estimated_cost, call.start_time, org_id, call.vk, call.endpoint,
                agent_run_id=call.agent_run_id, agent_run_path=call.agent_run_path, log=call.log,
            )
            raise

        cost, extra = failed_call_cost(error.timed_out, call.estimated_cost)
        await call.settle(cost=cost, extra=extra, status_code=error.status_code)
        call.estimated_cost = 0
        fallback = None
        if not error.callers_fault and attempt < proxy.MAX_FALLBACK_DEPTH:
            fallback = await _fallback(call.vk, call.endpoint)
        if fallback is None:
            break
        logger.info(f"Falling back to {fallback['slug']} (depth {attempt + 1})")
        call.endpoint = fallback

    logger.error(f"LLM provider error: {call.about(error)}")
    raise HTTPException(
        status_code=error.status_code, detail=error.message,
        headers={"retry-after": error.retry_after} if error.retry_after else None,
    )


async def _fallback(vk: dict, endpoint: dict) -> Optional[dict]:
    if not endpoint.get("fallback_endpoint_id"):
        return None
    fallback = await proxy.resolve_endpoint_by_id(vk["organization_id"], endpoint["fallback_endpoint_id"])
    usable = fallback and serves_messages(fallback) and proxy._key_may_use(vk, fallback)
    return fallback if usable else None


def _written_tokens(call: _Call, answer: StreamedAnswer, thinking_seconds: float, max_tokens: int) -> int:
    """The output to charge for when the provider's last count never came. Of the
    model's thinking the stream shows a part or nothing, so it counts by its time."""
    model = call.endpoint["model"]
    thinking = max(
        count_text_tokens(model, answer.written(thinking=True)), int(thinking_seconds * THINKING_TOKENS_PER_SECOND),
    )
    counted = min(max_tokens, count_text_tokens(model, answer.written(thinking=False)) + thinking)
    return max(counted, messages_service.output_tokens(answer.usage))


def _streamed(call: _Call, provider_stream, params: dict) -> proxy._AccountedStream:
    """The provider's events as they come, and the accounting when they end."""
    thinking = params.get("thinking")
    answer = StreamedAnswer(thinks=isinstance(thinking, dict) and thinking.get("type") in ("enabled", "adaptive"))
    started = False

    async def finish(client_left: bool) -> None:
        thought = answer.thinking_seconds(client_left)  # before the wait below
        with suppress(Exception):
            await asyncio.wait_for(provider_stream.aclose(), CLOSE_SECONDS)
        if answer.failed and not answer.begun:
            await call.settle(status_code=answer.error_status, request_messages=call.log.request_messages)
            return
        usage, extra = answer.usage, None
        if not answer.counted:
            # The last counts never came. The provider bills the prompt and what it wrote so far.
            extra = {"client_aborted": True} if client_left else {"cost_estimated": True}
            written = await asyncio.to_thread(_written_tokens, call, answer, thought, params["max_tokens"])
            usage = {**(usage if answer.begun else {"input_tokens": call.prompt_tokens}), "output_tokens": written}
        usage = messages_service.billed(usage)
        await call.settle(
            tokens=(prompt_tokens(usage), messages_service.output_tokens(usage)), cost=cost_of(call.endpoint, usage),
            extra=extra, model=answer.model, answer=answer.blocks(), request_messages=call.log.request_messages,
        )

    async def events():
        nonlocal started
        started = True
        client_left = True
        try:
            async for chunk in provider_stream:
                if ready := answer.feed(chunk):
                    yield ready
            if ready := answer.rest():
                yield ready
            client_left = False
            if answer.failed:
                logger.error(f"Stream error: {call.about(Exception(answer.error))}")
            if not (answer.completed or answer.failed):
                # LiteLLM ends the stream like any other when the connection is cut
                logger.error("Stream error: the provider's answer broke off")
                yield _error_event()
        except Exception as e:
            client_left = False
            logger.error(f"Stream error: {call.about(e)}")
            yield _error_event()
        finally:
            await finish_detached(finish(client_left))

    async def if_never_started() -> None:
        if not started:
            await finish_detached(finish(client_left=True))

    return proxy._AccountedStream(events(), if_never_started, media_type="text/event-stream")


def _error_event() -> bytes:
    # The line breaks end whatever was cut off
    return f"\n\nevent: error\ndata: {json.dumps(error_body(500, 'LLM provider stream failed'))}\n\n".encode()
