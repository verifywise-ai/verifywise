"""Connections to model endpoints that a user entered.

Every connection is resolved and checked here, and opened to an address that was
checked: a name that changes its answer between the check and the connection
cannot lead anywhere else. TLS still uses the name, so certificates are checked as
usual. The policy itself is in ``safe_outbound_url``.

The environment's proxies (HTTP_PROXY and so on) are used as before, unless
OUTBOUND_BLOCK_PRIVATE_NETWORKS=true: a proxy resolves the name itself. OpenAI's client is
built on httpx2 in its newer versions and on httpx before, Ollama's on httpx, so the
library is taken from the client. This is the
counterpart of AIGateway/src/utils/outbound_client.py for clients that are not async.
"""

import importlib
import socket
import threading
import time
from types import ModuleType
from typing import Any, Dict, List, Optional

from deepeval_engine.outbound_settings import settings
from deepeval_engine.safe_outbound_url import (
    BlockedAddressError,
    UnsafeOutboundUrlError,
    address_problem,
    is_left_out,
    literal_address,
    refuse_unsafe_host,
)

# How long a check before the connection waits for a name to resolve
LOOKUP_SECONDS = 2.0
# How long a name that did not resolve is not looked up again before a connection
UNRESOLVED_SECONDS = 60.0
_unresolved: Dict[str, float] = {}  # host: when to look it up again


def _resolve(host: str, port: int) -> List[str]:
    """The addresses of a name, in the resolver's order."""
    return list(dict.fromkeys(
        where[0] for *_, where in socket.getaddrinfo(host, port, type=socket.SOCK_STREAM)
    ))


def _checked_addresses(host: str, port: int) -> List[str]:
    """The addresses to connect to for a host, every one of them allowed.

    Raises BlockedAddressError if any is not, OSError if the lookup fails.
    """
    refuse_unsafe_host(host)
    literal = literal_address(host)
    if literal is not None:
        return [literal]
    try:
        addresses = _resolve(host, port)
    except UnicodeError as error:  # a name that is too long or has an empty label
        raise OSError("The host name is not valid") from error
    if not addresses:
        raise OSError("The host name has no address")
    addresses = [a for a in addresses if not is_left_out(a)] or addresses
    for address in addresses:
        problem = address_problem(address)
        if problem:
            raise BlockedAddressError(f"URL host '{host}' is not allowed (resolves to a {problem})")
    return addresses


class _CheckedBackend:
    """Opens the connections of a pool to checked addresses only, with the pool's own
    backend. They are tried one after the other, as that backend does for a name."""

    def __init__(self, core: ModuleType, backend: Any):
        self._core = core
        self._backend = backend

    def connect_tcp(self, host, port, timeout=None, local_address=None, socket_options=None):
        try:
            addresses = _checked_addresses(host, port)
        except OSError as error:
            raise self._core.ConnectError(str(error)) from error
        failure: Optional[Exception] = None
        for address in addresses:
            try:
                return self._backend.connect_tcp(address, port, timeout, local_address, socket_options)
            except (self._core.ConnectError, self._core.ConnectTimeout) as error:
                failure = error
        raise failure

    def connect_unix_socket(self, path, timeout=None, socket_options=None):
        raise UnsafeOutboundUrlError("A local socket is not allowed")

    def sleep(self, seconds: float) -> None:
        time.sleep(seconds)


# An HTTP library and the one that opens its connections
_LIBRARIES = {"httpx": "httpcore", "httpx2": "httpcore2"}


def _library_of(client_class: type) -> str:
    """The HTTP library a client class is built on."""
    for base in client_class.__mro__:
        name = base.__module__.partition(".")[0]
        if name in _LIBRARIES:
            return name
    raise RuntimeError(f"{client_class.__name__} does not support checked connections")


def _checked_transport(library: str) -> Any:
    """The library's own transport with the connections of its pool checked.

    There is no public option for this. If the pool is ever built another way this
    raises, so an endpoint is never called unchecked.
    """
    core = importlib.import_module(_LIBRARIES[library])
    transport = importlib.import_module(library).HTTPTransport()
    pool = getattr(transport, "_pool", None)
    backend = getattr(pool, "_network_backend", None)
    if not isinstance(pool, core.ConnectionPool) or not hasattr(backend, "connect_tcp"):
        raise RuntimeError(f"This version of {library} does not support checked connections")
    pool._network_backend = _CheckedBackend(core, backend)
    return transport


def refuse_resolved_host(host: str, port: Optional[int]) -> None:
    """Raise UnsafeOutboundUrlError if the host is or resolves to an address that is not
    allowed. A lookup that fails or takes long decides nothing, and is not repeated for
    UNRESOLVED_SECONDS: with a proxy, often only the proxy can resolve names."""
    now = time.monotonic()
    if _unresolved.get(host, 0) > now:
        refuse_unsafe_host(host)
        return
    for name in [name for name, until in list(_unresolved.items()) if until <= now]:
        _unresolved.pop(name, None)
    outcome: List[Any] = []

    def look_up() -> None:
        try:
            _checked_addresses(host, port or 443)
            outcome.append(None)
        except (UnsafeOutboundUrlError, OSError) as error:
            outcome.append(error)

    thread = threading.Thread(target=look_up, daemon=True)
    thread.start()
    thread.join(LOOKUP_SECONDS)
    if outcome and isinstance(outcome[0], UnsafeOutboundUrlError):
        raise outcome[0]
    if not outcome or outcome[0] is not None:
        _unresolved[host] = time.monotonic() + UNRESOLVED_SECONDS


class _ProxyTransport:
    """An environment proxy that is not given a name of an address that is refused.

    The proxy makes the connection, so this is a check before the request and not a
    guarantee. A name only the proxy can resolve is passed on.
    """

    def __init__(self, library: str, proxy: str):
        self._transport = importlib.import_module(library).HTTPTransport(proxy=proxy)

    def __enter__(self) -> "_ProxyTransport":
        self._transport.__enter__()
        return self

    def __exit__(self, *details) -> None:
        self._transport.__exit__(*details)

    def handle_request(self, request: Any) -> Any:
        refuse_resolved_host(request.url.host, request.url.port)
        return self._transport.handle_request(request)

    def close(self) -> None:
        self._transport.close()


def checked_client_options(client_class: type) -> Dict[str, Any]:
    """Options for a client of this class (or for what builds it from them, as Ollama's
    does) whose connections are checked and that follows no redirects."""
    library = _library_of(client_class)
    options: Dict[str, Any] = {"transport": _checked_transport(library), "follow_redirects": False}
    if not settings.outbound_block_private_networks:
        proxies = importlib.import_module(f"{library}._utils").get_environment_proxies()
        mounts = {
            pattern: None if proxy is None else _ProxyTransport(library, proxy)
            for pattern, proxy in proxies.items()
        }
        if mounts:
            options["mounts"] = mounts
    return options
