"""Calls to a custom model server through LiteLLM connect only to checked addresses.

Each test makes a real call through LiteLLM and the OpenAI client to a local server.
"""

import json

import litellm
import pytest
from litellm.litellm_core_utils import url_utils

from config import settings
from services import litellm_network
from services.llm_service import ProviderCallError, chat_completion, embedding, stream_chat_completion
from utils.safe_outbound_url import UnsafeOutboundUrlError
from outbound_fakes import PUBLIC, FakeNetwork, LocalServer, chat_answer

HOST = "models.example.com"
MESSAGES = [{"role": "user", "content": "hi"}]


@pytest.fixture
def block(monkeypatch):
    monkeypatch.setattr(settings, "outbound_block_private_networks", True)


@pytest.fixture
def network(monkeypatch):
    return FakeNetwork(monkeypatch)


async def _chat(api_base):
    result = await chat_completion("m", MESSAGES, "sk-custom", api_base=api_base)
    return result["choices"][0]["message"]["content"]


async def _bridged_chat(api_base):
    """LiteLLM sends these to /responses with an HTTP client of its own."""
    result = await chat_completion("responses/m", MESSAGES, "sk-custom", api_base=api_base)
    return result["choices"][0]["message"]["content"]


async def _stream(api_base):
    chunks = [c async for c in stream_chat_completion("m", MESSAGES, "sk-custom", api_base=api_base)]
    return json.loads(chunks[0][6:])["choices"][0]["delta"]["content"]


async def _embed(api_base):
    result = await embedding("m", ["hi"], "sk-custom", api_base=api_base)
    return result["response"]["data"][0]["index"]


CALLS = pytest.mark.parametrize("call,path", [
    (_chat, "/v1/chat/completions"),
    (_bridged_chat, "/v1/responses"),
    (_stream, "/v1/chat/completions"),
    (_embed, "/v1/embeddings"),
])


@CALLS
async def test_name_that_changes_to_a_private_address_is_not_reached(block, network, call, path):
    async with LocalServer(chat_answer) as public, LocalServer(chat_answer) as private:
        network.names[HOST] = [[PUBLIC], ["127.0.0.1"]]
        network.routes[PUBLIC] = public.port
        api_base = f"http://{HOST}:{private.port}/v1"
        assert await call(api_base) in ("hi", 0)
        assert public.requests == [("POST", path)]
        with pytest.raises(Exception) as err:
            await call(api_base)
    assert (public.connections, private.connections) == (1, 0)
    refusal = err.value.cause if isinstance(err.value, ProviderCallError) else err.value
    assert isinstance(refusal, UnsafeOutboundUrlError)
    assert str(refusal) == f"URL host '{HOST}' is not allowed (resolves to a private network address)"


@CALLS
async def test_private_server_is_reached_with_the_setting_off(network, call, path):
    async with LocalServer(chat_answer) as private:
        network.names[HOST] = [["127.0.0.1"]]
        assert await call(f"http://{HOST}:{private.port}/v1") in ("hi", 0)
        assert await call(f"http://127.0.0.1:{private.port}/v1") in ("hi", 0)
    assert private.requests == [("POST", path)] * 2


@CALLS
async def test_redirect_to_a_private_address_is_not_followed(block, network, call, path):
    async with LocalServer(chat_answer) as private:
        target = f"http://127.0.0.1:{private.port}{path}"
        async with LocalServer(lambda *_: (307, {"Location": target}, b"")) as public:
            network.names[HOST] = [[PUBLIC]]
            network.routes[PUBLIC] = public.port
            with pytest.raises(Exception):
                await call(f"http://{HOST}/v1")
            assert public.connections >= 1
    assert private.connections == 0


def test_litellm_has_what_is_replaced():
    """Both are replaced in LiteLLM itself: see services/litellm_network.py."""
    from litellm.responses import main as responses

    assert responses.http_client_of is litellm_network._responses_client
    assert url_utils._is_blocked_ip is litellm_network._media_address_refused


# ─── A model name that leads to an address ───────────────────────────────────

@pytest.mark.parametrize("model", [
    "huggingface/http://10.0.0.5:8080", "huggingface/https://models.example.com/x", "oobabooga/http://localhost:5000",
    "huggingface/HTTP://10.0.0.5",
])
async def test_model_name_with_an_address_is_refused_with_the_setting_on(block, network, model):
    with pytest.raises(UnsafeOutboundUrlError) as err:
        await litellm_network.check_model_address(model)
    assert str(err.value) == litellm_network.ADDRESS_IN_MODEL
    for call in (
        chat_completion(model, MESSAGES, "sk"), chat_completion("openai/m", MESSAGES, "sk", fallback_models=[model]),
        embedding(model, ["hi"], "sk"), anext(stream_chat_completion(model, MESSAGES, "sk")),
    ):
        with pytest.raises((ProviderCallError, UnsafeOutboundUrlError), match="model name"):
            await call


async def test_model_name_with_an_address_works_with_the_setting_off(network):
    network.names["models.internal"] = [["10.0.0.5"]]
    for model in ("huggingface/http://10.0.0.5:8080", "huggingface/http://models.internal/x", "openai/gpt-4o"):
        await litellm_network.check_model_address(model)


async def test_model_name_with_the_metadata_address_is_always_refused(network):
    network.names["meta.example.com"] = [["169.254.169.254"]]
    for model in ("huggingface/http://169.254.169.254/latest", "huggingface/http://meta.example.com/x"):
        with pytest.raises(UnsafeOutboundUrlError):
            await litellm_network.check_model_address(model)


async def test_custom_server_model_may_hold_any_text(block, network):
    async with LocalServer(chat_answer) as public:
        network.names[HOST] = [[PUBLIC]]
        network.routes[PUBLIC] = public.port
        await chat_completion("ollama/http://m", MESSAGES, "sk", api_base=f"http://{HOST}/v1")
        assert public.connections == 1


def _provider_bases() -> dict[str, str]:
    """Where LiteLLM sends each provider's calls when no address is given."""
    bases = {}
    for provider in litellm.provider_list:
        name = getattr(provider, "value", provider)
        try:
            base = litellm.get_llm_provider(f"{name}/some-model")[3]
        except Exception:
            continue
        if base:
            bases[name] = base
    return bases


async def test_providers_on_the_gateways_own_host_are_refused_with_the_setting_on(block, monkeypatch):
    for variable in litellm_network.LOCAL_PROVIDERS.values():
        monkeypatch.delenv(variable, raising=False)
    local = {name for name, base in _provider_bases().items() if "localhost" in base or "127.0.0.1" in base}
    assert local and local <= set(litellm_network.LOCAL_PROVIDERS)
    for name, variable in litellm_network.LOCAL_PROVIDERS.items():
        with pytest.raises(UnsafeOutboundUrlError, match="not available on this deployment"):
            await litellm_network.check_model_address(f"{name}/some-model")
        # An address set by the operator keeps working
        with monkeypatch.context() as operator:
            operator.setenv(variable, "http://10.0.0.5:11434")
            await litellm_network.check_model_address(f"{name}/some-model")


async def test_providers_on_the_gateways_own_host_work_with_the_setting_off():
    for name in litellm_network.LOCAL_PROVIDERS:
        await litellm_network.check_model_address(f"{name}/some-model")


# ─── Images and files named in a message ─────────────────────────────────────

def test_addresses_in_messages_follow_the_policy(monkeypatch):
    """LiteLLM fetches these itself, for providers that take no URL."""
    for address in ("10.0.0.5", "127.0.0.1", "169.254.169.254", "169.254.1.1", "fe80::1", "fe80::a9fe:a9fe"):
        assert url_utils._is_blocked_ip(address)
    assert url_utils._is_blocked_ip("64:ff9b::a9fe:101")  # by the policy, not by LiteLLM
    assert not litellm_network._litellm_address_refused("64:ff9b::a9fe:101")
    assert not url_utils._is_blocked_ip("64:ff9b::a00:5") and not url_utils._is_blocked_ip(PUBLIC)
    monkeypatch.setattr(settings, "outbound_block_private_networks", True)
    assert url_utils._is_blocked_ip("64:ff9b::a00:5") and url_utils._is_blocked_ip("2002:a00:5::1")
    assert not url_utils._is_blocked_ip(PUBLIC)


async def test_refused_image_does_not_reveal_its_address(monkeypatch):
    monkeypatch.setattr(url_utils.socket, "getaddrinfo", lambda *a, **k: [(2, 1, 6, "", ("10.9.8.7", 80))])
    messages = [{"role": "user", "content": [
        {"type": "text", "text": "what is this?"},
        {"type": "image_url", "image_url": {"url": "http://intranet.example.com/a.png"}},
    ]}]
    with pytest.raises(ProviderCallError) as err:
        await chat_completion("gemini/gemini-2.5-flash", messages, "sk")
    assert "10.9.8.7" not in str(err.value) and "not allowed" in str(err.value)


@pytest.mark.parametrize("model", ["ollama/llama3", "ollama_chat/llama3", "lemonade/some-model"])
async def test_price_of_a_local_provider_is_not_asked_from_the_gateways_own_host(block, network, monkeypatch, model):
    import socket

    from services import cost_service

    asked = []

    def lookup(host, *_args, **_kwargs):
        asked.append(host)
        raise socket.gaierror("no lookups in this test")

    for variable in litellm_network.LOCAL_PROVIDERS.values():
        monkeypatch.delenv(variable, raising=False)
    monkeypatch.setattr(socket, "getaddrinfo", lookup)
    assert cost_service.calculate_stream_cost(model, [{"role": "user", "content": "hi"}], "ok")[0] == 0.0
    assert cost_service.estimate_prompt_cost(model, [{"role": "user", "content": "hi"}]) == 0.0
    assert cost_service.validate_model(model) is None
    assert asked == []
