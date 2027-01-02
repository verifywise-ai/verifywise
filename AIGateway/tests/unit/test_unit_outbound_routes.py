"""What an Admin or a caller is told about an address that is not allowed."""

import pytest
from fastapi import HTTPException

from config import settings
from routers import api_keys, endpoints, mcp_servers, proxy
from routers.completions import _provider_error
from services import litellm_network, tenant_proxy
from services.llm_service import ProviderCallError, unquoted
from utils.safe_outbound_url import BlockedAddressError, UnsafeOutboundUrlError
from outbound_fakes import PUBLIC, FakeNetwork, LocalServer

REFUSAL = BlockedAddressError("URL host 'models.example.com' is not allowed (resolves to a private network address)")


@pytest.fixture
def block(monkeypatch):
    monkeypatch.setattr(settings, "outbound_block_private_networks", True)


@pytest.fixture
def network(monkeypatch):
    return FakeNetwork(monkeypatch)


@pytest.mark.parametrize("url", ["http://10.0.0.5/v1", "http://localhost:11434/v1", "https://models.example.com/v1"])
async def test_saving_a_custom_model_server(monkeypatch, network, url):
    network.names["models.example.com"] = [["10.0.0.5"]]
    network.names["localhost"] = [["127.0.0.1"]]
    assert await api_keys._safe_api_base(url) == url
    monkeypatch.setattr(settings, "outbound_block_private_networks", True)
    with pytest.raises(HTTPException) as err:
        await api_keys._safe_api_base(url)
    assert (err.value.status_code, err.value.detail) == (400, api_keys.ADDRESS_NOT_PUBLIC_ERROR)


async def test_saving_a_metadata_name_as_a_custom_model_server(network):
    network.names["models.example.com"] = [["169.254.169.254"]]
    with pytest.raises(HTTPException) as err:
        await api_keys._safe_api_base("https://models.example.com/v1")
    assert err.value.detail == api_keys.BASE_URL_ERROR


async def test_verifying_a_saved_server_that_moved_to_a_private_address(block, network):
    async with LocalServer() as private:
        network.names["models.example.com"] = [["127.0.0.1"]]
        base = f"http://models.example.com:{private.port}/v1"
        result = await api_keys._check_provider_key(api_keys.CUSTOM_PROVIDER, "sk", api_base=base)
    assert result == {"valid": False, "message": api_keys.ADDRESS_NOT_PUBLIC_ERROR}
    assert private.connections == 0


async def test_saving_an_mcp_server(block, network):
    network.names.update({"a.example.com": [[PUBLIC]], "b.example.com": [["10.0.0.5"]]})
    assert await mcp_servers._safe_url("https://a.example.com/mcp") == "https://a.example.com/mcp"
    with pytest.raises(HTTPException) as err:
        await mcp_servers._safe_url("https://b.example.com/mcp")
    assert (err.value.status_code, err.value.detail) == (
        400, "URL host 'b.example.com' is not allowed (resolves to a private network address)")


async def test_saving_an_endpoint_whose_model_leads_to_an_address(monkeypatch, network):
    for model in ("huggingface/http://10.0.0.5:8080", "ollama/llama3"):
        await endpoints._check_model_address(model.split("/")[0], model)
    monkeypatch.setattr(settings, "outbound_block_private_networks", True)
    monkeypatch.delenv("OLLAMA_API_BASE", raising=False)
    for model in ("huggingface/http://10.0.0.5:8080", "ollama/llama3"):
        with pytest.raises(HTTPException) as err:
            await endpoints._check_model_address(model.split("/")[0], model)
        assert err.value.status_code == 400 and "custom model server" in err.value.detail
    await endpoints._check_model_address(api_keys.CUSTOM_PROVIDER, "ollama/llama3")
    await endpoints._check_model_address("openai", "openai/gpt-4o")


async def test_changing_the_model_of_an_endpoint_checks_its_address(block, network, monkeypatch):
    class Request:
        async def json(self):
            return {"model": "huggingface/http://10.0.0.5:8080"}

    async def existing(*_args, **_kwargs):
        return {"id": 1, "provider": "huggingface", "model": "huggingface/a", "api_key_id": 1}

    async def update(*_args, **_kwargs):
        raise AssertionError("The endpoint was changed")

    monkeypatch.setattr(endpoints, "require_admin", lambda _request: None)
    monkeypatch.setattr(endpoints, "get_org_id", lambda _request: 1)
    monkeypatch.setattr(endpoints, "get_user_id", lambda _request: 1)
    monkeypatch.setattr(endpoints.endpoints_crud, "get_endpoint_by_id", existing)
    monkeypatch.setattr(endpoints.endpoints_crud, "update_endpoint", update)
    with pytest.raises(HTTPException) as err:
        await endpoints.update_endpoint(1, Request())
    assert err.value.status_code == 400 and "custom model server" in err.value.detail


def test_caller_is_told_the_address_is_not_allowed():
    failure = ProviderCallError(REFUSAL)
    endpoint = {"api_base": "https://models.example.com/v1"}
    assert tenant_proxy._provider_error_detail(endpoint, failure) == litellm_network.ADDRESS_OF_SERVER
    assert tenant_proxy._provider_error_detail(endpoint, RuntimeError("x")) == tenant_proxy.CUSTOM_SERVER_ERROR
    refused = proxy._provider_failure(False, failure)
    assert (refused.status_code, refused.detail) == (502, litellm_network.ADDRESS_OF_SERVER)
    assert proxy._provider_failure(False, RuntimeError("x")).detail == "LLM provider request failed"
    image = ProviderCallError(UnsafeOutboundUrlError(litellm_network.ADDRESS_IN_MESSAGE))
    assert proxy._provider_failure(False, image).detail == litellm_network.ADDRESS_IN_MESSAGE


def test_prompt_test_call_says_why():
    body = _provider_error(ProviderCallError(REFUSAL), "sk", ["openai/gpt-4o"]).body.decode()
    assert "not allowed" in body


async def test_refusal_keeps_its_text_when_an_answer_is_checked():
    async def call():
        raise ProviderCallError(REFUSAL)

    with pytest.raises(ProviderCallError) as err:
        await unquoted(call())
    assert str(err.value) == str(REFUSAL)
