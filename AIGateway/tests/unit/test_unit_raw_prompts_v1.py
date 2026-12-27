"""A /v1 chat call of an organization that keeps original prompts: one original
in the restricted store, its reference on every spend row, and redacted text
where the log held the prompt. With the store off nothing changes.

No database, Redis, provider or redaction worker: the calls to them are fakes.
"""

import asyncio
import copy
import json
import time
from collections import Counter
from types import SimpleNamespace

import pytest
from fastapi import HTTPException
from starlette.requests import ClientDisconnect

import routers.proxy as proxy
from config import settings as app_settings
from services import detached, log_redaction, raw_prompt_crypto, raw_prompt_writer, spend_limits, spend_writer
from utils.vertex import VertexRequestError

NAME = "Joanna Doe"
SENT = [
    {"role": "system", "content": "You are helpful"},
    {"role": "user", "content": f"Write to {NAME} about card 4111"},
]
# What the organization's own guardrail makes of it, and the model gets
SCANNED = [SENT[0], {"role": "user", "content": f"Write to {NAME} about card <CARD>"}]
# What the log may hold
REDACTED = [SENT[0], {"role": "user", "content": "Write to <PERSON> about card <CARD>"}]
MARKER = "[Not logged: could not be redacted]"
SYSTEM_PROMPT = "Endpoint instructions"
ESTIMATE = 0.05
STORE_ON = {"store_raw_prompts": True, "log_request_body": True, "log_response_body": True}
STORE_OFF = {**STORE_ON, "store_raw_prompts": False}

ENDPOINT = {
    "id": 7, "slug": "prod", "model": "gpt-4o", "provider": "openai", "decrypted_key": "sk-test",
    "system_prompt": SYSTEM_PROMPT, "max_tokens": 50,
}
ANSWER = {
    "choices": [{"message": {"content": "Dear"}}], "model": "gpt-4o-1",
    "usage": {"prompt_tokens": 5, "completion_tokens": 1, "total_tokens": 6}, "cost_usd": 0.001,
}
STREAM = [
    f"data: {json.dumps({'choices': [{'delta': {'content': 'Dear'}}]})}\n\n",
    f"data: {json.dumps({'choices': [], 'usage': {'prompt_tokens': 5, 'completion_tokens': 1}, 'cost_usd': 0.001})}\n\n",
    "data: [DONE]\n\n",
]
ROW = {
    "organization_id": 1, "endpoint_id": 7, "virtual_key_id": 3, "provider": "openai", "agent_run_id": "run-1",
    "agent_run_path": "planner/researcher",
}
ANSWERED = {
    **ROW, "model": "gpt-4o-1", "prompt_tokens": 5, "completion_tokens": 1, "total_tokens": 6, "cost_usd": 0.001,
    "metadata": {"virtual_key_id": "3"}, "request_messages": SCANNED, "response_text": "Dear",
}
UNANSWERED = {**ROW, "model": "gpt-4o", "prompt_tokens": 0, "completion_tokens": 0, "total_tokens": 0}


REAL_STORE = raw_prompt_writer.store


async def _hang(**_kwargs):
    await asyncio.Event().wait()


async def _fail(**_kwargs):
    raise RuntimeError("provider down")


class Gateway:
    """The gateway around proxy_chat, and what reached the stores."""

    def __init__(self, monkeypatch):
        self.patch = monkeypatch
        self.originals = []   # (outcome, RawPrompt, its messages as they were when it was handed over)
        self.rows = []        # log_spend's arguments
        self.budget = []      # (estimate, cost)
        self.limits = []
        self.redactions = 0
        self.settings = dict(STORE_ON)
        self.vk = {"id": 3, "organization_id": 1}
        self.endpoint = dict(ENDPOINT)
        self.redaction_ready = asyncio.Event()
        self.redaction_ready.set()

        async def store(prompt, outcome):
            self.originals.append((outcome, prompt, copy.deepcopy(prompt.messages)))

        async def log_spend(**spend):
            await asyncio.sleep(0.005)  # like a database: a cancelled await would miss it
            self.rows.append(spend)

        async def reconcile_budget(_org_id, estimated, actual):
            await asyncio.sleep(0.005)
            self.budget.append((estimated, actual))

        async def settle_call(cost, tokens, keep_estimate=False):
            self.limits.append((cost, tokens, keep_estimate))

        async def scan(_key, _late_key, organization_id, payload):
            self.redactions += 1
            try:
                await self.redaction_ready.wait()
                return payload[0].replace(NAME, "<PERSON>")
            finally:
                log_redaction._waiting[organization_id] -= 1

        async def result(value):
            return value

        monkeypatch.setattr(raw_prompt_writer, "store", store)
        monkeypatch.setattr(log_redaction, "_running_pool", lambda: None)
        monkeypatch.setattr(log_redaction, "_scan", scan)
        monkeypatch.setattr(log_redaction, "_scans", {})
        monkeypatch.setattr(log_redaction, "_waiting", Counter())
        monkeypatch.setattr(log_redaction, "_cache", log_redaction._Cache())
        monkeypatch.setattr(proxy, "log_spend", log_spend)
        monkeypatch.setattr(proxy, "reconcile_budget", reconcile_budget)
        monkeypatch.setattr(proxy.budget_alerts, "after_spend", lambda *_args: None)
        monkeypatch.setattr(spend_limits, "settle_call", settle_call)
        monkeypatch.setattr(spend_limits, "check_call", lambda *_args: result(False))
        monkeypatch.setattr(proxy, "_extract_virtual_key", lambda _request: result(self.vk))
        monkeypatch.setattr(proxy, "get_guardrail_config", lambda _org_id: result(([], self.settings)))
        monkeypatch.setattr(proxy, "resolve_endpoint_for_key", lambda *_args: result(self.endpoint))
        monkeypatch.setattr(proxy, "resolve_endpoint_by_id", lambda _org_id, i: result(
            {**ENDPOINT, "id": i, "slug": f"fallback-{i}", "fallback_endpoint_id": i + 1}))
        monkeypatch.setattr(proxy, "enforce_rate_limits", lambda *_args: result(None))
        monkeypatch.setattr(proxy, "check_org_budget", lambda *_args: result(True))
        monkeypatch.setattr(proxy, "estimate_endpoint_prompt_cost", lambda *_args, **_kwargs: ESTIMATE)
        monkeypatch.setattr(proxy, "run_guardrails", lambda *_args, **_kwargs: result(copy.deepcopy(SCANNED)))
        monkeypatch.setattr(proxy, "chat_completion", lambda **_kwargs: result(copy.deepcopy(ANSWER)))
        self.stream(*STREAM)

    def stream(self, *chunks, then=None):
        async def chat(**_kwargs):
            for chunk in chunks:
                yield chunk
            if then is not None:
                await then()

        self.patch.setattr(proxy, "stream_chat_completion", chat)

    def cached(self):
        async def check_cache(*_args):
            return {
                "response_body": json.dumps(ANSWER), "model": "gpt-4o-1", "prompt_tokens": 5,
                "completion_tokens": 1, "total_tokens": 6, "cost_usd": 0.001,
            }

        async def enabled(_org_id):
            return True

        self.endpoint["cache_enabled"] = True
        self.patch.setattr(proxy, "is_cache_globally_enabled", enabled)
        self.patch.setattr(proxy, "check_cache", check_cache)

    def hard_budget(self):
        self.patch.setattr(proxy, "reserved_against_hard_limit", lambda: True)

    def write_in_background(self):
        """The spend writer runs, and its rows arrive in self.rows."""
        async def write(batch):
            for settlement in batch:
                self.rows.append(settlement.spend)
                self.budget.append((settlement.estimated_cost, settlement.spend["cost_usd"]))

        self.patch.setattr(app_settings, "spend_log_async", True)
        self.patch.setattr(spend_writer, "write", write)
        self.patch.setattr(spend_writer.budget_alerts, "after_spend", lambda *_args: None)
        spend_writer.start()

    async def call(self, **fields):
        body = proxy.ProxyChatRequest(model="prod", messages=copy.deepcopy(SENT), **fields)
        return await proxy.proxy_chat(SimpleNamespace(
            headers={"x-vw-agent-run-id": "run-1", "x-vw-agent-path": "planner/researcher"}
        ), body)

    async def read_stream(self, **fields):
        response = await self.call(stream=True, **fields)
        return [chunk async for chunk in response.body_iterator]

    async def settled(self):
        await detached.wait_for_stream_accounting()
        await asyncio.sleep(0.02)

    def the_original(self):
        assert len(self.originals) == 1
        outcome, prompt, messages = self.originals[0]
        assert messages == SENT
        return outcome, prompt


@pytest.fixture
async def gateway(monkeypatch):
    yield Gateway(monkeypatch)
    await detached.wait_for_stream_accounting()
    await spend_writer.stop(timeout=5)


# ─── Every way a call ends ───────────────────────────────────────────────────

async def _answered(gateway):
    await gateway.call()


async def _cache_hit(gateway):
    gateway.cached()
    await gateway.call()


async def _provider_failure(gateway):
    gateway.patch.setattr(proxy, "chat_completion", _fail)
    with pytest.raises(HTTPException) as refused:
        await gateway.call()
    assert refused.value.status_code == 502


async def _three_fallbacks(gateway):
    calls = []

    async def chat_completion(**_kwargs):
        calls.append(1)
        if len(calls) < 4:
            raise RuntimeError("provider down")
        return copy.deepcopy(ANSWER)

    gateway.endpoint["fallback_endpoint_id"] = 8
    gateway.patch.setattr(proxy, "chat_completion", chat_completion)
    await gateway.call()


async def _cancelled(gateway):
    gateway.patch.setattr(proxy, "chat_completion", _hang)
    task = asyncio.ensure_future(gateway.call())
    await asyncio.sleep(0.02)
    task.cancel()
    with pytest.raises(asyncio.CancelledError):
        await task


async def _stream_end(gateway):
    assert await gateway.read_stream() == STREAM


async def _stream_error(gateway):
    gateway.stream(STREAM[0], then=_fail)
    assert "LLM provider stream failed" in (await gateway.read_stream())[-1]


async def _client_leaves_mid_stream(gateway):
    gateway.stream(STREAM[0], then=_hang)
    response = await gateway.call(stream=True)
    read = asyncio.ensure_future(_drain(response))
    await asyncio.sleep(0.02)
    read.cancel()
    with pytest.raises(asyncio.CancelledError):
        await read


async def _drain(response):
    async for _chunk in response.body_iterator:
        pass


async def _client_leaves_before_the_stream(gateway):
    response = await gateway.call(stream=True)

    async def receive():
        return {"type": "http.disconnect"}

    async def send(_message):
        raise OSError("client gone")

    with pytest.raises(ClientDisconnect):
        await response({"type": "http", "asgi": {"spec_version": "2.4"}}, receive, send)


ENDS = {
    "answered": (_answered, [ANSWERED]),
    "cache hit": (_cache_hit, [{
        **ANSWERED, "cost_usd": 0.0,
        "metadata": {"cache_hit": True, "original_cost_usd": 0.001, "virtual_key_id": "3"},
    }]),
    "provider failure": (_provider_failure, [
        {**UNANSWERED, "cost_usd": 0, "status_code": 500, "metadata": {"virtual_key_id": "3"}},
    ]),
    "three fallbacks": (_three_fallbacks, [
        *({**UNANSWERED, "endpoint_id": i, "cost_usd": 0, "status_code": 500, "metadata": {"virtual_key_id": "3"}}
          for i in (7, 8, 9)),
        {**ANSWERED, "endpoint_id": 10},
    ]),
    "cancelled": (_cancelled, [{
        **UNANSWERED, "cost_usd": ESTIMATE, "request_messages": SCANNED,
        "metadata": {"client_aborted": True, "cost_estimated": True, "virtual_key_id": "3"},
    }]),
    "stream end": (_stream_end, [{**ANSWERED, "model": "gpt-4o"}]),
    "stream error": (_stream_error, [{
        **UNANSWERED, "cost_usd": 0.0, "metadata": {"virtual_key_id": "3"},
        "request_messages": SCANNED, "response_text": "Dear",
    }]),
    "client leaves mid-stream": (_client_leaves_mid_stream, [{
        **UNANSWERED, "prompt_tokens": 40, "completion_tokens": 2, "total_tokens": 42, "cost_usd": 0.002,
        "metadata": {"virtual_key_id": "3", "client_aborted": True},
        "request_messages": SCANNED, "response_text": "Dear",
    }]),
    "client leaves before the stream": (_client_leaves_before_the_stream, [{
        **UNANSWERED, "cost_usd": 0.0, "request_messages": SCANNED,
        "metadata": {"client_aborted": True, "virtual_key_id": "3"},
    }]),
}
every_end = pytest.mark.parametrize("end, expected", ENDS.values(), ids=ENDS)


@pytest.fixture(autouse=True)
def _fixed_stream_cost(monkeypatch):
    monkeypatch.setattr(proxy, "calculate_stream_cost", lambda *_args, **_kwargs: (
        0.002, {"prompt_tokens": 40, "completion_tokens": 2}))


def _without_times(row):
    row = dict(row)
    assert row.pop("created_at").tzinfo is not None
    assert isinstance(row.pop("latency_ms"), int)
    return row


@every_end
@pytest.mark.parametrize("queued", [False, True], ids=["inline", "queued"])
async def test_with_the_store_off_the_spend_rows_are_what_they_were(gateway, end, expected, queued):
    """The arguments of every spend call, key by key: this test passes on the
    code from before the store."""
    gateway.settings = STORE_OFF
    if queued:
        gateway.write_in_background()
    await end(gateway)
    await gateway.settled()
    assert [_without_times(row) for row in gateway.rows] == expected
    assert [estimated for estimated, _cost in gateway.budget] == [ESTIMATE] + [0] * (len(expected) - 1)
    assert gateway.originals == [] and gateway.redactions == 0


@pytest.mark.parametrize("settings", [{}, {"log_request_body": False}], ids=["no settings row", "bodies off"])
async def test_with_the_store_and_the_bodies_off_the_row_has_no_text(gateway, settings):
    gateway.settings = settings
    await gateway.call()
    assert [_without_times(row) for row in gateway.rows] == [
        {**ANSWERED, "request_messages": None, "response_text": None}
    ]


@every_end
@pytest.mark.parametrize("queued", [False, True], ids=["inline", "queued"])
async def test_every_end_stores_one_original_and_its_reference_on_every_row(gateway, end, expected, queued):
    if queued:
        gateway.write_in_background()
    await end(gateway)
    await gateway.settled()

    outcome, prompt = gateway.the_original()
    assert outcome == "allowed"
    rows = [
        {**row, "metadata": {**row["metadata"], "raw_prompt_ref": str(prompt.ref)}} for row in expected
    ]
    for row in rows:
        if "request_messages" in row:
            row["request_messages"] = REDACTED
    assert [_without_times(row) for row in gateway.rows] == rows
    assert [estimated for estimated, _cost in gateway.budget] == [ESTIMATE] + [0] * (len(expected) - 1)


async def test_the_original_names_its_call(gateway):
    await gateway.call()
    _outcome, prompt = gateway.the_original()
    assert (prompt.organization_id, prompt.source, prompt.endpoint_id, prompt.model) == (1, "api", 7, "gpt-4o")
    assert (prompt.virtual_key_id, prompt.user_id, prompt.agent_run_id) == (3, None, "run-1")
    assert prompt.template_values is None


async def test_the_model_gets_the_same_messages_as_before(gateway):
    got = []

    async def chat_completion(messages, **_kwargs):
        got.extend(messages)
        return copy.deepcopy(ANSWER)

    gateway.patch.setattr(proxy, "chat_completion", chat_completion)
    await gateway.call()
    assert got == [{"role": "system", "content": SYSTEM_PROMPT}, *SCANNED]


# ─── The guardrails refuse, or are not reached ───────────────────────────────

@pytest.mark.parametrize("error", [
    HTTPException(status_code=400, detail="Request blocked by guardrail: PII"),
    RuntimeError("the scan broke"),
])
async def test_a_refused_call_is_stored_as_blocked(gateway, error):
    async def run_guardrails(*_args, **_kwargs):
        raise error

    gateway.patch.setattr(proxy, "run_guardrails", run_guardrails)
    with pytest.raises(type(error)) as refused:
        await gateway.call()
    assert refused.value is error
    assert gateway.the_original()[0] == "blocked"
    assert gateway.rows == [] and gateway.redactions == 0
    assert gateway.budget == [(ESTIMATE, 0)]


async def test_a_client_gone_during_the_scan_leaves_nothing(gateway):
    gateway.patch.setattr(proxy, "run_guardrails", lambda *_args, **_kwargs: _hang())
    task = asyncio.ensure_future(gateway.call())
    await asyncio.sleep(0.02)
    task.cancel()
    with pytest.raises(asyncio.CancelledError):
        await task
    assert gateway.originals == [] and gateway.rows == []
    assert gateway.budget == [(ESTIMATE, 0)]


async def test_a_client_gone_after_the_guardrails_has_its_original_stored(gateway):
    gateway.cached()
    gateway.patch.setattr(proxy, "check_cache", lambda *_args: _hang())
    task = asyncio.ensure_future(gateway.call())
    await asyncio.sleep(0.02)
    task.cancel()
    with pytest.raises(asyncio.CancelledError):
        await task
    assert gateway.the_original()[0] == "allowed"
    assert gateway.rows == [] and gateway.budget == [(ESTIMATE, 0)]


async def test_messages_vertex_ai_does_not_take_were_still_allowed(gateway):
    def check_messages(_messages):
        raise VertexRequestError("gs:// links are not supported")

    gateway.endpoint["vertex"] = {"project": "p"}
    gateway.patch.setattr(proxy, "check_messages", check_messages)
    with pytest.raises(VertexRequestError):
        await gateway.call()
    assert gateway.the_original()[0] == "allowed"
    assert gateway.redactions == 0


@pytest.mark.parametrize("step", ["_extract_virtual_key", "resolve_endpoint_for_key", "enforce_rate_limits"])
async def test_a_call_refused_before_the_guardrails_is_not_stored(gateway, step):
    async def refuse(*_args):
        raise HTTPException(status_code=429)

    gateway.patch.setattr(proxy, step, refuse)
    with pytest.raises(HTTPException):
        await gateway.call()
    assert gateway.originals == [] and gateway.redactions == 0


async def test_a_call_over_the_budget_is_not_stored(gateway):
    async def check_org_budget(*_args):
        return False

    gateway.patch.setattr(proxy, "check_org_budget", check_org_budget)
    with pytest.raises(HTTPException) as refused:
        await gateway.call()
    assert refused.value.status_code == 402
    assert gateway.originals == []


# ─── The reference and the switches ──────────────────────────────────────────

@pytest.mark.parametrize("settings", [STORE_ON, STORE_OFF], ids=["on", "off"])
async def test_nobody_but_the_gateway_sets_the_reference(gateway, settings):
    gateway.settings = settings
    gateway.vk["metadata"] = {"raw_prompt_ref": "from the key", "team": "risk"}
    await gateway.call(metadata={"raw_prompt_ref": "from the app", "project": "bot"})
    metadata = gateway.rows[0]["metadata"]
    assert (metadata["team"], metadata["project"]) == ("risk", "bot")
    if settings is STORE_ON:
        assert metadata["raw_prompt_ref"] == str(gateway.the_original()[1].ref)
    else:
        assert "raw_prompt_ref" not in metadata


async def test_with_the_bodies_off_the_original_is_stored_and_nothing_redacted(gateway):
    gateway.settings = {**STORE_ON, "log_request_body": False}
    await gateway.call()
    _outcome, prompt = gateway.the_original()
    assert gateway.rows[0]["request_messages"] is None
    assert gateway.rows[0]["metadata"]["raw_prompt_ref"] == str(prompt.ref)
    assert gateway.redactions == 0


async def test_without_the_key_the_log_stays_redacted_and_the_prompt_is_counted(gateway, monkeypatch):
    monkeypatch.setattr(raw_prompt_writer, "store", REAL_STORE)
    monkeypatch.setattr(raw_prompt_crypto, "key_problem", lambda: "is not set")
    writer = raw_prompt_writer._Writer()
    monkeypatch.setattr(writer, "work", lambda _lane: None)  # no database
    monkeypatch.setattr(raw_prompt_writer, "_writer", writer)
    await gateway.call()
    assert gateway.rows[0]["request_messages"] == REDACTED
    assert gateway.rows[0]["metadata"]["raw_prompt_ref"]
    assert writer.lanes[1].not_stored == 1


# ─── Waiting for the redaction ───────────────────────────────────────────────

@pytest.mark.parametrize("stream", [False, True], ids=["completion", "stream"])
async def test_the_answer_does_not_wait_and_the_row_and_the_budget_do(gateway, stream):
    gateway.write_in_background()
    gateway.redaction_ready.clear()
    started = time.monotonic()
    await asyncio.wait_for(gateway.read_stream() if stream else gateway.call(), 1)
    answered_after = time.monotonic() - started
    await asyncio.sleep(0.05)
    assert gateway.rows == [] and gateway.budget == []

    gateway.redaction_ready.set()
    await gateway.settled()
    assert gateway.rows[0]["request_messages"] == REDACTED
    assert gateway.budget == [(ESTIMATE, 0.001)]
    assert answered_after < 0.5
    # The row has the time the call ended, not the time its text was ready.
    assert gateway.rows[0]["latency_ms"] < 500


async def test_a_redaction_that_takes_too_long_leaves_the_marker(gateway, monkeypatch):
    monkeypatch.setattr(log_redaction, "GRACE_SECONDS", 0.05)
    gateway.write_in_background()
    gateway.redaction_ready.clear()
    await gateway.call()
    await gateway.settled()
    assert [message["content"] for message in gateway.rows[0]["request_messages"]] == [MARKER, MARKER]
    assert gateway.budget == [(ESTIMATE, 0.001)]


def _hard_budget(gateway):
    gateway.write_in_background()
    gateway.hard_budget()


def _no_writer(_gateway):
    pass


def _full_queue(gateway):
    gateway.write_in_background()
    gateway.patch.setattr(spend_writer, "_queued_body_chars", spend_writer.MAX_QUEUED_BODY_CHARS)


@pytest.mark.parametrize("prepare", [_hard_budget, _no_writer, _full_queue])
@pytest.mark.parametrize("stream", [False, True], ids=["completion", "stream"])
async def test_a_call_settled_before_its_answer_waits_for_its_text(gateway, prepare, stream):
    prepare(gateway)
    gateway.redaction_ready.clear()
    call = asyncio.ensure_future(gateway.read_stream() if stream else gateway.call())
    await asyncio.sleep(0.05)
    assert not call.done() and gateway.rows == [] and gateway.budget == []

    gateway.redaction_ready.set()
    await asyncio.wait_for(call, 1)
    assert gateway.rows[0]["request_messages"] == REDACTED
    assert gateway.budget == [(ESTIMATE, 0.001)]


async def test_a_call_settled_before_its_answer_waits_no_longer_than_the_redaction_may_take(gateway, monkeypatch):
    monkeypatch.setattr(log_redaction, "GRACE_SECONDS", 0.05)
    gateway.hard_budget()
    gateway.redaction_ready.clear()
    await asyncio.wait_for(gateway.call(), 1)
    assert [message["content"] for message in gateway.rows[0]["request_messages"]] == [MARKER, MARKER]


async def test_a_client_that_leaves_while_its_call_waits_does_not_lose_the_row(gateway):
    gateway.hard_budget()
    gateway.redaction_ready.clear()
    call = asyncio.ensure_future(gateway.call())
    await asyncio.sleep(0.05)
    call.cancel()
    with pytest.raises(asyncio.CancelledError):
        await call
    gateway.redaction_ready.set()
    await gateway.settled()
    assert len(gateway.rows) == 1 and gateway.rows[0]["request_messages"] == REDACTED
    assert gateway.budget == [(ESTIMATE, 0.001)]


@pytest.mark.parametrize("error", [RuntimeError("broken"), asyncio.CancelledError()])
async def test_a_redaction_that_fails_does_not_lose_the_row(gateway, monkeypatch, error):
    async def messages(_self):
        raise error

    monkeypatch.setattr(log_redaction.PendingRedaction, "messages", messages)
    gateway.write_in_background()
    await gateway.call()
    await gateway.settled()
    assert [row["request_messages"] for row in gateway.rows] == [MARKER]
    assert gateway.budget == [(ESTIMATE, 0.001)]


async def test_a_cancelled_wait_does_not_lose_the_row(gateway):
    gateway.write_in_background()
    gateway.redaction_ready.clear()
    await gateway.call()
    await asyncio.sleep(0.01)
    (waiting,) = detached._stream_accounting
    waiting.cancel()
    await gateway.settled()
    assert [row["request_messages"] for row in gateway.rows] == [MARKER]
    assert gateway.budget == [(ESTIMATE, 0.001)]


async def test_a_writer_that_stopped_meanwhile_does_not_lose_the_row(gateway):
    gateway.write_in_background()
    gateway.redaction_ready.clear()
    await gateway.call()
    await spend_writer.stop(timeout=5)
    gateway.redaction_ready.set()
    await gateway.settled()
    assert [row["request_messages"] for row in gateway.rows] == [REDACTED]
    assert gateway.budget == [(ESTIMATE, 0.001)]


async def test_a_budget_that_cannot_be_settled_afterwards_is_logged_without_its_text(gateway, caplog):
    async def reconcile_budget(*_args):
        raise RuntimeError(NAME)

    gateway.write_in_background()
    gateway.redaction_ready.clear()
    await gateway.call()
    await spend_writer.stop(timeout=5)
    gateway.patch.setattr(proxy, "reconcile_budget", reconcile_budget)
    gateway.redaction_ready.set()
    await gateway.settled()
    assert len(gateway.rows) == 1
    assert "Failed to settle a call after its answer: RuntimeError" in caplog.text
    assert NAME not in caplog.text


async def test_a_call_whose_client_left_while_it_waited_reports_its_failure(gateway, caplog):
    async def reconcile_budget(*_args):
        raise RuntimeError(NAME)

    gateway.hard_budget()
    gateway.patch.setattr(proxy, "reconcile_budget", reconcile_budget)
    gateway.redaction_ready.clear()
    call = asyncio.ensure_future(gateway.call())
    await asyncio.sleep(0.05)
    call.cancel()
    with pytest.raises(asyncio.CancelledError):
        await call
    gateway.redaction_ready.set()
    await gateway.settled()
    assert "Failed to settle a call after its answer: RuntimeError" in caplog.text
    assert NAME not in caplog.text


@pytest.mark.parametrize("limit, value", [("MAX_QUEUED", 12), ("MAX_QUEUED_BODY_CHARS", 600)])
async def test_calls_that_wait_for_their_text_are_bounded(gateway, monkeypatch, limit, value):
    """By number and by size: some answer at once, the rest wait for their text
    first. Those that answered do not write inline."""
    monkeypatch.setattr(spend_writer, limit, value)
    inline = []
    log_spend = proxy.log_spend

    async def counted(**spend):
        inline.append(spend)
        await log_spend(**spend)

    monkeypatch.setattr(proxy, "log_spend", counted)
    gateway.write_in_background()
    gateway.redaction_ready.clear()
    calls = []
    for _ in range(12):
        calls.append(asyncio.ensure_future(gateway.call()))
        await asyncio.sleep(0.02)
    answered = [call for call in calls if call.done()]
    assert 0 < len(answered) <= 6
    assert not spend_writer.has_room()

    gateway.redaction_ready.set()
    await asyncio.wait_for(asyncio.gather(*calls), 1)
    await gateway.settled()
    assert len(gateway.rows) == 12 and len(gateway.budget) == 12
    assert len(inline) <= 12 - len(answered)
    assert spend_writer.has_room()


async def test_a_wait_that_is_cancelled_gives_its_room_back(gateway, monkeypatch):
    monkeypatch.setattr(spend_writer, "MAX_QUEUED", 2)
    gateway.write_in_background()
    gateway.redaction_ready.clear()
    await gateway.call()
    assert not spend_writer.has_room()
    await asyncio.sleep(0.01)
    (waiting,) = detached._stream_accounting
    waiting.cancel()
    await gateway.settled()
    assert spend_writer.has_room() and len(gateway.rows) == 1


async def test_shutdown_waits_for_rows_that_wait_for_their_redaction(gateway):
    gateway.write_in_background()
    gateway.redaction_ready.clear()
    await gateway.call()
    assert await detached.wait_for_stream_accounting(timeout=0.05) is False
    gateway.redaction_ready.set()
    assert await detached.wait_for_stream_accounting(timeout=1) is True
    await spend_writer.stop(timeout=5)
    assert len(gateway.rows) == 1


async def test_shutdown_leaves_more_time_than_a_redaction_may_take(monkeypatch):
    import app

    waited = []

    async def wait(timeout):
        waited.append(timeout)
        return True

    async def nothing(*_args, **_kwargs):
        return True

    monkeypatch.setattr(app.settings, "guardrails_preload_pii", False)
    for step in ("_warn_if_pii_rules_without_engine", "_report_raw_prompt_key", "_hold_library_logs",
                 "_start_log_redaction", "shutdown_argument_workers"):
        monkeypatch.setattr(app, step, nothing)
    monkeypatch.setattr(app, "shutdown_scan_executor", lambda: None)
    monkeypatch.setattr(app.log_redaction, "shutdown", nothing)
    monkeypatch.setattr(app, "wait_for_stream_accounting", wait)
    async with app.lifespan(app.app):
        pass
    assert waited[0] >= log_redaction.GRACE_SECONDS + 1


def test_the_queue_counts_a_text_that_stands_for_the_messages():
    def chars(messages):
        return spend_writer.Settlement({"request_messages": messages}, 0).body_chars()

    assert chars(MARKER) == len(MARKER)
    assert chars([{"content": "abc"}, MARKER]) == 3 + len(MARKER)
