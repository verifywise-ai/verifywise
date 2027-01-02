"""The HTTP clients LiteLLM makes for itself, with checked connections.

LiteLLM calls a hosted provider with clients it creates and keeps, per provider,
API key and event loop. This module replaces the few functions that create them, and
sees to the two clients LiteLLM creates when it is imported, so that each connects to
checked addresses only (utils.outbound_client), does not follow redirects, and is
otherwise LiteLLM's own: pooling, HTTP/2, certificates and the environment's proxies
are as it sets them. An error names the host, not the address it resolved to.

Not checked is what the operator configured: a proxy, and the address of a provider
in an environment variable such as OLLAMA_API_BASE.

What does not pass through here:

  * boto3 and google-auth, which LiteLLM uses to sign in with the gateway's own AWS
    or Google Cloud identity. They call the cloud's metadata address by design, and
    no address of an organization's;
  * the Google sign-in of a /v1/messages call on Vertex AI, made by LiteLLM's compiled
    client. utils.vertex sets the address in the key to Google's own;
  * Databricks' token request, made to the operator's DATABRICKS_API_BASE;
  * LiteLLM's downloads of its own price and header lists, from fixed addresses;
  * tokenizers, fetched from huggingface.co by the tokenizers package.

This relies on names inside LiteLLM and aiohttp, so both versions are pinned in
requirements.txt. If something replaced here is gone after an upgrade, the gateway does
not start; tests/unit/test_unit_outbound_hosted.py also looks for clients created in
a new place.
"""

import importlib
import logging
import os
import re
import socket
import types
from contextvars import ContextVar
from typing import Any, AsyncIterator, Optional, Union

import aiohttp
import httpx
import litellm
from litellm.llms.custom_httpx import http_handler
from litellm.llms.custom_httpx.aiohttp_transport import LiteLLMAiohttpTransport
from litellm.llms.custom_httpx.http2_connection_spread import AsyncHTTP2ConnectionSpread
from litellm.llms.gdc.chat.transformation import GDCGeminiConfig
from litellm.llms.openai.common_utils import BaseOpenAILLM
from litellm.rust_bridge import catalog
from litellm.rust_bridge.catalog import Route
from litellm.rust_bridge.configuration import Rollout
from multidict import CIMultiDict, CIMultiDictProxy

from utils.outbound_client import allowed_addresses, check_client, check_transport
from utils.safe_outbound_url import refuse_unsafe_host

logger = logging.getLogger("uvicorn")

# The environment variables LiteLLM reads a provider's address from
_ADDRESS_VARIABLE = re.compile(r"_API_BASE(_[A-Z]+)?$|_BASE_URL$")
_ADDRESS_VARIABLES = frozenset({
    "AGENTCORE_GATEWAY_URL", "AICORE_AUTH_URL", "AWS_BEDROCK_RUNTIME_ENDPOINT", "AZURE_AUTHORITY_HOST",
    "DATABRICKS_HOST", "DATAROBOT_ENDPOINT", "GIGACHAT_AUTH_URL", "GITHUB_COPILOT_ACCESS_TOKEN_URL",
    "GITHUB_COPILOT_DEVICE_CODE_URL", "GRADIENT_AI_AGENT_ENDPOINT", "WATSONX_IAM_URL", "WATSONX_URL",
    "WML_URL", "WX_URL",
})

# LiteLLM's modules that create an httpx client by themselves
RAW_HTTPX_MODULES = (
    "litellm.llms.azure.azure",
    "litellm.llms.base",
    "litellm.llms.custom_httpx.httpx_handler",
    "litellm.llms.github_copilot.app_auth",
    "litellm.llms.huggingface.common_utils",
    "litellm.llms.ollama.common_utils",
    "litellm.llms.sap.credentials",
    "litellm.llms.sap.embed.transformation",
)
# and those that create one of LiteLLM's openai clients
OPENAI_CLIENT_MODULES = (
    "litellm.llms.azure.common_utils",
    "litellm.llms.openai.workload_identity",
)


def is_operators_address(host: str, port: int) -> bool:
    """Whether the operator gave a provider this host and port in the environment.
    Read each time, as LiteLLM does."""
    host = host.lower()
    for name, value in os.environ.items():
        if host not in value.lower() or not (_ADDRESS_VARIABLE.search(name) or name in _ADDRESS_VARIABLES):
            continue
        try:
            url = httpx.URL(value if "://" in value else f"https://{value}")
        except (httpx.InvalidURL, ValueError):
            continue
        if url.host.lower() == host and (url.port or (80 if url.scheme == "http" else 443)) == port:
            return True
    return False


# ─── aiohttp, which LiteLLM's async clients use for their connections ─────────

_to_proxy: ContextVar[bool] = ContextVar("connection_to_proxy", default=False)


def _without_proxy(key: Any) -> Any:
    """aiohttp's key of a connection, which holds the proxy with its password."""
    return key._replace(proxy=None, proxy_auth=None, proxy_headers_hash=None)


class NotConnected(aiohttp.ClientConnectorError):
    """aiohttp's error without the addresses that were tried. LiteLLM passes its text on."""

    def __init__(self, error: aiohttp.ClientConnectorError, to: str):
        if isinstance(error.os_error, socket.gaierror):
            reason = "the name could not be resolved"
        else:
            reason = os.strerror(error.os_error.errno) if error.os_error.errno else "the connection failed"
        super().__init__(_without_proxy(error._conn_key), OSError(error.os_error.errno, reason))
        self._to = to

    def __str__(self) -> str:
        return f"Cannot connect to {self._to} [{self.strerror}]"


class ProxyNotConnected(NotConnected, aiohttp.ClientProxyConnectionError):
    """The same, for the connection to a proxy."""


class ProxyRefused(aiohttp.ClientHttpProxyError):
    """A proxy's answer other than a connection. Holds neither its address nor
    what was sent to it, which has its password."""

    def __init__(self, error: aiohttp.ClientResponseError, url: Any):
        asked = aiohttp.RequestInfo(url.with_user(None), "CONNECT", CIMultiDictProxy(CIMultiDict()))
        super().__init__(asked, (), status=error.status)

    def __str__(self) -> str:
        return f"The proxy answered {self.status}"


class CheckedConnector(aiohttp.TCPConnector):
    """aiohttp's connector, connecting to checked addresses only.

    The addresses _resolve_host returns are the ones it connects to, from its DNS
    cache too. Its public resolver option is not asked for a host that is an address.
    """

    async def _resolve_host(self, host: str, port: int, traces=None):
        found = await super()._resolve_host(host, port, traces=traces)
        if _to_proxy.get() or is_operators_address(host, port):
            return found
        refuse_unsafe_host(host)
        allowed = allowed_addresses(host, [address["host"] for address in found])
        return [address for address in found if address["host"] in allowed]

    async def _create_proxy_connection(self, req, traces, timeout):
        token = _to_proxy.set(True)
        try:
            return await super()._create_proxy_connection(req, traces, timeout)
        finally:
            _to_proxy.reset(token)

    async def _create_connection(self, req, traces, timeout):
        try:
            return await super()._create_connection(req, traces, timeout)
        except aiohttp.ClientSSLError as error:  # its text says what is wrong with the certificate
            error._conn_key = _without_proxy(error._conn_key)
            error.args = (error._conn_key, *error.args[1:])
            raise
        except aiohttp.ClientProxyConnectionError as error:
            told, where = ProxyNotConnected(error, "the proxy"), f"{error.host}:{error.port}"
        except aiohttp.ClientConnectorError as error:
            configured = bool(req.proxy) or is_operators_address(error.host, error.port)
            where = f"{error.host}:{error.port}"
            told = NotConnected(error, "the provider" if configured else where)
        except aiohttp.ClientResponseError as error:  # only a proxy answers here
            told, where = ProxyRefused(error, req.url), f"{req.proxy.raw_host}:{req.proxy.port}"
        # Raised outside the except blocks, so that a traceback LiteLLM puts in an
        # error does not have aiohttp's
        logger.warning("No connection to %s: %s, %s", where, type(told).__name__, told)
        raise told


# ─── httpx ────────────────────────────────────────────────────────────────────

def _check_any_transport(transport: Any) -> None:
    if isinstance(transport, LiteLLMAiohttpTransport):
        return  # its connections are CheckedConnector's
    if isinstance(transport, AsyncHTTP2ConnectionSpread):
        lanes = transport._lanes
        new_transport = lanes._new_transport

        def new_checked_transport(limits: httpx.Limits) -> httpx.AsyncBaseTransport:
            created = new_transport(limits)
            check_transport(created, is_operators_address)
            return created

        lanes._new_transport = new_checked_transport
        return
    check_transport(transport, is_operators_address)


def checked(client: Union[httpx.Client, httpx.AsyncClient]) -> Union[httpx.Client, httpx.AsyncClient]:
    """The client, with checked connections. Raises RuntimeError if it connects in
    a way that is not known here."""
    for transport in (client._transport, *client._mounts.values()):
        if transport is not None:
            _check_any_transport(transport)
    check_client(client, is_operators_address)
    if isinstance(client, httpx.AsyncClient):
        hooks = client.event_hooks
        hooks["response"].append(_note)
        client.event_hooks = hooks
    return client


def _checked_result(create):
    def create_checked(*args, **kwargs):
        return checked(create(*args, **kwargs))

    return create_checked


class _CheckedHttpx(types.ModuleType):
    """httpx for a module that creates clients by itself."""

    def __getattr__(self, name: str) -> Any:
        return getattr(httpx, name)

    @staticmethod
    def Client(**options: Any) -> httpx.Client:  # noqa: N802 (httpx's own name)
        return checked(httpx.Client(**options))

    @staticmethod
    def AsyncClient(**options: Any) -> httpx.AsyncClient:  # noqa: N802
        return checked(httpx.AsyncClient(**options))

    @classmethod
    def get(cls, url: str, *, params: Any = None, headers: Any = None, timeout: Any = 5.0) -> httpx.Response:
        with cls.Client(timeout=timeout) as client:
            return client.get(url, params=params, headers=headers)


# ─── Google Distributed Cloud, which signs in at the address in its key ───────

class _GoogleAnswer:
    """What google-auth expects of an HTTP response."""

    def __init__(self, response: httpx.Response):
        self.status = response.status_code
        self.headers = response.headers
        self.data = response.content


def _fetch_gdc_token(self, credentials, ssl_verify) -> None:
    handler = http_handler.HTTPHandler(ssl_verify=ssl_verify)
    try:
        def request(url, method="GET", body=None, headers=None, timeout=120, **_):
            return _GoogleAnswer(
                handler.client.request(method, url, content=body, headers=headers, timeout=timeout)
            )

        credentials.refresh(request)
    finally:
        handler.close()


# ─── Putting them in place ────────────────────────────────────────────────────

def _replace(owner: Any, name: str, replacement: Any) -> None:
    if name not in vars(owner):
        raise RuntimeError(f"This version of LiteLLM has no {name} in {owner.__name__}")
    setattr(owner, name, replacement)


def follow_ssl_verify() -> None:
    """Have a link in a message tied to its checked address when SSL_VERIFY=false,
    as no certificate then ties it to its name."""
    if http_handler.get_ssl_configuration() is False:
        litellm.ssl_verify = False


def messages_client() -> http_handler.AsyncHTTPHandler:
    """The client for a call in the format of /v1/messages. Given one, LiteLLM
    sends the call with it, and not with its compiled client."""
    return http_handler.get_async_httpx_client(litellm.LlmProviders.ANTHROPIC)


# What the provider answered to the messages call being made
_responses: ContextVar[Optional[list[httpx.Response]]] = ContextVar("messages_responses", default=None)


async def _note(response: httpx.Response) -> None:
    responses = _responses.get()
    if responses is not None:
        responses.append(response)


class MessagesStream:
    """A streamed answer that closes its connection also when nothing was read of it.
    LiteLLM's is a generator, which does nothing when it is closed before it began."""

    def __init__(self, stream: AsyncIterator[bytes], responses: list[httpx.Response]):
        self._stream = stream
        self._responses = responses

    def __aiter__(self) -> "MessagesStream":
        return self

    async def __anext__(self) -> bytes:
        return await anext(self._stream)

    async def aclose(self) -> None:
        try:
            await self._stream.aclose()
        finally:
            for response in self._responses:
                await response.aclose()


async def send_messages(stream: bool, **call: Any) -> Any:
    """LiteLLM's answer to a call in the format of /v1/messages."""
    responses: list[httpx.Response] = []
    token = _responses.set(responses)
    try:
        answer = await litellm.anthropic.messages.acreate(stream=stream, client=messages_client(), **call)
    finally:
        _responses.reset(token)
    return MessagesStream(answer, responses) if stream else answer


def _check_python_sends() -> None:
    """Raise if LiteLLM would send any other call of the gateway with its compiled client."""
    for rule in catalog.RULES:
        if rule.route in (Route.CHAT_COMPLETIONS, Route.EMBEDDINGS, Route.RESPONSES):
            if rule.rollout is not Rollout.PYTHON_ONLY:
                raise RuntimeError(f"This version of LiteLLM sends {rule.route.value} calls with its compiled client")


def _clients_of_import() -> tuple[http_handler.AsyncHTTPHandler, ...]:
    """Those LiteLLM creates when it is imported, for its fine-tuning and files APIs."""
    return (
        importlib.import_module("litellm.fine_tuning.main").vertex_fine_tuning_apis_instance.async_handler,
        importlib.import_module("litellm.files.main").bedrock_files_instance.async_httpx_client,
    )


def _install() -> None:
    for name in ("_resolve_host", "_create_proxy_connection", "_create_connection"):
        if not hasattr(aiohttp.TCPConnector, name):
            raise RuntimeError("This version of aiohttp does not support checked connections")
    _replace(http_handler, "TCPConnector", CheckedConnector)
    for handler in (http_handler.AsyncHTTPHandler, http_handler.HTTPHandler):
        _replace(handler, "create_client", _checked_result(handler.create_client))
    for name in ("_get_async_http_client", "_get_sync_http_client"):
        _replace(BaseOpenAILLM, name, staticmethod(_checked_result(getattr(BaseOpenAILLM, name))))
    for name in RAW_HTTPX_MODULES:
        _replace(importlib.import_module(name), "httpx", _CheckedHttpx("httpx"))
    for module in map(importlib.import_module, OPENAI_CLIENT_MODULES):
        for name in ("OpenAIHTTPClient", "OpenAIAsyncHTTPClient"):
            _replace(module, name, _checked_result(getattr(module, name)))
    _replace(GDCGeminiConfig, "_fetch_auth", _fetch_gdc_token)
    # Clients made before this
    for handler in _clients_of_import():
        checked(handler.client)
    litellm.in_memory_llm_clients_cache.flush_cache()
    _check_python_sends()
    follow_ssl_verify()


_install()
