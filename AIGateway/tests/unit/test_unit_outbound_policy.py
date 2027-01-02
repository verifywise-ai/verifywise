"""Which addresses the gateway may call, with OUTBOUND_BLOCK_PRIVATE_NETWORKS off and on."""

import asyncio
import socket

import pytest

from config import Settings, settings
from utils.outbound_client import check_outbound_url
from utils.safe_outbound_url import (
    UnsafeOutboundUrlError, address_problem, assert_safe_outbound_url, literal_address, refuse_unsafe_host,
)
from outbound_fakes import PUBLIC, PUBLIC_V6, FakeNetwork

METADATA = [
    "169.254.169.254", "::ffff:169.254.169.254", "::169.254.169.254", "64:ff9b::a9fe:a9fe",
    "64:ff9b:1::a9fe:a9fe", "2002:a9fe:a9fe::1", "fd00:ec2::254", "fe80::a9fe:a9fe",
]
LINK_LOCAL_V4 = [
    "169.254.0.0", "169.254.1.1", "169.254.170.3", "169.254.255.255", "::ffff:169.254.1.1", "::169.254.1.1",
    "64:ff9b::a9fe:101", "64:ff9b:1::a9fe:101", "2002:a9fe:101::1",
]
LINK_LOCAL_V6 = ["fe80::1", "fe80::a9fe:a9fd", "febf:ffff::1"]
NOT_PUBLIC = [
    "127.0.0.1", "127.8.8.8", "10.0.0.5", "172.16.0.1", "172.31.255.254", "192.168.1.2", "100.64.0.1",
    "100.127.255.254", "192.0.2.1", "192.88.99.1", "198.18.0.1", "203.0.113.9",
    "224.0.0.1", "240.0.0.1", "255.255.255.255",
    "::1", "fc00::1", "fd12:3456::1", "fec0::1", "ff02::1", "2001:db8::1", "100::1",
    "::ffff:10.0.0.5", "::ffff:127.0.0.1", "::10.0.0.5", "64:ff9b::a00:5", "64:ff9b::7f00:1",
    "64:ff9b::6440:1", "64:ff9b:1::808:808", "2002:a00:5::1", "2002:7f00:1::1", "2001:0:a00:5::1",
    "4000::1",
]
UNSPECIFIED = ["0.0.0.0", "0.1.2.3", "::", "::ffff:0.0.0.0", "64:ff9b::1"]
PUBLIC_ADDRESSES = [
    PUBLIC, "8.8.8.8", "172.15.0.1", "172.32.0.1", "100.63.255.255", "100.128.0.1", "192.167.1.1",
    PUBLIC_V6, "::ffff:8.8.8.8", "64:ff9b::808:808",
]


@pytest.fixture
def block(monkeypatch):
    monkeypatch.setattr(settings, "outbound_block_private_networks", True)


def _url(address: str) -> str:
    return f"http://[{address}]/v1" if ":" in address else f"http://{address}/v1"


@pytest.mark.parametrize("value,expected", [
    (None, False), ("", False), (" ", False), ("false", False), ("0", False), ("1", False), ("TRUE", False),
    ("true", True),
])
def test_setting_is_read_as_the_backend_reads_it(monkeypatch, value, expected):
    monkeypatch.delenv("OUTBOUND_BLOCK_PRIVATE_NETWORKS", raising=False)
    if value is not None:
        monkeypatch.setenv("OUTBOUND_BLOCK_PRIVATE_NETWORKS", value)
    assert Settings().outbound_block_private_networks is expected


@pytest.mark.parametrize("address", METADATA)
def test_metadata_is_refused_with_the_setting_off(address):
    assert address_problem(address)
    with pytest.raises(UnsafeOutboundUrlError, match="not allowed"):
        assert_safe_outbound_url(_url(address))


@pytest.mark.parametrize("address", NOT_PUBLIC + PUBLIC_ADDRESSES)
def test_other_addresses_are_allowed_with_the_setting_off(address):
    assert address_problem(address) is None
    assert assert_safe_outbound_url(_url(address)) == _url(address)


@pytest.mark.parametrize("on", [False, True])
@pytest.mark.parametrize("address", LINK_LOCAL_V4 + LINK_LOCAL_V6)
def test_link_local_is_refused_whatever_the_setting(monkeypatch, on, address):
    monkeypatch.setattr(settings, "outbound_block_private_networks", on)
    assert address_problem(address) == "link-local address"
    with pytest.raises(UnsafeOutboundUrlError, match="link-local"):
        assert_safe_outbound_url(_url(address))


@pytest.mark.parametrize("host", [
    "2851995905", "0xa9fe0101", "0251.0376.1.1", "169.254.257", "169.254.1.1.", "169\u3002254\u30021\u30021",
    "[fe80::1%25eth0]", "[fe80::1%eth0]",
])
def test_other_spellings_of_link_local_are_refused_with_the_setting_off(host):
    with pytest.raises(UnsafeOutboundUrlError, match="link-local|not parseable"):
        assert_safe_outbound_url(f"http://{host}/v1")


@pytest.mark.parametrize("address", METADATA + NOT_PUBLIC + UNSPECIFIED)
def test_every_non_public_address_is_refused_with_the_setting_on(block, address):
    assert address_problem(address)
    with pytest.raises(UnsafeOutboundUrlError, match="not allowed"):
        assert_safe_outbound_url(_url(address))


@pytest.mark.parametrize("address", PUBLIC_ADDRESSES)
def test_public_addresses_are_allowed_with_the_setting_on(block, address):
    assert address_problem(address) is None
    assert assert_safe_outbound_url(_url(address)) == _url(address)


@pytest.mark.parametrize("host", [
    "localhost", "LOCALHOST", "localhost.", "api.localhost", "2130706433", "0x7f000001", "0177.0.0.1", "127.1",
    "10.0.0.5.", "167772165", "10\u30020\u30020\u30025", "[fe80::1%25eth0]", "[fd00::1%eth0]",
])
def test_other_spellings_are_refused_with_the_setting_on(block, host):
    with pytest.raises(UnsafeOutboundUrlError, match="not allowed|not parseable"):
        assert_safe_outbound_url(f"http://{host}/v1")


def test_an_unreadable_address_is_refused_with_the_setting_on(block):
    assert address_problem("not-an-address")


def test_metadata_name_is_always_refused():
    with pytest.raises(UnsafeOutboundUrlError, match="cloud metadata"):
        assert_safe_outbound_url("http://Metadata.Google.Internal./computeMetadata/v1/")


def test_private_address_message(block):
    with pytest.raises(UnsafeOutboundUrlError) as err:
        assert_safe_outbound_url("http://10.0.0.5/v1?token=secret")
    assert str(err.value) == "URL host '10.0.0.5' is not allowed (private network address)"


# ─── Checking a URL when it is saved ─────────────────────────────────────────

@pytest.fixture
def network(monkeypatch):
    return FakeNetwork(monkeypatch)


async def test_name_with_a_private_answer_is_refused_without_the_address(block, network):
    network.names["models.example.com"] = [[PUBLIC, "10.9.8.7"]]
    with pytest.raises(UnsafeOutboundUrlError) as err:
        await check_outbound_url("https://models.example.com/v1")
    assert str(err.value) == (
        "URL host 'models.example.com' is not allowed (resolves to a private network address)"
    )


@pytest.mark.parametrize("address", LINK_LOCAL_V4)
async def test_name_with_an_ipv4_link_local_answer_is_refused_with_the_setting_off(network, address):
    network.names["models.internal"] = [["10.9.8.7", address]]
    with pytest.raises(UnsafeOutboundUrlError) as err:
        await check_outbound_url("http://models.internal/v1")
    assert str(err.value) == "URL host 'models.internal' is not allowed (resolves to a link-local address)"


async def test_ipv6_link_local_answers_are_left_out_with_the_setting_off(monkeypatch, network):
    """As of an mDNS name, such as server.local."""
    url = "http://server.local/v1"
    network.names["server.local"] = [["fe80::1", "10.9.8.7"]]
    assert await check_outbound_url(url) == url
    monkeypatch.setattr(settings, "outbound_block_private_networks", True)
    network.names["server.local"] = [["fe80::1", PUBLIC]]
    with pytest.raises(UnsafeOutboundUrlError, match="resolves to a link-local address"):
        await check_outbound_url(url)


@pytest.mark.parametrize("answer, kind", [
    (["fe80::1"], "link-local"), (["fe80::1", "fe80::2"], "link-local"),
    (["10.9.8.7", "fe80::a9fe:a9fe"], "cloud metadata"),
])
async def test_name_without_another_address_or_with_a_metadata_one_is_refused(network, answer, kind):
    network.names["server.local"] = [answer]
    with pytest.raises(UnsafeOutboundUrlError, match=f"resolves to a {kind} address"):
        await check_outbound_url("http://server.local/v1")


async def test_name_with_a_private_answer_is_saved_with_the_setting_off(network):
    network.names["models.internal"] = [["10.9.8.7"]]
    assert await check_outbound_url("http://models.internal/v1") == "http://models.internal/v1"


@pytest.mark.parametrize("address", METADATA)
async def test_name_of_the_metadata_address_is_refused_with_the_setting_off(network, address):
    network.names["meta.example.com"] = [[address]]
    with pytest.raises(UnsafeOutboundUrlError) as err:
        await check_outbound_url("http://meta.example.com/")
    assert str(err.value) == (
        "URL host 'meta.example.com' is not allowed (resolves to a cloud metadata address)"
    )


@pytest.mark.parametrize("on", [False, True])
@pytest.mark.parametrize("failure", [socket.gaierror(8, "no such name"), UnicodeError("label too long"), []])
async def test_failed_lookup_does_not_stop_saving(monkeypatch, network, on, failure):
    monkeypatch.setattr(settings, "outbound_block_private_networks", on)
    network.names["later.example.com"] = [failure]
    assert await check_outbound_url("http://later.example.com/v1") == "http://later.example.com/v1"


async def test_slow_lookup_does_not_stop_saving(monkeypatch):
    from utils import outbound_client

    async def never(host, port):
        await asyncio.sleep(60)

    monkeypatch.setattr(outbound_client, "_resolve", never)
    monkeypatch.setattr(outbound_client, "SAVE_LOOKUP_SECONDS", 0.01)
    assert await check_outbound_url("http://slow.example.com/v1") == "http://slow.example.com/v1"


async def test_an_address_is_not_looked_up(network):
    assert await check_outbound_url("http://10.0.0.5/v1") == "http://10.0.0.5/v1"
    assert network.lookups == []


# ─── The same metadata addresses as the backend ──────────────────────────────

METADATA_V4 = ["100.100.100.200", "192.0.0.192", "168.63.129.16", "169.254.169.254", "169.254.170.2", "169.254.170.23"]
METADATA_V6 = ["fd00:ec2::254", "fd00:ec2::23", "fd00:c1::a9fe:a9fe", "fd20:ce::254"]


@pytest.mark.parametrize("blocks", [False, True])
@pytest.mark.parametrize("address", METADATA_V4 + METADATA_V6)
def test_every_metadata_address_is_refused_whatever_the_setting(monkeypatch, blocks, address):
    monkeypatch.setattr(settings, "outbound_block_private_networks", blocks)
    forms = [address] if ":" in address else [
        address, f"::ffff:{address}", f"::{address}", f"64:ff9b::{address}",
    ]
    for form in forms:
        assert address_problem(form) == "cloud metadata address", form
        host = f"[{form}]" if ":" in form else form
        with pytest.raises(UnsafeOutboundUrlError, match="cloud metadata"):
            assert_safe_outbound_url(f"http://{host}/")


@pytest.mark.parametrize("address", [
    "100.100.100.199", "100.100.100.201", "192.0.0.191", "192.0.0.193", "168.63.129.15", "168.63.129.17",
    "fd00:ec2::22", "fd00:ec2::24", "fd00:c1::a9fe:a9fd", "fd20:ce::253",
])
def test_addresses_next_to_them_are_not(monkeypatch, address):
    monkeypatch.setattr(settings, "outbound_block_private_networks", False)
    assert address_problem(address) is None


def test_the_backends_metadata_list_is_covered(monkeypatch):
    """Both lists are kept equal: see Servers/utils/safeOutboundUrl.ts."""
    import re
    from pathlib import Path

    monkeypatch.setattr(settings, "outbound_block_private_networks", False)
    source = Path(__file__).resolve().parents[3] / "Servers" / "utils" / "safeOutboundUrl.ts"
    if not source.exists():
        pytest.skip("the backend is not checked out")
    lists = re.findall(r"^  metadata: \[(.*?)^  \]", source.read_text(), re.DOTALL | re.MULTILINE)
    assert len(lists) == 2  # IPv4 and IPv6
    addresses = re.findall(r'\["([^"]+)", (\d+)\]', "".join(lists))
    assert len(addresses) >= 7
    for address, prefix in addresses:
        assert prefix == ("128" if ":" in address else "32")
        assert address_problem(address) == "cloud metadata address", address


@pytest.mark.parametrize("blocks", [False, True])
@pytest.mark.parametrize("address", UNSPECIFIED)
def test_unspecified_address_is_refused_whatever_the_setting(monkeypatch, blocks, address):
    monkeypatch.setattr(settings, "outbound_block_private_networks", blocks)
    assert address_problem(address) == "unspecified address"
    with pytest.raises(UnsafeOutboundUrlError, match="not allowed"):
        assert_safe_outbound_url(_url(address))


@pytest.mark.parametrize("blocks", [False, True])
@pytest.mark.parametrize("host", ["8.8.8.8%1", "8.8.8.8%251", "a%b.example.com"])
def test_percent_sign_is_only_allowed_as_an_ipv6_zone(monkeypatch, blocks, host):
    monkeypatch.setattr(settings, "outbound_block_private_networks", blocks)
    with pytest.raises(UnsafeOutboundUrlError, match="not a valid name"):
        refuse_unsafe_host(host)


def test_literal_address_is_the_parsed_one():
    assert literal_address("FD12::1%25eth0") == "fd12::1"
    assert literal_address("0x08080808") == "8.8.8.8"
    assert literal_address("server.example.com") is None
