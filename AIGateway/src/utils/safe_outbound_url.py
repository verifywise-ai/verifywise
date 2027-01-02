"""Which addresses the gateway may call for an organization (SSRF hardening).

An Admin stores a URL (an MCP server, its token URL, a custom model server) and
the gateway then calls it. This module holds the policy, the same one as
``Servers/utils/safeOutboundUrl.ts``; ``utils.outbound_client`` applies it to the
address of every connection, after the name is resolved.

Always refused:

  * non-http(s) schemes (file:, ftp:, gopher:, ...)
  * embedded credentials (``user:pass@host``), which leak into logs
  * cloud metadata and platform addresses (``_METADATA_IPS``, such as
    169.254.169.254, and metadata.google.internal), also when a hostname
    resolves to one
  * link-local addresses: 169.254.0.0/16 and fe80::/10. One exception: a name
    that also resolves to other addresses, as mDNS names do (server.local), is
    reached at those when the setting below is off
  * 0.0.0.0/8 and ::, which stand for the machine itself, also when a hostname
    resolves to one

VerifyWise runs on-prem in many deployments, where models and MCP servers sit on
10.x, 172.16.x, 192.168.x or localhost, so those and the other private addresses
are allowed by default. With OUTBOUND_BLOCK_PRIVATE_NETWORKS=true (shared, hosted
deployments) every address that is not public is refused.

An IPv4 address is checked in any spelling (decimal, hex, octal, Unicode dots)
and inside IPv6: IPv4-mapped, IPv4-compatible, NAT64 and 6to4.

Unlike the Express version, the path is kept exactly as entered: some MCP
servers mount at a slash-terminated path and redirect, and httpx does not
follow redirects.

Error messages name the host as entered, never the raw URL, which may carry a
token in its query string, nor an address the host resolved to.
"""

import ipaddress
import socket
from typing import Optional, Union
from urllib.parse import urlsplit

import httpx

from config import settings

IPAddress = Union[ipaddress.IPv4Address, ipaddress.IPv6Address]

# Addresses that hand out a machine's cloud credentials or settings. Keep them in
# step with Servers/utils/safeOutboundUrl.ts (a test compares the two). Those that
# are link-local as well are here because a name must not resolve to them either,
# and for the message.
_METADATA_IPS = frozenset(ipaddress.ip_address(a) for a in (
    "169.254.169.254",  # AWS, Azure, Google Cloud, Oracle Cloud and others
    "169.254.170.2",  # AWS ECS task credentials
    "169.254.170.23",  # AWS EKS Pod Identity
    "100.100.100.200",  # Alibaba Cloud
    "192.0.0.192",  # Oracle Cloud Classic
    "168.63.129.16",  # Azure platform (WireServer)
    "fd00:ec2::254",  # AWS
    "fd00:ec2::23",  # AWS EKS Pod Identity
    "fd00:c1::a9fe:a9fe",  # Oracle Cloud
    "fd20:ce::254",  # Google Cloud
    "fe80::a9fe:a9fe",  # OpenStack
))
_METADATA_NAMES = frozenset({"metadata.google.internal"})
_UNSPECIFIED_V4 = ipaddress.ip_network("0.0.0.0/8")
_UNSPECIFIED_V6 = ipaddress.ip_address("::")
# Reserved (RFC 7526), though ipaddress counts it as public
_RESERVED_V4 = ipaddress.ip_network("192.88.99.0/24")

_METADATA = "cloud metadata address"
_UNSPECIFIED = "unspecified address"
_LINK_LOCAL = "link-local address"
_PRIVATE = "private network address"

# Global unicast: everything a public IPv6 host can have
_PUBLIC_IPV6 = ipaddress.ip_network("2000::/3")
_LINK_LOCAL_V4 = ipaddress.ip_network("169.254.0.0/16")
_LINK_LOCAL_V6 = ipaddress.ip_network("fe80::/10")
_IPV4_COMPATIBLE = ipaddress.ip_network("::/96")
_NAT64 = ipaddress.ip_network("64:ff9b::/96")
# NAT64 inside one network (RFC 8215): never public, whatever it holds
_LOCAL_NAT64 = ipaddress.ip_network("64:ff9b:1::/48")


class UnsafeOutboundUrlError(ValueError):
    """The URL violates the outbound policy. The message is safe to show users."""


class BlockedAddressError(UnsafeOutboundUrlError):
    """The URL is well-formed, but leads to an address that is not allowed."""


def _as_ip(host: str) -> Optional[IPAddress]:
    """The IP a hostname denotes, including the legacy IPv4 spellings
    (``2852039166``, ``0xa9fea9fe``, ``0``) that URL parsers normalize."""
    try:
        return ipaddress.ip_address(host)
    except ValueError:
        pass
    if ":" in host:
        return None
    try:
        return ipaddress.IPv4Address(socket.inet_aton(host))
    except (OSError, ValueError):
        return None


def _normalize_host(host: str) -> str:
    """Lowercase, drop one trailing dot (``169.254.169.254.`` is the same host)
    and the zone id of an IPv6 address (``%eth0``, or ``%25eth0`` as URL-encoded)."""
    address, percent, _ = host.partition("%")
    if percent and ":" in address:
        host = address
    if host.endswith("."):
        host = host[:-1]
    return host.lower()


def _embedded_ipv4(ip: IPAddress) -> Optional[ipaddress.IPv4Address]:
    """The IPv4 address that an IPv6 one leads to, if any."""
    if not isinstance(ip, ipaddress.IPv6Address):
        return None
    if ip.ipv4_mapped is not None:
        return ip.ipv4_mapped
    if ip.sixtofour is not None:
        return ip.sixtofour
    if ip in _NAT64 or ip in _LOCAL_NAT64 or (ip in _IPV4_COMPATIBLE and int(ip) > 1):
        return ipaddress.IPv4Address(int(ip) & 0xFFFFFFFF)
    return None


def _is_public(ip: IPAddress) -> bool:
    if isinstance(ip, ipaddress.IPv4Address):
        return ip.is_global and not ip.is_multicast and ip not in _RESERVED_V4
    if ip.ipv4_mapped is not None or ip in _NAT64:
        return _is_public(_embedded_ipv4(ip))
    if ip.sixtofour is not None and not _is_public(ip.sixtofour):
        return False
    return ip in _PUBLIC_IPV6 and ip.is_global


def _problem(ip: IPAddress) -> Optional[str]:
    if ip in _METADATA_IPS or _embedded_ipv4(ip) in _METADATA_IPS:
        return _METADATA
    if ip == _UNSPECIFIED_V6 or (_embedded_ipv4(ip) or ip) in _UNSPECIFIED_V4:
        return _UNSPECIFIED
    if ip in _LINK_LOCAL_V6 or (_embedded_ipv4(ip) or ip) in _LINK_LOCAL_V4:
        return _LINK_LOCAL
    if settings.outbound_block_private_networks and not _is_public(ip):
        return _PRIVATE
    return None


def address_problem(address: str) -> Optional[str]:
    """What is wrong with an address a name resolved to, or None to allow it.

    The text says what kind of address it is, never which one.
    """
    try:
        ip = ipaddress.ip_address(_normalize_host(address))
    except ValueError:
        return _PRIVATE if settings.outbound_block_private_networks else None
    return _problem(ip)


def is_left_out(address: str) -> bool:
    """Whether an address a name resolved to is ignored rather than refused: an
    IPv6 link-local one, which the system adds to the names of machines on the
    local network. With OUTBOUND_BLOCK_PRIVATE_NETWORKS on, none is."""
    if settings.outbound_block_private_networks:
        return False
    ip = _as_ip(_normalize_host(address))
    return ip is not None and ip in _LINK_LOCAL_V6 and ip not in _METADATA_IPS


def literal_address(host: str) -> Optional[str]:
    """The address a host stands for in any spelling, or None for a name. It is
    the parsed address, so what is connected to is what was checked."""
    ip = _as_ip(_normalize_host(host))
    return None if ip is None else str(ip)


def refuse_unsafe_host(host: str) -> None:
    """Raise BlockedAddressError for a host that is refused without a lookup:
    an address the policy does not allow, or a name that stands for one."""
    name = _normalize_host(host)
    if "%" in name or any(c.isspace() for c in name):
        raise BlockedAddressError(f"URL host '{host}' is not allowed (not a valid name)")
    ip = _as_ip(name)
    if ip is None:
        problem = None
        if name in _METADATA_NAMES:
            problem = _METADATA
        elif settings.outbound_block_private_networks and (name == "localhost" or name.endswith(".localhost")):
            problem = _PRIVATE
    else:
        problem = _problem(ip)
    if problem in (_METADATA, _UNSPECIFIED):
        problem = "cloud metadata / wildcard target"
    if problem:
        raise BlockedAddressError(f"URL host '{host}' is not allowed ({problem})")


def assert_safe_outbound_url(raw: str) -> str:
    """Validate ``raw`` and return it normalized (scheme and host lowercased;
    path, query and fragment preserved). Names are not resolved here.

    Raises ``UnsafeOutboundUrlError`` on any violation; callers surface it as a
    400, not a 500.
    """
    if not isinstance(raw, str) or len(raw) == 0:
        raise UnsafeOutboundUrlError("URL is required")

    try:
        parts = urlsplit(raw)
        port = parts.port
        host = parts.hostname
    except ValueError:
        raise UnsafeOutboundUrlError("URL is not parseable") from None
    if not parts.scheme:
        raise UnsafeOutboundUrlError("URL is not parseable")

    if parts.scheme not in ("http", "https"):
        raise UnsafeOutboundUrlError(
            f"URL protocol '{parts.scheme}:' is not allowed (only http/https)"
        )

    if parts.username is not None or parts.password is not None or "@" in parts.netloc:
        raise UnsafeOutboundUrlError(
            "URL must not embed credentials (use the server's authentication fields)"
        )

    if not host:
        raise UnsafeOutboundUrlError("URL has no hostname")
    refuse_unsafe_host(host)

    netloc = f"[{host}]" if ":" in host else host
    if port is not None:
        netloc = f"{netloc}:{port}"
    query = f"?{parts.query}" if parts.query else ""
    fragment = f"#{parts.fragment}" if parts.fragment else ""
    normalized = f"{parts.scheme}://{netloc}{parts.path}{query}{fragment}"

    # httpx makes the actual request and parses the host its own way: IDNA
    # turns Unicode dots ("169\u3002254\u3002169\u3002254") into ASCII ones.
    # Check the host it will connect to as well, so the two parsers can't differ.
    try:
        request_host = httpx.URL(normalized).host
    except Exception:
        raise UnsafeOutboundUrlError("URL is not parseable") from None
    refuse_unsafe_host(request_host)
    return normalized
