"""POST /v1/messages with the real LiteLLM and a provider on this machine that
notes what it is sent. The database, Redis and the budget are fakes."""

import asyncio
import copy
import json
import socket
import threading
import time
from contextlib import asynccontextmanager
from datetime import datetime, timezone
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from types import SimpleNamespace

import httpx
import litellm
import pytest
from fastapi import FastAPI, HTTPException

import routers.messages as messages
import routers.proxy as proxy
from config import settings as app_settings
from services import detached, raw_prompt_writer, spend_limits
from utils.vertex import SERVICE_ACCOUNT_TYPE

MODEL = "anthropic/claude-sonnet-4-5"
ENDPOINT = {"id": 7, "slug": "claude-prod", "model": MODEL, "provider": "anthropic", "decrypted_key": "sk-provider"}
VERTEX = {
    **ENDPOINT, "model": "vertex_ai/claude-sonnet-4-5", "provider": "vertex_ai", "decrypted_key": "",
    "vertex": {"project": "p", "location": "us-east5", "credentials": None},
}
FILE = {"type": "document", "source": {"type": "file", "file_id": "file_1"}}
USAGE = {"input_tokens": 10, "cache_creation_input_tokens": 100, "cache_read_input_tokens": 1000, "output_tokens": 0}
ANSWER = {
    "id": "msg_1", "type": "message", "role": "assistant", "model": "claude-sonnet-4-5-20250929",
    "content": [
        {"type": "text", "text": "Dear"},
        {"type": "tool_use", "id": "toolu_1", "name": "Bash", "input": {"command": "ls"}},
    ],
    "stop_reason": "tool_use", "stop_sequence": None, "usage": {**USAGE, "output_tokens": 20},
}
# Sonnet: 3, 3.75, 0.30 and 15 dollars per million tokens
COST = (10 * 3 + 100 * 3.75 + 1000 * 0.3 + 20 * 15) / 1e6


def event(kind, **fields):
    return f"event: {kind}\ndata: {json.dumps({'type': kind, **fields})}\n\n".encode()


BEGIN = event("message_start", message={**ANSWER, "content": [], "usage": USAGE})
TEXT = [
    event("content_block_start", index=0, content_block={"type": "text", "text": ""}),
    event("content_block_delta", index=0, delta={"type": "text_delta", "text": "Dear"}),
    event("content_block_stop", index=0),
]
TOOL = [
    event("content_block_start", index=1, content_block={"type": "tool_use", "id": "toolu_1", "name": "Bash", "input": {}}),
    event("content_block_delta", index=1, delta={"type": "input_json_delta", "partial_json": '{"command": '}),
    event("content_block_delta", index=1, delta={"type": "input_json_delta", "partial_json": '"ls"}'}),
    event("content_block_stop", index=1),
]
END = [
    event("message_delta", delta={"stop_reason": "tool_use"}, usage={"output_tokens": 20}),
    event("message_stop"),
]
STREAM = [BEGIN, *TEXT, *TOOL, *END]


class Provider(ThreadingHTTPServer):
    """Answers each request with the next of `answers`, the last one again and again:
    a dict, (status, body, headers), a list of stream chunks, or "hang"."""

    daemon_threads = True

    def __init__(self):
        super().__init__(("127.0.0.1", 0), _Handler)
        self.requests = []
        self.answers = [ANSWER]
        self.closed = threading.Event()  # the gateway hung up during a stream
        self.stop = threading.Event()


class _Handler(BaseHTTPRequestHandler):
    def log_message(self, *_args):
        pass

    def do_POST(self):
        provider = self.server
        body = json.loads(self.rfile.read(int(self.headers["content-length"])))
        provider.requests.append(SimpleNamespace(path=self.path, headers=self.headers, body=body))
        answer = provider.answers.pop(0) if len(provider.answers) > 1 else provider.answers[0]
        if answer == "hang":
            provider.stop.wait(5)
            return
        if isinstance(answer, list):
            return self._stream(answer)
        status, content, headers = answer if isinstance(answer, tuple) else (200, answer, {})
        data = content.encode() if isinstance(content, str) else json.dumps(content).encode()
        self.send_response(status)
        for name, value in {"content-type": "application/json", "content-length": len(data), **headers}.items():
            self.send_header(name, str(value))
        self.end_headers()
        self.wfile.write(data)

    def _stream(self, chunks):
        self.send_response(200)
        self.send_header("content-type", "text/event-stream")
        self.end_headers()
        for chunk in chunks:
            if chunk == "cut":
                self.connection.shutdown(socket.SHUT_RDWR)
                return
            if chunk == "hang":
                self._ping_until_closed()
                return
            if chunk == "stall":
                self.server.stop.wait(5)
                return
            self.wfile.write(chunk)
            self.wfile.flush()

    def _ping_until_closed(self):
        try:
            while not self.server.stop.wait(0.02):
                self.wfile.write(event("ping"))
                self.wfile.flush()
        except OSError:
            self.server.closed.set()


@pytest.fixture
def provider(monkeypatch):
    server = Provider()
    threading.Thread(target=server.serve_forever, daemon=True).start()
    monkeypatch.setenv("ANTHROPIC_API_BASE", f"http://127.0.0.1:{server.server_port}")
    yield server
    server.stop.set()
    server.shutdown()
    server.server_close()


class Gateway:
    def __init__(self, monkeypatch):
        self.patch = monkeypatch
        self.rows, self.budget, self.reserved, self.released, self.originals, self.scanned = [], [], [], [], [], []
        self.settings = {"log_request_body": True, "log_response_body": True}
        self.vk = {"id": 3, "organization_id": 1}
        self.endpoints = {7: dict(ENDPOINT)}

        async def nothing(*_args, **_kwargs):
            return None

        async def key(_token):
            return dict(self.vk)

        async def resolve(_org_id, slug, _allowed):
            for endpoint in self.endpoints.values():
                if endpoint["slug"] == slug:
                    return dict(endpoint)
            raise ValueError(f"Endpoint '{slug}' not found")

        async def by_id(_org_id, i):
            return dict(self.endpoints[i]) if i in self.endpoints else None

        async def log_spend(**spend):
            self.rows.append(spend)

        async def reconcile(_org_id, estimated, actual):
            self.budget.append((estimated, actual))

        async def reserve(_vk, cost, tokens, _refusal):
            self.reserved.append((cost, tokens))

        async def release(_org_id, cost):
            self.released.append(cost)

        async def guardrails(_org_id, sent, _endpoint_id, config=None):
            self.scanned.append(copy.deepcopy(sent))
            masked = json.loads(json.dumps(sent).replace("4111", "<CARD>"))
            if "forbidden" in json.dumps(sent):
                raise HTTPException(status_code=400, detail="Blocked by guardrail")
            return masked

        async def store(prompt, outcome):
            self.originals.append((outcome, copy.deepcopy(prompt.messages)))

        async def config(_org_id):
            return [], self.settings

        monkeypatch.setattr(proxy, "authenticate_virtual_key", key)
        monkeypatch.setattr(proxy, "resolve_endpoint_for_key", resolve)
        monkeypatch.setattr(proxy, "resolve_endpoint_by_id", by_id)
        monkeypatch.setattr(proxy, "enforce_rate_limits", nothing)
        monkeypatch.setattr(proxy, "log_spend", log_spend)
        monkeypatch.setattr(proxy, "reconcile_budget", reconcile)
        monkeypatch.setattr(proxy, "_reserve_call", reserve)
        monkeypatch.setattr(proxy, "_release_call", release)
        monkeypatch.setattr(proxy, "run_guardrails", guardrails)
        monkeypatch.setattr(proxy, "get_guardrail_config", config)
        monkeypatch.setattr(proxy.budget_alerts, "after_spend", lambda *_args: None)
        monkeypatch.setattr(spend_limits, "settle_call", nothing)
        monkeypatch.setattr(raw_prompt_writer, "store", store)
        monkeypatch.setattr(app_settings, "spend_log_async", False)
        self.app = FastAPI()
        self.app.include_router(proxy.router)
        self.app.include_router(messages.router)

    async def post(self, headers=None, **fields):
        body = {"model": "claude-prod", "max_tokens": 50, "messages": [{"role": "user", "content": "Hello"}], **fields}
        transport = httpx.ASGITransport(self.app)
        async with httpx.AsyncClient(transport=transport, base_url="http://gateway") as client:
            response = await client.post("/v1/messages", json=body, headers={
                "x-api-key": "sk-vw-1", "anthropic-version": "2023-06-01", **(headers or {}),
            })
        await detached.wait_for_stream_accounting()
        return response

    def fallback(self, **fields):
        self.endpoints[7]["fallback_endpoint_id"] = 8
        self.endpoints[8] = {**ENDPOINT, "id": 8, "slug": "second", "decrypted_key": "sk-second", **fields}


@pytest.fixture
def gateway(monkeypatch):
    return Gateway(monkeypatch)


def failure(kind, message="No"):
    return {"type": "error", "error": {"type": kind, "message": message}}


# ─── Answers ─────────────────────────────────────────────────────────────────

async def test_the_answer_is_the_providers_and_the_call_is_recorded(gateway, provider):
    response = await gateway.post(metadata={"user_id": "u-1"})

    assert response.status_code == 200
    assert response.json() == ANSWER
    [row] = gateway.rows
    assert row["cost_usd"] == pytest.approx(COST)
    assert (row["prompt_tokens"], row["completion_tokens"], row["total_tokens"]) == (1110, 20, 1130)
    assert (row["model"], row["endpoint_id"], row["virtual_key_id"]) == (ANSWER["model"], 7, 3)
    assert row["metadata"] == {"end_user": "u-1", "virtual_key_id": "3"}
    assert row["request_messages"] == [{"role": "user", "content": "Hello"}]
    assert json.loads(row["response_text"]) == {"content": "Dear", "tool_calls": [
        {"id": "toolu_1", "type": "function", "function": {"name": "Bash", "arguments": '{"command": "ls"}'}},
    ]}
    [(estimate, tokens)] = gateway.reserved
    assert 50 < tokens < 100 and 0 < estimate < 0.002
    assert gateway.budget == [(estimate, row["cost_usd"])]


async def test_a_streamed_answer_arrives_byte_for_byte(gateway, provider):
    provider.answers = [STREAM]
    response = await gateway.post(stream=True)

    assert response.headers["content-type"].startswith("text/event-stream")
    assert response.content == b"".join(STREAM)
    [row] = gateway.rows
    assert row["cost_usd"] == pytest.approx(COST)
    assert (row["prompt_tokens"], row["completion_tokens"]) == (1110, 20)
    assert row["metadata"] == {"virtual_key_id": "3"}
    assert json.loads(row["response_text"])["tool_calls"][0]["function"]["arguments"] == '{"command": "ls"}'


async def test_bodies_are_not_recorded_when_logging_is_off(gateway, provider):
    gateway.settings = {}
    await gateway.post()
    assert gateway.rows[0]["request_messages"] is None and gateway.rows[0]["response_text"] is None


# ─── What the provider gets ──────────────────────────────────────────────────

async def test_the_provider_gets_the_request_with_its_own_key(gateway, provider):
    tools = [{"name": "Bash", "input_schema": {"type": "object"}, "cache_control": {"type": "ephemeral"}}]
    system = [{"type": "text", "text": "Be kind", "cache_control": {"type": "ephemeral"}}]
    await gateway.post(
        headers={"anthropic-beta": "context-1m-2025-08-07, b2", "x-other": "1"},
        tools=tools, system=system, thinking={"type": "enabled", "budget_tokens": 1024}, metadata={"user_id": "u-1"},
        api_base="http://elsewhere", fallbacks=["gpt-4o"], num_retries=5, speed="fast", api_key="sk-mine",
    )
    [sent] = provider.requests
    assert sent.path == "/v1/messages"
    assert sent.headers["x-api-key"] == "sk-provider"
    assert "context-1m-2025-08-07" in sent.headers["anthropic-beta"]
    assert sent.headers["x-other"] is None and "sk-vw-1" not in str(sent.headers)
    assert sent.body["tools"] == tools and sent.body["system"] == system
    assert sent.body.keys() == {"model", "messages", "max_tokens", "tools", "system", "thinking"} | (
        {"stream"} & sent.body.keys()
    )
    assert sent.body["model"] == "claude-sonnet-4-5"


async def test_endpoint_settings_apply_unless_the_request_has_its_own(gateway, provider):
    gateway.endpoints[7].update(system_prompt="House rules", temperature=0.3, max_tokens=77)
    await gateway.post(max_tokens=None, system="Be kind")
    await gateway.post(max_tokens=5, top_p=0.5)
    first, second = (request.body for request in provider.requests)
    assert (first["temperature"], first["max_tokens"]) == (0.3, 77)
    assert [block["text"] for block in first["system"]] == ["House rules", "Be kind"]
    assert "temperature" not in second and second["max_tokens"] == 5


async def test_a_masked_text_replaces_the_original_everywhere(gateway, provider):
    gateway.settings["store_raw_prompts"] = False
    result = {"type": "tool_result", "tool_use_id": "t", "content": [{"type": "text", "text": "card 4111"}]}
    await gateway.post(system="card 4111", messages=[
        {"role": "user", "content": "card 4111"}, {"role": "assistant", "content": "said 4111"},
        {"role": "user", "content": [result]},
    ])
    sent = json.dumps(provider.requests[0].body)
    assert sent.count("<CARD>") == 3 and sent.count("4111") == 1
    assert json.dumps(gateway.rows[0]["request_messages"]).count("<CARD>") == 3


async def test_the_original_is_kept_with_its_system_prompt(gateway, provider, monkeypatch):
    gateway.settings["store_raw_prompts"] = True
    monkeypatch.setattr(messages.prompt_log.log_redaction, "start", lambda *_args: ["redacted"])
    await gateway.post(system="Rules", messages=[{"role": "user", "content": "card 4111"}])
    assert gateway.originals == [
        ("allowed", [{"role": "system", "content": "Rules"}, {"role": "user", "content": "card 4111"}]),
    ]
    assert gateway.rows[0]["request_messages"] == ["redacted"]
    assert gateway.rows[0]["metadata"]["raw_prompt_ref"]


# ─── Refusals ────────────────────────────────────────────────────────────────

async def test_a_blocked_prompt_is_not_sent_and_holds_nothing(gateway, provider):
    response = await gateway.post(messages=[{"role": "user", "content": "forbidden"}])
    assert response.status_code == 400
    assert response.json() == failure("invalid_request_error", "Blocked by guardrail")
    assert provider.requests == [] and gateway.rows == []
    assert gateway.released == [gateway.reserved[0][0]]


@pytest.mark.parametrize("fields, status, said", [
    ({"model": "none"}, 404, "not found"),
    ({"messages": []}, 400, "messages"),
    ({"messages": "4111 secret"}, 400, "messages"),
    ({"max_tokens": -1}, 400, "max_tokens"),
    ({"max_tokens": 10 ** 400}, 400, "max_tokens"),
    ({"mcp_servers": [{"url": "http://x"}]}, 400, "mcp_servers"),
    ({"container": "c_1"}, 400, "container"),
    ({"tools": [{"type": "code_execution_20250825", "name": "code_execution"}]}, 400, "code execution"),
    ({"messages": [{"role": "user", "content": [FILE]}]}, 400, "Files stored"),
    ({"messages": [{"role": "user", "content": [{"type": "tool_result", "content": [FILE]}]}]}, 400, "Files stored"),
    ({"messages": [{"role": "user", "content": [{"type": "container_upload", "file_id": "f"}]}]}, 400, "Files stored"),
    ({"system": [FILE]}, 400, "Files stored"),
    ({"messages": [{"role": "user", "content": [{"type": "x", "content": {"inner": [FILE]}}]}]}, 400, "Files stored"),
    ({"context_management": {"edits": [{"type": "compact_20260112", "instructions": "x"}]}}, 400, "instructions"),
    ({"context_management": [{"type": "compaction", "instructions": "x"}]}, 400, "instructions"),
    ({"tools": [{"type": "advisor_20260301", "name": "advisor", "model": "x"}]}, 400, "Input tag 'advisor_20260301'"),
])
async def test_refused_requests_say_why_in_the_formats_own_form(gateway, provider, fields, status, said):
    response = await gateway.post(**fields)
    assert response.status_code == status
    error = response.json()
    assert error["type"] == "error" and said in error["error"]["message"]
    assert "secret" not in response.text
    assert provider.requests == [] and gateway.reserved == []


async def test_a_missing_key_is_refused_in_the_same_form(gateway):
    response = await gateway.post(headers={"x-api-key": ""})
    assert response.status_code == 401
    assert response.json()["error"]["type"] == "authentication_error"


@pytest.mark.parametrize("fields", [
    {"model": "gpt-4o", "provider": "openai"},
    {"model": "vertex_ai/gemini-2.5-pro", "provider": "vertex_ai"},
    {"model": "claude-sonnet-4-5", "api_base": "http://local"},
])
async def test_endpoints_of_other_models_are_refused(gateway, provider, fields):
    gateway.endpoints[7].update(fields)
    response = await gateway.post()
    assert response.status_code == 400
    assert "/v1/chat/completions" in response.json()["error"]["message"]


# ─── Provider errors ─────────────────────────────────────────────────────────

@pytest.mark.parametrize("stream", [False, True])
@pytest.mark.parametrize("status, kind, answered", [
    (400, "invalid_request_error", 400), (413, "request_too_large", 413),
    (429, "rate_limit_error", 429), (529, "overloaded_error", 529),
    (401, "authentication_error", 502), (404, "not_found_error", 502), (500, "api_error", 502),
])
async def test_provider_errors(gateway, provider, status, kind, answered, stream):
    provider.answers = [(status, failure(kind, "Why"), {"retry-after": 7})]
    response = await gateway.post(stream=stream)
    assert response.status_code == answered
    if answered == 502:
        assert response.json() == failure("api_error", "LLM provider request failed")
    else:
        said = {429: "The LLM provider's rate limit was reached", 529: "The LLM provider is overloaded"}
        assert response.json() == failure(kind, said.get(status, "Why"))
        assert response.headers["retry-after"] == "7"
    assert len(provider.requests) == 1  # no hidden retry
    [row] = gateway.rows
    assert (row["status_code"], row["cost_usd"]) == (answered, 0)


@pytest.mark.parametrize("said", [
    "Your credit balance is too low", "You have reached your specified API usage limits",
    "This organization has been disabled", "Your organization's plan doesn't allow this model",
    "Not enabled for workspace wrkspc_01", "Contact the owner of the account.",
])
async def test_trouble_with_the_provider_account_is_not_the_callers_fault(gateway, provider, said):
    provider.answers = [(400, failure("invalid_request_error", said), {})]
    response = await gateway.post()
    assert response.status_code == 502 and response.json() == failure("api_error", "LLM provider request failed")


@pytest.mark.parametrize("stream", [False, True])
async def test_a_provider_that_does_not_answer(gateway, provider, monkeypatch, stream):
    monkeypatch.setattr(app_settings, "llm_request_timeout_seconds", 0.3)
    provider.answers = ["hang"]
    response = await gateway.post(stream=stream)
    assert response.status_code == 504 and response.json()["error"]["type"] == "timeout_error"
    [row] = gateway.rows
    assert row["cost_usd"] == gateway.reserved[0][0] and row["metadata"]["timed_out"]


# ─── Fallback ────────────────────────────────────────────────────────────────

@pytest.mark.parametrize("stream", [False, True])
async def test_the_fallback_answers_for_a_failed_endpoint(gateway, provider, stream):
    gateway.fallback()
    provider.answers = [(529, failure("overloaded_error"), {}), STREAM if stream else ANSWER]
    response = await gateway.post(stream=stream)
    assert response.status_code == 200
    assert [r.headers["x-api-key"] for r in provider.requests] == ["sk-provider", "sk-second"]
    assert provider.requests[0].body == provider.requests[1].body
    assert [(row["endpoint_id"], row.get("status_code")) for row in gateway.rows] == [(7, 529), (8, None)]
    # The estimate is given back once
    assert gateway.budget == [(gateway.reserved[0][0], 0), (0, pytest.approx(COST))]


async def test_no_fallback_for_a_request_the_provider_refuses(gateway, provider):
    gateway.fallback()
    provider.answers = [(400, failure("invalid_request_error"), {})]
    assert (await gateway.post()).status_code == 400
    assert len(provider.requests) == 1


async def test_a_fallback_to_another_kind_of_model_is_not_used(gateway, provider):
    gateway.fallback(model="gpt-4o", provider="openai")
    provider.answers = [(500, failure("api_error"), {})]
    assert (await gateway.post()).status_code == 502
    assert len(gateway.rows) == 1


async def test_endpoints_that_fall_back_to_each_other_end(gateway, provider):
    gateway.fallback(fallback_endpoint_id=7)
    provider.answers = [(500, failure("api_error"), {})]
    assert (await gateway.post()).status_code == 502
    assert len(provider.requests) == proxy.MAX_FALLBACK_DEPTH + 1


# ─── Streams that end early ──────────────────────────────────────────────────

@pytest.mark.parametrize("how", ["cut", "stall"])
async def test_a_stream_that_breaks_off_ends_with_an_error(gateway, provider, monkeypatch, how):
    monkeypatch.setattr(app_settings, "llm_request_timeout_seconds", 0.4)
    provider.answers = [[BEGIN, *TEXT, how]]
    response = await gateway.post(stream=True)
    assert response.content.startswith(BEGIN)
    last = response.content.strip().split(b"\n\n")[-1]
    assert last.startswith(b"event: error\n")
    assert json.loads(last.split(b"data: ")[1]) == failure("api_error", "LLM provider stream failed")
    [row] = gateway.rows
    assert row["metadata"]["cost_estimated"] and row["prompt_tokens"] == 1110
    assert 0 < row["completion_tokens"] < 5 and row["cost_usd"] > 0


async def test_a_stream_refused_in_its_first_event_costs_nothing(gateway, provider):
    provider.answers = [[event("error", error={"type": "overloaded_error", "message": "Busy"})]]
    response = await gateway.post(stream=True)
    assert response.content.count(b"event: error") == 1
    [row] = gateway.rows
    assert (row["cost_usd"], row["total_tokens"], row["status_code"]) == (0, 0, 529)


async def test_an_error_inside_a_stream_does_not_name_the_account(gateway, provider, caplog):
    said = "This request would exceed the rate limit of organization org-1"
    sent = event("error", error={"type": "rate_limit_error", "message": said})
    provider.answers = [[BEGIN, sent[:40], sent[40:]]]
    response = await gateway.post(stream=True)
    last = response.content.strip().split(b"\n\n")[-1]
    assert json.loads(last.split(b"data: ")[1]) == failure("rate_limit_error", "The LLM provider's rate limit was reached")
    assert b"org-1" not in response.content and "org-1" in caplog.text


@pytest.mark.parametrize("stream", [False, True])
async def test_compacting_the_conversation_is_paid_for(gateway, provider, stream):
    extra = {"iterations": [
        {"type": "compaction", "input_tokens": 1000, "output_tokens": 100, "cache_creation_input_tokens": 1000,
         "cache_creation": {"ephemeral_1h_input_tokens": 1000}}, {"type": "message", "input_tokens": 10},
    ]}
    last = event("message_delta", delta={}, usage={"output_tokens": 20, **extra})
    provider.answers = [[BEGIN, *TEXT, last, END[1]] if stream else {**ANSWER, "usage": {**ANSWER["usage"], **extra}}]
    await gateway.post(stream=stream)
    [row] = gateway.rows
    assert (row["prompt_tokens"], row["completion_tokens"]) == (3110, 120)
    assert row["cost_usd"] == pytest.approx(COST + (1000 * 3 + 1000 * 6 + 100 * 15) / 1e6)


async def test_a_mistake_that_names_a_tool_is_told_to_the_caller(gateway, provider):
    said = "tools.0.custom.name: 'get_account is organization billing' is not valid, account_id: Field required, properties.account: Extra input"
    provider.answers = [(400, failure("invalid_request_error", said), {})]
    response = await gateway.post()
    assert response.status_code == 400 and response.json() == failure("invalid_request_error", said)


async def _open(gateway, **fields):
    body = messages.MessagesRequest(
        model="claude-prod", max_tokens=50, stream=True, messages=[{"role": "user", "content": "Hello"}], **fields,
    )
    request = SimpleNamespace(
        headers=httpx.Headers({"x-api-key": "sk-vw-1"}), state=SimpleNamespace(),
    )
    request.headers.getlist = request.headers.get_list
    return await messages.create_message(request, body)


async def test_a_client_that_leaves_closes_the_provider_and_pays_for_what_was_written(gateway, provider):
    provider.answers = [[BEGIN, *TEXT, "hang"]]
    response = await _open(gateway)
    received = b""
    async for chunk in response.body_iterator:
        received += chunk
        if b"Dear" in received:
            break
    await response.body_iterator.aclose()
    await detached.wait_for_stream_accounting()
    assert await asyncio.to_thread(provider.closed.wait, 3)
    [row] = gateway.rows
    assert row["metadata"]["client_aborted"] and row["prompt_tokens"] == 1110 and row["completion_tokens"] > 0


async def test_a_client_that_leaves_before_the_first_byte_pays_for_the_prompt(gateway, provider):
    provider.answers = [[BEGIN, "hang"]]
    response = await _open(gateway)

    async def gone(_message):
        raise OSError("gone")

    async def receive():
        await asyncio.Event().wait()

    with pytest.raises(Exception):
        await response({"type": "http", "asgi": {"spec_version": "2.4"}}, receive, gone)
    await detached.wait_for_stream_accounting()
    [row] = gateway.rows
    assert row["metadata"]["client_aborted"]
    assert 0 < row["prompt_tokens"] < 50 and row["completion_tokens"] == 0 and row["cost_usd"] > 0
    assert await asyncio.to_thread(provider.closed.wait, 3)


async def test_a_call_cancelled_while_it_waits_keeps_its_estimate(gateway, provider):
    provider.answers = ["hang"]
    call = asyncio.create_task(_open(gateway))
    started = time.time()
    while not provider.requests and time.time() - started < 5:
        await asyncio.sleep(0.01)
    call.cancel()
    with pytest.raises(asyncio.CancelledError):
        await call
    await detached.wait_for_stream_accounting()
    [row] = gateway.rows
    assert row["cost_usd"] == gateway.reserved[0][0] and row["metadata"]["cost_estimated"]


# ─── Vertex AI ───────────────────────────────────────────────────────────────

@pytest.fixture
def vertex_calls(gateway, monkeypatch):
    calls = []

    async def acreate(**kwargs):
        calls.append(kwargs)
        return copy.deepcopy(ANSWER)

    gateway.endpoints[7] = dict(VERTEX)
    monkeypatch.setattr(litellm.anthropic.messages, "acreate", acreate)
    return calls


async def test_a_vertex_endpoint_goes_to_its_project_and_is_priced(gateway, vertex_calls):
    response = await gateway.post(headers={"anthropic-beta": "b1"})
    assert response.status_code == 200
    [call] = vertex_calls
    assert (call["vertex_project"], call["vertex_location"]) == ("p", "us-east5")
    assert "api_key" not in call and call["extra_headers"] == {"anthropic-beta": "b1"}
    assert gateway.rows[0]["cost_usd"] == pytest.approx(COST)


@pytest.mark.parametrize("wrap", [lambda b: b, lambda b: {"type": "tool_result", "tool_use_id": "t", "content": [b]}])
async def test_vertex_does_not_open_storage_links(gateway, vertex_calls, wrap):
    image = {"type": "image", "source": {"type": "url", "url": "gs://bucket/x.png"}}
    response = await gateway.post(messages=[{"role": "user", "content": [wrap(image)]}])
    assert response.status_code == 400 and response.json()["type"] == "error"
    assert vertex_calls == [] and gateway.released == [gateway.reserved[0][0]]


async def test_vertex_errors_hold_no_key_material(gateway, monkeypatch, caplog):
    credentials = json.dumps({
        "type": SERVICE_ACCOUNT_TYPE, "client_email": "a@b.c",
        "private_key": f"-----BEGIN PRIVATE KEY-----\n{'MIIsecret' * 8}\n-----END PRIVATE KEY-----\n",
    })
    gateway.endpoints[7] = {**VERTEX, "vertex": {**VERTEX["vertex"], "credentials": credentials}}

    async def acreate(**_kwargs):
        raise RuntimeError(f"bad credentials {credentials}")

    monkeypatch.setattr(litellm.anthropic.messages, "acreate", acreate)
    response = await gateway.post()
    assert response.status_code == 502
    assert "MIIsecret" not in caplog.text + response.text


# ─── The key and the list of models ──────────────────────────────────────────

@pytest.mark.parametrize("headers", [
    {"authorization": "Bearer sk-vw-1"}, {"x-api-key": "sk-vw-1"},
    {"authorization": "Bearer other", "x-api-key": "sk-vw-1"}, {"authorization": "Bearer sk-vw-1", "x-api-key": "other"},
])
async def test_the_virtual_key_is_taken_from_either_header(gateway, monkeypatch, headers):
    tokens = []

    async def key(token):
        tokens.append(token)
        return dict(gateway.vk)

    monkeypatch.setattr(proxy, "authenticate_virtual_key", key)
    await proxy._extract_virtual_key(SimpleNamespace(headers=headers, state=SimpleNamespace()))
    assert tokens == ["sk-vw-1"]


async def _models(gateway, monkeypatch, headers):
    rows = [
        {"id": 7, "slug": "claude-prod", "display_name": "Claude", "provider": "anthropic", "model": MODEL},
        {"id": 8, "slug": "gpt", "display_name": "GPT", "provider": "openai", "model": "gpt-4o"},
        {"id": 9, "slug": "local", "display_name": "Local", "provider": "custom", "model": "claude-x", "api_base": "http://l"},
    ]

    class Database:
        async def execute(self, *_args):
            found = [{"api_base": None, "created_at": datetime(2026, 1, 2, tzinfo=timezone.utc), **row} for row in rows]
            return SimpleNamespace(mappings=lambda: SimpleNamespace(fetchall=lambda: found))

    @asynccontextmanager
    async def get_db():
        yield Database()

    monkeypatch.setattr("database.db.get_db", get_db)
    async with httpx.AsyncClient(transport=httpx.ASGITransport(gateway.app), base_url="http://gateway") as client:
        return (await client.get("/v1/models?limit=1000", headers={"x-api-key": "sk-vw-1", **headers})).json()


async def test_the_models_have_the_fields_of_both_formats(gateway, monkeypatch):
    listed = await _models(gateway, monkeypatch, {})
    assert [model["id"] for model in listed["data"]] == ["claude-prod", "gpt", "local"]
    assert listed["object"] == "list" and listed["has_more"] is False
    assert (listed["first_id"], listed["last_id"]) == ("claude-prod", "local")
    assert listed["data"][0] == {
        "id": "claude-prod", "object": "model", "owned_by": "anthropic",
        "type": "model", "display_name": "Claude", "created_at": "2026-01-02T00:00:00+00:00",
    }


async def test_an_anthropic_client_sees_only_what_it_can_call(gateway, monkeypatch):
    listed = await _models(gateway, monkeypatch, {"anthropic-version": "2023-06-01"})
    assert [model["id"] for model in listed["data"]] == ["claude-prod"]
