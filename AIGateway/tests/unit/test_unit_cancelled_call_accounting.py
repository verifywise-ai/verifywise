"""
A /v1 call cancelled before the provider answered: the client went away, or
the server is stopping. Its estimate must not stay reserved on the budget or a
spend limit with nobody left to settle it. A request already sent keeps its
whole estimate, like a timeout: the provider usually finishes it, so settling
at the prompt alone would let a client that always disconnects run up output
the caps never see. A stream whose generator never ran sent nothing and gives
the whole estimate back.

No database, Redis or provider: log_spend, reconcile_budget and the provider
calls are fakes.
"""

import asyncio
import time

import pytest
from starlette.requests import ClientDisconnect

import routers.proxy as proxy
from services import spend_limits

ENDPOINT = {"id": 7, "model": "gpt-4o", "provider": "openai", "decrypted_key": "sk-test"}
VK = {"id": 3, "organization_id": 1}
MESSAGES = [{"role": "user", "content": "Write a long answer about spend limits"}]
ESTIMATE = 0.05


@pytest.fixture
def accounting(monkeypatch):
    calls = {"spend": [], "budget": [], "limits": []}

    async def log_spend(**kwargs):
        await asyncio.sleep(0.01)       # like a database write: a cancelled await would miss it
        calls["spend"].append(kwargs)

    async def reconcile_budget(org_id, estimated, actual):
        await asyncio.sleep(0.01)
        calls["budget"].append((org_id, estimated, actual))

    async def settle_call(cost, tokens, keep_estimate=False):
        calls["limits"].append((cost, tokens, keep_estimate))

    monkeypatch.setattr(proxy, "log_spend", log_spend)
    monkeypatch.setattr(proxy, "reconcile_budget", reconcile_budget)
    monkeypatch.setattr(spend_limits, "settle_call", settle_call)
    proxy._settle_before_response.set(True)     # written now, not by the spend writer
    yield calls
    proxy._settle_before_response.set(False)


async def _hang(**_kwargs):
    await asyncio.Event().wait()


async def _cancel_while_waiting(coro):
    task = asyncio.ensure_future(coro)
    await asyncio.sleep(0.01)                   # now waiting for the provider
    task.cancel()
    with pytest.raises(asyncio.CancelledError):
        await task
    await proxy.wait_for_stream_accounting()


async def test_a_cancelled_completion_keeps_its_whole_estimate(monkeypatch, accounting):
    monkeypatch.setattr(proxy, "chat_completion", _hang)

    await _cancel_while_waiting(proxy._handle_completion(
        1, VK, ENDPOINT, MESSAGES, {}, ESTIMATE, time.time(),
    ))

    assert len(accounting["spend"]) == 1
    spend = accounting["spend"][0]
    assert spend["metadata"]["client_aborted"] is True
    assert spend["metadata"]["cost_estimated"] is True
    assert spend["cost_usd"] == ESTIMATE
    assert accounting["budget"] == [(1, ESTIMATE, ESTIMATE)]
    # The spend limits keep the reservation, tokens included (TPM counts the estimate).
    assert accounting["limits"] == [(ESTIMATE, 0, True)]


async def test_a_cancelled_call_to_a_custom_server_still_keeps_its_tokens(monkeypatch, accounting):
    monkeypatch.setattr(proxy, "chat_completion", _hang)

    await _cancel_while_waiting(proxy._handle_completion(
        1, VK, {**ENDPOINT, "api_base": "http://llm.internal/v1"}, MESSAGES, {}, 0.0, time.time(),
    ))

    assert accounting["spend"][0]["cost_usd"] == 0.0
    assert accounting["limits"] == [(0.0, 0, True)]


async def test_a_completion_cancelled_after_the_provider_answered_settles_once(monkeypatch, accounting):
    async def answer(**_kwargs):
        return {
            "choices": [{"message": {"content": "ok"}}], "model": "gpt-4o",
            "usage": {"prompt_tokens": 5, "completion_tokens": 1, "total_tokens": 6}, "cost_usd": 0.001,
        }

    monkeypatch.setattr(proxy, "chat_completion", answer)
    real_settle = proxy._settle

    async def settle_then_cancel(*args, **kwargs):
        await real_settle(*args, **kwargs)
        raise asyncio.CancelledError()

    monkeypatch.setattr(proxy, "_settle", settle_then_cancel)
    with pytest.raises(asyncio.CancelledError):
        await proxy._handle_completion(1, VK, ENDPOINT, MESSAGES, {}, ESTIMATE, time.time())
    await proxy.wait_for_stream_accounting()

    assert len(accounting["spend"]) == 1
    assert "client_aborted" not in accounting["spend"][0]["metadata"]


async def test_a_stream_the_client_leaves_before_it_starts_gives_its_estimate_back(monkeypatch, accounting):
    """Starlette never starts the body generator when the first send fails,
    so the generator's own cleanup never runs. The generator calls the
    provider, so nothing was sent."""
    started = []

    async def stream(**_kwargs):
        started.append(True)
        yield "data: [DONE]\n\n"

    monkeypatch.setattr(proxy, "stream_chat_completion", stream)
    response = await proxy._handle_stream(1, VK, ENDPOINT, MESSAGES, {}, ESTIMATE, time.time())

    async def receive():
        return {"type": "http.disconnect"}

    async def send(_message):
        raise OSError("client gone")

    scope = {"type": "http", "asgi": {"spec_version": "2.4"}}
    with pytest.raises(ClientDisconnect):
        await response(scope, receive, send)
    await proxy.wait_for_stream_accounting()

    assert started == []
    assert len(accounting["spend"]) == 1
    spend = accounting["spend"][0]
    assert spend["metadata"]["client_aborted"] is True
    assert spend["cost_usd"] == 0.0
    assert accounting["budget"] == [(1, ESTIMATE, 0.0)]
    assert accounting["limits"] == [(0.0, 0, False)]


async def test_a_finished_stream_is_settled_once(monkeypatch, accounting):
    async def stream(**_kwargs):
        yield 'data: {"choices": [], "usage": {"prompt_tokens": 3, "completion_tokens": 2}, "cost_usd": 0.001}\n\n'
        yield "data: [DONE]\n\n"

    monkeypatch.setattr(proxy, "stream_chat_completion", stream)
    response = await proxy._handle_stream(1, VK, ENDPOINT, MESSAGES, {}, ESTIMATE, time.time())
    sent = []

    async def receive():
        await asyncio.Event().wait()

    async def send(message):
        sent.append(message)

    await response({"type": "http", "asgi": {"spec_version": "2.4"}}, receive, send)
    await proxy.wait_for_stream_accounting()

    assert len(accounting["spend"]) == 1
    assert accounting["spend"][0]["cost_usd"] == 0.001
    assert "client_aborted" not in accounting["spend"][0]["metadata"]
