"""Calls to MCP servers and their token endpoints connect only to checked addresses.

Real calls to local servers; the resolver is a fake.
"""

import asyncio
import json

import pytest

from config import settings
from services import mcp_proxy_service as mcp
from services import mcp_token_service as tokens
from services.mcp_oauth_discovery import NOT_FOUND_MESSAGE, OAuthDiscoveryError, discover_token_endpoint
from utils.encryption import encrypt
from utils.safe_outbound_url import UnsafeOutboundUrlError
from outbound_fakes import PUBLIC, FakeNetwork, LocalServer

HOST = "mcp.example.com"
REFUSED = f"URL host '{HOST}' is not allowed (resolves to a private network address)"
JSON = {"Content-Type": "application/json"}


@pytest.fixture
def block(monkeypatch):
    monkeypatch.setattr(settings, "outbound_block_private_networks", True)


@pytest.fixture
def network(monkeypatch):
    return FakeNetwork(monkeypatch)


def mcp_answer(method: str, path: str, body: bytes):
    message = json.loads(body or b"{}")
    if message.get("method") == "tools/list":
        result = {"tools": [{"name": "t", "inputSchema": {"type": "object"}}]}
    elif message.get("method") == "tools/call":
        result = {"content": [{"type": "text", "text": "done"}]}
    else:
        result = {"protocolVersion": "2025-06-18", "capabilities": {}}
    # A session, so that closing it is a connection of its own
    return 200, {**JSON, "Mcp-Session-Id": "s1"}, json.dumps(
        {"jsonrpc": "2.0", "id": message.get("id"), "result": result}).encode()


async def _call_tool(url):
    return (await mcp.forward_tool_call(url, "none", {}, "t", {}))[0]


async def _list_tools(url):
    tools = await mcp.fetch_server_tools(url, "none", {})
    await asyncio.gather(*mcp._closing_sessions)
    return tools


@pytest.mark.parametrize("call", [_call_tool, _list_tools])
async def test_server_name_that_changes_to_a_private_address(block, network, call):
    async with LocalServer(mcp_answer) as public, LocalServer(mcp_answer) as private:
        network.names[HOST] = [[PUBLIC]]
        network.routes[PUBLIC] = public.port
        url = f"http://{HOST}:{private.port}/mcp"
        assert await call(url)
        reached = public.connections
        network.names[HOST] = [["127.0.0.1"]]
        with pytest.raises(UnsafeOutboundUrlError) as err:
            await call(url)
        await asyncio.gather(*mcp._closing_sessions)
        assert str(err.value) == REFUSED
        # Also when it changes in the middle of a call (each request connects anew)
        network.names[HOST] = [[PUBLIC], ["127.0.0.1"]]
        with pytest.raises(UnsafeOutboundUrlError):
            await call(url)
        await asyncio.gather(*mcp._closing_sessions)
        assert public.connections == reached + 1 and private.connections == 0


@pytest.mark.parametrize("call", [_call_tool, _list_tools])
async def test_private_server_works_with_the_setting_off(network, call):
    async with LocalServer(mcp_answer) as private:
        network.names[HOST] = [["127.0.0.1"]]
        assert await call(f"http://{HOST}:{private.port}/mcp")
        assert await call(f"http://127.0.0.1:{private.port}/mcp")


def test_refusal_is_described_to_the_admin():
    assert mcp.describe_discovery_error(UnsafeOutboundUrlError(REFUSED), 10) == (
        f"The server address is not allowed: {REFUSED}"
    )


# ─── Token requests ──────────────────────────────────────────────────────────

def _oauth(url):
    return {"client_id": "id", "client_secret_enc": encrypt("secret"), "token_url": url}


async def test_token_url_that_changes_to_a_private_address(block, network):
    answer = json.dumps({"access_token": "t", "expires_in": 60}).encode()
    async with LocalServer(lambda *_: (200, JSON, answer)) as public, LocalServer() as private:
        network.names[HOST] = [[PUBLIC], ["127.0.0.1"]]
        network.routes[PUBLIC] = public.port
        cfg = _oauth(f"http://{HOST}:{private.port}/token")
        assert (await tokens._fetch_oauth(cfg, None))[0] == "t"
        with pytest.raises(tokens.TokenError) as err:
            await tokens._fetch_oauth(cfg, None)
    assert str(err.value) == f"The token URL is not allowed: {REFUSED}"
    assert (public.connections, private.connections) == (1, 0)


# ─── OAuth discovery ─────────────────────────────────────────────────────────

def _oauth_server(*, challenge=None, issuer=None, token_url="https://auth.example.com/token"):
    """An MCP server that is its own authorization server."""
    def answer(method, path, body):
        own = f"http://{HOST}"
        if method == "POST":
            headers = {"WWW-Authenticate": f'Bearer resource_metadata="{challenge}"'} if challenge else {}
            return 401, headers, b""
        if "oauth-protected-resource" in path:
            return 200, JSON, json.dumps({"authorization_servers": [issuer or own]}).encode()
        if "oauth-authorization-server" in path:
            return 200, JSON, json.dumps({"issuer": own, "token_endpoint": token_url}).encode()
        return 404, {}, b""
    return answer


async def test_discovery_reaches_public_addresses(block, network):
    async with LocalServer(_oauth_server()) as public:
        network.names[HOST] = [[PUBLIC]]
        network.routes[PUBLIC] = public.port
        found = await discover_token_endpoint(f"http://{HOST}/mcp")
    assert found["token_url"] == "https://auth.example.com/token"


async def test_discovery_of_a_server_at_a_private_address(block, network):
    async with LocalServer() as private:
        network.names[HOST] = [["127.0.0.1"]]
        with pytest.raises(OAuthDiscoveryError) as err:
            await discover_token_endpoint(f"http://{HOST}:{private.port}/mcp")
    assert str(err.value) == REFUSED and private.connections == 0


async def test_discovery_ignores_a_challenge_that_leads_to_a_private_address(block, network):
    async with LocalServer() as private:
        for host in ("inside.example.com", "127.0.0.1"):
            network.names["inside.example.com"] = [["127.0.0.1"]]
            challenge = f"http://{host}:{private.port}/metadata"
            async with LocalServer(_oauth_server(challenge=challenge)) as public:
                network.names[HOST] = [[PUBLIC]]
                network.routes[PUBLIC] = public.port
                assert (await discover_token_endpoint(f"http://{HOST}/mcp"))["token_url"]
    assert private.connections == 0


async def test_discovery_refuses_an_issuer_at_a_private_address(block, network):
    async with LocalServer() as private:
        issuer = f"http://inside.example.com:{private.port}"
        network.names["inside.example.com"] = [["127.0.0.1"]]
        async with LocalServer(_oauth_server(issuer=issuer)) as public:
            network.names[HOST] = [[PUBLIC]]
            network.routes[PUBLIC] = public.port
            with pytest.raises(OAuthDiscoveryError, match="inside.example.com") as err:
                await discover_token_endpoint(f"http://{HOST}/mcp")
    assert "127.0.0.1" not in str(err.value) and str(err.value) != NOT_FOUND_MESSAGE
    assert private.connections == 0


async def test_session_closed_in_the_background_is_checked_too(monkeypatch):
    monkeypatch.setattr(settings, "outbound_block_private_networks", True)
    async with LocalServer() as server:
        mcp._close_session_later(f"http://127.0.0.1:{server.port}/mcp", {}, None)
        await asyncio.gather(*mcp._closing_sessions)
        assert server.connections == 0
        monkeypatch.setattr(settings, "outbound_block_private_networks", False)
        mcp._close_session_later(f"http://127.0.0.1:{server.port}/mcp", {}, None)
        await asyncio.gather(*mcp._closing_sessions)
        assert server.requests == [("DELETE", "/mcp")]
