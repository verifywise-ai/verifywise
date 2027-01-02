"""Keeps LiteLLM's calls to organization-supplied addresses on checked connections.

LiteLLM's own clients, for hosted providers, are seen to in litellm_clients, which
this module puts in place. An organization can name an address in three more ways,
each handled here:

  * a custom model server's base URL: the client of ``custom_server_client`` is
    given to LiteLLM for the call, with ``only_client`` around it, and every
    connection it opens is checked;
  * a model name that holds or stands for an address: ``check_model_address``
    explains the refusal; the connection is checked in any case;
  * an image or file URL in a message, which LiteLLM downloads for providers
    that take none. The deployment's policy is added to LiteLLM's check of each
    address and redirect.

Two of LiteLLM's functions are replaced below for this. Its version is pinned in
requirements.txt: if one of them is gone after an upgrade, the gateway does not
start, and tests/unit/test_unit_outbound_llm.py fails.
"""

import os
import re
from contextlib import contextmanager
from contextvars import ContextVar
from typing import Iterator, Optional

import litellm
from litellm.litellm_core_utils import url_utils
from litellm.llms.custom_httpx.http_handler import get_ssl_configuration, handler_for_httpx_client
from litellm.responses import main as litellm_responses
from openai import AsyncOpenAI

from config import settings
from services import litellm_clients  # noqa: F401 (puts the checked clients in place)
from utils.outbound_client import check_outbound_url, create_outbound_client, unsafe_url_error
from utils.safe_outbound_url import UnsafeOutboundUrlError, address_problem

ADDRESS_IN_MODEL = (
    "This deployment does not allow an address in a model name. Add the server as a "
    "custom model server instead."
)
ADDRESS_OF_SERVER = "This model server's address is not allowed"
ADDRESS_IN_MESSAGE = "An image or file URL in the request is not allowed (not a public address)"

# Providers LiteLLM looks for on the gateway's own host, with the variable an
# operator sets to have them elsewhere
LOCAL_PROVIDERS = {
    "ollama": "OLLAMA_API_BASE",
    "ollama_chat": "OLLAMA_API_BASE",
    "llamafile": "LLAMAFILE_API_BASE",
    "docker_model_runner": "DOCKER_MODEL_RUNNER_API_BASE",
    "lemonade": "LEMONADE_API_BASE",
    "langgraph": "LANGGRAPH_API_BASE",
    "langflow": "LANGFLOW_API_BASE",
    "xinference": "XINFERENCE_API_BASE",
}

# The region in an ARN must look like one
_AWS_REGION = re.compile(r"[a-z0-9-]{1,40}")
_AGENTCORE_ARN = re.compile(r"(?:^|/)agentcore/(.*)", re.DOTALL)
_ARN = re.compile(r"(?:^|/)(arn:.*)", re.DOTALL)
REGION_IN_MODEL = "The model's ARN has no valid AWS region"

_URL_IN_MODEL = re.compile(r"https?://.*", re.IGNORECASE | re.DOTALL)


# The client of the custom server call in progress. LiteLLM runs parts of a call in
# other threads and tasks, and passes the context on to them.
_call_client: ContextVar[Optional[AsyncOpenAI]] = ContextVar("custom_server_client", default=None)


def custom_server_client(api_key: str, api_base: str) -> AsyncOpenAI:
    """A per-call OpenAI client for a custom server, with checked connections.

    Redirects are not followed. LiteLLM uses a passed client as is (setting only
    max_retries on it); one per call keeps keys from mixing. SSL follows LiteLLM's
    own settings (SSL_VERIFY, SSL_CERT_FILE), so an internal CA works the same as for
    hosted calls.
    """
    return AsyncOpenAI(
        api_key=api_key or "none",
        base_url=api_base,
        http_client=create_outbound_client(follow_redirects=False, verify=get_ssl_configuration()),
    )


_litellm_responses_client = litellm_responses.http_client_of
_litellm_address_refused = url_utils._is_blocked_ip


@contextmanager
def only_client(client: Optional[AsyncOpenAI]) -> Iterator[None]:
    """Keep LiteLLM on this client for the calls made inside. None: a hosted
    provider, which has LiteLLM's own. Not to be held open over a yield."""
    token = _call_client.set(client)
    try:
        yield
    finally:
        _call_client.reset(token)


def _responses_client(value: object):
    """LiteLLM's http_client_of, with the client of a custom server call.

    LiteLLM sends some models to /responses instead of /chat/completions. It does
    not pass the OpenAI client on there and would use a shared one of its own,
    without the rules for an organization's server.
    """
    client = _call_client.get()
    if client is not None:
        return handler_for_httpx_client(client._client)
    return _litellm_responses_client(value)


def _media_address_refused(address: str) -> bool:
    """LiteLLM's own check of an address in a message, and the deployment's."""
    return _litellm_address_refused(address) or address_problem(address) is not None


litellm_responses.http_client_of = _responses_client
url_utils._is_blocked_ip = _media_address_refused


async def check_model_address(model: str) -> None:
    """Refuse a hosted provider's model name that leads to an address.

    LiteLLM calls the address in "huggingface/http://...", and looks for some
    providers on the gateway's own host. With OUTBOUND_BLOCK_PRIVATE_NETWORKS on such
    a name is refused altogether. With the setting off only an address that is always
    refused is. Each connection is checked as well when it is made.
    Not for a custom server, which gets the model name as plain text.
    """
    if not isinstance(model, str):
        return
    agentcore = _AGENTCORE_ARN.search(model)
    arn = agentcore or _ARN.search(model)
    if arn:
        region = (arn.group(1).split(":") + [""] * 4)[3]
        # Without one, LiteLLM uses the region of the environment, except for AgentCore
        if not _AWS_REGION.fullmatch(region) and (region or agentcore):
            raise UnsafeOutboundUrlError(REGION_IN_MODEL)
    if "://" in model:
        if settings.outbound_block_private_networks:
            raise UnsafeOutboundUrlError(ADDRESS_IN_MODEL)
        url = _URL_IN_MODEL.search(model)
        if url:
            await check_outbound_url(url.group())
        return
    provider = refused_local_provider(model)
    if provider:
        raise UnsafeOutboundUrlError(
            f"The provider '{provider}' is not available on this deployment. Add the "
            "server as a custom model server instead."
        )


def refused_local_provider(model: str) -> Optional[str]:
    """The model's provider, if LiteLLM would look for it on the gateway's own
    host (for a call, or for the model's price) and the deployment refuses that."""
    if not settings.outbound_block_private_networks:
        return None
    provider = _provider_of(model)
    if provider in LOCAL_PROVIDERS and not os.environ.get(LOCAL_PROVIDERS[provider]):
        return provider
    return None


def _provider_of(model: str) -> Optional[str]:
    try:
        return litellm.get_llm_provider(model)[1]
    except Exception:  # LiteLLM doesn't know it, and fails the same way when called
        return None


def refusal_of(error: BaseException) -> Optional[UnsafeOutboundUrlError]:
    """The refused address a failed LiteLLM call came from, if that is why it
    failed. LiteLLM wraps it, and its own text can name the resolved address."""
    refusal = unsafe_url_error(error)
    if refusal is not None:
        return refusal
    seen: set[int] = set()
    found: Optional[BaseException] = error
    while found is not None and id(found) not in seen:
        if isinstance(found, url_utils.SSRFError):
            return UnsafeOutboundUrlError(ADDRESS_IN_MESSAGE)
        seen.add(id(found))
        found = found.__cause__ or found.__context__
    return None
