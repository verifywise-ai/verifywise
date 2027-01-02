"""A custom OpenAI-compatible server: calls go to its base URL, cost is $0.

The key row decides routing: with an api_base the model is sent as
"openai/<stored model>" to that base, with api_key "none" when the server takes
no key. Without one the LiteLLM kwargs are exactly what they were before.
"""

import json
import os
import sys
from contextlib import asynccontextmanager
from types import SimpleNamespace
from unittest.mock import MagicMock

import httpx
import pytest
from openai import AsyncOpenAI

sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "src"))

import services.cost_service as cost_service  # noqa: E402
import services.litellm_network as litellm_network  # noqa: E402
import services.llm_service as llm_service  # noqa: E402
import services.proxy_service as proxy_service  # noqa: E402
import services.tenant_proxy as tenant_proxy  # noqa: E402

BASE = "http://vllm.internal:8000/v1"
TIMEOUT = llm_service.settings.llm_request_timeout_seconds
MESSAGES = [{"role": "user", "content": "hi"}]


class _Response:
    """Enough of a LiteLLM ModelResponse for chat_completion."""

    def __init__(self):
        self.usage = SimpleNamespace(prompt_tokens=10, completion_tokens=5, total_tokens=15)
        self._hidden_params = {"response_cost": 9.99}

    def model_dump(self):
        return {"model": "served-name", "choices": [{"message": {"content": "ok"}}]}


class _Chunk:
    def __init__(self, content=None, usage=None):
        self.choices = [SimpleNamespace(delta=SimpleNamespace(content=content, tool_calls=None, function_call=None))] if content else []
        self.usage = usage

    def model_dump(self):
        return {"choices": []}


@pytest.fixture
def calls(monkeypatch):
    """Record every LiteLLM call; any pricing lookup reports a non-zero price."""
    recorded = []

    async def acompletion(**kwargs):
        recorded.append(kwargs)
        if kwargs.get("stream"):
            async def gen():
                yield _Chunk(content="hello")
                yield _Chunk(usage=SimpleNamespace(prompt_tokens=10, completion_tokens=5))
            return gen()
        return _Response()

    async def aembedding(**kwargs):
        recorded.append(kwargs)
        return _Response()

    monkeypatch.setattr(llm_service.litellm, "acompletion", acompletion)
    monkeypatch.setattr(llm_service.litellm, "aembedding", aembedding)
    monkeypatch.setattr(llm_service.litellm, "completion_cost", lambda **kw: 1.25)
    monkeypatch.setattr(llm_service.litellm, "cost_per_token", lambda **kw: (1.0, 1.0))
    return recorded


async def _drain(gen):
    return [chunk async for chunk in gen]


# ─── LiteLLM kwargs ──────────────────────────────────────────────────────────

async def test_no_api_base_kwargs_unchanged(calls):
    await llm_service.chat_completion("gpt-4o-mini", MESSAGES, "sk-test", temperature=0.2)
    await _drain(llm_service.stream_chat_completion("gpt-4o-mini", MESSAGES, "sk-test", max_tokens=5))
    await llm_service.embedding("text-embedding-3-small", ["a"], "sk-test")
    await llm_service.chat_completion("gpt-4o-mini", MESSAGES, "sk-test", fallback_models=["gpt-4o"])

    chat, stream, emb, with_fallback = calls
    assert chat == {
        "model": "gpt-4o-mini", "messages": MESSAGES, "api_key": "sk-test",
        "num_retries": 0, "drop_params": True, "temperature": 0.2, "timeout": TIMEOUT,
    }
    assert stream == {
        "model": "gpt-4o-mini", "messages": MESSAGES, "api_key": "sk-test",
        "stream": True, "stream_options": {"include_usage": True},
        "drop_params": True, "max_tokens": 5, "timeout": TIMEOUT,
    }
    assert emb == {
        "model": "text-embedding-3-small", "input": ["a"], "api_key": "sk-test", "timeout": TIMEOUT,
    }
    assert with_fallback["fallbacks"] == [{"model": "gpt-4o", "api_key": "sk-test"}]
    for kwargs in (chat, stream, emb, with_fallback):
        assert "api_base" not in kwargs
    # api_base=None passed explicitly is the same as leaving it out
    await llm_service.chat_completion("gpt-4o-mini", MESSAGES, "sk-test", api_base=None, temperature=0.2)
    assert calls[-1] == chat


async def test_api_base_prefixes_model_and_passes_base(calls):
    await llm_service.chat_completion(
        "meta-llama/Llama-3.1-8B-Instruct", MESSAGES, "sk-local", api_base=BASE,
        fallback_models=["meta-llama/Llama-3.2-3B-Instruct"],
    )
    kwargs = calls[0]
    assert kwargs["model"] == "openai/meta-llama/Llama-3.1-8B-Instruct"
    assert kwargs["api_base"] == BASE
    assert kwargs["api_key"] == "sk-local"
    assert kwargs["fallbacks"] == [{
        "model": "openai/meta-llama/Llama-3.2-3B-Instruct", "api_key": "sk-local", "api_base": BASE,
        "client": kwargs["client"],
    }]


async def test_api_base_keeps_openai_named_model(calls):
    await llm_service.chat_completion("openai/gpt-oss-20b", MESSAGES, "", api_base=BASE)
    assert calls[0]["model"] == "openai/openai/gpt-oss-20b"


async def test_keyless_sends_none(calls):
    await llm_service.chat_completion("m", MESSAGES, "", api_base=BASE)
    await _drain(llm_service.stream_chat_completion("m", MESSAGES, "", api_base=BASE))
    await llm_service.embedding("m", ["a"], "", api_base=BASE)
    assert [c["api_key"] for c in calls] == ["none", "none", "none"]


async def test_stream_passes_api_base(calls):
    await _drain(llm_service.stream_chat_completion("Qwen/Qwen2.5-7B", MESSAGES, "k", api_base=BASE, max_tokens=5))
    kwargs = calls[0]
    assert kwargs["model"] == "openai/Qwen/Qwen2.5-7B"
    assert kwargs["api_base"] == BASE
    assert kwargs["stream"] is True
    assert kwargs["max_tokens"] == 5


async def test_embedding_passes_api_base(calls):
    result = await llm_service.embedding("BAAI/bge-m3", ["a"], "k", api_base=BASE)
    assert calls[0] == {
        "model": "openai/BAAI/bge-m3", "input": ["a"], "api_key": "k", "api_base": BASE,
        "client": calls[0]["client"], "timeout": TIMEOUT,
    }
    # The stored name is reported back, not the routing prefix
    assert result["model"] == "BAAI/bge-m3"


async def test_custom_priced_name_costs_zero(calls):
    # The same name on a hosted key is priced; on a custom server it is free
    hosted = await llm_service.chat_completion("gpt-4o-mini", MESSAGES, "sk")
    assert hosted["cost_usd"] == 1.25

    chat = await llm_service.chat_completion("gpt-4o-mini", MESSAGES, "", api_base=BASE)
    assert chat["cost_usd"] == 0.0
    assert chat["usage"]["total_tokens"] == 15

    chunks = await _drain(llm_service.stream_chat_completion("gpt-4o-mini", MESSAGES, "", api_base=BASE))
    final = json.loads(chunks[-2][len("data: "):])
    assert final["cost_usd"] == 0.0
    assert final["usage"]["total_tokens"] == 15

    emb = await llm_service.embedding("gpt-4o-mini", ["a"], "", api_base=BASE)
    assert emb["cost_usd"] == 0.0


# ─── Redirects and stream usage on a custom server ──────────────────────────

def _assert_no_redirect_client(client, api_key):
    # LiteLLM's own OpenAI client follows redirects; a custom server's must not,
    # or a 3xx could send the request (and its key) to another host.
    assert isinstance(client, AsyncOpenAI)
    assert client._client.follow_redirects is False
    assert str(client.base_url).rstrip("/") == BASE
    assert client.api_key == api_key


async def test_custom_calls_do_not_follow_redirects(calls):
    await llm_service.chat_completion("m", MESSAGES, "sk-local", api_base=BASE, fallback_models=["m2"])
    await _drain(llm_service.stream_chat_completion("m", MESSAGES, "", api_base=BASE))
    await llm_service.embedding("m", ["a"], "sk-local", api_base=BASE)

    chat, stream, emb = calls
    _assert_no_redirect_client(chat["client"], "sk-local")
    _assert_no_redirect_client(stream["client"], "none")
    _assert_no_redirect_client(emb["client"], "sk-local")
    # A fallback on the same server uses the same client
    assert chat["fallbacks"][0]["client"] is chat["client"]
    # One client per call, closed once the call is over
    assert len({id(c["client"]) for c in calls}) == 3
    for kwargs in calls:
        assert kwargs["client"].is_closed()


async def test_custom_client_closed_when_call_fails(monkeypatch):
    seen = []

    async def failing(**kwargs):
        seen.append(kwargs["client"])
        raise RuntimeError("boom")

    monkeypatch.setattr(llm_service.litellm, "acompletion", failing)
    monkeypatch.setattr(llm_service.litellm, "aembedding", failing)
    with pytest.raises(llm_service.ProviderCallError):
        await llm_service.chat_completion("m", MESSAGES, "k", api_base=BASE)
    with pytest.raises(RuntimeError):
        await _drain(llm_service.stream_chat_completion("m", MESSAGES, "k", api_base=BASE))
    with pytest.raises(RuntimeError):
        await llm_service.embedding("m", ["a"], "k", api_base=BASE)
    assert len(seen) == 3
    assert all(c.is_closed() for c in seen)


async def test_hosted_calls_carry_no_client(calls):
    await llm_service.chat_completion("gpt-4o-mini", MESSAGES, "sk")
    await _drain(llm_service.stream_chat_completion("gpt-4o-mini", MESSAGES, "sk"))
    await llm_service.embedding("text-embedding-3-small", ["a"], "sk")
    assert all("client" not in kwargs for kwargs in calls)


async def test_custom_stream_sends_no_stream_options(calls, monkeypatch):
    # Some OpenAI-compatible servers reject stream_options; usage falls back to the estimate
    estimated = {"prompt_tokens": 4, "completion_tokens": 2, "total_tokens": 6}
    monkeypatch.setattr(llm_service, "calculate_stream_cost", lambda *a, **kw: (0.5, estimated))

    async def no_usage(**kwargs):
        calls.append(kwargs)

        async def gen():
            yield _Chunk(content="hello")
        return gen()

    monkeypatch.setattr(llm_service.litellm, "acompletion", no_usage)
    chunks = await _drain(llm_service.stream_chat_completion("m", MESSAGES, "k", api_base=BASE))
    assert "stream_options" not in calls[0]
    final = json.loads(chunks[-2][len("data: "):])
    assert final == {"cost_usd": 0.0, "usage": estimated}

    # Hosted streams still ask for usage
    await _drain(llm_service.stream_chat_completion("gpt-4o-mini", MESSAGES, "k"))
    assert calls[1]["stream_options"] == {"include_usage": True}


# ─── Budget estimate ─────────────────────────────────────────────────────────

def test_estimate_endpoint_prompt_cost_zero_for_custom(monkeypatch):
    monkeypatch.setattr(cost_service, "estimate_prompt_cost", lambda *a, **kw: 3.0)
    endpoint = {"model": "gpt-4o-mini", "api_base": BASE}
    assert cost_service.estimate_endpoint_prompt_cost(endpoint, MESSAGES) == 0.0


def test_estimate_endpoint_prompt_cost_delegates_for_hosted(monkeypatch):
    seen = {}

    def fake(model, messages, max_tokens=4096, tools=None):
        seen.update(model=model, messages=messages, max_tokens=max_tokens, tools=tools)
        return 3.0

    monkeypatch.setattr(cost_service, "estimate_prompt_cost", fake)
    tools = [{"type": "function", "function": {"name": "f"}}]
    for endpoint in ({"model": "gpt-4o-mini", "api_base": None}, {"model": "gpt-4o-mini"}):
        assert cost_service.estimate_endpoint_prompt_cost(endpoint, MESSAGES, 100, tools) == 3.0
        assert seen == {"model": "gpt-4o-mini", "messages": MESSAGES, "max_tokens": 100, "tools": tools}


# ─── Endpoint resolvers carry api_base and tolerate a keyless row ────────────

def _row(**over):
    row = {
        "id": 3, "slug": "local", "display_name": "Local", "provider": "custom_openai",
        "model": "meta-llama/Llama-3.1-8B-Instruct", "max_tokens": None, "temperature": None,
        "system_prompt": None, "rate_limit_rpm": None, "prompt_id": None, "prompt_label": None,
        "fallback_endpoint_id": None, "is_active": True, "cache_enabled": False,
        "cache_ttl_seconds": None, "allowed_role_ids": None,
        "encrypted_key": None, "api_base": BASE, "key_is_active": True,
    }
    row.update(over)
    return row


def _fake_db(monkeypatch, module, row):
    sql_seen = []

    @asynccontextmanager
    async def get_db():
        result = MagicMock()
        result.mappings.return_value.fetchone.return_value = row
        db = MagicMock()

        async def execute(sql, params):
            sql_seen.append(" ".join(str(sql).split()))
            return result

        db.execute = execute
        yield db

    monkeypatch.setattr(module, "get_db", get_db)

    def decrypt(value):
        if not value:
            raise ValueError("decrypt called with an empty value")
        return f"plain:{value}"

    # Both resolvers decrypt through proxy_service.decrypt_endpoint_key
    monkeypatch.setattr(proxy_service, "decrypt_api_key", decrypt)
    return sql_seen


async def test_resolver_returns_api_base_and_blank_key_for_null(monkeypatch):
    sql = _fake_db(monkeypatch, proxy_service, _row())
    endpoint = await proxy_service.resolve_endpoint_for_key(1, "local", [])
    assert endpoint["api_base"] == BASE
    assert endpoint["decrypted_key"] == ""
    assert "k.api_base" in sql[0]

    by_id = await proxy_service.resolve_endpoint_by_id(1, 3)
    assert by_id["api_base"] == BASE
    assert by_id["decrypted_key"] == ""
    assert "k.api_base" in sql[1]

    # A stored key is still decrypted
    _fake_db(monkeypatch, proxy_service, _row(encrypted_key="enc"))
    endpoint = await proxy_service.resolve_endpoint_for_key(1, "local", [])
    assert endpoint["decrypted_key"] == "plain:enc"


async def test_tenant_resolver_returns_api_base_and_blank_key_for_null(monkeypatch):
    sql = _fake_db(monkeypatch, tenant_proxy, _row(encrypted_key=""))
    endpoint = await tenant_proxy.resolve_endpoint(1, "local", role_id=1)
    assert endpoint["api_base"] == BASE
    assert endpoint["decrypted_key"] == ""
    assert "k.api_base" in sql[0]

    by_id = await tenant_proxy.resolve_endpoint_by_id(1, 3)
    assert by_id["api_base"] == BASE
    assert by_id["decrypted_key"] == ""
    assert "k.api_base" in sql[1]


async def test_resolvers_join_key_by_org(monkeypatch):
    # An endpoint pointing at another organization's key must not resolve with it
    org_join = "k.organization_id = e.organization_id"
    sql = _fake_db(monkeypatch, proxy_service, _row())
    await proxy_service.resolve_endpoint_for_key(1, "local", [])
    await proxy_service.resolve_endpoint_by_id(1, 3)
    tenant_sql = _fake_db(monkeypatch, tenant_proxy, _row())
    await tenant_proxy.resolve_endpoint(1, "local", role_id=1)
    await tenant_proxy.resolve_endpoint_by_id(1, 3)
    statements = sql + tenant_sql
    assert len(statements) == 4
    for statement in statements:
        assert f"JOIN ai_gateway_api_keys k ON e.api_key_id = k.id AND {org_join}" in statement


# ─── Tenant 502s hide a custom server's error text ───────────────────────────

SERVER_ERROR = "Connection refused: http://10.0.0.5:8000/v1/chat/completions body=<internal>"


@pytest.fixture
def failing_tenant(monkeypatch):
    """A tenant pipeline whose provider call fails with SERVER_ERROR."""
    endpoint = {"id": 3, "slug": "local", "provider": "custom_openai", "model": "m",
                "decrypted_key": "", "api_base": BASE, "fallback_endpoint_id": None}

    async def resolve(*a, **kw):
        return dict(endpoint)

    async def passthrough(org, messages, *a, **kw):
        return messages

    async def noop(*a, **kw):
        return None

    async def build(_org, _endpoint, msgs, _metadata, **_kw):
        return msgs, {}

    async def ok(*a, **kw):
        return True

    async def no_config(_org):
        return [], {}

    async def fail(*a, **kw):
        raise RuntimeError(SERVER_ERROR)

    async def fail_stream(*a, **kw):
        raise RuntimeError(SERVER_ERROR)
        yield  # pragma: no cover

    monkeypatch.setattr(tenant_proxy, "resolve_endpoint", resolve)
    monkeypatch.setattr(tenant_proxy, "run_guardrails", passthrough)
    monkeypatch.setattr(tenant_proxy, "get_guardrail_config", no_config)
    monkeypatch.setattr(tenant_proxy, "build_final_messages", build)
    monkeypatch.setattr(tenant_proxy, "estimate_endpoint_prompt_cost", lambda *a, **kw: 0.0)
    monkeypatch.setattr(tenant_proxy, "check_org_budget", ok)
    monkeypatch.setattr(tenant_proxy, "_finalize_spend", noop)
    monkeypatch.setattr(tenant_proxy, "chat_completion", fail)
    monkeypatch.setattr(tenant_proxy, "embedding", fail)
    monkeypatch.setattr(tenant_proxy, "stream_chat_completion", fail_stream)
    return endpoint


async def _tenant_502s():
    from fastapi import HTTPException

    details = []
    with pytest.raises(HTTPException) as chat:
        await tenant_proxy.tenant_chat_completion(1, "local", MESSAGES, user_id=1)
    details.append(chat.value)
    with pytest.raises(HTTPException) as stream:
        await _drain(tenant_proxy.tenant_stream_completion(1, "local", MESSAGES, user_id=1))
    details.append(stream.value)
    with pytest.raises(HTTPException) as emb:
        await tenant_proxy.tenant_embedding(1, "local", "a", user_id=1)
    details.append(emb.value)
    assert [e.status_code for e in details] == [502, 502, 502]
    return [e.detail for e in details]


async def test_tenant_502_hides_custom_server_error(failing_tenant):
    assert await _tenant_502s() == [tenant_proxy.CUSTOM_SERVER_ERROR] * 3
    assert tenant_proxy.CUSTOM_SERVER_ERROR == "The model server returned an error."


async def test_tenant_502_keeps_hosted_error(failing_tenant, monkeypatch):
    failing_tenant.update(provider="openai", api_base=None, decrypted_key="sk")
    assert await _tenant_502s() == [SERVER_ERROR] * 3


def test_custom_client_uses_litellm_ssl_settings(monkeypatch):
    # Internal servers often sit behind an internal CA: the custom client must honour
    # the same SSL_VERIFY / SSL_CERT_FILE settings LiteLLM applies to hosted calls.
    sentinel = object()
    seen = {}
    real_transport = httpx.AsyncHTTPTransport

    class RecordingTransport(real_transport):
        def __init__(self, **kwargs):
            seen.update(kwargs)
            super().__init__(**{**kwargs, "verify": True})

    monkeypatch.setattr(litellm_network, "get_ssl_configuration", lambda: sentinel)
    monkeypatch.setattr(httpx, "AsyncHTTPTransport", RecordingTransport)
    client = litellm_network.custom_server_client("k", BASE)
    assert seen["verify"] is sentinel
    assert client._client.follow_redirects is False
