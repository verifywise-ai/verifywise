"""Calls to Claude models in Anthropic's Messages format, on an Anthropic or a
Google Vertex AI key. LiteLLM sends them on without changing their format."""

import re
from typing import Any, Optional

import litellm

from config import settings
from services.cost_service import _safe_cost, whole_tokens
from services.llm_service import (
    _TIMEOUT_ERRORS, _plain_numbers, _provider_route, _warn_if_unpriced, _within_deadline,
)
from utils.messages_format import Prompt, provider_error
from utils.vertex import VERTEX_PROVIDER, safe_error_text

# What the provider says about the request itself, or asks the client to wait for
_PASSED_ON = (400, 413, 429, 529)
# Their own texts name the organization's provider account and its limits
_FIXED_TEXTS = {429: "The LLM provider's rate limit was reached", 529: "The LLM provider is overloaded"}
_ABOUT_THE_ACCOUNT = re.compile(r"credit balance|billing|usage limit|spend limit|organization|workspace|account", re.I)
_PROMPT_COUNTS = ("input_tokens", "cache_creation_input_tokens", "cache_read_input_tokens")


class MessagesCallError(Exception):
    """A failed call. `message` is what the caller may see; the text of the error
    is the provider's, free of key material, for the log."""

    def __init__(
        self, text: str, status_code: int = 502, message: str = "LLM provider request failed",
        retry_after: Optional[str] = None, timed_out: bool = False,
    ):
        super().__init__(text)
        self.status_code = status_code
        self.message = message
        self.retry_after = retry_after
        self.timed_out = timed_out

    @property
    def callers_fault(self) -> bool:
        """Another endpoint would refuse the request too."""
        return self.status_code in (400, 413)


def serves_messages(endpoint: dict) -> bool:
    """Whether an endpoint can be called in this format: Claude at Anthropic or on Vertex AI."""
    if endpoint.get("api_base"):
        return False
    model = endpoint["model"]
    if model.startswith(f"{VERTEX_PROVIDER}/"):
        return model.startswith(f"{VERTEX_PROVIDER}/claude")
    try:
        return litellm.get_llm_provider(model)[1] == "anthropic"
    except Exception:
        return False


async def send(endpoint: dict, prompt: Prompt, params: dict, headers: dict, stream: bool) -> Any:
    """The answer as a dict, or with stream an iterator of the bytes the provider
    sends, once it has begun to answer. Raises MessagesCallError."""
    vertex = endpoint.get("vertex")
    try:
        call = dict(
            messages=prompt.messages,
            stream=stream,
            extra_headers=headers,
            drop_params=True,
            num_retries=0,
            # Per read for a stream: the wait for each next chunk
            timeout=settings.llm_request_timeout_seconds,
            # LiteLLM would otherwise answer some tools with servers of its own
            _skip_mcp_handler=True,
            **_plain_numbers(params),
            **_provider_route(endpoint["model"], endpoint["decrypted_key"], None, None, vertex),
        )
        if prompt.system:
            call["system"] = prompt.system
        return await _within_deadline(litellm.anthropic.messages.acreate(**call), endpoint["model"])
    except Exception as e:
        failure = _failure(e, vertex)
    # Outside the except block, so that the error with the key material is not its context
    raise failure


def _failure(error: Exception, vertex: Optional[dict]) -> MessagesCallError:
    if isinstance(error, _TIMEOUT_ERRORS):
        return MessagesCallError("The provider did not answer in time", 504, "LLM provider timed out", timed_out=True)
    text = str(error)
    if vertex is not None:
        text = safe_error_text(text, vertex["credentials"])
    found = provider_error(text)
    status = found[0] if found else getattr(error, "status_code", None)
    headers = getattr(error, "litellm_response_headers", None) or {}
    retry_after = headers.get("retry-after")
    if status == 429 or found and status in _FIXED_TEXTS:
        return MessagesCallError(text, status, _FIXED_TEXTS[status], retry_after)
    if found and status in _PASSED_ON and not _ABOUT_THE_ACCOUNT.search(found[1]):
        return MessagesCallError(text, status, found[1], retry_after)
    return MessagesCallError(text)


def billed(usage: Any) -> dict:
    """The usage with what the provider bills but leaves out of its totals: the
    passes that compact the conversation, listed in `iterations` only."""
    usage = dict(usage) if isinstance(usage, dict) else {}
    passes = usage.pop("iterations", None)
    for one in passes if isinstance(passes, list) else []:
        if isinstance(one, dict) and one.get("type") == "compaction":
            for name in (*_PROMPT_COUNTS, "output_tokens"):
                usage[name] = (whole_tokens(usage.get(name)) or 0) + (whole_tokens(one.get(name)) or 0)
    return usage


def prompt_tokens(usage: dict) -> int:
    """All tokens of the prompt; the format counts those from the cache apart."""
    return sum(whole_tokens(usage.get(name)) or 0 for name in _PROMPT_COUNTS)


def output_tokens(usage: dict) -> int:
    return whole_tokens(usage.get("output_tokens")) or 0


def cost_of(endpoint: dict, usage: dict) -> float:
    """The price of a call by the provider's own counts, those of its cache included."""
    model = endpoint["model"]
    try:
        cost = _safe_cost(litellm.completion_cost(
            completion_response={"type": "message", "role": "assistant", "content": [], "usage": usage}, model=model,
        ))
    except Exception:
        cost = 0.0
    if prompt_tokens(usage) or output_tokens(usage):
        _warn_if_unpriced(model, endpoint.get("vertex"), cost)
    return cost
