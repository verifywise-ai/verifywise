"""Gemini embedding models on Google Vertex AI get one call per input.

Real LiteLLM with only the network replaced: gemini-embedding-2 answers a call
with one vector whatever it is given, and gemini-embedding-001 takes one text
per call.
"""

import asyncio
import json
import os
import sys
from types import SimpleNamespace
from unittest.mock import AsyncMock

import httpx
import pytest
from fastapi import HTTPException

sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "src"))
sys.path.insert(0, os.path.dirname(__file__))

import routers.proxy as proxy_router  # noqa: E402
import services.llm_service as llm_service  # noqa: E402
import services.tenant_proxy as tenant_proxy  # noqa: E402
from test_llm_service_vertex import (  # noqa: E402, F401
    EMBEDDING,
    ENDPOINT,
    _fresh_vertex,
    calls,
    network,
    pipeline,
)

GEMINI_1 = "vertex_ai/gemini-embedding-001"
GEMINI_2 = "vertex_ai/gemini-embedding-2"
MULTILINGUAL = "vertex_ai/text-multilingual-embedding-002"
PRICE = {GEMINI_1: 1.5e-07, GEMINI_2: 2e-07}
GEMINI_MODELS = [GEMINI_1, GEMINI_2, "vertex_ai/gemini-embedding-2-preview"]


def _texts(request: httpx.Request) -> list[str]:
    body = json.loads(request.content)
    if "instances" in body:
        return [instance["content"] for instance in body["instances"]]
    return [part["text"] for part in body["content"]["parts"]]


def _vectors(request: httpx.Request) -> httpx.Response:
    """Answers as Google does; the vector of a text that is a number is that number."""
    numbers = [float(text) for text in _texts(request)]
    if "embedContent" in str(request.url):
        tokens = {"promptTokenCount": 10 * int(sum(numbers)), "totalTokenCount": 10 * int(sum(numbers))}
        return httpx.Response(200, json={"embedding": {"values": [sum(numbers)]}, "usageMetadata": tokens})
    return httpx.Response(200, json={"predictions": [
        {"embeddings": {"values": [n], "statistics": {"token_count": 10 * int(n)}}} for n in numbers
    ]})


@pytest.fixture
def google(network, monkeypatch):
    """The network with answers that take a moment, the first input's the longest."""
    network.answer = _vectors
    network.active = network.most_active = 0
    network.finished = 0
    answer_now = httpx.AsyncClient.send

    async def send(self, request, **kwargs):
        network.active += 1
        network.most_active = max(network.most_active, network.active)
        try:
            await asyncio.sleep(0.02 / max(1.0, float(_texts(request)[0])))
            response = await answer_now(self, request, **kwargs)
            network.finished += 1
            return response
        finally:
            network.active -= 1

    monkeypatch.setattr(httpx.AsyncClient, "send", send)
    return network


@pytest.mark.parametrize("model", [GEMINI_1, GEMINI_2])
async def test_each_input_gets_its_own_vector(google, model):
    inputs = [str(n) for n in range(1, 13)]
    result = await llm_service.embedding(model, inputs, "", vertex=_fresh_vertex("us-central1"))
    data = result["response"]["data"]
    assert [item["embedding"] for item in data] == [[float(n)] for n in range(1, 13)]
    assert [item["index"] for item in data] == list(range(12))
    tokens = 10 * sum(range(1, 13))
    assert result["response"]["usage"]["prompt_tokens"] == tokens
    assert result["response"]["usage"]["total_tokens"] == tokens
    assert result["cost_usd"] == pytest.approx(tokens * PRICE[model])
    assert result["response"]["object"] == "list"
    assert sorted(len(_texts(request)) for request in google.sent) == [1] * 12
    assert google.most_active == 5


@pytest.mark.parametrize("model", GEMINI_MODELS)
@pytest.mark.parametrize("value", ["1", ["1"]])
async def test_one_input_is_one_unchanged_call(calls, model, value):
    await llm_service.embedding(model, value, "", vertex=_fresh_vertex("us-central1"))
    assert [call["input"] for call in calls] == [value]


@pytest.mark.parametrize("model", [EMBEDDING, MULTILINGUAL])
async def test_other_vertex_models_keep_one_batch_call(google, model):
    result = await llm_service.embedding(
        model, [str(n) for n in range(1, 151)], "", vertex=_fresh_vertex("us-central1"),
    )
    assert len(google.sent) == 1
    assert len(result["response"]["data"]) == 150


async def test_other_providers_keep_one_batch_call(calls):
    await llm_service.embedding("gemini/gemini-embedding-001", ["1"] * 150, "k")
    await llm_service.embedding("gemini-embedding-001", [[1, 2], [3]], "k", api_base="http://10.0.0.5/v1")
    assert [len(call["input"]) for call in calls] == [150, 2]


async def test_the_first_failure_ends_the_request(google):
    def answer(request):
        if _texts(request) == ["3"]:
            return httpx.Response(400, json={"error": {"message": "input 3 is bad"}})
        return _vectors(request)

    google.answer = answer
    inputs = [str(n) for n in [1, 2, 3, *[1] * 40]]
    with pytest.raises(llm_service.VertexCallError, match="input 3 is bad"):
        await llm_service.embedding(GEMINI_1, inputs, "", vertex=_fresh_vertex("us-central1"))
    sent = len(google.sent)
    assert sent < 15
    await asyncio.sleep(0.05)
    assert len(google.sent) == sent and google.active == 0


async def test_the_whole_request_has_one_deadline(google, monkeypatch):
    """Each call is faster than the timeout, all of them together are not."""
    monkeypatch.setattr(llm_service.settings, "llm_request_timeout_seconds", 0.05)
    with pytest.raises(Exception) as exc:
        await llm_service.embedding(GEMINI_1, ["1"] * 100, "", vertex=_fresh_vertex("us-central1"))
    assert llm_service.is_provider_timeout(exc.value)
    assert google.active == 0


async def test_a_missing_price_is_logged_once(google, caplog):
    result = await llm_service.embedding(
        "vertex_ai/gemini-embedding-99", ["1", "2", "3"], "", vertex=_fresh_vertex("us-central1"),
    )
    assert result["cost_usd"] == 0
    assert len([r for r in caplog.records if "No price" in r.getMessage()]) == 1


# ─── Refusals ────────────────────────────────────────────────────────────────

@pytest.mark.parametrize("model", GEMINI_MODELS)
async def test_a_hundred_inputs_at_most(google, model):
    vertex = _fresh_vertex("us-central1")
    with pytest.raises(HTTPException) as exc:
        await llm_service.embedding(model, ["1"] * 101, "", vertex=vertex)
    assert (exc.value.status_code, exc.value.detail) == (400, "Send at most 100 texts per request to this model.")
    assert google.sent == [] and google.refreshed == 0


async def test_a_hundred_inputs_are_accepted(google):
    result = await llm_service.embedding(GEMINI_2, ["1"] * 100, "", vertex=_fresh_vertex("us-central1"))
    assert len(result["response"]["data"]) == 100


@pytest.mark.parametrize("model", [GEMINI_1, GEMINI_2, EMBEDDING])
@pytest.mark.parametrize("tokens", [[1, 2, 3], [[1, 2], [3]]])
async def test_token_ids_are_refused(google, model, tokens):
    with pytest.raises(HTTPException) as exc:
        await llm_service.embedding(model, tokens, "", vertex=_fresh_vertex("us-central1"))
    assert exc.value.status_code == 400 and "token IDs" in exc.value.detail
    assert google.sent == [] and google.refreshed == 0


@pytest.mark.parametrize("value", [["1"] * 101, [1, 2, 3]])
async def test_the_playground_route_refuses_before_reserving(pipeline, monkeypatch, value):
    endpoint = {**ENDPOINT, "model": GEMINI_1}
    monkeypatch.setattr(tenant_proxy, "resolve_endpoint", AsyncMock(return_value=endpoint))
    with pytest.raises(HTTPException) as exc:
        await tenant_proxy.tenant_embedding(1, "v", value, user_id=1)
    assert exc.value.status_code == 400
    tenant_proxy.check_org_budget.assert_not_awaited()
    tenant_proxy._finalize_spend.assert_not_awaited()
    assert pipeline == []


async def test_the_v1_route_refuses_before_reserving(pipeline, monkeypatch):
    monkeypatch.setattr(
        proxy_router, "resolve_endpoint_for_key", AsyncMock(return_value={**ENDPOINT, "model": GEMINI_1}),
    )
    with pytest.raises(HTTPException) as exc:
        await proxy_router.proxy_embeddings(
            SimpleNamespace(headers={}), proxy_router.ProxyEmbeddingRequest(model="v", input=["1"] * 101),
        )
    assert exc.value.status_code == 400
    proxy_router._reserve_call.assert_not_awaited()
    proxy_router._settle.assert_not_awaited()
    assert pipeline == []
