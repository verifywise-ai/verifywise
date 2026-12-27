"""A call runs only on a clear answer that allows it. An outage follows the fail mode,
and everything else is refused."""

import asyncio
import socket
import threading
import time
from collections import Counter
from concurrent.futures import ThreadPoolExecutor
from contextlib import contextmanager

import httpx
import pytest
from conftest import GATEWAY, HOOK, KEY
from httpcore._backends.sync import SyncStream

from verifywise_agent_control import AgentControlClient, AsyncAgentControlClient
from verifywise_agent_control.client import has_audit_row

REASON = "the check did not finish in time or lost its connection"
MARK = "tool-argument-7319"
NO_CONNECTION = [
    httpx.ConnectError("x"),
    httpx.ConnectTimeout("x"),
    httpx.ProxyError("x"),
    httpx.UnsupportedProtocol("x"),
    httpx.InvalidURL("x"),
]
UNFINISHED = [
    httpx.PoolTimeout("x"),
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


def _give(answer):
    if isinstance(answer, Exception):
        raise answer
    return answer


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


@pytest.mark.parametrize("status", [408, 504])
async def test_a_timeout_answer_is_refused(gateway, check, status):
    gateway.post(HOOK).respond(status)
    assert (await check(fail_mode="open")).status == "check_unfinished"


ALLOWS = {"decision": "allow"}


@pytest.mark.parametrize("mode, allowed", [("open", True), ("closed", False)])
@pytest.mark.parametrize(
    "status, answer",
    [
        (500, ALLOWS),
        (502, ALLOWS),
        (503, ALLOWS),
        (520, ALLOWS),
        (200, {"decision": "rate_limited"}),
    ],
    ids=str,
)
async def test_an_outage_of_the_gateway_follows_the_fail_mode(gateway, check, status, answer, mode, allowed):
    gateway.post(HOOK).respond(status, json=answer)

    decision = await check(fail_mode=mode)

    assert (decision.allowed, decision.fail_mode_applied) == (allowed, True)


@pytest.mark.parametrize("mode", ["open", "closed"])
@pytest.mark.parametrize(
    "status", [201, 202, 203, 206, 300, 301, 302, 303, 307, 308, 402, 404, 405, 409, 410, 418, 429, 451]
)
async def test_only_a_200_can_allow_a_call(gateway, check, status, mode, caplog):
    gateway.post(HOOK).respond(status, json={**ALLOWS, "reason": MARK}, headers={"location": "/elsewhere"})
    elsewhere = gateway.route(url=f"{GATEWAY}/elsewhere").respond(200, json=ALLOWS)

    decision = await check(fail_mode=mode)

    assert (decision.allowed, decision.status, decision.fail_mode_applied) == (False, "unclear_answer", False)
    assert decision.reason == f"the gateway answered HTTP {status}, which is no decision"
    assert not elsewhere.called
    assert [r.levelname for r in caplog.records] == ["ERROR"] and MARK not in caplog.text


UNCLEAR = {
    "empty": b"",
    "HTML": f"<html>{MARK}</html>".encode(),
    "cut off": b'{"decision": "allow"',
    "list": b'[{"decision": "allow"}]',
    "text": b'"allow"',
    "null": b"null",
    "two answers": b'{"decision": "allow"} {"decision": "allow"}',
    "no decision": b"{}",
    "unknown": f'{{"decision": "{MARK}"}}'.encode(),
    "other case": b'{"decision": "Allow"}',
    "line break": b'{"decision": "allow\\n"}',
    "list of one": b'{"decision": ["allow"]}',
    "no approval id": b'{"decision": "approval_required", "poll_endpoint": "/v1/mcp/approvals/7/status"}',
    "no endpoint": b'{"decision": "approval_required", "approval_id": 7}',
}
UNREADABLE = "unreadable answer from the gateway"


@pytest.mark.parametrize("mode", ["open", "closed"])
@pytest.mark.parametrize("answer", UNCLEAR.values(), ids=UNCLEAR)
async def test_an_unclear_answer_is_refused(gateway, check, answer, mode, caplog):
    gateway.post(HOOK).respond(200, content=answer)

    decision = await check(fail_mode=mode, approval_fail_mode=mode)

    assert (decision.allowed, decision.status, decision.reason) == (False, "unclear_answer", UNREADABLE)
    assert not decision.fail_mode_applied
    assert [r.levelname for r in caplog.records] == ["ERROR"] and MARK not in caplog.text


@pytest.mark.parametrize("status", [401, 403])
async def test_a_key_rejected_while_waiting_is_refused(gateway, check, status):
    gateway.post(HOOK).respond(200, json=APPROVAL)
    gateway.get(POLL).respond(status)

    decision = await check(fail_mode="open", approval_fail_mode="open")

    assert (decision.allowed, decision.status) == (False, "auth_rejected")


@pytest.mark.parametrize("mode, allowed", [("open", True), ("closed", False)])
@pytest.mark.parametrize("said, status", [("pending", "approval_timeout"), ("expired", "approval_expired")])
async def test_an_approval_without_a_decision_follows_the_approval_fail_mode(
    gateway, check, said, status, mode, allowed
):
    gateway.post(HOOK).respond(200, json=APPROVAL)
    # Only the last answer counts.
    said = httpx.Response(200, json={"status": said})
    gateway.get(POLL).mock(side_effect=[httpx.Response(503), said, said, said])

    decision = await check(fail_mode="open", approval_fail_mode=mode, approval_wait=3)

    assert (decision.allowed, decision.status, decision.fail_mode_applied) == (allowed, status, True)


@pytest.mark.parametrize("mode", ["open", "closed"])
@pytest.mark.parametrize(
    "answer",
    [
        httpx.ConnectError("x"),
        httpx.Response(429),
        httpx.Response(500),
        httpx.Response(503),
        httpx.Response(404),
        httpx.Response(302, headers={"location": "/elsewhere"}),
        httpx.Response(201, json={"status": "approved"}),
        httpx.Response(200),
        httpx.Response(200, text=f"<html>{MARK}"),
        httpx.Response(200, json=["approved"]),
        httpx.Response(200, json={}),
        httpx.Response(200, json={"status": MARK}),
        httpx.Response(200, json={"status": "approved\n"}),
    ],
    ids=lambda value: value if isinstance(value, str) else f"{_name(value)} {getattr(value, 'text', '')}",
)
async def test_a_wait_that_ends_without_a_clear_answer_is_refused(gateway, check, answer, mode, caplog):
    gateway.post(HOOK).respond(200, json=APPROVAL)
    answers = iter([httpx.Response(200, json={"status": "pending"})])
    gateway.get(POLL).mock(side_effect=lambda request: _give(next(answers, answer)))

    decision = await check(fail_mode="open", approval_fail_mode=mode, approval_wait=5)

    assert (decision.allowed, decision.status, decision.fail_mode_applied) == (
        False,
        "approval_timeout",
        False,
    )
    assert decision.approval_id == "7" and decision.reason == "the approval got no clear answer within 5s"
    assert MARK not in caplog.text


@pytest.mark.parametrize("mode", ["open", "closed"])
async def test_without_time_to_ask_there_is_no_approval(gateway, check, mode):
    gateway.post(HOOK).respond(200, json=APPROVAL)

    decision = await check(approval_fail_mode=mode, approval_wait=0)

    assert (decision.allowed, decision.status) == (False, "approval_timeout")


@pytest.mark.parametrize("mode", ["open", "closed"])
@pytest.mark.parametrize(
    "answer",
    [httpx.ReadTimeout("x"), httpx.RemoteProtocolError("y"), httpx.Response(408), httpx.Response(504)],
    ids=str,
)
async def test_a_wait_that_ends_in_an_unfinished_poll_is_refused(gateway, check, answer, mode):
    gateway.post(HOOK).respond(200, json=APPROVAL)
    gateway.get(POLL).mock(side_effect=lambda request: _give(answer))

    decision = await check(fail_mode="open", approval_fail_mode=mode, approval_wait=3)

    assert (decision.allowed, decision.status) == (False, "check_unfinished")
    assert decision.approval_id == "7" and not decision.fail_mode_applied


async def test_one_unfinished_poll_does_not_end_the_wait(gateway, check):
    gateway.post(HOOK).respond(200, json=APPROVAL)
    approved = httpx.Response(200, json={"status": "approved"})
    gateway.get(POLL).mock(side_effect=[httpx.ReadTimeout("x"), httpx.Response(504), approved])

    assert (await check()).status == "approved"


@pytest.mark.parametrize("kind", ["sync", "async"])
async def test_a_burst_of_calls_waits_for_a_connection(kind):
    """More calls at once than the pool holds, for longer than one may take."""
    calls = 330  # the pool holds 100, so the last ones wait for three rounds
    with _server(delay=2) as (url, _):
        settings = {"gateway_url": url, "agent_key": KEY, "timeout": 5, "fail_mode": "closed"}
        if kind == "sync":
            with AgentControlClient(**settings) as client, ThreadPoolExecutor(calls) as pool:
                decisions = list(pool.map(lambda n: client.check("x", {"n": n}), range(calls)))
        else:
            async with AsyncAgentControlClient(**settings) as client:
                decisions = await asyncio.gather(*(client.check("x", {"n": n}) for n in range(calls)))
    assert {decision.status for decision in decisions} == {"allow"}


def test_a_thread_never_closes_the_connection_of_another(monkeypatch):
    """The pool of httpx asks whether data has arrived on a connection it saw idle.
    A slow answer to that lets another thread use the connection in between."""
    ask = SyncStream.get_extra_info

    def slowly(self, info):
        if info == "is_readable":
            time.sleep(0.005)
        return ask(self, info)

    monkeypatch.setattr(SyncStream, "get_extra_info", slowly)
    with _server() as (url, connections):
        settings = {"gateway_url": url, "agent_key": KEY, "timeout": 5, "fail_mode": "closed"}
        with AgentControlClient(**settings) as client, ThreadPoolExecutor(8) as pool:
            decisions = list(pool.map(lambda n: client.check("x", {"n": n}), range(400)))
    assert Counter(decision.status for decision in decisions) == {"allow": 400}
    assert len(connections) <= 8  # they are used again


def test_idle_connections_are_closed_by_the_next_call(monkeypatch):
    with _server(delay=0.2) as (url, connections):
        with AgentControlClient(gateway_url=url, agent_key=KEY) as client, ThreadPoolExecutor(5) as pool:
            list(pool.map(lambda n: client.check("x", {"n": n}), range(5)))
            assert len(connections) == len(client._http._idle) == 5
            monkeypatch.setattr("verifywise_agent_control.client.IDLE_SECONDS", 0)
            assert client.check("x", {}).allowed
            assert len(connections) == 6 and len(client._http._idle) == 1


def test_wrong_proxy_settings_never_let_a_tool_run(monkeypatch):
    client = AgentControlClient(gateway_url=GATEWAY, agent_key=KEY, fail_mode="open")
    monkeypatch.setenv("HTTPS_PROXY", "http://proxy:abc")
    with pytest.raises(httpx.InvalidURL):
        AgentControlClient(gateway_url=GATEWAY, agent_key=KEY, fail_mode="open")
    monkeypatch.setattr("verifywise_agent_control.client.IDLE_SECONDS", 0)  # the next call needs a new one
    assert not client.check("x", {}).allowed


async def test_wrong_proxy_settings_never_let_a_tool_run_on_the_async_client(monkeypatch):
    monkeypatch.setenv("HTTPS_PROXY", "http://proxy:abc")
    async with AsyncAgentControlClient(gateway_url=GATEWAY, agent_key=KEY, fail_mode="open") as client:
        assert not (await client.check("x", {})).allowed


@pytest.mark.parametrize("kind", ["sync", "async"])
async def test_the_password_of_a_proxy_is_not_logged(monkeypatch, caplog, kind):
    settings = {"gateway_url": GATEWAY, "agent_key": KEY}
    client = AgentControlClient(**settings) if kind == "sync" else AsyncAgentControlClient(**settings)
    monkeypatch.setattr("verifywise_agent_control.client.IDLE_SECONDS", 0)  # the next call needs a new one
    monkeypatch.setenv("HTTPS_PROXY", f"http://user:{MARK}#x@proxy:8080")  # "#" ends the address early
    decision = client.check("x", {})
    assert not (decision if kind == "sync" else await decision).allowed
    assert "check the proxy settings" in caplog.text and MARK not in caplog.text


def test_closing_lets_a_call_under_way_finish_and_refuses_later_ones():
    with _server(delay=0.5) as (url, connections), ThreadPoolExecutor(1) as pool:
        client = AgentControlClient(gateway_url=url, agent_key=KEY, fail_mode="open")
        under_way = pool.submit(client.check, "x", {})
        while not connections:
            time.sleep(0.01)
        client.close()
        assert under_way.result().status == "allow"
        assert not client._http._idle
        assert not client.check("x", {}).allowed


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
def _server(delay=0.0):
    """Allows every call, and keeps its connections open."""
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
        try:
            while part := connection.recv(65536):
                if not part.endswith(b"}"):  # the headers come before the body
                    continue
                time.sleep(delay)
                connection.sendall(b"HTTP/1.1 200 OK\r\ncontent-length: %d\r\n\r\n%s" % (len(reply), reply))
        except OSError:
            pass  # closed by the other side, or below

    with socket.create_server(("127.0.0.1", 0), backlog=128) as server:
        threading.Thread(target=serve, args=(server,), daemon=True).start()
        yield f"http://127.0.0.1:{server.getsockname()[1]}", connections
        for connection in connections:
            connection.close()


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


@pytest.mark.parametrize("key", ["sk-mcp-a\nx: y", "sk-mcp-a\r\nx: y", "sk-mcp-\u00e9"], ids=ascii)
async def test_a_key_that_cannot_be_a_header_is_refused(key):
    with _server() as (url, _):
        settings = {"gateway_url": url, "agent_key": key, "fail_mode": "open"}
        with AgentControlClient(**settings) as client:
            assert not client.check("x", {}).allowed
        async with AsyncAgentControlClient(**settings) as client:
            assert not (await client.check("x", {})).allowed


async def test_an_unknown_fail_mode_counts_as_closed(gateway, check, caplog):
    gateway.post(HOOK).respond(503)

    assert not (await check(fail_mode="opened")).allowed
    assert "fail_mode is neither open nor closed" in caplog.records[0].getMessage()


async def test_an_unknown_approval_fail_mode_counts_as_closed(gateway, check, caplog):
    gateway.post(HOOK).respond(200, json=APPROVAL)
    gateway.get(POLL).respond(200, json={"status": "expired"})

    assert not (await check(approval_fail_mode="opened")).allowed
    assert "approval_fail_mode" in caplog.records[0].getMessage()


async def test_an_idle_connection_is_not_used_again():
    """A server closes one after about 5 s. A check sent at that moment would be lost, and so refused."""
    with _server() as (url, connections):
        settings = {"gateway_url": url, "agent_key": KEY}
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
