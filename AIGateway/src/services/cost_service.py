import json
import math

import litellm
from typing import Optional


def _safe_cost(value: float) -> float:
    """
    Coerce a cost to a finite, non-negative float.

    LiteLLM's cost_per_token can return NaN (not raise) when a model's pricing
    is unknown — e.g. for a provider-prefixed model id it doesn't recognize.
    A NaN cost persisted to ai_gateway_spend_logs.cost_usd then breaks every
    SUM/AVG the spend dashboards run (COALESCE does not catch NaN), so we never
    let a non-finite cost leave this module.
    """
    if value is None or not math.isfinite(value) or value < 0:
        return 0.0
    return value


def tool_definitions(params: dict) -> Optional[list]:
    """Tool and legacy function definitions in a request; both count as prompt tokens."""
    defs = list(params.get("tools") or []) + list(params.get("functions") or [])
    return defs or None


def _approx_tokens(value) -> int:
    """About one token per four characters of the JSON form."""
    return len(json.dumps(value, default=str)) // 4


def _count_prompt_tokens(model: str, messages: list[dict], tools: Optional[list[dict]]) -> int:
    """Prompt tokens including tool definitions. Messages and tools come from
    the caller, so input the counter cannot handle must not zero the estimate
    (that would let the request through the budget check as free): fall back
    to a size-based count for whatever the counter rejects."""
    if tools:
        try:
            return litellm.token_counter(model=model, messages=messages, tools=tools)
        except Exception:
            pass
    try:
        message_tokens = litellm.token_counter(model=model, messages=messages)
    except Exception:
        message_tokens = _approx_tokens(messages)
    return message_tokens + (_approx_tokens(tools) if tools else 0)


def estimate_prompt_cost(
    model: str, messages: list[dict], max_tokens: int = 4096,
    tools: Optional[list[dict]] = None,
) -> float:
    """
    Estimate the maximum cost of a request BEFORE sending it.
    Used by Express for budget pre-reservation.

    Tool definitions count as prompt tokens; a request with many large tool
    schemas costs far more than its messages alone.

    Returns estimated max cost in USD (prompt cost + max possible completion cost).
    """
    try:
        return price_of(model, _count_prompt_tokens(model, messages, tools), max_tokens)
    except Exception:
        return 0.0


def price_of(model: str, prompt_tokens: int, completion_tokens: int) -> float:
    """The cost of so many tokens; 0.0 for a model without a known price."""
    try:
        return _safe_cost(sum(litellm.cost_per_token(
            model=model, prompt_tokens=prompt_tokens, completion_tokens=completion_tokens,
        )))
    except Exception:
        return 0.0


def count_text_tokens(model: str, text: str, tools: Optional[list[dict]] = None) -> int:
    """Tokens of a text, and of tool definitions in any provider's format."""
    try:
        tokens = litellm.token_counter(model=model, text=text)
    except Exception:
        tokens = len(text) // 4
    return tokens + (_approx_tokens(tools) if tools else 0)


def estimate_endpoint_tokens(
    endpoint: dict, messages: list[dict], max_tokens: int = 4096,
    tools: Optional[list[dict]] = None,
) -> int:
    """The most tokens a request can use: its prompt (tool definitions
    included) plus max_tokens. Spend limits reserve it before the call."""
    return _count_prompt_tokens(endpoint["model"], messages, tools) + max(0, int(max_tokens or 0))


def estimate_endpoint_prompt_cost(
    endpoint: dict, messages: list[dict], max_tokens: int = 4096,
    tools: Optional[list[dict]] = None,
) -> float:
    """estimate_prompt_cost for a resolved endpoint.

    An endpoint on a custom OpenAI-compatible server (its key has an
    api_base) is never priced, even when the server names a model LiteLLM
    knows, so it reserves nothing against the budget.
    """
    if endpoint.get("api_base"):
        return 0.0
    return estimate_prompt_cost(endpoint["model"], messages, max_tokens, tools)


def whole_tokens(value) -> Optional[int]:
    """A token count as a non-negative int (12.0 counts as 12), or None when
    it is missing or not a whole number."""
    if isinstance(value, bool):
        return None
    if isinstance(value, float) and value.is_integer():
        value = int(value)
    return value if isinstance(value, int) and value >= 0 else None


def calculate_stream_cost(
    model: str,
    prompt_messages: list[dict],
    accumulated_text: str,
    tools: Optional[list[dict]] = None,
) -> tuple[float, dict]:
    """
    Calculate cost after streaming completes, for providers that don't
    include usage in stream chunks (Anthropic, Gemini, Mistral, etc.).

    Returns (cost_usd, usage_dict).
    """
    prompt_tokens = _count_prompt_tokens(model, prompt_messages, tools)
    try:
        completion_tokens = litellm.token_counter(model=model, text=accumulated_text)
    except Exception:
        completion_tokens = len(accumulated_text or "") // 4
    usage = {
        "prompt_tokens": prompt_tokens,
        "completion_tokens": completion_tokens,
        "total_tokens": prompt_tokens + completion_tokens,
    }
    # A model without a known price still used these tokens: keep the counts
    # for the spend log and record the cost as 0.0.
    try:
        prompt_cost, completion_cost = litellm.cost_per_token(
            model=model,
            prompt_tokens=prompt_tokens,
            completion_tokens=completion_tokens,
        )
        return _safe_cost(prompt_cost + completion_cost), usage
    except Exception:
        return 0.0, usage


def failed_call_cost(timed_out: bool, estimated_cost: float) -> tuple[float, Optional[dict]]:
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


def failed_stream_cost(
    timed_out: bool, estimated_cost: float, streamed_cost: Optional[float],
) -> tuple[float, Optional[dict]]:
    """failed_call_cost of a stream that nobody got to see. streamed_cost: of the
    prompt and the part the provider streamed, None when nothing came."""
    least, metadata = failed_call_cost(timed_out, estimated_cost)
    if streamed_cost is None:
        return least, metadata
    return max(streamed_cost, least), {**(metadata or {}), "cost_estimated": True}


def validate_model(model: str) -> Optional[dict]:
    """
    Check if a model string is in LiteLLM's supported model list.
    Returns model info dict if valid, None if not.
    """
    try:
        info = litellm.get_model_info(model)
        return info
    except Exception:
        return None
