"""An in-app chat whose caller stops it is recorded and settled, as on /v1."""

import asyncio
import json

import pytest

from services import detached, tenant_proxy

CHAT = [{"role": "user", "content": "Write a long answer"}]
ENDPOINT = {"id": 7, "model": "gpt-4o", "provider": "openai", "decrypted_key": "sk-test"}
ESTIMATE = 0.05


def _content(text):
    return f"data: {json.dumps({'choices': [{'delta': {'content': text}}]})}\n\n"


COST = f"data: {json.dumps({'choices': [], 'cost_usd': 0.02, 'usage': {'prompt_tokens': 4, 'completion_tokens': 2, 'total_tokens': 6}})}\n\n"


@pytest.fixture
def settled(monkeypatch):
    calls = []

    async def finalize(organization_id, endpoint_id, user_id, provider, model, usage, cost_usd,
                       latency_ms, status_code, estimated_cost, **kwargs):
        await asyncio.sleep(0.01)  # like a database call: a cancelled cleanup would not get past it
        calls.append({"usage": usage, "cost": cost_usd, "status": status_code,
                      "estimate": estimated_cost, **kwargs})

    async def endpoint(*_args):
        return ENDPOINT

    async def same(_org_id, messages, _endpoint_id, config=None):
        return messages

    async def no_config(_org_id):
        return [], {}

    async def allowed(*_args):
        return True

    monkeypatch.setattr(tenant_proxy, "_finalize_spend", finalize)
    monkeypatch.setattr(tenant_proxy, "resolve_endpoint", endpoint)
    monkeypatch.setattr(tenant_proxy, "run_guardrails", same)
    monkeypatch.setattr(tenant_proxy, "get_guardrail_config", no_config)
    monkeypatch.setattr(tenant_proxy, "check_org_budget", allowed)
    monkeypatch.setattr(tenant_proxy, "estimate_endpoint_prompt_cost", lambda *a, **k: ESTIMATE)
    return calls


def _provider(monkeypatch, chunks, wait=False):
    async def stream(**_kwargs):
        for chunk in chunks:
            yield chunk
        if wait:
            await asyncio.sleep(30)

    monkeypatch.setattr(tenant_proxy, "stream_chat_completion", stream)


def _stream():
    return tenant_proxy.tenant_stream_completion(1, "e", CHAT, user_id=2, metadata={"team": "sales"})


async def test_a_stopped_stream_is_recorded_with_what_was_streamed(monkeypatch, settled):
    _provider(monkeypatch, [_content("one two three")], wait=True)

    async def read():
        async for _ in _stream():
            pass

    task = asyncio.ensure_future(read())
    await asyncio.sleep(0.05)
    task.cancel()
    with pytest.raises(asyncio.CancelledError):
        await task
    await detached.wait_for_stream_accounting()

    [call] = settled
    assert call["metadata"] == {"team": "sales", "client_aborted": True}
    assert call["usage"]["prompt_tokens"] > 0 and call["usage"]["completion_tokens"] > 0
    assert call["cost"] > 0
    assert (call["estimate"], call["request_messages"]) == (ESTIMATE, CHAT)


async def test_a_closed_stream_is_recorded(monkeypatch, settled):
    _provider(monkeypatch, [_content("one"), _content("two")])
    stream = _stream()
    await stream.__anext__()
    await stream.aclose()
    assert [call["metadata"]["client_aborted"] for call in settled] == [True]


async def test_a_stream_left_after_its_cost_arrived_is_paid_exactly(monkeypatch, settled):
    _provider(monkeypatch, [_content("one"), COST, "data: [DONE]\n\n"])
    stream = _stream()
    for _ in range(3):
        await stream.__anext__()
    await stream.aclose()
    [call] = settled
    assert call["cost"] == 0.02 and call["usage"]["total_tokens"] == 6
    assert call["metadata"] == {"team": "sales"}


async def test_a_finished_stream_is_recorded_once(monkeypatch, settled):
    _provider(monkeypatch, [_content("one"), COST, "data: [DONE]\n\n"])
    assert len([chunk async for chunk in _stream()]) == 3
    [call] = settled
    assert (call["cost"], call["status"], call["metadata"]) == (0.02, 200, {"team": "sales"})


@pytest.mark.parametrize("run", ["chat", "embedding"])
async def test_a_cancelled_call_keeps_its_estimate(monkeypatch, settled, run):
    async def never(**_kwargs):
        await asyncio.sleep(30)

    monkeypatch.setattr(tenant_proxy, "chat_completion", never)
    monkeypatch.setattr(tenant_proxy, "embedding", never)
    call = (
        tenant_proxy.tenant_chat_completion(1, "e", CHAT, user_id=2)
        if run == "chat" else tenant_proxy.tenant_embedding(1, "e", "text", user_id=2)
    )
    task = asyncio.ensure_future(call)
    await asyncio.sleep(0.05)
    task.cancel()
    with pytest.raises(asyncio.CancelledError):
        await task
    await detached.wait_for_stream_accounting()
    [row] = settled
    assert row["cost"] == row["estimate"] == ESTIMATE
    assert row["metadata"] == {"client_aborted": True, "cost_estimated": True}
