"""A check that began but did not finish is refused; no connection is an outage."""

import asyncio
import socket
import threading
import time
from contextlib import contextmanager

import httpx
import pytest
from conftest import GATEWAY, HOOK, KEY

from verifywise_agent_control import AgentControlClient, AsyncAgentControlClient
from verifywise_agent_control.client import has_audit_row

REASON = "the check did not finish in time or lost its connection"
MARK = "tool-argument-7319"
NO_CONNECTION = [
    httpx.ConnectError("x"),
    httpx.ConnectTimeout("x"),
    httpx.PoolTimeout("x"),
    httpx.ProxyError("x"),
    httpx.UnsupportedProtocol("x"),
    httpx.InvalidURL("x"),
]
UNFINISHED = [
    httpx.ReadTimeout("x"),
    httpx.WriteTimeout("x"),
    httpx.ReadError("x"),
    httpx.WriteError("x"),
    httpx.CloseError("x"),
    httpx.RemoteProtocolError("x"),
    httpx.DecodingError("x"),
]
APPROVAL = {"decision": "approval_required", "approval_id": 7, "poll_endpoint": "/v1/mcp/approvals/7/status"}
POLL = f"{GATEWAY}/v1/mcp/approvals/7/status"


@pytest.fixture(params=["sync", "async"])
def check(request, make_client, make_async_client):
    async def run(arguments=None, **settings):
        if request.param == "sync":
            return make_client(**settings).check("x", arguments or {})
        return await make_async_client(**settings).check("x", arguments or {})

    return run


def _name(value):
    return type(value).__name__ if isinstance(value, Exception) else str(value)


@pytest.mark.parametrize("mode", ["open", "closed"])
@pytest.mark.parametrize("error", UNFINISHED, ids=_name)
async def test_an_unfinished_check_is_refused(gateway, check, error, mode, caplog):
    gateway.post(HOOK).mock(side_effect=error)

    decision = await check({"content": MARK}, fail_mode=mode)

    assert (decision.allowed, decision.status, decision.reason) == (False, "check_unfinished", REASON)
    assert not decision.fail_mode_applied and has_audit_row(decision)
    assert [r.levelname for r in caplog.records] == ["ERROR"]
    assert MARK not in caplog.text and KEY not in caplog.text


@pytest.mark.parametrize("mode, allowed", [("open", True), ("closed", False)])
@pytest.mark.parametrize("error", NO_CONNECTION, ids=_name)
async def test_no_connection_follows_the_fail_mode(gateway, check, error, mode, allowed):
    gateway.post(HOOK).mock(side_effect=error)

    decision = await check(fail_mode=mode)

    assert (decision.allowed, decision.fail_mode_applied) == (allowed, True)


async def test_a_request_timeout_answer_is_refused(gateway, check):
    gateway.post(HOOK).respond(408)
    assert (await check(fail_mode="open")).status == "check_unfinished"


@pytest.mark.parametrize("status", [401, 403])
async def test_a_key_rejected_while_waiting_is_refused(gateway, check, status):
    gateway.post(HOOK).respond(200, json=APPROVAL)
    gateway.get(POLL).respond(status)

    decision = await check(fail_mode="open", approval_fail_mode="open")

    assert (decision.allowed, decision.status) == (False, "auth_rejected")


@pytest.mark.parametrize("mode, allowed", [("open", True), ("closed", False)])
@pytest.mark.parametrize("error", [httpx.ReadTimeout("x"), httpx.RemoteProtocolError("x")], ids=_name)
async def test_an_approval_that_cannot_be_read_follows_the_approval_fail_mode(
    gateway, check, error, mode, allowed
):
    gateway.post(HOOK).respond(200, json=APPROVAL)
    gateway.get(POLL).mock(side_effect=error)

    decision = await check(fail_mode="open", approval_fail_mode=mode, approval_wait=3)

    assert (decision.allowed, decision.status) == (allowed, "approval_timeout")


@pytest.mark.parametrize(
    "size, timeout, connect, rest",
    [(0, 3, 3, 3), (0, 0.5, 0.5, 0.5), (0, 500, 3, 500), (200_000, 3, 3, 23), (2_000_000, 3, 3, 60)],
)
async def test_a_large_call_gets_more_time(gateway, check, size, timeout, connect, rest):
    route = gateway.post(HOOK).respond(200, json={"decision": "allow"})

    await check({"content": "a" * size}, timeout=timeout)

    used = route.calls.last.request.extensions["timeout"]
    assert used["connect"] == connect
    assert used["read"] == used["write"] == pytest.approx(rest, abs=0.1)


@contextmanager
def _peer(closes):
    """Accepts and reads a little, then hangs or closes."""
    with socket.create_server(("127.0.0.1", 0)) as server:
        kept = []

        def serve():
            while True:
                try:
                    connection, _ = server.accept()
                except OSError:
                    return
                kept.append(connection)
                connection.recv(100)
                if closes:
                    connection.close()

        threading.Thread(target=serve, daemon=True).start()
        yield f"http://127.0.0.1:{server.getsockname()[1]}"
        for connection in kept:
            connection.close()


@pytest.mark.parametrize("closes", [False, True], ids=["hangs", "closes"])
async def test_a_real_connection_that_goes_nowhere_is_refused(closes):
    with _peer(closes) as url:
        settings = {"gateway_url": url, "agent_key": KEY, "timeout": 0.3, "fail_mode": "open"}
        with AgentControlClient(**settings) as client:
            assert client.check("x", {"content": "a"}).status == "check_unfinished"
        async with AsyncAgentControlClient(**settings) as client:
            assert (await client.check("x", {"content": "a"})).status == "check_unfinished"


async def test_an_idle_connection_is_not_used_again():
    """A server closes one after about 5 s. A check sent at that moment would be lost, and so refused."""
    connections = []

    def serve(server):
        while True:
            try:
                connection, _ = server.accept()
            except OSError:
                return
            connections.append(connection)
            threading.Thread(target=answer, args=(connection,), daemon=True).start()

    def answer(connection):
        reply = b'{"decision": "allow"}'
        while part := connection.recv(65536):
            if not part.endswith(b"}"):  # the headers come before the body
                continue
            connection.sendall(b"HTTP/1.1 200 OK\r\ncontent-length: %d\r\n\r\n%s" % (len(reply), reply))

    with socket.create_server(("127.0.0.1", 0)) as server:
        threading.Thread(target=serve, args=(server,), daemon=True).start()
        settings = {"gateway_url": f"http://127.0.0.1:{server.getsockname()[1]}", "agent_key": KEY}
        with AgentControlClient(**settings) as client:
            assert client.check("x", {}).status == client.check("x", {}).status == "allow"
            assert len(connections) == 1
            time.sleep(1.2)
            assert client.check("x", {}).status == "allow"
            assert len(connections) == 2
        async with AsyncAgentControlClient(**settings) as client:
            assert (await client.check("x", {})).status == "allow"
            await asyncio.sleep(1.2)
            assert (await client.check("x", {})).status == "allow"
            assert len(connections) == 4
    for connection in connections:
        connection.close()
