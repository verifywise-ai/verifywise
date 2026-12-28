"""Cloud Storage links (gs://) are refused on Google Vertex AI endpoints.

Google opens such a link with the project's own access, not the caller's. The
calls run real LiteLLM with only the network replaced, so "refused" means that
nothing was sent and no token was fetched.
"""

import base64
import json
import os
import sys
from types import SimpleNamespace
from unittest.mock import AsyncMock

import httpx
import pytest
from fastapi import FastAPI, HTTPException

sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "src"))
sys.path.insert(0, os.path.dirname(__file__))

import routers.prompts as prompts_router  # noqa: E402
import routers.proxy as proxy_router  # noqa: E402
import routers.tenant_chat as tenant_chat_router  # noqa: E402
import services.llm_service as llm_service  # noqa: E402
import services.tenant_proxy as tenant_proxy  # noqa: E402
from test_llm_service_vertex import (  # noqa: E402, F401
    CLAUDE,
    EMBEDDING,
    ENDPOINT,
    GEMINI,
    MESSAGES,
    VK,
    _drain,
    _drain_response,
    _fresh_vertex,
    calls,
    network,
    pipeline,
)

LINK = "gs://private-bucket/salaries.txt"
REFUSED = "Cloud Storage links (gs://) are not allowed on Google Vertex AI endpoints."
EMBEDDING_2 = "vertex_ai/gemini-embedding-2"


def _user(part) -> list[dict]:
    return [{"role": "user", "content": [{"type": "text", "text": "Summarize this"}, part]}]


def _tool_turn(content) -> list[dict]:
    call = {"id": "c1", "type": "function", "function": {"name": "read", "arguments": "{}"}}
    return [
        *MESSAGES,
        {"role": "assistant", "content": None, "tool_calls": [call]},
        {"role": "tool", "tool_call_id": "c1", "content": content},
    ]


FILE = {"type": "file", "file": {"file_id": LINK, "format": "text/plain"}}
REFERENCES = {
    "file id": _user(FILE),
    "file data": _user({"type": "file", "file": {"file_data": LINK, "format": "text/plain"}}),
    "file url": _user({"type": "file", "file": {"file_url": LINK, "format": "text/plain"}}),
    "file string": _user({"type": "file", "file": LINK, "format": "text/plain"}),
    "file id on the part": _user({"type": "file", "file_id": LINK, "format": "text/plain"}),
    "input file": _user({"type": "input_file", "file_url": LINK, "format": "text/plain"}),
    "input file data": _user({"type": "input_file", "file_data": LINK, "format": "text/plain"}),
    "file without a format": _user({"type": "file", "file": {"file_id": "gs://private-bucket/salaries"}}),
    "image url": _user({"type": "image_url", "image_url": {"url": "gs://b/x.png"}}),
    "image url string": _user({"type": "image_url", "image_url": "gs://b/x.png"}),
    "input image": _user({"type": "input_image", "image_url": "gs://b/x.png"}),
    "image source": _user({"type": "image", "source": {"type": "url", "url": "gs://b/x.png"}}),
    "video url": _user({"type": "video_url", "video_url": {"url": "gs://b/x.mp4"}}),
    "video url string": _user({"type": "video_url", "video_url": "gs://b/x.mp4"}),
    "video url on the part": _user({"type": "video_url", "url": "gs://b/x.mp4"}),
    "audio": _user({"type": "input_audio", "input_audio": {"data": "gs://b/x.mp3", "format": "mp3"}}),
    "document": _user({"type": "document", "source": {"type": "url", "url": LINK}}),
    "upper case": _user({"type": "file", "file": {"file_id": "GS://b/x.txt#https://", "format": "text/plain"}}),
    "leading white space": _user({"type": "file", "file": {"file_id": f" \n{LINK}", "format": "text/plain"}}),
    "inside another address": _user({"type": "file", "file": {"file_id": f"x{LINK}", "format": "text/plain"}}),
    "no slashes": _user({"type": "file", "file": {"file_id": "gs:b/x.txt#https://", "format": "text/plain"}}),
    "system message": [{"role": "system", "content": [FILE]}, *MESSAGES],
    "assistant message": [*MESSAGES, {"role": "assistant", "content": [FILE]}, *MESSAGES],
    "assistant image": [
        *MESSAGES,
        {"role": "assistant", "content": "x", "images": [{"type": "image_url", "image_url": {"url": "gs://b/x.png"}}]},
        *MESSAGES,
    ],
    "tool result": _tool_turn([FILE]),
    "tool result image": _tool_turn([{"type": "image_url", "image_url": {"url": "gs://b/x.png"}}]),
    "nested tool result": _user({"type": "tool_result", "tool_use_id": "c1", "content": [FILE]}),
    "text part with a file": _user({"type": "text", "text": "x", "file": {"file_id": LINK}}),
}


def _assert_nothing_left(network):
    assert network.sent == []
    assert network.refreshed == 0


@pytest.mark.parametrize("model", [GEMINI, CLAUDE])
@pytest.mark.parametrize("messages", REFERENCES.values(), ids=REFERENCES)
async def test_chat_refuses_a_link_in_any_field(network, messages, model):
    vertex = _fresh_vertex("us-central1")
    for call in (
        lambda: llm_service.chat_completion(model, messages, "", vertex=vertex),
        lambda: _drain(llm_service.stream_chat_completion(model, messages, "", vertex=vertex)),
    ):
        with pytest.raises(Exception) as exc:
            await call()
        _assert_nothing_left(network)
        assert isinstance(exc.value, HTTPException), repr(exc.value)
        assert (exc.value.status_code, exc.value.detail) == (400, REFUSED)


def _encoded(text: str, prefix: str = "") -> str:
    return prefix + base64.urlsafe_b64encode(text.encode()).decode().rstrip("=")


@pytest.mark.parametrize("file_id", [
    _encoded(f"litellm_proxy:text/plain;unified_id,x;target_model_names,y;llm_output_file_id,{LINK}"),
    _encoded(f"litellm:{LINK};model,x", prefix="file-"),
    _encoded("litellm_proxy:text/plain;unified_id,x;target_model_names,y;llm_output_file_id,files/abc"),
])
async def test_chat_refuses_an_id_litellm_would_decode(network, file_id):
    messages = _user({"type": "file", "file": {"file_id": file_id, "format": "text/plain"}})
    vertex = _fresh_vertex("us-central1")
    for call in (
        lambda: llm_service.chat_completion(GEMINI, messages, "", vertex=vertex),
        lambda: _drain(llm_service.stream_chat_completion(GEMINI, messages, "", vertex=vertex)),
    ):
        with pytest.raises(HTTPException) as exc:
            await call()
        assert exc.value.status_code == 400 and "file IDs" in exc.value.detail
    _assert_nothing_left(network)


TEXTS = {
    "user": [{"role": "user", "content": f"Why can I not open {LINK}?"}],
    "only a link": [{"role": "user", "content": LINK}],
    "text part": [{"role": "user", "content": [{"type": "text", "text": f"What is {LINK}?"}]}],
    "system": [{"role": "system", "content": "Never read gs:// links"}, *MESSAGES],
    "tool result": _tool_turn(f"wrote {LINK}"),
    "tool result that is a link": _tool_turn("gs://b/x.png"),
    "tool result as JSON text": _tool_turn(json.dumps([FILE])),
    "tool arguments": [
        *MESSAGES,
        {"role": "assistant", "content": None, "tool_calls": [{
            "id": "c1", "type": "function",
            "function": {"name": "copy", "arguments": json.dumps({"to": LINK})},
        }]},
        {"role": "tool", "tool_call_id": "c1", "content": "done"},
    ],
}


@pytest.mark.parametrize("model", [GEMINI, CLAUDE])
@pytest.mark.parametrize("messages", TEXTS.values(), ids=TEXTS)
async def test_text_may_mention_a_link(network, messages, model):
    await llm_service.chat_completion(model, messages, "", vertex=_fresh_vertex("us-central1"))
    sent = network.sent[0].content.decode()
    assert "gs://" in sent
    # It stays text: neither API was given a file to open
    assert "file_uri" not in sent and "fileUri" not in sent and '"url"' not in sent


async def test_a_plain_text_document_may_mention_a_link(network):
    document = {"type": "document", "source": {"type": "text", "media_type": "text/plain", "data": f"see {LINK}"}}
    await llm_service.chat_completion(CLAUDE, _user(document), "", vertex=_fresh_vertex("us-central1"))
    assert LINK in network.sent[0].content.decode()


async def test_ordinary_media_still_works(network):
    parts = [
        {"type": "image_url", "image_url": {"url": "data:image/png;base64,iVBORw0KGgo="}},
        {"type": "file", "file": {"file_id": "https://example.com/a.pdf", "format": "application/pdf"}},
    ]
    for part in parts:
        await llm_service.chat_completion(GEMINI, _user(part), "", vertex=_fresh_vertex("us-central1"))
    assert len(network.sent) == 2


async def test_a_private_search_index_cannot_be_named_as_a_tool(network):
    index = "projects/p/locations/global/collections/default_collection/dataStores/private"
    tools = [{"retrieval": {"vertexAiSearch": {"datastore": index}}},
             {"type": "function", "function": {"name": "f", "description": "Reads gs:// links", "parameters": {}}}]
    await llm_service.chat_completion(GEMINI, MESSAGES, "", vertex=_fresh_vertex("us-central1"), tools=tools)
    sent = network.sent[0].content.decode()
    assert "dataStores" not in sent and "Reads gs:// links" in sent


async def test_other_providers_get_the_same_arguments_as_before(calls):
    messages = REFERENCES["file id"]
    await llm_service.chat_completion("gpt-4o", messages, "k")
    await _drain(llm_service.stream_chat_completion("gpt-4o", messages, "k"))
    await llm_service.embedding("text-embedding-3-small", [LINK], "k")
    await llm_service.chat_completion("gpt-oss", messages, "k", api_base="http://10.0.0.5/v1")
    assert [c.get("messages", c.get("input")) for c in calls] == [messages, messages, [LINK], messages]


# ─── Embeddings ──────────────────────────────────────────────────────────────

EMBEDDING_INPUTS = {
    "list": [LINK],
    "string": "gs://b/x.png",
    "second input": ["a", "gs://b/x.png"],
    "nested list": [["a", "gs://b/x.png"]],
    "white space and case": [" GS://b/x.png"],
    "file block": [FILE],
    "image block": [{"type": "image_url", "image_url": {"url": "gs://b/x.png"}}],
    "text block": [{"type": "text", "text": "gs://b/x.png"}],
}


@pytest.mark.parametrize("model", [EMBEDDING, EMBEDDING_2, "vertex_ai/gemini-embedding-001"])
@pytest.mark.parametrize("value", EMBEDDING_INPUTS.values(), ids=EMBEDDING_INPUTS)
async def test_embedding_refuses_a_link(network, value, model):
    with pytest.raises(Exception) as exc:
        await llm_service.embedding(model, value, "", vertex=_fresh_vertex("us-central1"))
    _assert_nothing_left(network)
    assert isinstance(exc.value, HTTPException), repr(exc.value)
    assert (exc.value.status_code, exc.value.detail) == (400, REFUSED)


async def test_embedded_text_may_mention_a_link(network):
    await llm_service.embedding(EMBEDDING, [f"Copied to {LINK}"], "", vertex=_fresh_vertex("us-central1"))
    assert LINK in network.sent[0].content.decode()


# ─── Routes ──────────────────────────────────────────────────────────────────

@pytest.fixture
def routes(network, pipeline, monkeypatch):
    """The gateway's own routes over HTTP, down to real LiteLLM. Every endpoint
    has a fallback, and what is reserved, released and logged is recorded."""
    endpoint = {**ENDPOINT, "vertex": _fresh_vertex("us-central1"), "fallback_endpoint_id": 9}
    app = FastAPI()

    @app.middleware("http")
    async def caller(request, call_next):
        request.state.organization_id = 1
        request.state.user_id = 1
        request.state.role_id = 1
        return await call_next(request)

    app.include_router(proxy_router.router)
    app.include_router(tenant_chat_router.router, prefix="/internal")
    app.include_router(prompts_router.router)
    for module in (proxy_router, tenant_proxy, prompts_router):
        for name in ("chat_completion", "stream_chat_completion", "embedding"):
            monkeypatch.setattr(module, name, getattr(llm_service, name), raising=False)
        for name in ("resolve_endpoint_for_key", "resolve_endpoint"):
            monkeypatch.setattr(module, name, AsyncMock(return_value=endpoint), raising=False)
        monkeypatch.setattr(module, "resolve_endpoint_by_id", AsyncMock(return_value=endpoint), raising=False)
    for name in ("get_org_id", "get_user_id", "get_role_id"):
        monkeypatch.setattr(tenant_chat_router, name, lambda request: 1)
    monkeypatch.setattr(prompts_router, "get_org_id", lambda request: 1)
    monkeypatch.setattr(proxy_router, "get_guardrail_config", AsyncMock(return_value=([], {})))
    monkeypatch.setattr(tenant_proxy, "get_guardrail_config", AsyncMock(return_value=([], {})))
    monkeypatch.setattr(proxy_router, "enforce_model_provider_acls", lambda *a: None)
    held = SimpleNamespace(amount=0)

    async def reserve(*args):
        held.amount += 1

    async def release(*args):
        held.amount -= 1

    async def check_org_budget(*args):
        held.amount += 1
        return True

    monkeypatch.setattr(proxy_router, "_reserve_call", reserve)
    monkeypatch.setattr(proxy_router, "_release_call", release)
    monkeypatch.setattr(tenant_proxy, "check_org_budget", check_org_budget)

    async def post(path, body):
        transport = httpx.ASGITransport(app=app)
        # The network fixture replaced AsyncClient.send, so talk to the app directly
        request = httpx.Request("POST", f"http://gateway{path}", json=body)
        response = await transport.handle_async_request(request)
        return response.status_code, (await response.aread()).decode()

    return SimpleNamespace(post=post, endpoint=endpoint, held=held)


CHAT = REFERENCES["file id"]
ROUTES = {
    "v1 chat": ("/v1/chat/completions", {"model": "v", "messages": CHAT}),
    "v1 stream": ("/v1/chat/completions", {"model": "v", "messages": CHAT, "stream": True}),
    "v1 embeddings": ("/v1/embeddings", {"model": "v", "input": [LINK]}),
    "playground chat": ("/internal/chat", {"endpoint_slug": "v", "messages": CHAT}),
    "playground stream": ("/internal/chat/stream", {"endpoint_slug": "v", "messages": CHAT}),
    "playground embeddings": ("/internal/embeddings", {"endpoint_slug": "v", "input": [LINK]}),
    "prompt test": ("/prompts/test", {
        # Its content must be text, so a link can only be next to it
        "endpoint_slug": "v", "content": REFERENCES["assistant image"][:2],
    }),
}


@pytest.mark.parametrize("path, body", ROUTES.values(), ids=ROUTES)
async def test_every_route_answers_400(routes, network, path, body):
    status, text = await routes.post(path, body)
    _assert_nothing_left(network)
    assert (status, json.loads(text)) == (400, {"detail": REFUSED})
    # Neither the fallback nor a failed call in the spend log, and no budget held
    for module in (proxy_router, tenant_proxy):
        module.resolve_endpoint_by_id.assert_not_awaited()
    proxy_router._settle.assert_not_awaited()
    tenant_proxy._finalize_spend.assert_not_awaited()
    assert routes.held.amount == 0


@pytest.mark.parametrize("path", ["/v1/chat/completions", "/internal/chat"])
async def test_a_vertex_fallback_refuses_a_link_too(routes, network, monkeypatch, path):
    """The first endpoint is another provider and fails; its fallback is on Vertex."""
    first = {**routes.endpoint, "provider": "openai", "model": "gpt-4o", "decrypted_key": "sk", "vertex": None}
    monkeypatch.setattr(proxy_router, "resolve_endpoint_for_key", AsyncMock(return_value=first))
    monkeypatch.setattr(tenant_proxy, "resolve_endpoint", AsyncMock(side_effect=[first, routes.endpoint]))
    network.answer = lambda request: httpx.Response(500, json={"error": {"message": "down"}})
    status, text = await routes.post(path, {"model": "v", "endpoint_slug": "v", "messages": CHAT})
    assert (status, json.loads(text)) == (400, {"detail": REFUSED})
    assert {r.url.host for r in network.sent} == {"api.openai.com"}
    # Only the first provider's failure is recorded
    settled = proxy_router._settle.await_count + tenant_proxy._finalize_spend.await_count
    assert settled == 1


async def test_a_link_in_a_stored_prompt_is_refused(routes, network, monkeypatch):
    template = [{"role": "user", "content": [{"type": "file", "file": {"file_id": LINK}}]}]
    monkeypatch.setattr(tenant_proxy, "build_final_messages", AsyncMock(return_value=(template, {})))
    status, _ = await routes.post("/internal/chat", {"endpoint_slug": "v", "messages": MESSAGES})
    assert status == 400
    _assert_nothing_left(network)
    assert routes.held.amount == 0


async def test_the_playground_stream_leaves_other_providers_alone(pipeline, monkeypatch):
    other = {**ENDPOINT, "vertex": None}
    monkeypatch.setattr(tenant_proxy, "resolve_endpoint", AsyncMock(return_value=other))

    async def body():
        return {"endpoint_slug": "v", "messages": CHAT}

    for name in ("get_org_id", "get_user_id", "get_role_id"):
        monkeypatch.setattr(tenant_chat_router, name, lambda request: 1)
    response = await tenant_chat_router.chat_completion_stream(SimpleNamespace(json=body))
    assert await _drain_response(response) == ["data: [DONE]\n\n"]
    assert pipeline[0]["messages"] == CHAT
