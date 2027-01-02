"""LiteLLM's own clients, for hosted providers: their connections are checked, they
don't follow redirects, and they work as before in every other way.

The servers are local. The names and the certificate are the tests' own.
"""

import ast
import asyncio
import base64
import json
import logging
import re
import socket
import ssl
import subprocess
import sys
import traceback
from pathlib import Path

import aiohttp
import httpx
import litellm
import pytest
from litellm.litellm_core_utils import url_utils
from litellm.llms.custom_httpx import http_handler
from litellm.rust_bridge import catalog
from litellm.rust_bridge.catalog import Route, RouteContext
from litellm.rust_bridge.configuration import Rollout
from litellm.rust_bridge.host.routes import messages as native_messages

from config import settings
from routers import completions
from services import litellm_clients, litellm_network, llm_service, messages_service
from utils.messages_format import Prompt
from services.tenant_proxy import _provider_error_detail
from utils.safe_outbound_url import BlockedAddressError, UnsafeOutboundUrlError
from outbound_fakes import PUBLIC, FakeNetwork, LocalServer, certificate, chat_answer

OPENAI = "api.openai.com"
ANTHROPIC = "api.anthropic.com"
AGENTCORE = "bedrock-agentcore.us-east-1.amazonaws.com"
RUNTIME = "bedrock/agentcore/arn:aws:bedrock-agentcore:us-east-1:123456789012:runtime/agent"
ASK = [{"role": "user", "content": "hi"}]
PRIVATE = "127.0.0.1"
LINK_LOCAL = "169.254.10.10"


@pytest.fixture(params=[False, True], ids=["setting off", "setting on"])
def blocks(request, monkeypatch):
    monkeypatch.setattr(settings, "outbound_block_private_networks", request.param)
    return request.param


@pytest.fixture
def block(monkeypatch):
    monkeypatch.setattr(settings, "outbound_block_private_networks", True)


@pytest.fixture(scope="module")
def tls(tmp_path_factory):
    return certificate(tmp_path_factory.mktemp("tls"), OPENAI, ANTHROPIC, AGENTCORE, "server.example.com")


@pytest.fixture
def network(monkeypatch, tls):
    for name in ("HTTP_PROXY", "HTTPS_PROXY", "ALL_PROXY", "NO_PROXY", "OPENAI_API_BASE", "OPENAI_BASE_URL"):
        monkeypatch.delenv(name, raising=False)
        monkeypatch.delenv(name.lower(), raising=False)
    monkeypatch.setattr("urllib.request.getproxies_macosx_sysconf", dict, raising=False)
    monkeypatch.setenv("SSL_CERT_FILE", tls[1])
    litellm.in_memory_llm_clients_cache.flush_cache()
    yield FakeNetwork(monkeypatch)
    litellm.in_memory_llm_clients_cache.flush_cache()


async def _chat(model, key="key"):
    return (await llm_service.chat_completion(model, ASK, key))


async def _stream(model, key="key"):
    return [chunk async for chunk in llm_service.stream_chat_completion(model, ASK, key)]


async def _embed(model, key="key"):
    return await llm_service.embedding(model, ["hi"], key)


async def _messages(model, key="key", stream=False):
    """The format of /v1/messages."""
    endpoint = {"model": model, "api_base": None, "decrypted_key": key, "vertex": None}
    return await messages_service.send(endpoint, Prompt(None, ASK), {"max_tokens": 5}, {}, stream)


async def _stream_messages(model, key="key"):
    return [part async for part in await _messages(model, key, True)]


CALLS = pytest.mark.parametrize("call, model, host", [
    (_chat, "openai/gpt-4o-mini", OPENAI),
    (_stream, "openai/gpt-4o-mini", OPENAI),
    (_embed, "openai/text-embedding-3-small", OPENAI),
    (_chat, "anthropic/claude-sonnet-4-5", ANTHROPIC),
    (_stream, "anthropic/claude-sonnet-4-5", ANTHROPIC),
    (_messages, "anthropic/claude-sonnet-4-5", ANTHROPIC),
    (_stream_messages, "anthropic/claude-sonnet-4-5", ANTHROPIC),
    (_chat, RUNTIME, AGENTCORE),
    (_stream, RUNTIME, AGENTCORE),
], ids=lambda value: value.__name__ if callable(value) else None)
OPENAI_CALLS = pytest.mark.parametrize("call, model", [
    (_chat, "openai/gpt-4o-mini"), (_stream, "openai/gpt-4o-mini"), (_embed, "openai/text-embedding-3-small"),
], ids=lambda value: value.__name__ if callable(value) else None)
# A provider whose model name can hold an address
ADDRESS_CALLS = pytest.mark.parametrize("call", [_chat, _stream, _embed], ids=lambda value: value.__name__)


FAILURES = (llm_service.ProviderCallError, messages_service.MessagesCallError, UnsafeOutboundUrlError)


def _is_refusal(error: BaseException) -> bool:
    if isinstance(error, messages_service.MessagesCallError):  # it has the text only
        return "is not allowed" in str(error)
    return isinstance(_refusal(error), BlockedAddressError)


def _refusal(error: BaseException) -> UnsafeOutboundUrlError:
    return error.cause if isinstance(error, llm_service.ProviderCallError) else error


# ─── What is connected to ─────────────────────────────────────────────────────

@OPENAI_CALLS
async def test_hosted_calls_work(blocks, network, tls, call, model):
    async with LocalServer(chat_answer, tls=tls[0]) as server:
        network.names[OPENAI] = [[PUBLIC]]
        network.routes[PUBLIC] = server.port
        assert await call(model)
    assert network.opened == [PUBLIC]


@CALLS
async def test_hosted_name_with_a_private_address_is_refused_with_the_setting_on(block, network, call, model, host):
    network.names[host] = [[PRIVATE]]
    with pytest.raises(FAILURES) as error:
        await call(model)
    assert _is_refusal(error.value)
    assert PRIVATE not in str(error.value)
    assert network.lookups and network.opened == []


@CALLS
async def test_hosted_name_with_a_link_local_address_is_always_refused(blocks, network, call, model, host):
    network.names[host] = [[LINK_LOCAL]]
    with pytest.raises(FAILURES) as error:
        await call(model)
    assert _is_refusal(error.value)
    assert network.opened == []


@OPENAI_CALLS
async def test_hosted_name_with_a_private_address_works_with_the_setting_off(network, tls, call, model):
    """A provider's private endpoint in the operator's own network."""
    async with LocalServer(chat_answer, tls=tls[0]) as server:
        network.names[OPENAI] = [["10.1.2.3"]]
        network.routes["10.1.2.3"] = server.port
        assert await call(model)


@ADDRESS_CALLS
async def test_address_in_a_model_name_is_checked_again_when_connecting(network, call):
    """Setting off: the name is public when the call is checked, and link-local after."""
    network.names["server.example.com"] = [[PUBLIC], [LINK_LOCAL]]
    with pytest.raises((llm_service.ProviderCallError, UnsafeOutboundUrlError)) as error:
        await call("oobabooga/http://server.example.com")
    assert isinstance(_refusal(error.value), BlockedAddressError)
    assert network.opened == []


# ─── Redirects ────────────────────────────────────────────────────────────────

@CALLS
async def test_redirect_of_a_hosted_provider_is_not_followed(blocks, network, tls, call, model, host):
    async with LocalServer() as other:
        location = f"http://127.0.0.1:{other.port}/other"
        async with LocalServer(lambda *_: (303, {"Location": location}, b"moved"), tls=tls[0]) as server:
            network.names[host] = [[PUBLIC]]
            network.routes[PUBLIC] = server.port
            with pytest.raises(FAILURES) as error:
                await call(model)
    assert server.connections > 0 and other.connections == 0
    assert "redirect" in str(_refusal(error.value))
    assert "moved" not in str(error.value) and location not in str(error.value)


@ADDRESS_CALLS
async def test_redirect_of_an_address_in_a_model_name_is_not_followed(network, call):
    async with LocalServer() as other:
        answer = (307, {"Location": f"http://127.0.0.1:{other.port}/"}, b"moved")
        async with LocalServer(lambda *_: answer) as server:
            with pytest.raises((llm_service.ProviderCallError, UnsafeOutboundUrlError)):
                await call(f"oobabooga/http://127.0.0.1:{server.port}")
    assert server.connections > 0 and other.connections == 0


# ─── What the caller is told ──────────────────────────────────────────────────

async def test_text_of_a_server_in_a_model_name_is_not_passed_on(network):
    async with LocalServer(lambda *_: (500, {}, b"text of the server")) as server:
        model = f"oobabooga/http://127.0.0.1:{server.port}"
        with pytest.raises(llm_service.ProviderCallError) as error:
            await _chat(model)
    assert "text of the server" not in _provider_error_detail({"model": model, "api_base": None}, error.value)


async def test_text_of_a_hosted_provider_is_passed_on(network, tls):
    body = json.dumps({"error": {"message": "no such model", "type": "invalid_request_error"}}).encode()
    async with LocalServer(lambda *_: (404, {"Content-Type": "application/json"}, body), tls=tls[0]) as server:
        network.names[OPENAI] = [[PUBLIC]]
        network.routes[PUBLIC] = server.port
        with pytest.raises(llm_service.ProviderCallError) as error:
            await _chat("openai/gpt-4o-mini")
    assert "no such model" in _provider_error_detail({"model": "openai/gpt-4o-mini", "api_base": None}, error.value)


async def test_prompt_test_call_does_not_pass_on_the_text_of_a_server_in_a_model_name(network):
    async with LocalServer(lambda *_: (500, {}, b"text of the server")) as server:
        model = f"oobabooga/http://127.0.0.1:{server.port}"
        with pytest.raises(llm_service.ProviderCallError) as error:
            await _chat(model)
    assert b"text of the server" in completions._provider_error(error.value, "key", ["openai/gpt-4o"]).body
    for models in ([model], ["openai/gpt-4o", model]):
        assert b"text of the server" not in completions._provider_error(error.value, "key", models).body


NO_AIOHTTP = {"DISABLE_AIOHTTP_TRANSPORT": "True"}
VARIANTS = pytest.mark.parametrize("variant", [{}, NO_AIOHTTP, {"LITELLM_HTTP2": "True"}], ids=str)
CLAUDE_CALLS = pytest.mark.parametrize(
    "call", [_chat, _stream, _messages, _stream_messages], ids=lambda value: value.__name__)


def _free_port() -> int:
    with socket.socket() as taken:
        taken.bind(("127.0.0.1", 0))
        return taken.getsockname()[1]


def _texts(error: BaseException, model: str) -> str:
    """All an organization can read of a failed call: the HTTP detail, the spend
    row and the answer of a prompt test."""
    texts = [str(error), _provider_error_detail({"model": model, "api_base": None}, error)]
    if isinstance(error, llm_service.ProviderCallError):
        texts.append(completions._provider_error(error, "key", [model]).body.decode())
    return "\n".join(texts)


def _status(error: BaseException) -> tuple:
    cause = getattr(error, "cause", error)
    return type(cause).__name__, getattr(cause, "status_code", None)


@VARIANTS
@CLAUDE_CALLS
async def test_failed_connection_does_not_tell_the_address(blocks, network, monkeypatch, variant, call):
    """At a name, at an address the operator set, and at a proxy."""
    for variable, value in variant.items():
        monkeypatch.setenv(variable, value)
    model, port = "anthropic/claude-sonnet-4-5", _free_port()
    network.names[ANTHROPIC] = [[PUBLIC]]
    network.routes[PUBLIC] = port
    network.names["models.internal"] = [["10.1.2.3", "10.1.2.4"]]
    network.routes["10.1.2.3"] = network.routes["10.1.2.4"] = port
    found = []
    for variable, value in (
        (None, None), ("ANTHROPIC_API_BASE", "http://models.internal:8000"),
        ("ANTHROPIC_API_BASE", f"http://127.0.0.1:{port}"), ("HTTPS_PROXY", f"http://127.0.0.1:{port}"),
    ):
        litellm.in_memory_llm_clients_cache.flush_cache()
        with monkeypatch.context() as environment:
            if variable:
                environment.setenv(variable, value)
            with pytest.raises(Exception) as error:
                await call(model)
        texts = _texts(error.value, model)
        for hidden in (PUBLIC, "10.1.2", "127.0.0.1", "models.internal", "::1", str(port)):
            assert hidden not in texts
        found.append(_status(error.value))
    expected = ("MessagesCallError", 502) if "messages" in call.__name__ else ("InternalServerError", 500)
    assert found == [expected] * 4


async def test_failed_connection_names_the_host_and_the_reason(network, caplog):
    network.names[ANTHROPIC] = [[PUBLIC]]
    network.routes[PUBLIC] = _free_port()
    with caplog.at_level("WARNING", logger="uvicorn"), pytest.raises(llm_service.ProviderCallError) as error:
        await _chat("anthropic/claude-sonnet-4-5")
    assert f"Cannot connect to {ANTHROPIC}:443 [Connection refused]" in str(error.value)
    assert f"No connection to {ANTHROPIC}:443: NotConnected" in caplog.text
    assert PUBLIC not in caplog.text


@pytest.mark.parametrize("variant", [{}, NO_AIOHTTP], ids=str)
async def test_answer_of_a_proxy_does_not_tell_its_address(blocks, network, monkeypatch, variant):
    for variable, value in variant.items():
        monkeypatch.setenv(variable, value)
    async with LocalServer(lambda *_: (502, {}, b"")) as proxy:
        monkeypatch.setenv("HTTPS_PROXY", f"http://127.0.0.1:{proxy.port}")
        for call in (_chat, _messages):
            with pytest.raises(FAILURES) as error:
                await call("anthropic/claude-sonnet-4-5")
            texts = _texts(error.value, "anthropic/claude-sonnet-4-5")
            assert "502" in texts and "127.0.0.1" not in texts and str(proxy.port) not in texts


def _all_of(error: BaseException) -> str:
    """The text, repr and traceback of an error and of each it came from."""
    parts, seen = ["".join(traceback.format_exception(error))], set()
    while error is not None and id(error) not in seen:
        seen.add(id(error))
        parts += [str(error), repr(error)]
        error = getattr(error, "cause", None) or error.__cause__ or error.__context__
    return "\n".join(parts)


async def _not_http(reader, writer):
    await reader.readuntil(b"\r\n\r\n")
    writer.write(b"something else\r\n\r\n")
    await writer.drain()
    writer.close()


def _tunnel_to(context):
    async def serve(reader, writer):
        await reader.readuntil(b"\r\n\r\n")
        writer.write(b"HTTP/1.1 200 OK\r\n\r\n")
        await writer.drain()
        try:
            await writer.start_tls(context)
        except (ConnectionError, ssl.SSLError):
            pass
        writer.close()
    return serve


@pytest.mark.parametrize("variant", [{}, {"AIOHTTP_TRUST_ENV": "True"}, NO_AIOHTTP], ids=str)
@pytest.mark.parametrize("answer", ["refuses", "no connection", "not http", "other certificate"])
async def test_password_of_a_proxy_is_told_to_no_one(network, monkeypatch, caplog, tls, variant, answer):
    """LiteLLM passes the proxy to aiohttp itself, or has it read the environment."""
    for variable, value in variant.items():
        monkeypatch.setenv(variable, value)
    monkeypatch.setattr(litellm, "aiohttp_trust_env", "AIOHTTP_TRUST_ENV" in variant)
    if answer == "other certificate":  # one that no CA here has signed
        monkeypatch.delenv("SSL_CERT_FILE")
    async with LocalServer(lambda *_: (407, {}, b"")) as refusing:
        others = [await asyncio.start_server(serve, "127.0.0.1", 0) for serve in (_not_http, _tunnel_to(tls[0]))]
        port = {
            "refuses": refusing.port, "no connection": _free_port(),
            "not http": others[0].sockets[0].getsockname()[1],
            "other certificate": others[1].sockets[0].getsockname()[1],
        }[answer]
        monkeypatch.setenv("HTTPS_PROXY", f"http://someone:secret@127.0.0.1:{port}")
        model = "anthropic/claude-sonnet-4-5"
        with caplog.at_level("DEBUG"):
            for call in (_chat, _stream, _messages):
                with pytest.raises(Exception) as error:
                    await call(model)
                logging.getLogger("uvicorn").warning("with its traceback", exc_info=error.value)
                found = _texts(error.value, model) + _all_of(error.value)
                for hidden in ("secret", "someone", base64.b64encode(b"someone:secret").decode()):
                    assert hidden not in found and hidden not in caplog.text
        for server in others:
            server.close()
    assert refusing.requests if answer == "refuses" else not refusing.requests


@pytest.mark.parametrize("original, mapped", [
    (aiohttp.ClientConnectorError, httpx.ConnectError), (aiohttp.ClientConnectorDNSError, httpx.ConnectError),
    (aiohttp.ClientProxyConnectionError, httpx.ProxyError),
])
def test_failed_connection_stays_the_same_kind_of_error(original, mapped):
    """LiteLLM and the retries go by the type."""
    from litellm.llms.custom_httpx.aiohttp_transport import map_aiohttp_exceptions

    key = aiohttp.client_reqrep.ConnectionKey("server.example.com", 443, True, True, None, None, None)
    failed = original(key, ConnectionRefusedError(61, "Connect call failed ('10.1.2.3', 443)"))
    told = (litellm_clients.ProxyNotConnected if mapped is httpx.ProxyError else litellm_clients.NotConnected)(failed, "x")
    for error in (failed, told):
        with pytest.raises(httpx.HTTPError) as found, map_aiohttp_exceptions():
            raise error
        assert type(found.value) is mapped
    assert told.errno == 61 and "10.1.2.3" not in f"{told} {told!r}"


# ─── What the operator configured ─────────────────────────────────────────────

@pytest.mark.parametrize("variable, model", [
    ("OPENAI_API_BASE", "openai/gpt-4o-mini"), ("HOSTED_VLLM_API_BASE", "hosted_vllm/some-model"),
])
async def test_address_in_the_environment_is_used_as_it_is(blocks, network, monkeypatch, variable, model):
    async with LocalServer(chat_answer) as server:
        monkeypatch.setenv(variable, f"http://127.0.0.1:{server.port}/v1")
        assert await _chat(model)
    assert len(server.requests) == 1


async def test_ollama_address_in_the_environment_is_used_as_it_is(blocks, network, monkeypatch):
    answer = {"model": "m", "created_at": "2026-01-01T00:00:00Z", "done": True, "done_reason": "stop",
              "message": {"role": "assistant", "content": "hi"}, "prompt_eval_count": 1, "eval_count": 1}
    async with LocalServer(lambda *_: (200, {"Content-Type": "application/json"}, json.dumps(answer).encode())) as server:
        monkeypatch.setenv("OLLAMA_API_BASE", f"http://127.0.0.1:{server.port}")
        assert await _chat("ollama_chat/llama3")
    assert ("POST", "/api/chat") in server.requests


def test_only_the_configured_host_and_port_count(monkeypatch):
    monkeypatch.setenv("OLLAMA_API_BASE", "http://Models:11434/")
    monkeypatch.setenv("AZURE_API_BASE", "azure.internal")
    monkeypatch.setenv("OTEL_EXPORTER_OTLP_ENDPOINT", "http://collector:4318")
    monkeypatch.setenv("EXPRESS_BACKEND_URL", "http://backend:3000")
    is_operators = litellm_clients.is_operators_address
    assert is_operators("models", 11434) and is_operators("azure.internal", 443)
    assert not is_operators("models", 80) and not is_operators("model", 11434)
    assert not is_operators("collector", 4318) and not is_operators("backend", 3000)


def test_every_address_variable_of_litellm_is_known():
    """The names LiteLLM's providers read an address from, as its source has them."""
    read = re.compile(r"(?:get_secret_str|get_secret|getenv|environ\.get)\(\s*\"([A-Z0-9_]+)\"")
    address = re.compile(r"(_API_BASE(_[A-Z]+)?|_BASE_URL|_ENDPOINT|_AUTH_URL|_IAM_URL|_HOST|^W[A-Z]+_URL|_(TOKEN|CODE)_URL)$")
    not_called = {"LANGTRACE_API_HOST"}
    names = {
        name for file in (_LITELLM / "llms").rglob("*.py") for name in read.findall(file.read_text())
        if address.search(name)
    } - not_called
    unknown = {n for n in names if not (
        litellm_clients._ADDRESS_VARIABLE.search(n) or n in litellm_clients._ADDRESS_VARIABLES)}
    assert len(names) > 50 and unknown == set()


@OPENAI_CALLS
async def test_proxy_in_the_environment_is_used(blocks, network, monkeypatch, call, model):
    """It is the operator's, and resolves the provider's name itself."""
    async with LocalServer(lambda *_: (502, {}, b"")) as proxy:
        monkeypatch.setenv("HTTPS_PROXY", f"http://127.0.0.1:{proxy.port}")
        with pytest.raises(Exception):
            await call(model)
    assert proxy.requests[0] == ("CONNECT", f"{OPENAI}:443")
    assert OPENAI not in network.lookups


async def test_address_is_not_sent_to_a_proxy_when_it_is_refused(blocks, network, monkeypatch):
    async with LocalServer() as proxy:
        monkeypatch.setenv("HTTP_PROXY", f"http://127.0.0.1:{proxy.port}")
        handler = http_handler.AsyncHTTPHandler()
        with pytest.raises(BlockedAddressError):
            await handler.post(f"http://{LINK_LOCAL}/", data="{}")
        await handler.close()
    assert proxy.connections == 0


@OPENAI_CALLS
async def test_connection_is_reused(network, tls, call, model):
    async with LocalServer(chat_answer, tls=tls[0], keep_alive=True) as server:
        network.names[OPENAI] = [[PUBLIC]]
        network.routes[PUBLIC] = server.port
        for _ in range(5):
            await call(model)
        assert (len(server.requests), server.connections) == (5, 1)


async def test_certificate_is_still_checked(network, tls, monkeypatch):
    async with LocalServer(chat_answer, tls=tls[0]) as server:
        network.names[OPENAI] = [[PUBLIC]]
        network.routes[PUBLIC] = server.port
        monkeypatch.delenv("SSL_CERT_FILE")
        litellm.in_memory_llm_clients_cache.flush_cache()
        with pytest.raises(llm_service.ProviderCallError):
            await _chat("openai/gpt-4o-mini")
    assert server.requests == []


# ─── Every kind of client ─────────────────────────────────────────────────────

def _async_clients():
    from litellm.llms.openai import workload_identity
    from litellm.llms.openai.common_utils import BaseOpenAILLM

    yield "handler", lambda: http_handler.AsyncHTTPHandler().client
    yield "cached handler", lambda: http_handler.get_async_httpx_client("openai").client
    yield "module client", lambda: litellm.module_level_aclient.client
    yield "openai", BaseOpenAILLM._get_async_http_client
    yield "openai by itself", lambda: workload_identity.build_async_openai_client("key", None)._client


def _sync_clients():
    from litellm.llms.openai import workload_identity
    from litellm.llms.openai.common_utils import BaseOpenAILLM
    from litellm.llms.sap import credentials

    yield "handler", lambda: http_handler.HTTPHandler().client
    yield "cached handler", lambda: http_handler.get_httpx_client().client
    yield "module client", lambda: litellm.module_level_client.client
    yield "openai", BaseOpenAILLM._get_sync_http_client
    yield "openai by itself", lambda: workload_identity.build_openai_client("key", None)._client
    yield "module's own", lambda: credentials.httpx.Client()


@VARIANTS
@pytest.mark.parametrize("name, create", [pytest.param(*c, id=c[0]) for c in _async_clients()])
async def test_every_async_client_connects_to_checked_addresses(block, network, monkeypatch, variant, name, create):
    for variable, value in variant.items():
        monkeypatch.setenv(variable, value)
    network.names["server.example.com"] = [[PRIVATE]]
    async with LocalServer() as server:
        client = create()
        for host in ("server.example.com", PRIVATE):
            with pytest.raises(BlockedAddressError):
                await client.post(f"http://{host}:{server.port}/", content="{}")
    assert server.connections == 0 and network.opened == []
    assert client.follow_redirects is False


@pytest.mark.parametrize("name, create", [pytest.param(*c, id=c[0]) for c in _sync_clients()])
async def test_every_sync_client_connects_to_checked_addresses(block, network, name, create):
    network.names["server.example.com"] = [[PRIVATE]]
    network.names["public.example.com"] = [[PUBLIC]]
    async with LocalServer() as server:
        network.routes[PUBLIC] = server.port
        client = create()
        for host in ("server.example.com", PRIVATE):
            with pytest.raises(BlockedAddressError):
                # In a thread, so that the server can answer should it be reached
                await asyncio.to_thread(client.post, f"http://{host}:{server.port}/", content="{}", timeout=5)
        assert network.opened == [] and client.follow_redirects is False
        answer = await asyncio.to_thread(client.get, "http://public.example.com/", timeout=5)
    assert answer.status_code == 200 and network.opened == [PUBLIC]


async def test_connection_is_to_an_address_that_was_checked(block, network):
    """The name changes its answer after the first lookup."""
    network.names["server.example.com"] = [[PUBLIC], [PRIVATE]]
    async with LocalServer() as server:
        network.routes[PUBLIC] = server.port
        for handler in (http_handler.AsyncHTTPHandler(), http_handler.AsyncHTTPHandler()):
            try:
                await handler.post(f"http://server.example.com:{server.port}/", data="{}")
            except BlockedAddressError:
                pass
            await handler.close()
    assert network.lookups == ["server.example.com"] * 2 and network.opened == [PUBLIC]


def test_gdc_signs_in_with_a_checked_client(block, network):
    from litellm.llms.gdc.chat.transformation import GDCGeminiConfig

    class Credentials:
        def refresh(self, request):
            request("https://token.example.com/", method="POST", body=b"{}", headers={})

    network.names["token.example.com"] = [[PRIVATE]]
    with pytest.raises(BlockedAddressError):
        GDCGeminiConfig()._fetch_auth(Credentials(), True)
    assert network.opened == []


def test_clients_created_on_import_are_checked():
    """Every httpx client there is after the import, in a process of its own."""
    script = (
        "import gc, httpx\n"
        "from services import litellm_clients\n"
        "clients = [c for c in gc.get_objects() if type(c) in (httpx.Client, httpx.AsyncClient)]\n"
        "assert clients\n"
        "assert all(not c.follow_redirects and c.event_hooks['request'] for c in clients)\n"
    )
    source = Path(litellm_clients.__file__).parents[1]
    run = subprocess.run([sys.executable, "-c", script], cwd=source, capture_output=True, text=True, timeout=120)
    assert run.returncode == 0, run.stderr


async def test_client_created_on_import_connects_to_checked_addresses(block, network):
    network.names["server.example.com"] = [[PRIVATE]]
    for handler in litellm_clients._clients_of_import():
        with pytest.raises(BlockedAddressError):
            await handler.client.get("https://server.example.com/")
    assert network.lookups and network.opened == []


def test_unknown_way_to_connect_is_an_error():
    with pytest.raises(RuntimeError, match="checked connections"):
        litellm_clients.checked(httpx.AsyncClient(transport=httpx.MockTransport(lambda _: httpx.Response(200))))


# ─── New places where LiteLLM could create a client ───────────────────────────

_LITELLM = Path(litellm.__file__).parent
# Parts of LiteLLM the gateway does not use: its own proxy server, log destinations,
# secret stores, and discovery of other proxies
_NOT_USED = ("proxy/", "proxy_auth/", "integrations/", "secret_managers/", "router_utils/")
_KNOWN = {
    # Created by the functions litellm_clients replaces
    "llms/custom_httpx/http_handler.py", "llms/openai/common_utils.py",
    # LiteLLM's own files, from fixed addresses
    "anthropic_beta_headers_manager.py", "litellm_core_utils/get_blog_posts.py",
    # The address the operator configured
    "llms/databricks/common_utils.py",
    # _fetch_auth, replaced
    "llms/gdc/chat/transformation.py",
    # Parts of http_handler's and openai's clients, built for them only
    "utils.py",
    # Takes http_handler's transport; the session without one is never reached
    "llms/custom_httpx/aiohttp_handler.py",
}
_CREATES = {
    ("httpx", "Client"), ("httpx", "AsyncClient"), ("httpx", "get"), ("httpx", "post"), ("httpx", "put"),
    ("httpx", "request"), ("httpx", "stream"), ("httpx", "HTTPTransport"), ("httpx", "AsyncHTTPTransport"),
    ("httpx2", "Client"), ("httpx2", "AsyncClient"), ("httpx2", "get"), ("httpx2", "post"),
    ("requests", "get"), ("requests", "post"), ("requests", "put"), ("requests", "request"), ("requests", "Session"),
    ("aiohttp", "ClientSession"), ("aiohttp", "TCPConnector"), ("request", "urlopen"), ("http", "client"),
}
_CREATES_BY_NAME = {"ClientSession", "TCPConnector", "urlopen", "HTTPTransport", "AsyncHTTPTransport",
                    "OpenAIHTTPClient", "OpenAIAsyncHTTPClient", "DefaultHttpxClient", "DefaultAsyncHttpxClient"}


def test_no_other_part_of_litellm_creates_a_client():
    found = set()
    for file in _LITELLM.rglob("*.py"):
        name = file.relative_to(_LITELLM).as_posix()
        if name.startswith(_NOT_USED):
            continue
        for node in ast.walk(ast.parse(file.read_text())):
            if not isinstance(node, ast.Call):
                continue
            function = node.func
            if isinstance(function, ast.Attribute):
                owner = function.value
                owner_name = getattr(owner, "id", getattr(owner, "attr", None))
                if (owner_name, function.attr) in _CREATES:
                    found.add(name)
            elif isinstance(function, ast.Name) and function.id in _CREATES_BY_NAME:
                found.add(name)
    replaced = {module.removeprefix("litellm.").replace(".", "/") + ".py" for module in
                litellm_clients.RAW_HTTPX_MODULES + litellm_clients.OPENAI_CLIENT_MODULES}
    assert found - _KNOWN - replaced == set()


async def test_compiled_client_is_used_for_no_call(block, network, monkeypatch):
    """Python's sockets, and so the tests here, do not see what it connects to.
    LiteLLM asks transport_handler for the client of every call it could send."""
    chosen = []
    choose = native_messages.transport_handler
    monkeypatch.setattr(native_messages, "transport_handler", lambda request: chosen.append(choose(request)) or chosen[-1])
    network.names[ANTHROPIC] = [[PRIVATE]]
    for call in (_messages, _stream_messages):
        with pytest.raises(messages_service.MessagesCallError):
            await call("anthropic/claude-sonnet-4-5")
    assert [client for client, _ in chosen] == [litellm_clients.messages_client()] * 2
    for provider in litellm.provider_list:
        for route in (Route.CHAT_COMPLETIONS, Route.EMBEDDINGS, Route.RESPONSES):
            context = RouteContext(route, provider=str(getattr(provider, "value", provider)))
            assert catalog.rollout(context) is Rollout.PYTHON_ONLY


def test_compiled_client_for_another_call_is_an_error(monkeypatch):
    rules = (catalog.RouteRule(Route.CHAT_COMPLETIONS, Rollout.RUST_OPT_OUT), *catalog.RULES)
    monkeypatch.setattr(catalog, "RULES", rules)
    with pytest.raises(RuntimeError, match="compiled client"):
        litellm_clients._check_python_sends()


def _model_of(provider: str) -> str:
    return RUNTIME if provider == "bedrock" else f"{provider}/some-model"


@pytest.mark.parametrize("provider", sorted({str(getattr(p, "value", p)) for p in litellm.provider_list}))
async def test_every_provider_connects_to_checked_addresses(block, network, monkeypatch, provider):
    """Every name leads to a private address here, so no connection at all
    is expected."""
    network.any_name = [PRIVATE]
    connected = []

    def connect(_socket, address):
        connected.append(address)
        raise ConnectionRefusedError("no connection in this test")

    monkeypatch.setenv("AWS_EC2_METADATA_DISABLED", "true")
    monkeypatch.setattr(socket.socket, "connect", connect)
    monkeypatch.setattr(socket.socket, "connect_ex", connect)
    monkeypatch.setattr(socket, "getaddrinfo", lambda host, *_, **__: connected.append(host) or [])
    monkeypatch.setattr(settings, "llm_request_timeout_seconds", 10.0)
    for call in (_chat, _stream, _embed):
        try:
            await call(_model_of(provider))
        except Exception:
            continue
    assert connected == [] and network.opened == []


# ─── The region in a model name ───────────────────────────────────────────────

@pytest.mark.parametrize("model", [
    "bedrock/agentcore/arn:aws:bedrock-agentcore:US_EAST:123456789012:runtime/agent",
    "bedrock/agentcore/a:b:c:us east:1:runtime/agent",
    "bedrock/agentcore/arn:aws:bedrock-agentcore",
    "bedrock/arn:aws:bedrock:US_EAST:123456789012:custom-model/x",
])
async def test_region_in_a_model_name_must_be_one(blocks, network, model):
    for call in (_chat, _stream, _embed):
        with pytest.raises((llm_service.ProviderCallError, UnsafeOutboundUrlError)) as error:
            await call(model)
        assert str(_refusal(error.value)) == litellm_network.REGION_IN_MODEL
    with pytest.raises(UnsafeOutboundUrlError):  # when the endpoint is saved
        await litellm_network.check_model_address(model)
    assert network.lookups == []


@pytest.mark.parametrize("model", [
    RUNTIME, "bedrock/arn:aws:bedrock:us-east-1:123456789012:inference-profile/us.x",
    "bedrock/arn:aws:bedrock:::foundation-model/x", "ollama/warn:latest",
    "bedrock/eu-west-1/anthropic.claude-v2", "openai/gpt-4o",
])
async def test_usual_model_names_are_accepted(model):
    await litellm_network.check_model_address(model)


@pytest.mark.parametrize("stream", [False, True])
async def test_model_name_is_checked_before_a_messages_call(block, network, stream):
    with pytest.raises(messages_service.MessagesCallError) as error:
        await _messages("anthropic/http://server.example.com", stream=stream)
    assert str(error.value) == litellm_network.ADDRESS_IN_MODEL
    assert network.lookups == []


# ─── Links in a message, without certificate checks ───────────────────────────

def test_link_in_a_message_keeps_its_checked_address_without_certificates(network, monkeypatch):
    """With SSL_VERIFY=false no certificate ties an https link to its name."""
    monkeypatch.setattr(litellm, "ssl_verify", True)
    monkeypatch.setenv("SSL_VERIFY", "false")
    litellm_clients.follow_ssl_verify()
    monkeypatch.setattr(url_utils.socket, "getaddrinfo", lambda *_, **__: [(2, 1, 6, "", (PUBLIC, 443))])
    url, host = url_utils.validate_url("https://server.example.com/a.png")
    assert (httpx.URL(url).host, host) == (PUBLIC, "server.example.com")


# ─── Several organizations at once ────────────────────────────────────────────

async def test_calls_at_the_same_time_keep_to_their_own(network, tls, monkeypatch):
    """Each call gets the answer, or the error, of its own server and key."""
    keys_seen = {}

    def server_answer(name):
        def answer(method, path, body):
            request = json.loads(body)
            text = json.dumps(request.get("messages") or request.get("input"))
            organization = int(re.search(r"from (\d+)", text).group(1))
            keys_seen.setdefault(organization, set()).add(name)
            if organization % 5 == 4:
                error = {"error": {"message": f"refused {organization}", "type": "invalid_request_error"}}
                return 400, {"Content-Type": "application/json"}, json.dumps(error).encode()
            status, headers, content = chat_answer(method, path, body)
            return status, headers, content.replace(b'"hi"', f'"to {organization}"'.encode())
        return answer

    async def call(organization: int) -> tuple[int, str]:
        custom, streamed = organization % 2 == 0, organization % 3 == 0
        messages = [{"role": "user", "content": f"from {organization}"}]
        options = {"api_base": f"http://127.0.0.1:{own.port}/v1"} if custom else {}
        arguments = ("gpt-4o-mini" if custom else "openai/gpt-4o-mini", messages, f"key-{organization}")
        try:
            if streamed:
                return organization, "".join([c async for c in llm_service.stream_chat_completion(*arguments, **options)])
            return organization, json.dumps(await llm_service.chat_completion(*arguments, **options), default=str)
        except Exception as error:
            return organization, f"error: {error}"

    async with LocalServer(server_answer("own"), keep_alive=True) as own, \
            LocalServer(server_answer("hosted"), tls=tls[0], keep_alive=True) as hosted:
        network.names[OPENAI] = [[PUBLIC]]
        network.routes[PUBLIC] = hosted.port
        results = await asyncio.gather(*(call(organization) for organization in range(60)))

        for organization, text in results:
            expected = f"refused {organization}" if organization % 5 == 4 else f"to {organization}"
            assert re.findall(r"(?:to|refused) \d+", text)[0] == expected
            assert len(set(re.findall(r"(?:to|refused) (\d+)", text))) == 1
            assert keys_seen[organization] == {"own" if organization % 2 == 0 else "hosted"}
        for server in (own, hosted):
            assert len(server.heads) == 30
            sent = {re.search(r"authorization: bearer (key-\d+)", head, re.IGNORECASE).group(1) for head in server.heads}
            assert sent == {f"key-{o}" for o in range(60) if (o % 2 == 0) == (server is own)}
    assert litellm_network._call_client.get() is None
