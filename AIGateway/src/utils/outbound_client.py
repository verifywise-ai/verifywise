"""The HTTP client for addresses an organization supplies.

Every connection is resolved and checked here, and opened to an address that was
checked: a name that changes its answer between the check and the connection
cannot lead anywhere else. TLS still uses the name, so certificates are checked
as usual. The policy itself is in ``utils.safe_outbound_url``.

Redirects are not followed. With OUTBOUND_BLOCK_PRIVATE_NETWORKS=true the
environment's proxies (HTTP_PROXY and so on) are not used, because a proxy
resolves the name itself. With the setting off they are used as before, and a
name that resolves to an address that is always refused is not passed to them.

``check_client`` gives the same connections to a client someone else created, for
LiteLLM's calls to hosted providers (services/litellm_clients.py).

Calls to our own services don't belong here.
"""

import asyncio
import logging
import socket
import time
from typing import Any, Callable, Iterable, Optional, Union

import anyio
import httpcore
import httpx
from httpcore._backends.auto import AutoBackend
from httpcore._backends.sync import SyncBackend
from httpx._utils import get_environment_proxies

from config import settings
from utils.safe_outbound_url import (
    BlockedAddressError,
    UnsafeOutboundUrlError,
    address_problem,
    assert_safe_outbound_url,
    is_left_out,
    literal_address,
    refuse_unsafe_host,
)

logger = logging.getLogger("uvicorn")

# How long saving a URL, or passing one to a proxy, waits for its name to resolve
SAVE_LOOKUP_SECONDS = 2.0
# How long an address may take to answer before the next one is tried as well
# (RFC 8305; the HTTP library's own value)
NEXT_ADDRESS_SECONDS = 0.25
# How long a name that did not resolve is passed to a proxy without another try
UNRESOLVED_SECONDS = 60.0

# Whether the operator configured this host and port, which is then not checked
IsOperators = Callable[[str, int], bool]


def _nobodys(host: str, port: int) -> bool:
    return False


class RedirectError(UnsafeOutboundUrlError):
    """The answer to a request was a redirect, which is not followed."""


async def _resolve(host: str, port: int) -> list[str]:
    """The addresses of a name, looked up in a thread."""
    found = await asyncio.get_running_loop().getaddrinfo(host, port, type=socket.SOCK_STREAM)
    return list(dict.fromkeys(where[0] for *_, where in found))


def _resolve_now(host: str, port: int) -> list[str]:
    """As _resolve, for a client that is not async."""
    return list(dict.fromkeys(
        where[0] for *_, where in socket.getaddrinfo(host, port, type=socket.SOCK_STREAM)
    ))


def allowed_addresses(host: str, addresses: list[str]) -> list[str]:
    """The addresses a name resolved to, every one of them allowed.

    Raises BlockedAddressError if any is not, OSError if there is none. With the
    setting off, IPv6 link-local answers are left out if there are others.
    """
    if not addresses:
        raise OSError("The host name has no address")
    addresses = [a for a in addresses if not is_left_out(a)] or addresses
    for address in addresses:
        problem = address_problem(address)
        if problem:
            raise BlockedAddressError(f"URL host '{host}' is not allowed (resolves to a {problem})")
    return addresses


async def _checked_addresses(host: str, port: int) -> list[str]:
    """The addresses to connect to for a host, every one of them allowed.

    Raises BlockedAddressError if any is not, OSError if the lookup fails.
    """
    refuse_unsafe_host(host)
    literal = literal_address(host)
    if literal is not None:
        return [literal]
    try:
        return allowed_addresses(host, await _resolve(host, port))
    except UnicodeError as error:  # a name that is too long or has an empty label
        raise OSError("The host name is not valid") from error


def _checked_addresses_now(host: str, port: int) -> list[str]:
    """As _checked_addresses, for a client that is not async."""
    refuse_unsafe_host(host)
    literal = literal_address(host)
    if literal is not None:
        return [literal]
    try:
        return allowed_addresses(host, _resolve_now(host, port))
    except UnicodeError as error:
        raise OSError("The host name is not valid") from error


def _ipv6_first(addresses: list[str]) -> list[str]:
    """One IPv6 address, then one IPv4, then the rest in the resolver's order."""
    first = [next((a for a in addresses if (":" in a) is v6), None) for v6 in (True, False)]
    return list(dict.fromkeys([a for a in first if a] + addresses))


async def _open_connection(
    address: str, port: int, local_address: Optional[str], socket_options: Optional[Iterable],
) -> httpcore.AsyncNetworkStream:
    return await AutoBackend().connect_tcp(
        address, port, local_address=local_address, socket_options=socket_options,
    )


async def _open_first(addresses: list[str], *args) -> httpcore.AsyncNetworkStream:
    """A connection to the first address that answers. The next one is tried
    when an attempt fails or takes longer than NEXT_ADDRESS_SECONDS."""
    connected: list[httpcore.AsyncNetworkStream] = []
    failures: list[Exception] = []

    async def attempt(address: str, done: anyio.Event) -> None:
        try:
            stream = await _open_connection(address, *args)
        except (httpcore.ConnectError, httpcore.ConnectTimeout, OSError) as error:
            failures.append(error)
        else:
            if connected:
                await stream.aclose()
            else:
                connected.append(stream)
                attempts.cancel_scope.cancel()
        finally:
            done.set()

    try:
        async with anyio.create_task_group() as attempts:
            for address in _ipv6_first(addresses):
                done = anyio.Event()
                attempts.start_soon(attempt, address, done)
                with anyio.move_on_after(NEXT_ADDRESS_SECONDS):
                    await done.wait()
    except BaseException:  # cancelled, or out of time, after a connection was made
        for stream in connected:
            with anyio.CancelScope(shield=True):
                await stream.aclose()
        raise
    if connected:
        return connected[0]
    raise httpcore.ConnectError("All connection attempts failed") from failures[0]


class _CheckedBackend(httpcore.AsyncNetworkBackend):
    """Opens the connections of an httpcore pool to checked addresses only, and
    to what the operator configured."""

    def __init__(self, is_operators: IsOperators = _nobodys):
        self._is_operators = is_operators

    async def connect_tcp(self, host, port, timeout=None, local_address=None, socket_options=None):
        if self._is_operators(host, port):
            return await AutoBackend().connect_tcp(host, port, timeout, local_address, socket_options)
        try:
            with anyio.fail_after(timeout):
                addresses = await _checked_addresses(host, port)
                return await _open_first(addresses, port, local_address, socket_options)
        except TimeoutError as error:
            raise httpcore.ConnectTimeout("The connection timed out") from error
        except OSError as error:
            raise httpcore.ConnectError(str(error)) from error

    async def connect_unix_socket(self, path, timeout=None, socket_options=None):
        raise UnsafeOutboundUrlError("A local socket is not allowed")

    async def sleep(self, seconds: float) -> None:
        await anyio.sleep(seconds)


def _open_connection_now(address: str, port: int, *args) -> httpcore.NetworkStream:
    return SyncBackend().connect_tcp(address, port, *args)


class _CheckedSyncBackend(httpcore.NetworkBackend):
    """As _CheckedBackend, for a client that is not async. The addresses are
    tried one after the other, as httpcore does."""

    def __init__(self, is_operators: IsOperators = _nobodys):
        self._is_operators = is_operators

    def connect_tcp(self, host, port, timeout=None, local_address=None, socket_options=None):
        if self._is_operators(host, port):
            return SyncBackend().connect_tcp(host, port, timeout, local_address, socket_options)
        try:
            addresses = _checked_addresses_now(host, port)
        except OSError as error:
            raise httpcore.ConnectError(str(error)) from error
        failure: Optional[Exception] = None
        for address in addresses:
            try:
                return _open_connection_now(address, port, timeout, local_address, socket_options)
            except (httpcore.ConnectError, httpcore.ConnectTimeout) as error:
                failure = error
        raise failure

    def connect_unix_socket(self, path, timeout=None, socket_options=None):
        raise UnsafeOutboundUrlError("A local socket is not allowed")

    def sleep(self, seconds: float) -> None:
        time.sleep(seconds)


def check_transport(
    transport: Union[httpx.HTTPTransport, httpx.AsyncHTTPTransport], is_operators: IsOperators = _nobodys,
) -> None:
    """Have the connections of httpx's own transport checked. One that goes
    through a proxy is left as it is: its connections are to the proxy.

    httpx has no public option for this, so its version is pinned. If the pool is
    ever built another way this raises.
    """
    pool = getattr(transport, "_pool", None)
    if isinstance(pool, (httpcore.AsyncHTTPProxy, httpcore.AsyncSOCKSProxy, httpcore.HTTPProxy, httpcore.SOCKSProxy)):
        return
    if isinstance(pool, httpcore.AsyncConnectionPool) and hasattr(pool, "_network_backend"):
        pool._network_backend = _CheckedBackend(is_operators)
    elif isinstance(pool, httpcore.ConnectionPool) and hasattr(pool, "_network_backend"):
        pool._network_backend = _CheckedSyncBackend(is_operators)
    else:
        raise RuntimeError("This version of httpx does not support checked connections")


def _checked_transport(verify: Any) -> httpx.AsyncHTTPTransport:
    """httpx's own transport with the connections of its pool checked."""
    transport = httpx.AsyncHTTPTransport(verify=verify)
    check_transport(transport)
    return transport


# An httpx this does not work with stops the gateway at startup
_checked_transport(False)
check_transport(httpx.HTTPTransport(verify=False))


# Names that did not resolve here, and until when they are not tried again
_unresolved: dict[str, float] = {}


class _ProxyTransport(httpx.AsyncBaseTransport):
    """An environment proxy that is not given a name of an address that is refused.

    The proxy makes the connection, so this is a check before the request and
    not a guarantee. A name only the proxy can resolve is passed on.
    """

    def __init__(self, proxy: str, verify: Any):
        self._transport = httpx.AsyncHTTPTransport(verify=verify, proxy=proxy)

    async def _refuse_resolved_host(self, host: str, port: Optional[int]) -> None:
        """A name that only the proxy resolves is not looked up for every request."""
        now = time.monotonic()
        if _unresolved.get(host, 0.0) > now:
            refuse_unsafe_host(host)
        elif not await _refuse_resolved_host(host, port):
            if len(_unresolved) >= 1000:
                _unresolved.clear()
            _unresolved[host] = now + UNRESOLVED_SECONDS

    async def handle_async_request(self, request: httpx.Request) -> httpx.Response:
        await self._refuse_resolved_host(request.url.host, request.url.port)
        return await self._transport.handle_async_request(request)

    async def aclose(self) -> None:
        await self._transport.aclose()


def create_outbound_client(
    *, transport: Optional[httpx.AsyncBaseTransport] = None, verify: Any = True, **options: Any,
) -> httpx.AsyncClient:
    """An httpx client for an address an organization supplied.

    A request to an address that is not allowed raises UnsafeOutboundUrlError,
    which is not an httpx error. transport: used as it is (for tests).
    """
    mounts: dict[str, Optional[httpx.AsyncBaseTransport]] = {}
    if transport is None:
        transport = _checked_transport(verify)
        if not settings.outbound_block_private_networks:
            mounts = {
                pattern: None if proxy is None else _ProxyTransport(proxy, verify)
                for pattern, proxy in get_environment_proxies().items()
            }
    if mounts:
        options["mounts"] = mounts
    return httpx.AsyncClient(transport=transport, **options)


def check_client(client: Union[httpx.Client, httpx.AsyncClient], is_operators: IsOperators = _nobodys) -> None:
    """Apply the policy to a client that was created elsewhere.

    The caller sees to its own transport (check_transport). Here: redirects are
    not followed, unless a request asks for it, and the answer to a request with a
    body is refused if it is one; and a host that is an address is checked before
    the request is sent, for a request that goes through a proxy as well. The
    proxies are the operator's, and a name is theirs to resolve.
    """

    def check_request(request: httpx.Request) -> None:
        url = request.url
        if not is_operators(url.host, url.port or (80 if url.scheme == "http" else 443)):
            refuse_unsafe_host(url.host)

    def check_response(response: httpx.Response) -> None:
        # LiteLLM follows the redirects of a download itself, checking each
        if response.has_redirect_location and response.request.method not in ("GET", "HEAD"):
            raise RedirectError("The provider answered with a redirect, which is not followed")

    async def check_request_async(request: httpx.Request) -> None:
        check_request(request)

    async def check_response_async(response: httpx.Response) -> None:
        check_response(response)

    is_async = isinstance(client, httpx.AsyncClient)
    hooks = client.event_hooks
    hooks["request"].append(check_request_async if is_async else check_request)
    hooks["response"].insert(0, check_response_async if is_async else check_response)
    client.event_hooks = hooks
    client.follow_redirects = False


async def _refuse_resolved_host(host: str, port: Optional[int]) -> bool:
    """Raise BlockedAddressError if the host is or resolves to an address that
    is not allowed. A lookup that fails or takes long decides nothing: False."""
    try:
        async with asyncio.timeout(SAVE_LOOKUP_SECONDS):
            await _checked_addresses(host, port or 443)
        return True
    except OSError:  # TimeoutError is one
        logger.info("The name of an outbound address could not be resolved before its use")
        return False


async def check_outbound_url(raw: str) -> str:
    """Check a URL when it is saved: assert_safe_outbound_url, and what its name
    resolves to now.

    A failed lookup does not refuse it, as the name may not exist yet. Each
    connection is checked again when it is made.
    """
    url = assert_safe_outbound_url(raw)
    parsed = httpx.URL(url)
    await _refuse_resolved_host(parsed.host, parsed.port)
    return url


def unsafe_url_error(error: BaseException) -> Optional[UnsafeOutboundUrlError]:
    """The refusal an error came from, for a library that wraps what its client raises."""
    seen: set[int] = set()
    found: Optional[BaseException] = error
    while found is not None and id(found) not in seen:
        if isinstance(found, UnsafeOutboundUrlError):
            return found
        seen.add(id(found))
        found = found.__cause__ or found.__context__
    return None
