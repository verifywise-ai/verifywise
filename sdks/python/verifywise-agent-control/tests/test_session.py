import asyncio
import hashlib

import httpx
import pytest
from conftest import HOOK, body_of

from verifywise_agent_control import current_session_id, vw_session


def test_no_session_by_default():
    assert current_session_id() is None


def test_vw_session_sets_and_restores():
    with vw_session("outer") as outer:
        assert outer == "outer"
        assert current_session_id() == "outer"
        with vw_session() as inner:
            assert inner and inner != "outer"
            assert current_session_id() == inner
        assert current_session_id() == "outer"
    assert current_session_id() is None


def test_vw_session_restores_after_an_exception():
    try:
        with vw_session("boom"):
            raise RuntimeError
    except RuntimeError:
        pass
    assert current_session_id() is None


async def test_sessions_are_isolated_between_tasks():
    seen = {}

    async def worker(name):
        with vw_session(name):
            await asyncio.sleep(0)
            seen[name] = current_session_id()

    await asyncio.gather(worker("a"), worker("b"))
    assert seen == {"a": "a", "b": "b"}


@pytest.mark.parametrize("value", ["a\nb", "a\r\nX-Evil: 1", "é", " a", "x" * 129])
def test_an_id_that_cannot_be_a_header_is_sent_as_its_digest(gateway, make_client, value):
    """Otherwise the request fails to build, which must not look like an outage."""
    hook = gateway.post(HOOK).respond(200, json={"decision": "allow"})
    digest = hashlib.sha256(value.encode()).hexdigest()

    with vw_session(value):
        make_client().check("t", {})

    request = hook.calls.last.request
    assert request.headers["x-vw-agent-run-id"] == digest
    assert body_of(hook.calls.last)["session_id"] == digest


def test_a_request_that_cannot_be_built_is_refused_even_when_failing_open(gateway, make_client):
    gateway.post(HOOK).mock(side_effect=httpx.LocalProtocolError("Illegal header value"))

    assert not make_client(fail_mode="open").check("t", {}).allowed


async def test_async_request_that_cannot_be_built_is_refused(gateway, make_async_client):
    gateway.post(HOOK).mock(side_effect=httpx.LocalProtocolError("Illegal header value"))

    assert not (await make_async_client(fail_mode="open").check("t", {})).allowed
