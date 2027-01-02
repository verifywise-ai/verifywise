"""Provider call timeout (LLM_REQUEST_TIMEOUT_SECONDS).

Self-contained: LiteLLM is monkeypatched, no live services. Covers the
timeout reaching every provider call, the hard deadline on non-streamed
calls, and /v1 answering 504 (after the fallback chain) instead of a
generic 502.
"""

import asyncio
import json
import os
import sys
import time
from types import SimpleNamespace

import httpx
import litellm
import pytest
from fastapi import HTTPException
from pydantic import ValidationError

sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "src"))

import routers.proxy as proxy_router  # noqa: E402
import services.llm_service as llm_service  # noqa: E402
import services.tenant_proxy as tenant_proxy  # noqa: E402
from config import Settings  # noqa: E402

VK = {"id": 1, "organization_id": 7}
ENDPOINT = {"id": 3, "slug": "assist", "provider": "openai", "model": "gpt-4o", "decrypted_key": "k"}


class FakeResponse:
    usage = SimpleNamespace(prompt_tokens=1, completion_tokens=1, total_tokens=2)
    _hidden_params: dict = {}

    def model_dump(self):
        return {"id": "x", "model": "gpt-4o", "choices": [], "data": []}


@pytest.fixture
def timeout(monkeypatch):
    def set_seconds(seconds):
        monkeypatch.setattr(llm_service.settings, "llm_request_timeout_seconds", seconds)

    set_seconds(30)
    return set_seconds


@pytest.fixture
def sent(monkeypatch):
    """Kwargs of each LiteLLM call."""
    calls = []

    async def acompletion(**kwargs):
        calls.append(kwargs)
        if kwargs.get("stream"):
            async def chunks():
                return
                yield  # pragma: no cover
            return chunks()
        return FakeResponse()

    async def aembedding(**kwargs):
        calls.append(kwargs)
        return FakeResponse()

    monkeypatch.setattr(llm_service.litellm, "acompletion", acompletion)
    monkeypatch.setattr(llm_service.litellm, "aembedding", aembedding)
    monkeypatch.setattr(llm_service.litellm, "completion_cost", lambda **_: 0.0)
    return calls


# ─── Setting ─────────────────────────────────────────────────────────────────

def test_default_is_four_minutes_as_a_float():
    """Below the 300 s the bundled nginx gives /v1; a float because some
    LiteLLM adapters ignore an int."""
    default = Settings.model_fields["llm_request_timeout_seconds"].default
    assert default == 240.0
    assert isinstance(default, float)


@pytest.mark.parametrize("value", ["0", "-5"])
def test_a_timeout_that_is_not_positive_is_refused(monkeypatch, value):
    monkeypatch.setenv("LLM_REQUEST_TIMEOUT_SECONDS", value)
    with pytest.raises(ValidationError):
        Settings()


def test_setting_reads_the_environment(monkeypatch):
    monkeypatch.setenv("LLM_REQUEST_TIMEOUT_SECONDS", "45")
    assert Settings().llm_request_timeout_seconds == 45


# ─── The timeout reaches every provider call ─────────────────────────────────

async def test_chat_completion_sends_the_timeout(timeout, sent):
    await llm_service.chat_completion("gpt-4o", [{"role": "user", "content": "hi"}], "key")
    assert sent[0]["timeout"] == 30


async def test_stream_sends_the_timeout(timeout, sent):
    async for _ in llm_service.stream_chat_completion("gpt-4o", [{"role": "user", "content": "hi"}], "key"):
        pass
    assert sent[0]["timeout"] == 30


async def test_embedding_sends_the_timeout(timeout, sent):
    await llm_service.embedding("text-embedding-3-small", ["hi"], "key")
    assert sent[0]["timeout"] == 30


async def test_custom_server_call_sends_the_timeout(timeout, sent):
    await llm_service.chat_completion(
        "gpt-oss-20b", [{"role": "user", "content": "hi"}], "", api_base="http://vllm.internal:8000/v1",
    )
    assert sent[0]["timeout"] == 30


# ─── Hard deadline on a non-streamed call ────────────────────────────────────
# The HTTP client's timeout is per read, so a server that sends a byte now and
# then never trips it. The whole call has its own deadline.

async def test_chat_completion_that_never_answers_is_cut_off(timeout, monkeypatch):
    timeout(0.05)

    async def hang(**_kwargs):
        await asyncio.Event().wait()

    monkeypatch.setattr(llm_service.litellm, "acompletion", hang)
    started = time.monotonic()
    with pytest.raises(llm_service.ProviderCallError) as excinfo:
        await llm_service.chat_completion("openai/gpt-4o", [], "key")
    assert time.monotonic() - started < 2
    assert isinstance(excinfo.value.cause, litellm.Timeout)
    assert "0.05 seconds" in str(excinfo.value.cause)
    assert llm_service.is_provider_timeout(excinfo.value)


async def test_embedding_that_never_answers_is_cut_off(timeout, monkeypatch):
    timeout(0.05)

    async def hang(**_kwargs):
        await asyncio.Event().wait()

    monkeypatch.setattr(llm_service.litellm, "aembedding", hang)
    with pytest.raises(litellm.Timeout) as excinfo:
        await llm_service.embedding("text-embedding-3-small", ["hi"], "key")
    assert llm_service.is_provider_timeout(excinfo.value)


async def test_custom_client_is_closed_after_a_timeout(timeout, monkeypatch):
    timeout(0.05)
    closed = []

    class Client:
        async def close(self):
            closed.append(True)

    async def hang(**_kwargs):
        await asyncio.Event().wait()

    monkeypatch.setattr(llm_service.litellm_network, "custom_server_client", lambda *_a: Client())
    monkeypatch.setattr(llm_service.litellm, "acompletion", hang)
    with pytest.raises(llm_service.ProviderCallError):
        await llm_service.chat_completion("m", [], "", api_base="http://vllm.internal:8000/v1")
    assert closed == [True]


@pytest.mark.parametrize(
    "error, expected",
    [
        (litellm.Timeout("slow", model="gpt-4o", llm_provider="openai"), True),
        (httpx.ReadTimeout("slow"), True),
        # Not a provider error: e.g. a database timeout after the call succeeded.
        (asyncio.TimeoutError(), False),
        (litellm.RateLimitError("slow down", llm_provider="openai", model="gpt-4o"), False),
        (RuntimeError("connection reset"), False),
    ],
)
def test_is_provider_timeout(error, expected):
    assert llm_service.is_provider_timeout(error) is expected
    assert llm_service.is_provider_timeout(llm_service.ProviderCallError(error)) is expected


# ─── /v1 answers 504 ─────────────────────────────────────────────────────────

@pytest.fixture
def spend(monkeypatch):
    rows, budget = [], []

    async def log_spend(**kwargs):
        rows.append(kwargs)

    async def reconcile_budget(*args):
        budget.append(args)

    monkeypatch.setattr(proxy_router, "log_spend", log_spend)
    monkeypatch.setattr(proxy_router, "reconcile_budget", reconcile_budget)
    return SimpleNamespace(rows=rows, budget=budget)


def _timed_out():
    return llm_service.ProviderCallError(litellm.Timeout("slow", model="gpt-4o", llm_provider="openai"))


async def test_timeout_is_a_504_and_keeps_the_reservation(monkeypatch, spend):
    async def completion(**_kwargs):
        raise _timed_out()

    monkeypatch.setattr(proxy_router, "chat_completion", completion)
    with pytest.raises(HTTPException) as excinfo:
        await proxy_router._handle_completion(
            org_id=7, vk=VK, endpoint=ENDPOINT, messages=[], kwargs={},
            estimated_cost=0.04, start_time=time.time(),
        )
    assert excinfo.value.status_code == 504
    assert excinfo.value.detail == "LLM provider timed out"
    # The provider may still bill a call cut off mid-way, so the reservation
    # stays as the recorded cost instead of dropping to 0.
    assert spend.rows[0]["status_code"] == 504
    assert spend.rows[0]["cost_usd"] == 0.04
    assert spend.rows[0]["metadata"] == {"timed_out": True, "cost_estimated": True, "virtual_key_id": "1"}
    assert spend.budget == [(7, 0.04, 0.04)]


async def test_timeout_with_nothing_reserved_costs_nothing(monkeypatch, spend):
    """A custom server reserves 0, so there is no cost to keep. The call is
    still marked timed out, so its token reservation on the spend limits stays."""
    async def completion(**_kwargs):
        raise _timed_out()

    monkeypatch.setattr(proxy_router, "chat_completion", completion)
    with pytest.raises(HTTPException):
        await proxy_router._handle_completion(
            org_id=7, vk=VK, endpoint=ENDPOINT, messages=[], kwargs={},
            estimated_cost=0.0, start_time=time.time(),
        )
    assert spend.rows[0]["cost_usd"] == 0
    assert spend.rows[0]["metadata"] == {"timed_out": True, "virtual_key_id": "1"}
    assert spend.budget == [(7, 0.0, 0)]


async def test_other_provider_errors_stay_502(monkeypatch, spend):
    async def completion(**_kwargs):
        raise llm_service.ProviderCallError(RuntimeError("connection reset"))

    monkeypatch.setattr(proxy_router, "chat_completion", completion)
    with pytest.raises(HTTPException) as excinfo:
        await proxy_router._handle_completion(
            org_id=7, vk=VK, endpoint=ENDPOINT, messages=[], kwargs={},
            estimated_cost=0.0, start_time=time.time(),
        )
    assert excinfo.value.status_code == 502
    assert spend.rows[0]["status_code"] == 500
    assert spend.rows[0]["cost_usd"] == 0


async def test_other_provider_errors_release_the_reservation(monkeypatch, spend):
    async def completion(**_kwargs):
        raise llm_service.ProviderCallError(RuntimeError("connection reset"))

    monkeypatch.setattr(proxy_router, "chat_completion", completion)
    with pytest.raises(HTTPException):
        await proxy_router._handle_completion(
            org_id=7, vk=VK, endpoint=ENDPOINT, messages=[], kwargs={},
            estimated_cost=0.04, start_time=time.time(),
        )
    assert spend.budget == [(7, 0.04, 0)]


async def test_timeout_still_tries_the_fallback_endpoint(monkeypatch, spend):
    calls = []

    async def completion(model=None, **_kwargs):
        calls.append(model)
        if len(calls) == 1:
            raise _timed_out()
        return {
            "choices": [{"message": {"content": "from fallback"}}], "model": "claude-3",
            "usage": {"prompt_tokens": 1, "completion_tokens": 1, "total_tokens": 2}, "cost_usd": 0.0,
        }

    async def resolve(_org_id, _endpoint_id):
        return {"id": 4, "slug": "backup", "provider": "anthropic", "model": "claude-3", "decrypted_key": "k2"}

    monkeypatch.setattr(proxy_router, "chat_completion", completion)
    monkeypatch.setattr(proxy_router, "resolve_endpoint_by_id", resolve)
    response = await proxy_router._handle_completion(
        org_id=7, vk=VK, endpoint={**ENDPOINT, "fallback_endpoint_id": 4}, messages=[], kwargs={},
        estimated_cost=0.0, start_time=time.time(),
    )
    assert json.loads(response.body)["choices"][0]["message"]["content"] == "from fallback"
    assert calls == ["gpt-4o", "claude-3"]
    assert [row.get("status_code", 200) for row in spend.rows] == [504, 200]


async def test_fallback_that_also_times_out_is_a_504(monkeypatch, spend):
    async def completion(**_kwargs):
        raise _timed_out()

    async def resolve(_org_id, _endpoint_id):
        return {"id": 4, "slug": "backup", "provider": "anthropic", "model": "claude-3", "decrypted_key": "k2"}

    monkeypatch.setattr(proxy_router, "chat_completion", completion)
    monkeypatch.setattr(proxy_router, "resolve_endpoint_by_id", resolve)
    with pytest.raises(HTTPException) as excinfo:
        await proxy_router._handle_completion(
            org_id=7, vk=VK, endpoint={**ENDPOINT, "fallback_endpoint_id": 4}, messages=[], kwargs={},
            estimated_cost=0.0, start_time=time.time(),
        )
    assert excinfo.value.status_code == 504


@pytest.mark.parametrize("key_rule", [
    {"allowed_endpoint_ids": [3]},
    {"allowed_models": ["gpt-*"]},
    {"blocked_models": ["claude-*"]},
    {"allowed_providers": ["openai"]},
    {"blocked_providers": ["anthropic"]},
])
async def test_a_fallback_the_key_may_not_use_is_not_called(monkeypatch, spend, key_rule):
    calls = []

    async def completion(model=None, **_kwargs):
        calls.append(model)
        raise _timed_out()

    async def resolve(_org_id, _endpoint_id):
        return {"id": 4, "slug": "backup", "provider": "anthropic", "model": "claude-3", "decrypted_key": "k2"}

    monkeypatch.setattr(proxy_router, "chat_completion", completion)
    monkeypatch.setattr(proxy_router, "resolve_endpoint_by_id", resolve)
    with pytest.raises(HTTPException) as excinfo:
        await proxy_router._handle_completion(
            org_id=7, vk={**VK, **key_rule}, endpoint={**ENDPOINT, "fallback_endpoint_id": 4},
            messages=[], kwargs={}, estimated_cost=0.0, start_time=time.time(),
        )
    assert excinfo.value.status_code == 504  # the first endpoint's own error
    assert calls == ["gpt-4o"]


@pytest.mark.parametrize("stream", [False, True])
async def test_a_playground_fallback_closed_to_the_role_is_not_called(monkeypatch, stream):
    calls = []

    async def resolve(_org_id, slug, _role_id):
        if slug != "assist":
            raise HTTPException(status_code=403, detail=f"Your role does not have access to endpoint: {slug}")
        return {**ENDPOINT, "fallback_endpoint_id": 4}

    async def resolve_by_id(_org_id, _endpoint_id):
        return {**ENDPOINT, "id": 4, "slug": "admins-only", "allowed_role_ids": [1]}

    async def guardrails(_org_id, messages, *_args, **_kwargs):
        return messages

    async def prompt(_org_id, _endpoint, messages, metadata, **_kwargs):
        return messages, metadata or {}

    async def config(_org_id):
        return [], {}

    async def allow(*_args, **_kwargs):
        return True

    async def down(model=None, **_kwargs):
        calls.append(model)
        raise _timed_out()

    async def down_stream(**kwargs):
        await down(**kwargs)
        yield  # pragma: no cover

    for name, fake in (
        ("resolve_endpoint", resolve), ("resolve_endpoint_by_id", resolve_by_id),
        ("get_guardrail_config", config), ("run_guardrails", guardrails),
        ("build_final_messages", prompt), ("check_org_budget", allow), ("_finalize_spend", allow),
        ("chat_completion", down), ("stream_chat_completion", down_stream),
    ):
        monkeypatch.setattr(tenant_proxy, name, fake)

    async def call():
        if not stream:
            return await tenant_proxy.tenant_chat_completion(7, "assist", [], user_id=1, role_id=3)
        async for _ in tenant_proxy.tenant_stream_completion(7, "assist", [], user_id=1, role_id=3):
            pass

    with pytest.raises(HTTPException) as excinfo:
        await call()
    assert excinfo.value.status_code == 502  # the first endpoint's own error
    assert calls == ["gpt-4o"]


async def test_embedding_timeout_is_a_504(monkeypatch, spend):
    async def coro(value):
        return value

    async def embedding(**_kwargs):
        raise litellm.Timeout("slow", model="text-embedding-3-small", llm_provider="openai")

    monkeypatch.setattr(proxy_router, "authenticate_virtual_key", lambda *_a, **_k: coro({**VK, "allowed_endpoint_ids": None}))
    monkeypatch.setattr(proxy_router, "resolve_endpoint_for_key", lambda *_a, **_k: coro({
        "id": 3, "provider": "openai", "model": "text-embedding-3-small", "decrypted_key": "k", "rate_limit_rpm": None,
    }))
    monkeypatch.setattr(proxy_router, "run_guardrails", lambda *_a, **_k: coro([{"role": "user", "content": "hello"}]))
    monkeypatch.setattr(proxy_router, "estimate_endpoint_prompt_cost", lambda *_a, **_k: 0.002)
    monkeypatch.setattr(proxy_router, "check_org_budget", lambda *_a, **_k: coro(True))
    monkeypatch.setattr(proxy_router, "embedding", embedding)

    request = SimpleNamespace(headers={"authorization": "Bearer sk-vw-x"}, state=SimpleNamespace())
    body = proxy_router.ProxyEmbeddingRequest(model="embed", input="hello")
    with pytest.raises(HTTPException) as excinfo:
        await proxy_router.proxy_embeddings(request, body)
    assert excinfo.value.status_code == 504
    assert excinfo.value.detail == "Embedding request timed out"
    assert spend.rows[0]["status_code"] == 504
    assert spend.rows[0]["cost_usd"] == 0.002
    assert spend.budget == [(7, 0.002, 0.002)]
