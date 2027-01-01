"""POST /v1/messages for tests: a provider on this machine that notes what it is
sent and answers as told, and the gateway with a fake database, Redis and budget."""

import copy
import json
import os
import socket
import sys
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from types import SimpleNamespace

import httpx
import pytest
from fastapi import FastAPI, HTTPException

sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "src"))

import routers.messages as messages  # noqa: E402
import routers.proxy as proxy  # noqa: E402
from config import settings as app_settings  # noqa: E402
from services import detached, raw_prompt_writer, spend_limits  # noqa: E402

MODEL = "anthropic/claude-sonnet-4-5"
ENDPOINT = {"id": 7, "slug": "claude-prod", "model": MODEL, "provider": "anthropic", "decrypted_key": "sk-provider"}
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
    threading.Thread(target=server.serve_forever, args=(0.01,), daemon=True).start()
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
        self.rules = []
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
            return self.rules, self.settings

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

    async def post(self, headers=None, path="/v1/messages", **fields):
        body = {"model": "claude-prod", "max_tokens": 50, "messages": [{"role": "user", "content": "Hello"}], **fields}
        transport = httpx.ASGITransport(self.app)
        async with httpx.AsyncClient(transport=transport, base_url="http://gateway") as client:
            response = await client.post(path, json=body, headers={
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
