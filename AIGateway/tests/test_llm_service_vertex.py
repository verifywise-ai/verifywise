"""Calls to Google Vertex AI: resolvers, LiteLLM arguments, refusals and cost.

The first half fakes LiteLLM to pin its arguments. The second half runs real
LiteLLM with only the network replaced (httpx sends and the google-auth
refresh), so it checks what would actually leave the gateway.
"""

import datetime
import json
import logging
import os
import sys
from contextlib import asynccontextmanager
from types import SimpleNamespace
from unittest.mock import AsyncMock, MagicMock

import httpx
import litellm
import pytest
from cryptography.hazmat.primitives import serialization
from cryptography.hazmat.primitives.asymmetric import rsa
from fastapi import HTTPException
from google.auth.exceptions import RefreshError
from google.oauth2 import service_account

sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "src"))

import routers.completions as completions_router  # noqa: E402
import routers.prompts as prompts_router  # noqa: E402
import routers.proxy as proxy_router  # noqa: E402
import services.llm_service as llm_service  # noqa: E402
import services.proxy_service as proxy_service  # noqa: E402
import services.tenant_proxy as tenant_proxy  # noqa: E402
from utils.encryption import encrypt  # noqa: E402
from utils.vertex import (  # noqa: E402
    SERVICE_ACCOUNT_TYPE,
    VertexConfigError,
    clean_service_account,
    resolves_to_vertex,
)

PEM = rsa.generate_private_key(65537, 3072).private_bytes(
    serialization.Encoding.PEM, serialization.PrivateFormat.PKCS8, serialization.NoEncryption(),
).decode()
STORED = clean_service_account(json.dumps({
    "type": SERVICE_ACCOUNT_TYPE, "project_id": "key-project", "private_key_id": "kid",
    "private_key": PEM, "client_email": "gw@key-project.iam.gserviceaccount.com",
}))
VERTEX = {"project": "proj-two", "location": "northamerica-northeast1", "credentials": STORED}
IDENTITY = {**VERTEX, "credentials": None}
GEMINI = "vertex_ai/gemini-2.5-flash"
CLAUDE = "vertex_ai/claude-sonnet-4-5"
DATED_CLAUDE = "vertex_ai/claude-haiku-4-5@20251001"
EMBEDDING = "vertex_ai/text-embedding-005"
MESSAGES = [{"role": "user", "content": "hi"}]
TIMEOUT = llm_service.settings.llm_request_timeout_seconds


async def _drain(gen):
    return [chunk async for chunk in gen]


def _final(chunks: list[str]) -> dict:
    """The cost chunk a stream ends with, before [DONE]."""
    return json.loads(chunks[-2][len("data: "):])


def _assert_no_key_material(text: str):
    for line in PEM.splitlines()[1:-1]:
        for start in range(0, len(line) - 15):
            assert line[start:start + 16] not in text


# ─── LiteLLM arguments ───────────────────────────────────────────────────────

class _Response:
    usage = SimpleNamespace(prompt_tokens=10, completion_tokens=5, total_tokens=15)
    _hidden_params: dict = {}

    def model_dump(self):
        return {"model": "m", "choices": []}


@pytest.fixture
def calls(monkeypatch):
    """Arguments of each LiteLLM call."""
    recorded = []

    async def call(**kwargs):
        recorded.append(kwargs)
        if kwargs.get("stream"):
            async def nothing():
                return
                yield  # pragma: no cover
            return nothing()
        return _Response()

    monkeypatch.setattr(llm_service.litellm, "acompletion", call)
    monkeypatch.setattr(llm_service.litellm, "aembedding", call)
    return recorded


async def _all_three(model, embedding_model, vertex, api_key="unused"):
    await llm_service.chat_completion(model, MESSAGES, api_key, vertex=vertex, temperature=0.2)
    await _drain(llm_service.stream_chat_completion(model, MESSAGES, api_key, vertex=vertex, max_tokens=5))
    await llm_service.embedding(embedding_model, ["a"], api_key, vertex=vertex)


async def test_vertex_arguments(calls):
    await _all_three(GEMINI, EMBEDDING, VERTEX)
    credentials = {
        "vertex_project": "proj-two", "vertex_location": "northamerica-northeast1",
        "vertex_credentials": STORED,
    }
    assert calls == [
        {"model": GEMINI, "messages": MESSAGES, "num_retries": 0, "timeout": TIMEOUT,
         "drop_params": True, "temperature": 0.2, **credentials},
        {"model": GEMINI, "messages": MESSAGES, "stream": True, "stream_options": {"include_usage": True},
         "timeout": TIMEOUT, "drop_params": True, "max_tokens": 5, **credentials},
        {"model": EMBEDDING, "input": ["a"], "timeout": TIMEOUT, **credentials},
    ]


async def test_server_identity_sends_no_credentials(calls):
    await _all_three(GEMINI, EMBEDDING, IDENTITY)
    for kwargs in calls:
        assert kwargs["vertex_project"] == "proj-two"
        assert "vertex_credentials" not in kwargs and "api_key" not in kwargs


async def test_vertex_fallback_models_use_the_same_key(calls):
    await llm_service.chat_completion(GEMINI, MESSAGES, "", vertex=VERTEX, fallback_models=[CLAUDE])
    assert calls[0]["fallbacks"] == [{
        "model": CLAUDE, "vertex_project": "proj-two",
        "vertex_location": "northamerica-northeast1", "vertex_credentials": STORED,
    }]


async def _refusals(model, vertex=None, **kwargs):
    """The refusal of each of the three calls."""
    refused = []
    for call in (
        lambda: llm_service.chat_completion(model, MESSAGES, "k", vertex=vertex, **kwargs),
        lambda: _drain(llm_service.stream_chat_completion(model, MESSAGES, "k", vertex=vertex, **kwargs)),
        lambda: llm_service.embedding(model, ["a"], "k", vertex=vertex),
    ):
        with pytest.raises((VertexConfigError, llm_service.ProviderCallError)) as exc:
            await call()
        error = getattr(exc.value, "cause", exc.value)
        assert isinstance(error, VertexConfigError)
        refused.append(str(error))
    return refused


async def test_a_region_the_model_is_not_offered_in_is_refused(calls, monkeypatch):
    monkeypatch.setitem(litellm.model_cost, GEMINI, {"supported_regions": ["global"]})
    for message in await _refusals(GEMINI, VERTEX):
        assert GEMINI in message and "northamerica-northeast1" in message
    with pytest.raises(llm_service.ProviderCallError):
        await llm_service.chat_completion(CLAUDE, MESSAGES, "", vertex=VERTEX, fallback_models=[GEMINI])
    assert calls == []


async def test_a_vertex_key_only_serves_vertex_models(calls):
    # Without an api_key LiteLLM would take a provider key from the environment
    for model in ("gpt-4o", "gemini/gemini-2.5-flash", "vertex_ai/meta/llama-4"):
        await _refusals(model, VERTEX)
    assert calls == []


# ─── A Vertex model on another provider's key ────────────────────────────────

@pytest.mark.parametrize("model", [
    GEMINI, CLAUDE, "vertex_ai_beta/gemini-2.5-flash", "gemini-2.5-flash", "text-embedding-005",
])
async def test_guard_refuses_vertex_without_a_vertex_key(calls, model):
    await _refusals(model)
    assert calls == []


async def test_guard_covers_fallback_models(calls):
    with pytest.raises(llm_service.ProviderCallError):
        await llm_service.chat_completion("gpt-4o", MESSAGES, "k", fallback_models=["gpt-4o-mini", "gemini-2.5-flash"])
    assert calls == []


async def test_guard_leaves_other_providers_alone(calls):
    for model in ("gemini/gemini-2.5-flash", "gpt-4o", "openrouter/google/gemini-2.5-flash"):
        await llm_service.chat_completion(model, MESSAGES, "k")
    assert calls[0] == {
        "model": "gemini/gemini-2.5-flash", "messages": MESSAGES, "api_key": "k",
        "num_retries": 0, "timeout": TIMEOUT, "drop_params": True,
    }
    # A custom server may serve any name: it is sent as openai/<name>
    await llm_service.chat_completion("gemini-2.5-flash", MESSAGES, "k", api_base="http://10.0.0.5/v1")
    assert calls[-1]["model"] == "openai/gemini-2.5-flash"


async def test_internal_completions_route_refuses_vertex(calls):
    request = SimpleNamespace(headers={"x-provider-key": "k"})
    body = completions_router.CompletionRequest(model="gemini-2.5-flash", messages=MESSAGES)
    response = await completions_router.chat_completions(request, body)
    assert response.status_code == 502
    for name in ("vertex", "vertex_project", "vertex_credentials"):
        body = completions_router.CompletionRequest(
            model=GEMINI, messages=MESSAGES, extra_params={name: IDENTITY},
        )
        with pytest.raises(HTTPException) as exc:
            await completions_router.chat_completions(request, body)
        assert exc.value.status_code == 400
    assert calls == []


def test_v1_callers_cannot_set_vertex_parameters():
    extra = {
        "vertex": IDENTITY, "vertex_project": "x", "vertex_location": "x", "vertex_credentials": "/etc/passwd",
        "api_base": "http://evil.example", "custom_llm_provider": "vertex_ai", "extra_params": {"vertex_project": "x"},
    }
    body = proxy_router.ProxyChatRequest(model="slug", messages=MESSAGES, temperature=0.1, **extra)
    assert proxy_router._build_llm_kwargs(body, {}) == {"temperature": 0.1}
    embedding = proxy_router.ProxyEmbeddingRequest(model="slug", input="a", **extra)
    assert not set(extra) & set(embedding.model_dump())


# ─── Resolvers ───────────────────────────────────────────────────────────────

def _row(**over):
    row = {
        "id": 3, "slug": "v", "display_name": "V", "provider": "vertex_ai", "model": GEMINI,
        "max_tokens": None, "temperature": None, "system_prompt": None, "rate_limit_rpm": None,
        "prompt_id": None, "prompt_label": None, "fallback_endpoint_id": None, "is_active": True,
        "cache_enabled": False, "cache_ttl_seconds": None, "allowed_role_ids": None,
        "encrypted_key": encrypt(STORED), "api_base": None, "key_is_active": True,
        "key_provider": "vertex_ai", "vertex_project": "proj-two",
        "vertex_location": "northamerica-northeast1",
    }
    row.update(over)
    return row


@pytest.fixture
def stored_row(monkeypatch):
    """Serve one endpoint row to all four resolvers; returns (set_row, statements)."""
    state = {"row": _row()}
    statements = []

    @asynccontextmanager
    async def get_db():
        async def execute(sql, params):
            statements.append((" ".join(str(sql).split()), params))
            result = MagicMock()
            result.mappings.return_value.fetchone.return_value = state["row"]
            return result

        yield SimpleNamespace(execute=execute)

    monkeypatch.setattr(proxy_service, "get_db", get_db)
    monkeypatch.setattr(tenant_proxy, "get_db", get_db)
    return (lambda **over: state.update(row=_row(**over))), statements


def _by_slug():
    return (
        lambda: proxy_service.resolve_endpoint_for_key(1, "v", []),
        lambda: tenant_proxy.resolve_endpoint(1, "v", role_id=1),
    )


def _by_id():
    return (
        lambda: proxy_service.resolve_endpoint_by_id(1, 3),
        lambda: tenant_proxy.resolve_endpoint_by_id(1, 3),
    )


async def test_resolvers_build_the_vertex_part(stored_row):
    set_row, statements = stored_row
    for resolve in (*_by_slug(), *_by_id()):
        endpoint = await resolve()
        assert endpoint["vertex"] == VERTEX
        # The credentials are in one place only
        assert endpoint["decrypted_key"] == ""
    assert len(statements) == 4
    for sql, params in statements:
        for column in ("k.provider AS key_provider", "k.vertex_project", "k.vertex_location"):
            assert column in sql
        assert "k.organization_id = e.organization_id" in sql
        assert params["org_id"] == 1


async def test_resolvers_leave_other_providers_as_they_were(stored_row):
    set_row, _ = stored_row
    # The key row decides, not the endpoint's own provider
    set_row(provider="vertex_ai", key_provider="openai", encrypted_key=encrypt("sk-test"),
            vertex_project=None, vertex_location=None)
    for resolve in (*_by_slug(), *_by_id()):
        endpoint = await resolve()
        assert endpoint["vertex"] is None
        assert endpoint["decrypted_key"] == "sk-test"


async def test_server_identity_needs_the_switch(stored_row, monkeypatch):
    set_row, _ = stored_row
    set_row(encrypted_key=None)
    monkeypatch.setattr(proxy_service.settings, "vertex_server_identity_enabled", True)
    for resolve in (*_by_slug(), *_by_id()):
        assert (await resolve())["vertex"] == IDENTITY
    monkeypatch.setattr(proxy_service.settings, "vertex_server_identity_enabled", False)
    await _assert_unusable()


@pytest.mark.parametrize("encrypted", ["", "garbage", "empty-json", "external"])
async def test_a_missing_or_unreadable_key_is_never_the_servers_identity(stored_row, monkeypatch, encrypted):
    set_row, _ = stored_row
    monkeypatch.setattr(proxy_service.settings, "vertex_server_identity_enabled", True)
    values = {"empty-json": encrypt("{}"), "external": encrypt('{"type": "external_account"}')}
    set_row(encrypted_key=values.get(encrypted, encrypted))
    await _assert_unusable()


async def _assert_unusable():
    for_key, tenant = _by_slug()
    with pytest.raises(ValueError):
        await for_key()
    with pytest.raises(HTTPException) as exc:
        await tenant()
    assert exc.value.status_code == 400
    for resolve in _by_id():
        assert await resolve() is None


# ─── Every caller passes the key's Vertex part on ────────────────────────────

ENDPOINT = {
    "id": 3, "slug": "v", "provider": "vertex_ai", "model": GEMINI, "decrypted_key": "",
    "api_base": None, "vertex": VERTEX, "fallback_endpoint_id": None,
}
VK = {"id": 1, "organization_id": 1}


@pytest.fixture
def pipeline(monkeypatch):
    """The proxy, tenant and prompt routes down to llm_service, which records its arguments."""
    seen = []

    async def answer(**kwargs):
        seen.append(kwargs)
        if kwargs["model"] == "fail":
            raise RuntimeError("down")
        return {"usage": {}, "cost_usd": 0, "response": {"usage": {}}, "choices": [{"message": {"content": "x"}}]}

    async def stream(**kwargs):
        seen.append(kwargs)
        yield "data: [DONE]\n\n"

    async def same_messages(org, messages, *args, **kwargs):
        return messages

    for module in (proxy_router, tenant_proxy, prompts_router):
        monkeypatch.setattr(module, "chat_completion", answer, raising=False)
        monkeypatch.setattr(module, "embedding", answer, raising=False)
        monkeypatch.setattr(module, "stream_chat_completion", stream, raising=False)
        monkeypatch.setattr(module, "run_guardrails", same_messages, raising=False)
        monkeypatch.setattr(module, "resolve_endpoint_for_key", AsyncMock(return_value=dict(ENDPOINT)), raising=False)
    monkeypatch.setattr(proxy_router, "_settle", AsyncMock())
    monkeypatch.setattr(proxy_router, "_reserve_call", AsyncMock())
    monkeypatch.setattr(proxy_router, "_extract_virtual_key", AsyncMock(side_effect=lambda r: dict(VK)))
    monkeypatch.setattr(proxy_router, "enforce_rate_limits", AsyncMock())
    monkeypatch.setattr(tenant_proxy, "_finalize_spend", AsyncMock())
    monkeypatch.setattr(tenant_proxy, "get_guardrail_config", AsyncMock(return_value=([], {})))
    monkeypatch.setattr(tenant_proxy, "check_org_budget", AsyncMock(return_value=True))
    monkeypatch.setattr(tenant_proxy, "resolve_endpoint", AsyncMock(return_value=dict(ENDPOINT)))
    return seen


async def _drain_response(response):
    return [chunk async for chunk in response.body_iterator]


async def test_all_seven_callers_pass_vertex(pipeline, monkeypatch):
    request = SimpleNamespace(headers={}, state=SimpleNamespace(organization_id=1, user_id=1, role="Admin"))
    await proxy_router._handle_completion(1, dict(VK), dict(ENDPOINT), MESSAGES, {}, 0, 0)
    await _drain_response(await proxy_router._handle_stream(1, dict(VK), dict(ENDPOINT), MESSAGES, {}, 0, 0))
    await proxy_router.proxy_embeddings(request, proxy_router.ProxyEmbeddingRequest(model="v", input="a"))
    await _drain_response(await prompts_router.test_prompt(
        request, prompts_router.TestPromptRequest(content=MESSAGES, endpoint_slug="v"),
    ))
    await tenant_proxy.tenant_chat_completion(1, "v", MESSAGES, user_id=1)
    await _drain(tenant_proxy.tenant_stream_completion(1, "v", MESSAGES, user_id=1))
    await tenant_proxy.tenant_embedding(1, "v", "a", user_id=1)
    assert [call.get("vertex") for call in pipeline] == [VERTEX] * 7


async def test_fallback_to_and_from_vertex(pipeline, monkeypatch):
    openai = {**ENDPOINT, "provider": "openai", "decrypted_key": "sk", "vertex": None}
    for first, second in ((ENDPOINT, openai), (openai, ENDPOINT)):
        pipeline.clear()
        monkeypatch.setattr(proxy_router, "resolve_endpoint_by_id", AsyncMock(return_value=dict(second)))
        await proxy_router._handle_completion(
            1, dict(VK), {**first, "model": "fail", "fallback_endpoint_id": 9}, MESSAGES, {}, 0, 0,
        )
        assert [(c["vertex"], c["api_key"]) for c in pipeline] == [
            (first["vertex"], first["decrypted_key"]), (second["vertex"], second["decrypted_key"]),
        ]


async def test_a_fallback_without_a_usable_identity_is_skipped(pipeline, stored_row, monkeypatch):
    set_row, _ = stored_row
    set_row(encrypted_key=None)
    monkeypatch.setattr(proxy_service.settings, "vertex_server_identity_enabled", False)
    with pytest.raises(HTTPException) as exc:
        await proxy_router._handle_completion(
            1, dict(VK), {**ENDPOINT, "model": "fail", "fallback_endpoint_id": 9}, MESSAGES, {}, 0, 0,
        )
    assert exc.value.status_code == 502
    assert len(pipeline) == 1


# ─── Real LiteLLM, network replaced ──────────────────────────────────────────

def _google_answers(request: httpx.Request) -> httpx.Response:
    url = str(request.url)
    if "anthropic" in url:
        message = {"id": "m", "type": "message", "role": "assistant", "model": "claude", "stop_reason": None}
        if "stream" not in url:
            return httpx.Response(200, json={
                **message, "stop_reason": "end_turn", "content": [{"type": "text", "text": "hello"}],
                "usage": {"input_tokens": 1000, "output_tokens": 1000},
            })
        events = [
            {"type": "message_start",
             "message": {**message, "content": [], "usage": {"input_tokens": 1000, "output_tokens": 1}}},
            {"type": "content_block_start", "index": 0, "content_block": {"type": "text", "text": ""}},
            {"type": "content_block_delta", "index": 0, "delta": {"type": "text_delta", "text": "hello"}},
            {"type": "content_block_stop", "index": 0},
            {"type": "message_delta", "delta": {"stop_reason": "end_turn"}, "usage": {"output_tokens": 1000}},
            {"type": "message_stop"},
        ]
        text = "".join(f"event: {e['type']}\ndata: {json.dumps(e)}\n\n" for e in events)
        return httpx.Response(200, headers={"content-type": "text/event-stream"}, text=text)
    if "embedContent" in url:
        return httpx.Response(200, json={
            "embedding": {"values": [0.2]}, "usageMetadata": {"promptTokenCount": 1000, "totalTokenCount": 1000},
        })
    if "predict" in url:
        return httpx.Response(200, json={"predictions": [
            {"embeddings": {"values": [0.1], "statistics": {"token_count": 1000}}},
        ]})
    body = {
        "candidates": [{"content": {"role": "model", "parts": [{"text": "hello"}]}, "finishReason": "STOP"}],
        "usageMetadata": {"promptTokenCount": 1000, "candidatesTokenCount": 1000, "totalTokenCount": 2000},
    }
    if "stream" in url:
        return httpx.Response(
            200, headers={"content-type": "text/event-stream"}, text=f"data: {json.dumps(body)}\n\n",
        )
    return httpx.Response(200, json=body)


@pytest.fixture
def network(monkeypatch):
    """Requests LiteLLM sends, answered as Google would; token refreshes are counted."""
    state = SimpleNamespace(sent=[], refreshed=0, refresh_error=None, answer=_google_answers)

    async def send(self, request, **kwargs):
        state.sent.append(request)
        response = state.answer(request)
        response.request = request
        return response

    def refresh(self, request):
        state.refreshed += 1
        if state.refresh_error:
            raise state.refresh_error
        self.token = "google-token"
        self.expiry = datetime.datetime.now(datetime.UTC).replace(tzinfo=None) + datetime.timedelta(hours=1)

    monkeypatch.setattr(httpx.AsyncClient, "send", send)
    monkeypatch.setattr(service_account.Credentials, "refresh", refresh)
    # Never the machine's own identity, nor a network lookup for one
    import google.auth
    monkeypatch.setattr(google.auth, "default", MagicMock(side_effect=AssertionError("server identity used")))
    for name in ("GEMINI_API_KEY", "GOOGLE_API_KEY", "VERTEXAI_CREDENTIALS", "GOOGLE_APPLICATION_CREDENTIALS"):
        monkeypatch.delenv(name, raising=False)
    return state


def _fresh_vertex(location: str) -> dict:
    """A key LiteLLM has no cached token for: its email is part of the cache key."""
    account = {**json.loads(STORED), "client_email": f"gw-{os.urandom(4).hex()}@key-project.iam.gserviceaccount.com"}
    return {"project": "proj-two", "location": location, "credentials": json.dumps(account)}


def _assert_sent_to(request, location):
    host = {
        "global": "aiplatform.googleapis.com",
        "us": "aiplatform.us.rep.googleapis.com",
    }.get(location, f"{location}-aiplatform.googleapis.com")
    assert request.url.host == host
    assert f"/projects/proj-two/locations/{location}/" in request.url.path
    assert request.headers["authorization"] == "Bearer google-token"
    assert "x-goog-api-key" not in request.headers


@pytest.mark.parametrize("location", ["northamerica-northeast1", "global", "us"])
@pytest.mark.parametrize("model, cost", [
    (GEMINI, 0.0028), (CLAUDE, 0.018), (DATED_CLAUDE, 0.006),
])
async def test_real_litellm_chat(network, model, cost, location):
    vertex = _fresh_vertex(location)
    result = await llm_service.chat_completion(model, MESSAGES, "", vertex=vertex)
    assert result["choices"][0]["message"]["content"] == "hello"
    assert result["cost_usd"] == pytest.approx(cost)
    assert result["usage"]["total_tokens"] == 2000

    chunks = await _drain(llm_service.stream_chat_completion(model, MESSAGES, "", vertex=vertex))
    assert "hello" in "".join(chunks)
    assert _final(chunks)["cost_usd"] == pytest.approx(cost)
    assert _final(chunks)["usage"]["total_tokens"] == 2000

    assert len(network.sent) == 2
    for request in network.sent:
        _assert_sent_to(request, location)
        assert model.removeprefix("vertex_ai/") in request.url.path
    # The token is reused, not fetched for each call
    assert network.refreshed == 1


@pytest.mark.parametrize("location", ["northamerica-northeast1", "global"])
async def test_real_litellm_embedding(network, location):
    result = await llm_service.embedding(EMBEDDING, ["a"], "", vertex=_fresh_vertex(location))
    assert result["cost_usd"] == pytest.approx(0.0001)
    assert result["response"]["data"][0]["embedding"] == [0.1]
    _assert_sent_to(network.sent[0], location)


async def test_a_vertex_model_without_a_price_costs_zero_and_is_logged(network, caplog):
    vertex = _fresh_vertex("us-central1")
    result = await llm_service.chat_completion("vertex_ai/gemini-99-new", MESSAGES, "", vertex=vertex)
    assert result["cost_usd"] == 0.0
    chunks = await _drain(llm_service.stream_chat_completion("vertex_ai/gemini-99-new", MESSAGES, "", vertex=vertex))
    assert _final(chunks)["cost_usd"] == 0.0
    warnings = [r.getMessage() for r in caplog.records if "No price" in r.getMessage()]
    assert len(warnings) == 2 and "vertex_ai/gemini-99-new" in warnings[0]


def _price_warnings(caplog) -> list[str]:
    return [r.getMessage() for r in caplog.records if "No price" in r.getMessage()]


async def test_no_price_warning_when_the_stream_is_priced_from_its_tokens(network, caplog, monkeypatch):
    monkeypatch.setattr(llm_service.litellm, "completion_cost", MagicMock(side_effect=ValueError("no price")))
    chunks = await _drain(llm_service.stream_chat_completion(
        GEMINI, MESSAGES, "", vertex=_fresh_vertex("us-central1"),
    ))
    assert _final(chunks)["cost_usd"] == pytest.approx(0.0028)
    assert _price_warnings(caplog) == []


@pytest.mark.parametrize("model, vertex, warnings", [
    ("vertex_ai/gemini-99-new", VERTEX, 1),
    (GEMINI, VERTEX, 0),
    ("openai/gpt-99-new", None, 0),
])
async def test_a_stream_without_usage_warns_once_about_a_missing_price(caplog, monkeypatch, model, vertex, warnings):
    async def call(**kwargs):
        async def chunks():
            delta = SimpleNamespace(content="hello there", tool_calls=None, function_call=None)
            yield SimpleNamespace(choices=[SimpleNamespace(delta=delta)], usage=None, model_dump=dict)
        return chunks()

    monkeypatch.setattr(llm_service.litellm, "acompletion", call)
    final = _final(await _drain(llm_service.stream_chat_completion(model, MESSAGES, "", vertex=vertex)))
    assert final["usage"]["completion_tokens"] > 0
    assert (final["cost_usd"] == 0) is (model != GEMINI)
    assert len(_price_warnings(caplog)) == warnings


async def test_a_vertex_model_listed_as_free_is_not_reported(network, caplog, monkeypatch):
    model = "vertex_ai/gemini-free"
    monkeypatch.setitem(litellm.model_cost, model, {
        "litellm_provider": "vertex_ai-language-models", "mode": "chat",
        "input_cost_per_token": 0, "output_cost_per_token": 0,
    })
    vertex = _fresh_vertex("us-central1")
    assert (await llm_service.chat_completion(model, MESSAGES, "", vertex=vertex))["cost_usd"] == 0
    assert _final(await _drain(llm_service.stream_chat_completion(model, MESSAGES, "", vertex=vertex)))["cost_usd"] == 0
    assert _price_warnings(caplog) == []


async def test_an_embedding_without_a_price_is_logged_once(network, caplog):
    result = await llm_service.embedding(
        "vertex_ai/text-embedding-99", ["a"], "", vertex=_fresh_vertex("us-central1"),
    )
    assert result["cost_usd"] == 0
    assert len(_price_warnings(caplog)) == 1


async def test_a_name_litellm_cannot_place_never_reaches_google(network):
    """The guard lets a name LiteLLM cannot resolve pass: check that sending it fails before the network."""
    names = {name for name, info in litellm.model_cost.items()
             if str(info.get("litellm_provider", "")).startswith("vertex_ai")}
    names |= {"claude-haiku-4-5@20251001", "gemini-99-new", " vertex_ai/gemini-2.5-flash",
              "VERTEX_AI/gemini-2.5-flash", "publishers/google/models/gemini-2.5-flash"}
    passed = [name for name in sorted(names) if not resolves_to_vertex(name)]
    assert "claude-haiku-4-5@20251001" in passed
    for name in passed:
        for call in (
            lambda: llm_service.chat_completion(name, MESSAGES, "other-key"),
            lambda: _drain(llm_service.stream_chat_completion(name, MESSAGES, "other-key")),
            lambda: llm_service.embedding(name, ["a"], "other-key"),
        ):
            try:
                await call()
            except Exception:
                pass
    assert [r.url for r in network.sent if "aiplatform" in r.url.host] == []
    assert network.refreshed == 0


async def _failures(vertex) -> list[Exception]:
    failures = []
    for call in (
        lambda: llm_service.chat_completion(GEMINI, MESSAGES, "", vertex=vertex, fallback_models=[CLAUDE]),
        lambda: _drain(llm_service.stream_chat_completion(GEMINI, MESSAGES, "", vertex=vertex)),
        lambda: llm_service.embedding(EMBEDDING, ["a"], "", vertex=vertex),
    ):
        with pytest.raises(Exception) as exc:
            await call()
        failures.append(exc.value)
    return failures


@pytest.mark.parametrize("error", [
    RefreshError("invalid_grant: Invalid JWT Signature.", {"error": "invalid_grant"}),
    ValueError(f"cannot use {STORED}"),
    ValueError(f"cannot use {PEM[100:160]!r}"),
])
async def test_a_failed_credential_exchange_leaks_nothing(network, caplog, error):
    caplog.set_level(logging.INFO)
    network.refresh_error = error
    for failure in await _failures(_fresh_vertex("us-central1")):
        logging.getLogger("uvicorn").error("call failed: %s", failure, exc_info=failure)
        _assert_no_key_material(str(failure) + repr(failure))
        if isinstance(error, RefreshError):
            assert "invalid_grant" in str(failure)
    assert network.sent == []
    lines = {True: "", False: ""}
    for record in caplog.records:
        lines[record.name.startswith("LiteLLM")] += logging.Formatter().format(record)
    _assert_no_key_material(lines[False])
    if "BEGIN" in str(error) or isinstance(error, RefreshError):
        # LiteLLM logs the error too, and redacts a whole key itself. A bare
        # fragment it would not recognise; nothing in google-auth quotes one.
        _assert_no_key_material(lines[True])


async def test_the_tenant_error_shows_the_reason_without_key_material(network, pipeline, monkeypatch):
    monkeypatch.setattr(tenant_proxy, "chat_completion", llm_service.chat_completion)
    monkeypatch.setattr(tenant_proxy, "resolve_endpoint", AsyncMock(
        return_value={**ENDPOINT, "vertex": _fresh_vertex("us-central1")},
    ))
    network.refresh_error = ValueError(f"cannot use {STORED}")
    with pytest.raises(HTTPException) as exc:
        await tenant_proxy.tenant_chat_completion(1, "v", MESSAGES, user_id=1)
    assert exc.value.status_code == 502
    assert exc.value.detail == "The Vertex AI call failed."


async def test_a_vertex_timeout_is_still_a_timeout(network, monkeypatch):
    def slow(request):
        raise httpx.ReadTimeout("slow", request=request)

    network.answer = slow
    vertex = _fresh_vertex("us-central1")
    with pytest.raises(llm_service.ProviderCallError) as plain_chat:
        await llm_service.chat_completion(GEMINI, MESSAGES, "", vertex=vertex)
    with_fallbacks, stream, embedding = await _failures(vertex)
    for failure in (plain_chat.value, stream, embedding):
        assert llm_service.is_provider_timeout(failure)
    # With fallback_models LiteLLM raises a plain Exception of its own once every
    # model failed, for every provider, so a timeout is no longer recognisable.
    # Only the internal completions route passes them, and it never has a Vertex key.
    assert not llm_service.is_provider_timeout(with_fallbacks)


# ─── extra_params cannot change where a call goes ────────────────────────────

OPENAI = "openai/gpt-4o"
ORDINARY_PARAMS = {
    "response_format": {"type": "json_object"}, "seed": 7, "stop": ["END"], "reasoning_effort": "low",
    "top_k": 5, "presence_penalty": 0.1, "logit_bias": {"1": 2},
}
# The first four reached Vertex AI through real LiteLLM (model_list as well as
# fallbacks makes the call there); api_base and base_url sent the caller's key
# to the address. The rest are LiteLLM's other routing and credential arguments.
ROUTING_PARAMS = [
    {"fallbacks": [GEMINI]},
    {"fallbacks": [{"model": "gemini-2.5-flash", "vertex_project": "p", "vertex_location": "us-east1"}]},
    {"context_window_fallback_dict": {OPENAI: GEMINI, "gpt-4o": GEMINI}},
    {"model_list": [{"model_name": OPENAI, "litellm_params": {"model": GEMINI}}]},
    {"api_base": "https://us-central1-aiplatform.googleapis.com/v1"},
    {"base_url": "https://us-central1-aiplatform.googleapis.com/v1"},
    {"fallbacks": [{"model": "gemini-2.5-flash", "vertex_credentials": "/etc/key.json"}]},
    {"custom_llm_provider": "vertex_ai"},
    {"vertex": IDENTITY},
    {"vertex_project": "p"},
    {"vertex_credentials": "/etc/key.json"},
    {"content_policy_fallbacks": [{OPENAI: [GEMINI]}]},
    {"extra_body": {"model": GEMINI}},
    {"extra_headers": {"authorization": "x"}},
    {"litellm_params": {"model": GEMINI}},
    {"kwargs": {"fallbacks": [GEMINI]}},
    {"metadata": {"fallbacks": [GEMINI]}},
    {"litellm_credential_name": "x"},
    {"deployment_id": GEMINI},
    {"model": GEMINI},
    {"fallback_models": [GEMINI]},
    {"stream": True},
]


@pytest.fixture
def host_identity(network, monkeypatch):
    """A gateway host that has a Google Cloud identity; counts who asks for it.
    The other provider answers that the prompt is too long, so that every kind
    of fallback LiteLLM knows would be tried."""
    import google.auth

    credentials = MagicMock(token="host-token", expired=False, quota_project_id=None)
    find = MagicMock(return_value=(credentials, "host-project"))
    monkeypatch.setattr(google.auth, "default", find)

    def answer(request):
        if "aiplatform" in request.url.host:
            return _google_answers(request)
        return httpx.Response(400, json={"error": {
            "message": "This model's maximum context length is 10 tokens.",
            "type": "invalid_request_error", "code": "context_length_exceeded",
        }})

    network.answer = answer
    network.identity = find
    return network


@pytest.mark.parametrize("stream", [False, True])
@pytest.mark.parametrize("extra", ROUTING_PARAMS, ids=lambda extra: next(iter(extra)))
async def test_extra_params_cannot_route_a_call(host_identity, extra, stream):
    """Past the route's own check: llm_service refuses by itself, both as
    extra_params and, where it is not one of its own arguments, as a keyword."""
    async def call(**kwargs):
        if stream:
            return await _drain(llm_service.stream_chat_completion(OPENAI, MESSAGES, "k", **kwargs))
        return await llm_service.chat_completion(OPENAI, MESSAGES, "k", **kwargs)

    with pytest.raises(llm_service.UnsupportedParameterError):
        await call(extra_params=extra)
    if not set(extra) & {"api_base", "vertex", "model", "fallback_models", "stream"}:
        with pytest.raises(llm_service.UnsupportedParameterError):
            await call(**extra)

    request = SimpleNamespace(headers={"x-provider-key": "k"})
    body = completions_router.CompletionRequest(
        model=OPENAI, messages=MESSAGES, stream=stream, extra_params=extra,
    )
    with pytest.raises(HTTPException) as exc:
        await completions_router.chat_completions(request, body)
    assert exc.value.status_code == 400
    assert next(iter(extra)) in exc.value.detail

    assert host_identity.sent == []
    host_identity.identity.assert_not_called()
    assert host_identity.refreshed == 0


@pytest.mark.parametrize("stream", [False, True])
async def test_ordinary_extra_params_pass_through(calls, stream):
    request = SimpleNamespace(headers={"x-provider-key": "k"})
    body = completions_router.CompletionRequest(
        model=OPENAI, messages=MESSAGES, stream=stream, temperature=0.9,
        extra_params={**ORDINARY_PARAMS, "temperature": 0.2},
    )
    response = await completions_router.chat_completions(request, body)
    expected = {
        "model": OPENAI, "messages": MESSAGES, "api_key": "k", "timeout": TIMEOUT, "drop_params": True,
        # extra_params win over the named fields, as before
        **ORDINARY_PARAMS, "temperature": 0.2,
    }
    if stream:
        await _drain_response(response)
        expected.update(stream=True, stream_options={"include_usage": True})
    else:
        expected["num_retries"] = 0
    assert calls == [expected]


async def test_values_of_allowed_params_do_not_route_a_call(host_identity):
    hostile = {"model": GEMINI, "fallbacks": [GEMINI], "custom_llm_provider": "vertex_ai", "vertex_project": "p"}
    for name in sorted(llm_service.MODEL_PARAMS):
        for value in (hostile, [hostile]):
            for call in (
                lambda: llm_service.chat_completion(OPENAI, MESSAGES, "k", extra_params={name: value}),
                lambda: _drain(llm_service.stream_chat_completion(OPENAI, MESSAGES, "k", extra_params={name: value})),
            ):
                try:
                    await call()
                except Exception:
                    pass
    assert host_identity.sent  # some of them did reach the other provider
    assert [r.url for r in host_identity.sent if "googleapis" in r.url.host] == []
    host_identity.identity.assert_not_called()


async def test_fallback_models_still_work(host_identity):
    with pytest.raises(llm_service.ProviderCallError):
        await llm_service.chat_completion(OPENAI, MESSAGES, "k", fallback_models=["openai/gpt-4o-mini"])
    assert [json.loads(r.content)["model"] for r in host_identity.sent] == ["gpt-4o", "gpt-4o-mini"]


async def test_embedding_takes_no_extra_params(host_identity):
    for extra in ({"fallbacks": [GEMINI]}, {"extra_params": {"fallbacks": [GEMINI]}}):
        with pytest.raises(TypeError):
            await llm_service.embedding("text-embedding-3-small", ["a"], "k", **extra)
    assert host_identity.sent == []
