"""A streamed /v1/chat/completions call whose client disconnects mid-response.

Self-contained: no live gateway, backend or database. The server cancels the
response task on a disconnect, which cancels every await in the stream's
cleanup too. The spend row and the budget release must still be written, with
the tokens streamed so far.
"""

import asyncio
import json
import os
import sys
import time

import anyio
import pytest

sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "src"))

import routers.proxy as proxy_router  # noqa: E402

ENDPOINT = {"id": 7, "model": "gpt-4o", "provider": "openai", "decrypted_key": "sk-test"}
VK = {"id": 3}
MESSAGES = [{"role": "user", "content": "Write a long answer"}]
ESTIMATE = 0.05


def _content(text):
    return f"data: {json.dumps({'choices': [{'delta': {'content': text}}]})}\n\n"


@pytest.fixture
def accounting(monkeypatch):
    """log_spend and reconcile_budget fakes that wait like a database call,
    so a cancelled cleanup cannot reach the write."""
    calls = {"spend": [], "budget": []}

    async def log_spend(**kwargs):
        await asyncio.sleep(0.01)
        calls["spend"].append(kwargs)

    async def reconcile_budget(org_id, estimated, actual):
        await asyncio.sleep(0.01)
        calls["budget"].append((org_id, estimated, actual))

    monkeypatch.setattr(proxy_router, "log_spend", log_spend)
    monkeypatch.setattr(proxy_router, "reconcile_budget", reconcile_budget)
    return calls


def _provider(monkeypatch, chunks, then=None):
    async def stream(**_kwargs):
        for chunk in chunks:
            yield chunk
        if then is not None:
            await then()

    monkeypatch.setattr(proxy_router, "stream_chat_completion", stream)


async def _never():
    await asyncio.Event().wait()


async def _open(endpoint=ENDPOINT, **kwargs):
    return await proxy_router._handle_stream(
        1, VK, endpoint, MESSAGES, {}, ESTIMATE, time.time(), **kwargs,
    )


async def _disconnect_after(response, chunks_read):
    """Read `chunks_read` chunks, then cancel the reader the way the server
    cancels the response task when the client goes away."""
    seen = 0
    ready = anyio.Event()

    async def read():
        nonlocal seen
        async for _chunk in response.body_iterator:
            seen += 1
            if seen == chunks_read:
                ready.set()

    async with anyio.create_task_group() as tg:
        tg.start_soon(read)
        await ready.wait()
        tg.cancel_scope.cancel()
    await proxy_router.wait_for_stream_accounting()


async def test_disconnect_still_logs_spend_and_releases_the_budget(monkeypatch, accounting):
    _provider(monkeypatch, [_content("Hello "), _content("world")], then=_never)
    response = await _open()

    await _disconnect_after(response, 2)

    assert len(accounting["spend"]) == 1
    assert len(accounting["budget"]) == 1
    spend = accounting["spend"][0]
    org_id, estimated, actual = accounting["budget"][0]
    assert (org_id, estimated) == (1, ESTIMATE)
    assert actual == spend["cost_usd"]


async def test_disconnect_logs_the_tokens_streamed_so_far(monkeypatch, accounting):
    _provider(monkeypatch, [_content("Hello "), _content("world")], then=_never)
    response = await _open()

    await _disconnect_after(response, 2)

    spend = accounting["spend"][0]
    assert spend["prompt_tokens"] > 0
    assert spend["completion_tokens"] > 0
    assert spend["total_tokens"] == spend["prompt_tokens"] + spend["completion_tokens"]
    assert spend["cost_usd"] > 0
    assert spend["metadata"]["client_aborted"] is True
    # Left at log_spend's default (200): a user pressing stop is not a provider error.
    assert "status_code" not in spend


async def test_disconnect_on_a_custom_server_costs_nothing(monkeypatch, accounting):
    _provider(monkeypatch, [_content("Hello "), _content("world")], then=_never)
    response = await _open(endpoint={**ENDPOINT, "api_base": "http://vllm.internal:8000/v1"})

    await _disconnect_after(response, 2)

    spend = accounting["spend"][0]
    assert spend["cost_usd"] == 0.0
    assert spend["completion_tokens"] > 0
    assert accounting["budget"][0][2] == 0.0


async def test_disconnect_before_any_output_still_charges_the_prompt(monkeypatch, accounting):
    started = anyio.Event()

    async def stream(**_kwargs):
        started.set()
        await _never()
        yield ""  # pragma: no cover

    monkeypatch.setattr(proxy_router, "stream_chat_completion", stream)
    response = await _open()

    async def read():
        async for _chunk in response.body_iterator:
            pass

    async with anyio.create_task_group() as tg:
        tg.start_soon(read)
        await started.wait()
        tg.cancel_scope.cancel()
    await proxy_router.wait_for_stream_accounting()

    # The provider has the prompt by now and bills it; recording 0 would let a
    # client that always leaves early stay under its budget.
    spend = accounting["spend"][0]
    assert spend["prompt_tokens"] > 0
    assert spend["completion_tokens"] == 0
    assert spend["cost_usd"] > 0
    assert spend["metadata"]["client_aborted"] is True
    assert accounting["budget"] == [(1, ESTIMATE, spend["cost_usd"])]


async def test_disconnect_keeps_the_partial_response_when_capture_is_on(monkeypatch, accounting):
    _provider(monkeypatch, [_content("Hello "), _content("world")], then=_never)
    response = await _open(capture_response=True)

    await _disconnect_after(response, 2)

    assert accounting["spend"][0]["response_text"] == "Hello world"


async def test_partial_response_is_not_stored_when_capture_is_off(monkeypatch, accounting):
    _provider(monkeypatch, [_content("Hello "), _content("world")], then=_never)
    response = await _open()

    await _disconnect_after(response, 2)

    assert accounting["spend"][0]["response_text"] is None


async def test_completed_stream_uses_the_provider_cost_and_is_not_marked(monkeypatch, accounting):
    final = f"data: {json.dumps({'cost_usd': 0.02, 'usage': {'prompt_tokens': 5, 'completion_tokens': 9}})}\n\n"
    _provider(monkeypatch, [_content("Hello"), final, "data: [DONE]\n\n"])
    response = await _open()

    body = [chunk async for chunk in response.body_iterator]
    await proxy_router.wait_for_stream_accounting()

    assert body[-1] == "data: [DONE]\n\n"
    spend = accounting["spend"][0]
    assert (spend["prompt_tokens"], spend["completion_tokens"], spend["cost_usd"]) == (5, 9, 0.02)
    assert "client_aborted" not in spend["metadata"]
    assert accounting["budget"] == [(1, ESTIMATE, 0.02)]


async def test_disconnect_after_the_provider_cost_arrived_keeps_that_cost(monkeypatch, accounting):
    """Clients often close the socket as the stream ends. Once the provider's
    cost chunk is in, the exact figures stand: no estimate, no abort mark."""
    final = f"data: {json.dumps({'cost_usd': 0.02, 'usage': {'prompt_tokens': 5, 'completion_tokens': 9}})}\n\n"
    _provider(monkeypatch, [_content("Hello"), final], then=_never)  # [DONE] never sent
    response = await _open()

    await _disconnect_after(response, 2)

    spend = accounting["spend"][0]
    assert (spend["prompt_tokens"], spend["completion_tokens"], spend["cost_usd"]) == (5, 9, 0.02)
    assert "client_aborted" not in spend["metadata"]
    assert accounting["budget"] == [(1, ESTIMATE, 0.02)]


async def test_wait_for_stream_accounting_times_out_without_cancelling(monkeypatch):
    release = asyncio.Event()
    done = []

    async def slow():
        await release.wait()
        done.append(True)

    waiter = asyncio.ensure_future(proxy_router._finish_detached(slow()))
    await asyncio.sleep(0)
    assert await proxy_router.wait_for_stream_accounting(timeout=0.05) is False
    release.set()
    assert await proxy_router.wait_for_stream_accounting(timeout=1) is True
    await waiter
    assert done == [True]


async def test_provider_failure_is_not_marked_as_a_client_abort(monkeypatch, accounting):
    async def stream(**_kwargs):
        yield _content("Hello")
        raise RuntimeError("upstream reset")

    monkeypatch.setattr(proxy_router, "stream_chat_completion", stream)
    response = await _open()

    body = [chunk async for chunk in response.body_iterator]
    await proxy_router.wait_for_stream_accounting()

    assert "LLM provider stream failed" in body[-1]
    spend = accounting["spend"][0]
    assert "client_aborted" not in spend["metadata"]
    assert spend["cost_usd"] == 0.0
    assert accounting["budget"] == [(1, ESTIMATE, 0.0)]
