import asyncio
import json
import logging
from contextlib import contextmanager
from decimal import Decimal
from typing import Any, AsyncIterator, Awaitable, Sequence

import httpx
import litellm
from fastapi import HTTPException
from openai import AsyncOpenAI

from config import settings
from services import litellm_network
from services.cost_service import _safe_cost, calculate_stream_cost, tool_definitions, whole_tokens
from utils.error_text import error_type, refused_before_answering
from utils.safe_outbound_url import BlockedAddressError, UnsafeOutboundUrlError
from utils.vertex import (
    VERTEX_PROVIDER,
    VertexConfigError,
    check_embedding_input,
    check_messages,
    is_free_model,
    is_vertex_model,
    region_problem,
    resolves_to_vertex,
    safe_error_text,
    takes_one_embedding_input,
)

logger = logging.getLogger("uvicorn")

# Calls at a time for an embedding request that is split into one call per input
EMBEDDING_CONCURRENCY = 5


class ProviderCallError(Exception):
    """The provider call itself failed; `cause` is LiteLLM's exception (or whatever it raised)."""

    def __init__(self, cause: Exception):
        super().__init__(str(cause))
        self.cause = cause


class _UnquotedError(ProviderCallError):
    """The failure of a provider whose answer was to be checked. Its text can
    quote that answer, so it is kept only when there is none: the provider
    refused the call first, or it was never sent."""

    def __init__(self, error: Exception, has_begun: bool):
        cause = error.cause if isinstance(error, ProviderCallError) else error
        super().__init__(cause)
        # The text of a VertexCallError is that of the error it was raised for
        provider_error = cause.__context__ or cause if isinstance(cause, VertexCallError) else cause
        if has_begun or not (isinstance(cause, (VertexConfigError, UnsafeOutboundUrlError)) or refused_before_answering(provider_error)):
            self.args = (f"The model provider failed ({error_type(cause)}).",)


async def unquoted(call: Awaitable, chunks: Sequence[str] = ()) -> Any:
    """What a provider call returns, for an answer that must be checked. A failure
    is raised without the text, and without the errors it came from. chunks: what
    the call streamed, as it adds to them."""
    try:
        return await call
    except HTTPException:  # the gateway's own
        raise
    except Exception as e:
        failure = _UnquotedError(e, bool(chunks))
    raise failure  # outside the except, or the provider's error would be its context


# The parameters a caller may add to a chat call: what the model should do, never
# where the call goes. LiteLLM takes hundreds of other arguments, and some of them
# (fallbacks, model_list, context_window_fallback_dict, base_url) add a second
# call or change its model, address or credentials, past the checks made here.
# So this is a list of what is allowed, and a new LiteLLM argument stays refused.
MODEL_PARAMS = frozenset({
    "temperature", "top_p", "top_k", "min_p", "n", "stop", "seed",
    "max_tokens", "max_completion_tokens",
    "presence_penalty", "frequency_penalty", "repetition_penalty",
    "logit_bias", "logprobs", "top_logprobs",
    "response_format", "reasoning_effort", "thinking", "verbosity",
    "modalities", "audio", "prediction", "web_search_options",
    "tools", "tool_choice", "parallel_tool_calls", "functions", "function_call",
    "user", "safety_identifier", "service_tier", "store",
    "prompt_cache_key", "prompt_cache_retention", "safety_settings",
})


class UnsupportedParameterError(ValueError):
    """A call parameter outside MODEL_PARAMS. The message is safe to show."""


class VertexCallError(Exception):
    """A failed Vertex AI call, with an error text free of key material."""


# Only what a provider call raises. The builtin TimeoutError is left out on
# purpose: a database or cache timeout after a successful call must not read
# as the provider timing out (_within_deadline raises litellm.Timeout).
_TIMEOUT_ERRORS = (litellm.Timeout, httpx.TimeoutException)


def is_provider_timeout(error: Exception) -> bool:
    """True when a provider call failed because the provider took too long."""
    cause = error.cause if isinstance(error, ProviderCallError) else error
    return isinstance(cause, _TIMEOUT_ERRORS)


def refused_address_message(error: Exception) -> str | None:
    """What a caller is told when the call was refused for its address or for a
    redirect, or None for any other failure. It does not name the address."""
    cause = error.cause if isinstance(error, ProviderCallError) else error
    if isinstance(cause, BlockedAddressError):
        return litellm_network.ADDRESS_OF_SERVER
    return str(cause) if isinstance(cause, UnsafeOutboundUrlError) else None


async def _within_deadline(call, model: str):
    """Await a non-streamed provider call, but no longer than the timeout.

    LiteLLM gets the same timeout, but the HTTP client applies it to each
    read, so a server that sends a byte now and then would never trip it.
    """
    seconds = settings.llm_request_timeout_seconds
    try:
        return await asyncio.wait_for(call, timeout=seconds)
    except asyncio.TimeoutError as exc:
        raise litellm.Timeout(
            message=f"The provider did not answer within {seconds:g} seconds",
            model=model,
            llm_provider=model.split("/", 1)[0] if "/" in model else "",
        ) from exc


def _custom_server(model: str, api_key: str, api_base: str, client: AsyncOpenAI) -> dict:
    """Routing kwargs for a custom OpenAI-compatible server.

    The stored model is sent as "openai/<model>" (so "openai/gpt-oss-20b"
    becomes "openai/openai/gpt-oss-20b"): LiteLLM strips the first segment as
    the provider and passes the rest to the server unchanged. A keyless
    server still needs a non-empty key for the OpenAI client.
    """
    return {
        "model": f"openai/{model}",
        "api_key": api_key or "none",
        "api_base": api_base,
        "client": client,
    }


def _vertex_route(model: str, vertex: dict) -> dict:
    """Routing kwargs for Google Vertex AI (a resolved endpoint's `vertex`).

    There is no api_key: LiteLLM exchanges the service account key for a token
    and renews it, or uses the gateway's own Google Cloud identity when no
    credentials are given.
    """
    if not is_vertex_model(model):
        # LiteLLM would look for another provider's key in the environment
        raise VertexConfigError(f"The model {model} cannot be used with a Google Vertex AI key.")
    problem = region_problem(model, vertex["location"])
    if problem:
        raise VertexConfigError(problem)
    route = {
        "model": model,
        "vertex_project": vertex["project"],
        "vertex_location": vertex["location"],
    }
    if vertex["credentials"] is not None:
        route["vertex_credentials"] = vertex["credentials"]
    return route


def _provider_route(
    model: str, api_key: str, api_base: str | None, client: AsyncOpenAI | None, vertex: dict | None,
) -> dict:
    """The model and credential kwargs of a provider call.

    A model LiteLLM would send to Vertex AI is refused without a Vertex key:
    it would go out under the gateway's own Google Cloud identity.
    """
    if client is not None:
        return _custom_server(model, api_key, api_base, client)
    if vertex is not None:
        return _vertex_route(model, vertex)
    if resolves_to_vertex(model):
        raise VertexConfigError(f"The model {model} needs a Google Vertex AI key.")
    return {"model": model, "api_key": api_key}


async def check_models(models: list[str], api_base: str | None) -> None:
    """Refuse a model name that leads LiteLLM to an address (see litellm_network)."""
    if not api_base:
        for model in models:
            await litellm_network.check_model_address(model)


def check_model_params(params: dict) -> None:
    """Refuse a parameter that is not in MODEL_PARAMS."""
    refused = sorted(str(name) for name in params if name not in MODEL_PARAMS)
    if refused:
        raise UnsupportedParameterError(f"Unsupported model parameters: {', '.join(refused)}")


def _model_params(kwargs: dict, extra_params: dict | None) -> dict:
    """The model parameters of a call, checked; extra_params win over the named ones."""
    params = {**kwargs, **(extra_params or {})}
    check_model_params(params)
    return _plain_numbers(params)


@contextmanager
def _call_errors(model: str, vertex: dict | None):
    """Replace what some failed calls raise. A refused address is raised as that,
    not as the connection error LiteLLM makes of it. A Vertex AI failure loses its
    text and the exceptions it came from, which could carry the private key into a
    log or a response."""
    try:
        yield
    except Exception as exc:
        refusal = litellm_network.refusal_of(exc)
        if refusal is not None:
            raise refusal from None
        if vertex is None:
            raise
        if isinstance(exc, _TIMEOUT_ERRORS):
            raise litellm.Timeout(
                message="The provider did not answer in time", model=model, llm_provider=VERTEX_PROVIDER,
            ) from None
        raise VertexCallError(safe_error_text(str(exc), vertex["credentials"])) from None


def _response_cost(response, model: str, vertex: dict | None) -> float:
    """LiteLLM's price of a response; raises when it has none.

    A Vertex response names its model in a form LiteLLM cannot always price
    (a dated Claude model), so there the endpoint's own name is given.
    """
    if vertex is None:
        return litellm.completion_cost(completion_response=response)
    return litellm.completion_cost(completion_response=response, model=model)


def _warn_if_unpriced(model: str, vertex: dict | None, cost: float) -> None:
    """Log a Vertex call recorded as $0, unless LiteLLM lists its model as free.

    Call it once, with the cost that is recorded.
    """
    if vertex is not None and not cost and not is_free_model(model):
        logger.warning("No price for the Vertex AI model %s: its cost is recorded as $0", model)


def _plain_numbers(kwargs: dict) -> dict:
    """
    The provider-call parameters with every Decimal as a float. An endpoint's
    default temperature comes from a NUMERIC column as a Decimal, and LiteLLM
    puts the parameters in a JSON request body, which cannot hold a Decimal.
    """
    return {k: float(v) if isinstance(v, Decimal) else v for k, v in kwargs.items()}


async def chat_completion(
    model: str,
    messages: list[dict],
    api_key: str,
    num_retries: int = 0,
    fallback_models: list[str] | None = None,
    api_base: str | None = None,
    vertex: dict | None = None,
    extra_params: dict | None = None,
    **kwargs,
) -> dict:
    """
    Call any LLM provider via LiteLLM SDK.

    With api_base (a custom OpenAI-compatible server) the call goes to that
    base URL and costs $0; without it the LiteLLM kwargs carry no api_base.
    With vertex (a resolved endpoint's project, region and credentials) it goes
    to Google Vertex AI; api_key is not used.
    kwargs and extra_params (a caller's own dict) may only hold MODEL_PARAMS.

    Returns:
        {
            "response": <OpenAI-format ModelResponse>,
            "cost_usd": 0.00042,
            "provider": "openai",
            "model": "gpt-4o",
            "usage": {"prompt_tokens": 10, "completion_tokens": 20, "total_tokens": 30}
        }
    """
    if vertex is not None:
        check_messages(messages)
    params = _model_params(kwargs, extra_params)
    call_kwargs = {
        "messages": messages,
        "num_retries": num_retries,
        "timeout": settings.llm_request_timeout_seconds,
        # Silently drop any parameters the target model does not support
        # (e.g. temperature for o1/o3 reasoning models, max_tokens for some providers).
        "drop_params": True,
        **params,
    }
    try:
        await check_models([model, *(fallback_models or [])], api_base)
    except UnsafeOutboundUrlError as exc:
        raise ProviderCallError(exc) from exc
    client = litellm_network.custom_server_client(api_key, api_base) if api_base else None
    try:
        call_kwargs.update(_provider_route(model, api_key, api_base, client, vertex))
        if fallback_models:
            call_kwargs["fallbacks"] = [
                _provider_route(m, api_key, api_base, client, vertex) for m in fallback_models
            ]
    except VertexConfigError as exc:
        raise ProviderCallError(exc) from exc

    # Only the provider call counts as a provider failure; a bug in the bookkeeping below
    # must surface as the gateway's own error
    try:
        with _call_errors(model, vertex), litellm_network.only_client(client):
            response = await _within_deadline(litellm.acompletion(**call_kwargs), model)
    except Exception as exc:
        raise ProviderCallError(exc) from exc
    finally:
        if client is not None:
            await client.close()

    if api_base:
        # A self-hosted server has no LiteLLM price, and a served name that
        # matches a hosted one (gpt-4o-mini) must not borrow its price.
        cost = 0.0
    else:
        try:
            cost = _response_cost(response, model, vertex)
        except Exception:
            # Model not in LiteLLM cost DB (e.g., OpenRouter models) — use upstream cost if available
            cost = getattr(response, "_hidden_params", {}).get("response_cost") or 0.0

    # completion_cost can return NaN (not raise) for models it can't price.
    cost = _safe_cost(cost)
    _warn_if_unpriced(model, vertex, cost)
    result = response.model_dump()
    result["cost_usd"] = cost
    result["usage"] = {
        "prompt_tokens": response.usage.prompt_tokens,
        "completion_tokens": response.usage.completion_tokens,
        "total_tokens": response.usage.total_tokens,
    }
    return result


async def _embed_batches(batches: list, call_kwargs: dict) -> list:
    """LiteLLM's response to each batch, in order. The first failure cancels the other calls."""
    slots = asyncio.Semaphore(EMBEDDING_CONCURRENCY)

    async def embed(batch):
        async with slots:
            return await litellm.aembedding(input=batch, **call_kwargs)

    failure = None
    try:
        async with asyncio.TaskGroup() as group:
            tasks = [group.create_task(embed(batch)) for batch in batches]
    except ExceptionGroup as failed:
        failure = failed.exceptions[0]
    if failure is not None:
        raise failure  # outside the except, so that it keeps what it came from
    return [task.result() for task in tasks]


def _merged_embeddings(bodies: list[dict]) -> dict:
    """One OpenAI embeddings body for calls that held one input each."""
    first, *others = bodies
    if not others:
        return first
    usage = {
        **first["usage"],
        **{name: sum(body["usage"][name] for body in bodies) for name in ("prompt_tokens", "total_tokens")},
        # Describes a single call
        "prompt_tokens_details": None,
    }
    data = [{**body["data"][0], "index": index} for index, body in enumerate(bodies)]
    return {**first, "data": data, "usage": usage}


async def embedding(
    model: str,
    input_text: list[str],
    api_key: str,
    api_base: str | None = None,
    vertex: dict | None = None,
) -> dict:
    if vertex is not None:
        check_embedding_input(model, input_text)
    await check_models([model], api_base)
    client = litellm_network.custom_server_client(api_key, api_base) if api_base else None
    # One call holds every input, unless the model takes one at a time
    split = vertex is not None and isinstance(input_text, list) and takes_one_embedding_input(model)
    batches = [[item] for item in input_text] if split and len(input_text) > 1 else [input_text]
    call_kwargs = {
        "timeout": settings.llm_request_timeout_seconds,
        **_provider_route(model, api_key, api_base, client, vertex),
    }
    try:
        with _call_errors(model, vertex), litellm_network.only_client(client):
            responses = await _within_deadline(_embed_batches(batches, call_kwargs), model)
    finally:
        if client is not None:
            await client.close()
    cost = 0.0
    if not api_base:
        try:
            cost = sum(_response_cost(response, model, vertex) for response in responses)
        except Exception:
            cost = 0.0
    cost = _safe_cost(cost)
    _warn_if_unpriced(model, vertex, cost)
    return {
        "response": _merged_embeddings([response.model_dump() for response in responses]),
        "cost_usd": cost,
        "model": model,
    }


def _text(value) -> str:
    """A streamed name or arguments fragment as text ("" when absent).

    Only feeds the fallback token count, so an odd value from an adapter is
    stringified rather than allowed to raise mid-stream.
    """
    if value is None:
        return ""
    return value if isinstance(value, str) else str(value)


async def stream_chat_completion(
    model: str,
    messages: list[dict],
    api_key: str,
    api_base: str | None = None,
    vertex: dict | None = None,
    extra_params: dict | None = None,
    **kwargs,
) -> AsyncIterator[str]:
    """
    Yields SSE-formatted chunks. The final chunk includes usage/cost.

    Handles two cases:
    1. Provider includes usage in stream (OpenAI with stream_options) -> use directly
    2. Provider doesn't (Anthropic, Gemini, etc.) -> count tokens on accumulated text

    With api_base (a custom OpenAI-compatible server) usage is still counted
    but the cost is always $0. stream_options is not sent there (some servers
    reject it), so usage comes from the server's own chunk or the estimate.

    With vertex the call goes to Google Vertex AI, and extra_params are checked,
    as in chat_completion.
    """
    if vertex is not None:
        check_messages(messages)
    params = _model_params(kwargs, extra_params)
    await check_models([model], api_base)
    client = litellm_network.custom_server_client(api_key, api_base) if api_base else None
    call_kwargs = dict(
        messages=messages,
        stream=True,
        stream_options={"include_usage": True},
        drop_params=True,
        # Per read for a stream: the wait for the first and for each next chunk.
        timeout=settings.llm_request_timeout_seconds,
        **params,
    )
    call_kwargs.update(_provider_route(model, api_key, api_base, client, vertex))
    if client is not None:
        del call_kwargs["stream_options"]
    try:
        with _call_errors(model, vertex):
            async for chunk in _stream_and_bill(model, messages, call_kwargs, api_base, vertex, params):
                yield chunk
    finally:
        if client is not None:
            await client.close()


async def _stream_and_bill(
    model: str,
    messages: list[dict],
    call_kwargs: dict,
    api_base: str | None,
    vertex: dict | None,
    kwargs: dict,
) -> AsyncIterator[str]:
    with litellm_network.only_client(call_kwargs.get("client")):
        response = await litellm.acompletion(**call_kwargs)

    last_chunk = None
    accumulated_text = ""

    async for chunk in response:
        last_chunk = chunk
        delta = chunk.choices[0].delta if chunk.choices else None
        if delta and delta.content:
            accumulated_text += delta.content
        # A tool-call answer has no content; its name and arguments are the
        # completion tokens, so they must count when the provider sends no usage.
        functions = [getattr(tc, "function", None) for tc in (getattr(delta, "tool_calls", None) or [])]
        functions.append(getattr(delta, "function_call", None))  # deprecated functions API
        for fn in functions:
            if fn is not None:
                accumulated_text += _text(getattr(fn, "name", None)) + _text(getattr(fn, "arguments", None))
        yield f"data: {json.dumps(chunk.model_dump())}\n\n"

    # Calculate cost: try from usage first, fall back to token counting
    cost = 0.0
    usage = None

    provider_usage = getattr(last_chunk, "usage", None) if last_chunk else None
    prompt_tokens = whole_tokens(getattr(provider_usage, "prompt_tokens", None))
    completion_tokens = whole_tokens(getattr(provider_usage, "completion_tokens", None))
    if prompt_tokens is not None and completion_tokens is not None and (prompt_tokens or completion_tokens):
        # The provider's counts are exact; keep them even when pricing fails.
        usage = {
            "prompt_tokens": prompt_tokens,
            "completion_tokens": completion_tokens,
            "total_tokens": prompt_tokens + completion_tokens,
        }
        if not api_base:
            try:
                # completion_cost can return NaN (not raise); _safe_cost coerces it.
                cost = _safe_cost(_response_cost(last_chunk, model, vertex))
            except Exception:
                pass
        if cost == 0.0 and not api_base:
            try:
                prompt_cost, completion_cost = litellm.cost_per_token(
                    model=model, prompt_tokens=prompt_tokens, completion_tokens=completion_tokens,
                )
                cost = _safe_cost(prompt_cost + completion_cost)
            except Exception:
                pass
    elif accumulated_text:
        # No usable provider counts (missing, partial, null or all zero): estimate them.
        cost, usage = calculate_stream_cost(
            model, messages, accumulated_text,
            tools=tool_definitions(kwargs),
        )
        if api_base:
            cost = 0.0  # the estimated counts stay; a custom server is never priced

    if usage:  # an empty stream costs nothing, priced or not
        _warn_if_unpriced(model, vertex, cost)
    yield f"data: {json.dumps({'cost_usd': cost, 'usage': usage})}\n\n"
    yield "data: [DONE]\n\n"
