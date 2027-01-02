"""The HTTP client for user-supplied addresses connects only to addresses it checked.

Real connections to local servers; the resolver is a fake.
"""

import asyncio
import socket
import time

import httpx
import pytest

from config import settings
from utils import outbound_client
from utils.outbound_client import _resolve as resolve_for_real  # before the tests' own replaces it
from utils.outbound_client import create_outbound_client
from utils.safe_outbound_url import UnsafeOutboundUrlError
from outbound_fakes import PUBLIC, PUBLIC_V6, FakeNetwork, LocalServer

HOST = "server.example.com"
PROXY_VARIABLES = ("http_proxy", "https_proxy", "all_proxy", "no_proxy")


@pytest.fixture(autouse=True)
def no_proxies(monkeypatch):
    # An empty *_proxy variable, so that macOS's system settings are not read either
    for name in PROXY_VARIABLES:
        monkeypatch.delenv(name.upper(), raising=False)
        monkeypatch.delenv(name, raising=False)
    monkeypatch.setattr("urllib.request.getproxies_macosx_sysconf", dict, raising=False)


@pytest.fixture
def block(monkeypatch):
    monkeypatch.setattr(settings, "outbound_block_private_networks", True)


@pytest.fixture
def network(monkeypatch):
    return FakeNetwork(monkeypatch)


async def _get(url: str, **options) -> httpx.Response:
    async with create_outbound_client(timeout=5.0, **options) as client:
        return await client.get(url)


async def test_public_name_is_reached_at_the_checked_address(block, network):
    async with LocalServer() as server:
        network.names[HOST] = [[PUBLIC]]
        network.routes[PUBLIC] = server.port
        assert (await _get(f"http://{HOST}/a")).status_code == 200
    assert network.opened == [PUBLIC] and server.requests == [("GET", "/a")]


async def test_name_that_changes_to_a_private_address_is_not_reached(block, network):
    """The same name answers with a public address first, then with 127.0.0.1,
    where a real server listens on the port that is asked for."""
    async with LocalServer() as public, LocalServer() as private:
        network.names[HOST] = [[PUBLIC], ["127.0.0.1"]]
        network.routes[PUBLIC] = public.port
        url = f"http://{HOST}:{private.port}/"
        async with create_outbound_client(timeout=5.0) as client:
            assert (await client.get(url)).status_code == 200
            with pytest.raises(UnsafeOutboundUrlError) as err:
                await client.get(url)
        assert "127.0.0.1" not in str(err.value)
        assert (public.connections, private.connections) == (1, 0)
        # One lookup per connection: what was checked is what was opened.
        assert network.lookups == [HOST, HOST] and network.opened == [PUBLIC]

        # The private server does answer when nothing is checked.
        async with httpx.AsyncClient(trust_env=False) as plain:
            await plain.get(f"http://127.0.0.1:{private.port}/")
        assert private.connections == 1


@pytest.mark.parametrize("answers", [["127.0.0.1"], [PUBLIC, "127.0.0.1"], ["::1", PUBLIC], ["64:ff9b::7f00:1"]])
async def test_any_private_answer_refuses_the_name(block, network, answers):
    async with LocalServer() as server:
        network.names[HOST] = [answers]
        network.routes[PUBLIC] = server.port
        with pytest.raises(UnsafeOutboundUrlError):
            await _get(f"http://{HOST}:{server.port}/")
    assert network.opened == [] and server.connections == 0


async def test_private_address_is_refused_without_a_lookup(block, network):
    async with LocalServer() as server:
        for host in ("127.0.0.1", "[::ffff:127.0.0.1]", "localhost"):
            with pytest.raises(UnsafeOutboundUrlError):
                await _get(f"http://{host}:{server.port}/")
    assert server.connections == 0 and network.lookups == []


async def test_private_name_is_reached_with_the_setting_off(network):
    async with LocalServer() as server:
        network.names[HOST] = [["127.0.0.1"]]
        assert (await _get(f"http://{HOST}:{server.port}/")).status_code == 200
        assert (await _get(f"http://127.0.0.1:{server.port}/")).status_code == 200


async def test_name_of_the_metadata_address_is_refused_with_the_setting_off(network):
    network.names[HOST] = [["10.0.0.5", "169.254.169.254"]]
    with pytest.raises(UnsafeOutboundUrlError, match="resolves to a cloud metadata address"):
        await _get(f"http://{HOST}/latest/")
    assert network.opened == []


async def test_only_the_lan_address_of_a_local_name_is_connected_to(network):
    async with LocalServer() as server:
        network.names["server.local"] = [["fe80::1", "192.168.1.20", "fe80::2"]]
        network.routes["192.168.1.20"] = server.port
        assert (await _get(f"http://server.local:{server.port}/")).status_code == 200
        network.names["server.local"] = [["fe80::1"]]
        with pytest.raises(UnsafeOutboundUrlError, match="resolves to a link-local address"):
            await _get(f"http://server.local:{server.port}/")
    assert network.opened == ["192.168.1.20"]


async def test_redirect_is_not_followed(block, network):
    async with LocalServer() as private:
        async with LocalServer(lambda *_: (302, {"Location": f"http://127.0.0.1:{private.port}/"}, b"")) as server:
            network.names[HOST] = [[PUBLIC]]
            network.routes[PUBLIC] = server.port
            assert (await _get(f"http://{HOST}/")).status_code == 302
            # A caller who asks for it meets the same check at the next address
            async with create_outbound_client(timeout=5.0) as client:
                with pytest.raises(UnsafeOutboundUrlError):
                    await client.get(f"http://{HOST}/", follow_redirects=True)
        assert private.connections == 0


@pytest.mark.parametrize("failure", [socket.gaierror(8, "no such name"), UnicodeError("label too long"), []])
async def test_failed_lookup_is_a_connection_error(network, failure):
    network.names[HOST] = [failure]
    with pytest.raises(httpx.ConnectError):
        await _get(f"http://{HOST}/")


async def test_lookup_counts_towards_the_connect_timeout(monkeypatch):
    async def never(host, port):
        await asyncio.sleep(60)

    monkeypatch.setattr(outbound_client, "_resolve", never)
    started = time.monotonic()
    async with create_outbound_client(timeout=0.05) as client:
        with pytest.raises(httpx.ConnectTimeout):
            await client.get(f"http://{HOST}/")
    assert time.monotonic() - started < 5


async def test_next_address_is_tried_when_the_first_does_not_answer(monkeypatch, network):
    """An unreachable IPv6 address costs a short delay, not the whole timeout."""
    async with LocalServer() as server:
        network.names[HOST] = [[PUBLIC, PUBLIC_V6]]
        network.routes[PUBLIC] = server.port
        opened = []
        reach = outbound_client._open_connection

        async def open_connection(address, *args):
            opened.append(address)
            if address == PUBLIC_V6:
                await asyncio.sleep(60)
            return await reach(address, *args)

        monkeypatch.setattr(outbound_client, "_open_connection", open_connection)
        started = time.monotonic()
        assert (await _get(f"http://{HOST}/")).status_code == 200
        assert time.monotonic() - started < 4
    assert opened == [PUBLIC_V6, PUBLIC]


async def test_refused_connection_moves_on_to_the_next_address(network):
    with socket.socket() as probe:
        probe.bind(("127.0.0.1", 0))
        closed_port = probe.getsockname()[1]
    async with LocalServer() as server:
        network.names[HOST] = [[PUBLIC_V6, PUBLIC]]
        network.routes = {PUBLIC_V6: closed_port, PUBLIC: server.port}
        assert (await _get(f"http://{HOST}/")).status_code == 200
    network.names[HOST] = [[PUBLIC_V6]]
    with pytest.raises(httpx.ConnectError):
        await _get(f"http://{HOST}/")


async def test_certificate_is_checked_against_the_name(monkeypatch, network):
    """TLS starts on the pinned connection with the host name, not the address."""
    names = []

    class Stream:
        async def start_tls(self, ssl_context, server_hostname=None, timeout=None):
            names.append((server_hostname, ssl_context.check_hostname))
            raise outbound_client.httpcore.ConnectError("stop here")

        async def aclose(self):
            pass

    async def open_connection(*_):
        return Stream()

    network.names[HOST] = [[PUBLIC]]
    monkeypatch.setattr(outbound_client, "_open_connection", open_connection)
    with pytest.raises(httpx.ConnectError):
        await _get(f"https://{HOST}/")
    assert names == [(HOST, True)]


# ─── Environment proxies ─────────────────────────────────────────────────────

async def test_environment_proxy_is_not_used_with_the_setting_on(block, monkeypatch, network):
    async with LocalServer() as proxy, LocalServer() as server:
        monkeypatch.setenv("HTTP_PROXY", f"http://127.0.0.1:{proxy.port}")
        network.names[HOST] = [[PUBLIC]]
        network.routes[PUBLIC] = server.port
        assert (await _get(f"http://{HOST}/")).status_code == 200
    assert (proxy.connections, server.connections) == (0, 1)


async def test_environment_proxy_is_used_with_the_setting_off(monkeypatch, network):
    """Also for a name only the proxy can resolve."""
    async with LocalServer() as proxy, LocalServer() as server:
        monkeypatch.setenv("HTTP_PROXY", f"http://127.0.0.1:{proxy.port}")
        monkeypatch.setenv("NO_PROXY", "direct.example.com")
        network.names[HOST] = [socket.gaierror(8, "no such name")]
        network.names["direct.example.com"] = [["127.0.0.1"]]
        assert (await _get(f"http://{HOST}/x")).status_code == 200
        assert proxy.requests == [("GET", f"http://{HOST}/x")]
        assert (await _get(f"http://direct.example.com:{server.port}/")).status_code == 200
    assert (proxy.connections, server.connections) == (1, 1)


async def test_metadata_name_is_not_sent_to_a_proxy(monkeypatch, network):
    async with LocalServer() as proxy:
        monkeypatch.setenv("HTTP_PROXY", f"http://127.0.0.1:{proxy.port}")
        network.names[HOST] = [["169.254.169.254"]]
        with pytest.raises(UnsafeOutboundUrlError):
            await _get(f"http://{HOST}/latest/")
    assert proxy.connections == 0


# ─── Construction ────────────────────────────────────────────────────────────

async def test_given_transport_is_used_as_is(block):
    transport = httpx.MockTransport(lambda request: httpx.Response(204))
    assert (await _get("http://127.0.0.1/", transport=transport)).status_code == 204


async def test_http_library_without_the_expected_pool_is_refused(monkeypatch):
    class Other(httpx.AsyncHTTPTransport):
        def __init__(self, **options):
            self._pool = object()

    monkeypatch.setattr(outbound_client.httpx, "AsyncHTTPTransport", Other)
    with pytest.raises(RuntimeError, match="httpx"):
        create_outbound_client()


async def test_lookup_runs_outside_the_event_loop(monkeypatch):
    """A slow system resolver does not hold up other requests."""
    monkeypatch.setattr(socket, "getaddrinfo", lambda *a, **k: time.sleep(0.3) or [
        (socket.AF_INET, socket.SOCK_STREAM, 6, "", (PUBLIC, 80)),
        (socket.AF_INET6, socket.SOCK_STREAM, 6, "", ("fe80::1", 80, 0, 4)),
    ])
    lookup = asyncio.create_task(resolve_for_real(HOST, 80))
    ticks = 0
    while not lookup.done():
        await asyncio.sleep(0.01)
        ticks += 1
    assert ticks > 5
    assert lookup.result() == [PUBLIC, "fe80::1"]


async def test_name_only_the_proxy_resolves_is_not_looked_up_again_and_again(monkeypatch, network):
    async with LocalServer(keep_alive=True) as proxy:
        monkeypatch.setenv("HTTP_PROXY", f"http://127.0.0.1:{proxy.port}")
        network.names[HOST] = [socket.gaierror("no address")]
        for _ in range(3):
            await _get(f"http://{HOST}/")
        assert network.lookups == [HOST] and len(proxy.requests) == 3
        # After a while it is, and then it has an address
        monkeypatch.setitem(outbound_client._unresolved, HOST, time.monotonic() - 1)
        network.names[HOST] = [["169.254.169.254"]]
        with pytest.raises(UnsafeOutboundUrlError):
            await _get(f"http://{HOST}/")
        assert len(proxy.requests) == 3


@pytest.mark.parametrize("how", ["cancelled", "out of time"])
async def test_connection_made_too_late_is_closed(monkeypatch, how):
    """The caller stops waiting just as the connection is made."""
    class Stream:
        closed = False

        async def aclose(self):
            await asyncio.sleep(0)
            self.closed = True

    stream = Stream()

    async def connect(*_args):
        if how == "cancelled":
            asyncio.get_running_loop().call_soon(call.cancel)
        else:
            time.sleep(0.06)
        return stream

    async def open_first():
        async with asyncio.timeout(None if how == "cancelled" else 0.05):
            return await outbound_client._open_first([PUBLIC], 80)

    monkeypatch.setattr(outbound_client, "_open_connection", connect)
    call = asyncio.create_task(open_first())
    with pytest.raises((asyncio.CancelledError, TimeoutError)):
        await call
    assert stream.closed
