"""An in-app chat call of an organization that keeps original prompts: one
original in the restricted store, its reference on every spend row, and redacted
text where the log held the prompt. With the store off nothing changes, except
that a caller cannot set the reference and text PostgreSQL refuses is cleaned.

No database, Redis, provider or redaction worker: the calls to them are fakes.
The rows are the parameters of the INSERT.
"""

import asyncio
import copy
import json
import time
from collections import Counter
from contextlib import asynccontextmanager
from types import SimpleNamespace

import pytest
from fastapi import HTTPException

from services import detached, log_redaction, raw_prompt_crypto, raw_prompt_writer, tenant_proxy

NAME = "Joanna Doe"
MARKER = "[Not logged: could not be redacted]"
SENT = [
    {"role": "system", "content": "You are helpful"},
    {"role": "user", "content": f"Write to {NAME} about card 4111"},
]
# What the organization's own guardrail makes of it, and the model gets
SCANNED = [SENT[0], {"role": "user", "content": f"Write to {NAME} about card <CARD>"}]
# What the log may hold
REDACTED = [SENT[0], {"role": "user", "content": "Write to <PERSON> about card <CARD>"}]
SYSTEM = {"role": "system", "content": "Endpoint instructions"}
ESTIMATE = 0.05
STORE_ON = {"store_raw_prompts": True, "log_request_body": True, "log_response_body": True}
STORE_OFF = {**STORE_ON, "store_raw_prompts": False}
METADATA = {"team": "sales", "contact": NAME}

ENDPOINT = {
    "id": 7, "slug": "prod", "model": "gpt-4o", "provider": "openai", "decrypted_key": "sk-test",
    "system_prompt": SYSTEM["content"], "max_tokens": 50,
}
NO_TOKENS = {"prompt_tokens": 0, "completion_tokens": 0, "total_tokens": 0}
TOKENS = {"prompt_tokens": 5, "completion_tokens": 1, "total_tokens": 6}
ANSWER = {
    "choices": [{"message": {"content": f"Dear {NAME}"}}], "model": "gpt-4o-1", "usage": TOKENS, "cost_usd": 0.001,
}
CHUNK = f"data: {json.dumps({'choices': [{'delta': {'content': 'Dear'}}]})}\n\n"
COST = f"data: {json.dumps({'choices': [], 'usage': TOKENS, 'cost_usd': 0.001})}\n\n"
DONE = "data: [DONE]\n\n"
STREAM = [CHUNK, COST, DONE]
ERROR = f"provider refused {NAME}"

REAL_STORE = raw_prompt_writer.store


async def _hang(**_kwargs):
    await asyncio.Event().wait()


async def _fail(**_kwargs):
    raise RuntimeError(ERROR)


class Gateway:
    """The gateway around the two chat functions, and what reached the stores."""

    def __init__(self, monkeypatch):
        self.patch = monkeypatch
        self.originals = []   # (outcome, RawPrompt, messages and template values as they were when handed over)
        self.rows = []        # the parameters of each spend INSERT
        self.budget = []      # (estimate, cost)
        self.sent = []        # what each provider call got
        self.redactions = []  # each text that was scanned
        self.settings = dict(STORE_ON)
        self.rules = []
        self.metadata = copy.deepcopy(METADATA)
        self.messages = copy.deepcopy(SENT)
        self.endpoint = dict(ENDPOINT)
        self.fallbacks = {}
        self.templates = {}   # prompt id -> content
        self.redaction_ready = asyncio.Event()
        self.redaction_ready.set()

        async def store(prompt, outcome):
            self.originals.append(
                (outcome, prompt, copy.deepcopy(prompt.messages), copy.deepcopy(prompt.template_values)))

        async def execute(statement, params):
            await asyncio.sleep(0.002)  # like a database: a cancelled await would miss it
            if "INSERT INTO ai_gateway_spend_logs" in str(statement):
                self.rows.append(dict(params))
            return SimpleNamespace(mappings=lambda: SimpleNamespace(fetchone=lambda: self.settings))

        async def commit():
            pass

        @asynccontextmanager
        async def get_db():
            yield SimpleNamespace(execute=execute, commit=commit)

        async def reconcile_budget(_org_id, estimated, actual):
            await asyncio.sleep(0.002)
            self.budget.append((estimated, actual))

        async def scan(key, _late_key, organization_id, payload):
            self.redactions.append(payload[0])
            try:
                await self.redaction_ready.wait()
                return payload[0].replace(NAME, "<PERSON>")
            finally:
                log_redaction._scans.pop(key, None)
                log_redaction._waiting[organization_id] -= 1

        async def run_guardrails(_org_id, messages, _endpoint_id, **_kwargs):
            return [
                {**m, "content": m["content"].replace("4111", "<CARD>")} if isinstance(m.get("content"), str) else m
                for m in messages
            ]

        async def template(_org_id, prompt_id, _label):
            content = self.templates.get(prompt_id)
            return {"content": copy.deepcopy(content)} if content else None

        async def config(_org_id):
            return self.rules, self.settings

        async def endpoint(_org_id, slug, _role_id=None):
            return next((e for e in self.fallbacks.values() if e["slug"] == slug), self.endpoint)

        async def endpoint_by_id(_org_id, i):
            return self.fallbacks.get(i)

        async def allowed(*_args):
            return True

        monkeypatch.setattr(raw_prompt_writer, "store", store)
        monkeypatch.setattr(log_redaction, "_running_pool", lambda: None)
        monkeypatch.setattr(log_redaction, "_scan", scan)
        monkeypatch.setattr(log_redaction, "_scans", {})
        monkeypatch.setattr(log_redaction, "_waiting", Counter())
        monkeypatch.setattr(log_redaction, "_cache", log_redaction._Cache())
        monkeypatch.setattr(tenant_proxy, "get_db", get_db)
        monkeypatch.setattr(tenant_proxy, "reconcile_budget", reconcile_budget)
        monkeypatch.setattr(tenant_proxy, "run_guardrails", run_guardrails)
        monkeypatch.setattr(tenant_proxy, "_resolve_prompt_by_label", template)
        monkeypatch.setattr(tenant_proxy, "get_guardrail_config", config, raising=False)
        monkeypatch.setattr(tenant_proxy, "resolve_endpoint", endpoint)
        monkeypatch.setattr(tenant_proxy, "resolve_endpoint_by_id", endpoint_by_id)
        monkeypatch.setattr(tenant_proxy, "check_org_budget", allowed)
        monkeypatch.setattr(tenant_proxy, "estimate_endpoint_prompt_cost", lambda *_args, **_kwargs: ESTIMATE)
        monkeypatch.setattr(tenant_proxy, "calculate_stream_cost", lambda *_args: (
            0.002, {"prompt_tokens": 40, "completion_tokens": 2, "total_tokens": 42}))
        self.provider()

    def provider(self, *before, then=None, failures=0):
        """The provider fails `failures` times, streams `before` and does `then`,
        or answers."""
        left = [failures]

        async def begin(messages):
            self.sent.append(copy.deepcopy(messages))
            # What the provider library does to the messages it is given
            for message in messages:
                if isinstance(message.get("content"), list):
                    message["content"].append({"type": "text", "text": "added"})
            if left[0]:
                left[0] -= 1
                await _fail()

        async def chat(messages, **_kwargs):
            await begin(messages)
            if then is not None:
                await then()
            return copy.deepcopy(ANSWER)

        async def stream(messages, **_kwargs):
            await begin(messages)
            for chunk in before if then is not None else STREAM:
                yield chunk
            if then is not None:
                await then()

        self.patch.setattr(tenant_proxy, "chat_completion", chat)
        self.patch.setattr(tenant_proxy, "stream_chat_completion", stream)

    def add_fallbacks(self, number=3, **fields):
        self.endpoint["fallback_endpoint_id"] = 8
        for i in range(8, 8 + number):
            self.fallbacks[i] = {**ENDPOINT, "id": i, "slug": f"fallback-{i}", "fallback_endpoint_id": i + 1, **fields}

    def stream(self):
        return tenant_proxy.tenant_stream_completion(1, "prod", self.messages, user_id=2, metadata=self.metadata)

    async def call(self, streamed=False):
        if streamed:
            return [chunk async for chunk in self.stream()]
        return await tenant_proxy.tenant_chat_completion(1, "prod", self.messages, user_id=2, metadata=self.metadata)

    async def settled(self):
        await detached.wait_for_stream_accounting()

    def the_original(self):
        assert len(self.originals) == 1
        outcome, prompt, messages, values = self.originals[0]
        assert messages == SENT
        return outcome, prompt, values

    def the_row(self):
        assert len(self.rows) == 1
        return _read(self.rows[0])


def _read(row):
    row = dict(row)
    assert isinstance(row.pop("latency_ms"), int)
    row["metadata"] = json.loads(row["metadata"])
    row["request_messages"] = json.loads(row["request_messages"]) if row["request_messages"] else None
    return row


@pytest.fixture
async def gateway(monkeypatch):
    yield Gateway(monkeypatch)
    await detached.wait_for_stream_accounting()


either_way = pytest.mark.parametrize("streamed", [False, True], ids=["plain", "stream"])


# ─── Every way a call ends ───────────────────────────────────────────────────

async def _answered(gateway):
    assert await gateway.call() == ANSWER


async def _failure(gateway):
    gateway.provider(failures=1)
    with pytest.raises(HTTPException) as refused:
        await gateway.call()
    assert (refused.value.status_code, refused.value.detail) == (502, ERROR)


async def _fallbacks(gateway):
    gateway.add_fallbacks()
    gateway.provider(failures=3)
    assert await gateway.call() == ANSWER


async def _all_fail(gateway):
    gateway.add_fallbacks()
    gateway.provider(failures=4)
    with pytest.raises(HTTPException):
        await gateway.call()


async def _cancelled(gateway):
    gateway.provider(then=_hang)
    await _cancel_after(gateway.call(), 0.03)


async def _cancel_after(call, seconds):
    task = asyncio.ensure_future(call)
    await asyncio.sleep(seconds)
    task.cancel()
    with pytest.raises(asyncio.CancelledError):
        await task


async def _stream_end(gateway):
    assert await gateway.call(True) == STREAM


async def _stream_failure(gateway):
    gateway.provider(CHUNK, then=_fail)
    with pytest.raises(HTTPException) as refused:
        await gateway.call(True)
    assert refused.value.detail == ERROR


async def _stream_fallbacks(gateway):
    gateway.add_fallbacks()
    gateway.provider(failures=3)
    assert await gateway.call(True) == STREAM


async def _stream_all_fail(gateway):
    gateway.add_fallbacks()
    gateway.provider(failures=4)
    with pytest.raises(HTTPException):
        await gateway.call(True)


async def _leaves_mid_stream(gateway):
    gateway.provider(CHUNK, then=_hang)
    await _cancel_after(gateway.call(True), 0.03)


async def _leaves_before_the_first_chunk(gateway):
    gateway.provider(then=_hang)
    await _cancel_after(gateway.call(True), 0.03)


async def _closes_the_stream(gateway):
    stream = gateway.stream()
    assert await stream.__anext__() == CHUNK
    await stream.aclose()


async def _closes_after_the_cost(gateway):
    stream = gateway.stream()
    assert [await stream.__anext__(), await stream.__anext__()] == [CHUNK, COST]
    await stream.aclose()


ROW = {
    "org_id": 1, "endpoint_id": 7, "user_id": 2, "provider": "openai", "model": "gpt-4o",
    "status_code": 200, "metadata": METADATA, "request_messages": [SYSTEM, *SCANNED],
    "response_text": None, "error_message": None,
}
FINISHED = {**ROW, **TOKENS, "cost_usd": 0.001}
ANSWERED = {**FINISHED, "model": "gpt-4o-1", "response_text": f"Dear {NAME}"}
FAILED = {**ROW, **NO_TOKENS, "cost_usd": 0.0, "status_code": 500, "metadata": {}, "error_message": ERROR}
ABORTED = {
    **ROW, "prompt_tokens": 40, "completion_tokens": 2, "total_tokens": 42, "cost_usd": 0.002,
    "metadata": {**METADATA, "client_aborted": True},
}


def _four(last):
    return [{**row, "endpoint_id": i} for i, row in zip((7, 8, 9, 10), (FAILED, FAILED, FAILED, last))]


ENDS = {
    "answered": (_answered, [ANSWERED]),
    "provider failure": (_failure, [FAILED]),
    "three fallbacks": (_fallbacks, _four(ANSWERED)),
    "every fallback fails": (_all_fail, _four(FAILED)),
    "cancelled": (_cancelled, [{
        **ROW, **NO_TOKENS, "cost_usd": ESTIMATE,
        "metadata": {**METADATA, "client_aborted": True, "cost_estimated": True},
    }]),
    "stream end": (_stream_end, [FINISHED]),
    "stream failure": (_stream_failure, [FAILED]),
    "stream, three fallbacks": (_stream_fallbacks, _four(FINISHED)),
    "stream, every fallback fails": (_stream_all_fail, _four(FAILED)),
    "client leaves mid-stream": (_leaves_mid_stream, [ABORTED]),
    "client leaves before the first chunk": (_leaves_before_the_first_chunk, [ABORTED]),
    "client closes the stream": (_closes_the_stream, [ABORTED]),
    "client closes the stream after its cost": (_closes_after_the_cost, [FINISHED]),
}
every_end = pytest.mark.parametrize("end, expected", ENDS.values(), ids=ENDS)


@every_end
async def test_with_the_store_off_the_spend_rows_are_what_they_were(gateway, end, expected):
    """Every parameter of every row: this test passes on the code from before the store."""
    gateway.settings = STORE_OFF
    await end(gateway)
    await gateway.settled()
    assert [_read(row) for row in gateway.rows] == expected
    assert gateway.budget == [(ESTIMATE, row["cost_usd"]) for row in expected]
    assert gateway.originals == [] and gateway.redactions == []


@every_end
async def test_every_end_stores_one_original_and_its_reference_on_every_row(gateway, end, expected):
    await end(gateway)
    await gateway.settled()
    outcome, prompt, _values = gateway.the_original()
    assert outcome == "allowed"
    rows = []
    for row in expected:
        metadata = {**row["metadata"], "raw_prompt_ref": str(prompt.ref)}
        if "contact" in metadata:
            metadata["contact"] = "<PERSON>"
        rows.append({
            **row, "metadata": metadata, "request_messages": [SYSTEM, *REDACTED],
            "error_message": row["error_message"] and "provider refused <PERSON>",
        })
    assert [_read(row) for row in gateway.rows] == rows
    assert gateway.budget == [(ESTIMATE, row["cost_usd"]) for row in expected]
    # The model gets the text as the guardrails left it
    assert gateway.sent == [[SYSTEM, *SCANNED]] * len(expected)


async def test_the_original_names_its_call(gateway):
    await gateway.call()
    _outcome, prompt, values = gateway.the_original()
    assert (prompt.organization_id, prompt.source, prompt.endpoint_id, prompt.model) == (1, "app", 7, "gpt-4o")
    assert (prompt.virtual_key_id, prompt.user_id, prompt.agent_run_id) == (None, 2, None)
    assert values is None  # the endpoint has no prompt


@either_way
async def test_the_original_is_handed_over_before_the_provider_can_change_it(gateway, streamed):
    gateway.messages = [{"role": "user", "content": [{"type": "text", "text": "hello"}]}]
    sent = copy.deepcopy(gateway.messages)
    await gateway.call(streamed)
    assert [messages for _outcome, _prompt, messages, _values in gateway.originals] == [sent]


# ─── Prompt templates ────────────────────────────────────────────────────────

TEMPLATE = [{"role": "system", "content": "Answer {{customer}} politely"}]


@either_way
async def test_the_original_holds_the_values_that_filled_the_template(gateway, streamed):
    gateway.endpoint["prompt_id"] = 9
    gateway.templates[9] = TEMPLATE
    gateway.metadata = {"customer": f"{NAME} 4111", "team": "sales"}
    await gateway.call(streamed)
    assert gateway.the_original()[2] == {"customer": f"{NAME} 4111"}
    assert gateway.sent[0][0]["content"] == f"Answer {NAME} <CARD> politely"
    row = gateway.the_row()
    assert row["request_messages"][0]["content"] == "Answer <PERSON> <CARD> politely"
    assert row["metadata"].keys() == {"team", "raw_prompt_ref"}


@either_way
async def test_without_a_template_the_original_holds_all_of_the_metadata(gateway, streamed):
    gateway.endpoint["prompt_id"] = 9
    await gateway.call(streamed)
    assert gateway.the_original()[2] == METADATA
    assert gateway.the_row()["metadata"].keys() == {"raw_prompt_ref"}


@either_way
@pytest.mark.parametrize("blocked, values", [
    ("4111", METADATA),  # a message, before the template is read
    ("politely", {"contact": NAME}),  # a value, where it stands in the template
], ids=["message", "template value"])
async def test_a_refused_call_is_stored_as_blocked(gateway, streamed, blocked, values):
    error = HTTPException(status_code=400, detail="Request blocked by guardrail: PII")

    async def run_guardrails(_org_id, messages, _endpoint_id, **_kwargs):
        if any(blocked in m["content"] for m in messages):
            raise error
        return messages

    gateway.endpoint["prompt_id"] = 9
    gateway.templates[9] = [{"role": "system", "content": "Answer {{contact}} politely"}]
    gateway.patch.setattr(tenant_proxy, "run_guardrails", run_guardrails)
    with pytest.raises(HTTPException) as refused:
        await gateway.call(streamed)
    assert refused.value is error
    outcome, _prompt, kept = gateway.the_original()
    assert (outcome, kept) == ("blocked", values)
    assert gateway.rows == [] and gateway.budget == [] and gateway.redactions == []


async def test_metadata_that_is_no_object_does_not_break_the_call(gateway):
    gateway.endpoint["prompt_id"] = 9
    gateway.metadata = ["x"]
    await gateway.call()
    assert gateway.the_original()[2] is None
    assert gateway.the_row()["metadata"].keys() == {"raw_prompt_ref"}


# ─── The guardrails are not reached, or the call ends after them ─────────────

@either_way
async def test_a_client_gone_during_the_scan_leaves_nothing(gateway, streamed):
    gateway.patch.setattr(tenant_proxy, "run_guardrails", lambda *_args, **_kwargs: _hang())
    await _cancel_after(gateway.call(streamed), 0.02)
    assert gateway.originals == [] and gateway.rows == [] and gateway.budget == []


@either_way
async def test_a_call_over_the_rate_limit_is_not_stored(gateway, streamed):
    async def refuse(*_args):
        return False

    gateway.endpoint["rate_limit_rpm"] = 1
    gateway.patch.setattr(tenant_proxy, "check_rate_limit", refuse)
    with pytest.raises(HTTPException) as refused:
        await gateway.call(streamed)
    assert refused.value.status_code == 429
    assert gateway.originals == []


@either_way
async def test_a_call_over_the_budget_was_still_allowed(gateway, streamed):
    async def refuse(*_args):
        return False

    gateway.patch.setattr(tenant_proxy, "check_org_budget", refuse)
    with pytest.raises(HTTPException) as refused:
        await gateway.call(streamed)
    assert refused.value.status_code == 429
    assert gateway.the_original()[0] == "allowed"
    assert gateway.rows == [] and gateway.budget == [] and gateway.redactions == []


# ─── The reference and the switches ──────────────────────────────────────────

@either_way
@pytest.mark.parametrize("settings", [STORE_ON, STORE_OFF], ids=["on", "off"])
@pytest.mark.parametrize("key", ["raw_prompt_ref", "raw_prompt_\x00ref"])
async def test_nobody_but_the_gateway_sets_the_reference(gateway, settings, key, streamed):
    gateway.settings = settings
    gateway.metadata = {key: "from the caller", "team": "sales"}
    await gateway.call(streamed)
    expected = {"team": "sales"}
    if settings is STORE_ON:
        expected["raw_prompt_ref"] = str(gateway.the_original()[1].ref)
    assert gateway.the_row()["metadata"] == expected
    assert "from the caller" not in gateway.rows[0]["metadata"]


async def test_with_the_bodies_off_the_original_is_stored_and_no_message_redacted(gateway):
    gateway.settings = {**STORE_ON, "log_request_body": False}
    await gateway.call()
    row = gateway.the_row()
    assert row["request_messages"] is None
    assert row["metadata"]["raw_prompt_ref"] == str(gateway.the_original()[1].ref)
    assert sorted(gateway.redactions) == [NAME, "sales"]  # the metadata


@pytest.mark.parametrize("settings", [{}, None], ids=["empty", "no row"])
async def test_an_organization_without_settings_logs_no_text(gateway, settings):
    async def config(_org_id):
        return [], {}

    gateway.settings = settings
    gateway.patch.setattr(tenant_proxy, "get_guardrail_config", config)
    await gateway.call()
    row = gateway.the_row()
    assert (row["request_messages"], row["response_text"], row["metadata"]) == (None, None, METADATA)


async def test_a_store_switched_on_during_a_call_keeps_no_masked_original(gateway):
    """A fallback starts from masked messages, so the call stays without one."""
    async def switch_on(**_kwargs):
        gateway.settings = STORE_ON
        gateway.provider()
        raise RuntimeError("down")

    gateway.settings = STORE_OFF
    gateway.add_fallbacks(1)
    gateway.provider(then=switch_on)
    await gateway.call()
    assert gateway.originals == [] and len(gateway.rows) == 2


async def test_without_the_key_the_log_stays_redacted_and_the_prompt_is_counted(gateway, monkeypatch):
    monkeypatch.setattr(raw_prompt_writer, "store", REAL_STORE)
    monkeypatch.setattr(raw_prompt_crypto, "key_problem", lambda: "is not set")
    writer = raw_prompt_writer._Writer()
    monkeypatch.setattr(writer, "work", lambda _lane: None)  # no database
    monkeypatch.setattr(raw_prompt_writer, "_writer", writer)
    await gateway.call()
    row = gateway.the_row()
    assert row["request_messages"] == [SYSTEM, *REDACTED]
    assert row["metadata"]["raw_prompt_ref"]
    assert writer.lanes[1].not_stored == 1


# ─── Redacted first, then cut ────────────────────────────────────────────────

async def test_every_message_is_redacted_and_the_last_three_are_logged(gateway):
    gateway.messages = [{"role": "user", "content": f"{i} {NAME}"} for i in range(5)]
    await gateway.call()
    assert set(gateway.redactions) >= {f"{i} {NAME}" for i in range(5)}
    assert [m["content"] for m in gateway.the_row()["request_messages"]] == [f"{i} <PERSON>" for i in (2, 3, 4)]


@pytest.mark.parametrize("written", ["<ENTITY_TYPE>", "[a hidden ENTITY_TYPE here]"])
@pytest.mark.parametrize("space", [" ", "\u3042"], ids=["words", "no spaces"])
@pytest.mark.parametrize("place", [1638, 3000 - 350], ids=["head", "tail"])
async def test_the_cut_does_not_split_a_placeholder(gateway, monkeypatch, written, space, place):
    """A placeholder over each border of what is left out, at each offset."""
    placeholder = written.replace("ENTITY_TYPE", "PERSON")
    gateway.settings = {**STORE_ON, "pii_replacement_format": written}
    filler = ("word" + space) * 700
    for offset in range(len(placeholder) + 1):
        begin = place - offset
        content = filler[:begin] + placeholder
        content += filler[:3000 - len(content)]
        gateway.messages = [{"role": "user", "content": content}]
        gateway.rows.clear()
        await gateway.call()
        logged = gateway.the_row()["request_messages"][-1]["content"]
        assert len(logged) <= 2048
        assert len(logged) > 2048 - 100 - 60 - len(placeholder)
        assert logged.count("PERSON") == logged.count(placeholder)
        head, skipped, tail = logged.split(" ... ")
        assert content.startswith(head) and content.endswith(tail)
        assert skipped == f"(truncated {len(content) - len(head) - len(tail)} chars)"


async def test_a_name_over_the_border_of_the_cut_is_redacted(gateway):
    content = "x" * 1635 + f" {NAME} " + "y" * 2000
    gateway.messages = [{"role": "user", "content": content}]
    await gateway.call()
    assert "Joan" not in gateway.rows[0]["request_messages"]


@either_way
async def test_an_error_is_redacted_before_it_is_cut(gateway, streamed):
    async def fail(**_kwargs):
        raise RuntimeError("e" * 495 + " " + NAME + " z" * 100)

    gateway.provider(then=fail)
    with pytest.raises(HTTPException) as refused:
        await gateway.call(streamed)
    assert NAME in refused.value.detail  # the answer is what it was
    message = gateway.the_row()["error_message"]
    assert "Joan" not in message and len(message) <= 500


async def test_a_message_that_became_one_text_is_logged_as_it_is(gateway):
    gateway.endpoint["system_prompt"] = None
    gateway.patch.setattr(tenant_proxy, "run_guardrails", _unchanged)
    gateway.messages = [{"role": "user", "content": "hi"}]

    async def messages(_self):
        return ["not an object", {"role": "user", "content": "hi"}]

    gateway.metadata = None
    gateway.patch.setattr(log_redaction.PendingRedaction, "messages", messages)
    await gateway.call()
    assert gateway.the_row()["request_messages"] == ["not an object", {"role": "user", "content": "hi"}]


async def _unchanged(_org_id, messages, _endpoint_id, **_kwargs):
    return messages


# ─── Waiting for the redaction ───────────────────────────────────────────────

@either_way
async def test_the_row_and_the_budget_wait_for_the_redaction(gateway, streamed):
    gateway.redaction_ready.clear()
    call = asyncio.ensure_future(gateway.call(streamed))
    await asyncio.sleep(0.05)
    assert not call.done() and gateway.rows == [] and gateway.budget == []
    gateway.redaction_ready.set()
    await asyncio.wait_for(call, 1)
    assert gateway.the_row()["request_messages"] == [SYSTEM, *REDACTED]
    assert gateway.budget == [(ESTIMATE, 0.001)]


@either_way
@pytest.mark.parametrize("failures", [0, 1])
async def test_a_redaction_that_takes_too_long_leaves_the_marker(gateway, monkeypatch, streamed, failures):
    """Messages, metadata and error are waited for together."""
    monkeypatch.setattr(log_redaction, "GRACE_SECONDS", 0.2)
    gateway.redaction_ready.clear()
    gateway.provider(failures=failures)
    started = time.monotonic()
    try:
        await gateway.call(streamed)
    except HTTPException:
        pass
    assert time.monotonic() - started < 0.38
    row = gateway.the_row()
    assert [message["content"] for message in row["request_messages"]] == [MARKER] * 3
    assert NAME not in json.dumps([row["metadata"], row["error_message"]])
    assert row["error_message"] == (MARKER if failures else None)
    assert row["metadata"]["raw_prompt_ref"] == str(gateway.the_original()[1].ref)
    assert len(gateway.budget) == 1


@either_way
@pytest.mark.parametrize("failures", [0, 1])
@pytest.mark.parametrize("error", [RuntimeError(NAME), asyncio.CancelledError()], ids=["error", "cancelled"])
async def test_a_redaction_that_fails_does_not_lose_the_row(gateway, monkeypatch, streamed, failures, error):
    async def messages(_self):
        raise error

    monkeypatch.setattr(log_redaction.PendingRedaction, "messages", messages)
    gateway.provider(failures=failures)
    try:
        await gateway.call(streamed)
    except HTTPException:
        pass
    row = gateway.the_row()
    ref = str(gateway.the_original()[1].ref)
    assert row["request_messages"] == MARKER
    assert row["error_message"] == (MARKER if failures else None)
    assert row["metadata"] == ({"raw_prompt_ref": ref} if failures else {MARKER: MARKER, "raw_prompt_ref": ref})
    assert len(gateway.budget) == 1


@either_way
async def test_a_cancelled_wait_does_not_lose_the_row(gateway, streamed):
    gateway.redaction_ready.clear()
    call = asyncio.ensure_future(gateway.call(streamed))
    await asyncio.sleep(0.05)
    (waiting,) = detached._stream_accounting
    waiting.cancel()
    await call
    assert gateway.the_row()["request_messages"] == MARKER
    assert gateway.budget == [(ESTIMATE, 0.001)]


@either_way
async def test_a_client_that_leaves_while_its_call_waits_does_not_lose_the_row(gateway, streamed):
    gateway.redaction_ready.clear()
    await _cancel_after(gateway.call(streamed), 0.05)
    assert await detached.wait_for_stream_accounting(timeout=0.02) is False  # the shutdown waits for it
    gateway.redaction_ready.set()
    await gateway.settled()
    assert gateway.the_row()["request_messages"] == [SYSTEM, *REDACTED]
    assert gateway.budget == [(ESTIMATE, 0.001)]


# ─── Text PostgreSQL refuses ─────────────────────────────────────────────────

@pytest.mark.parametrize("settings", [STORE_ON, STORE_OFF], ids=["on", "off"])
async def test_text_the_database_refuses_is_cleaned(gateway, settings):
    bad = "a\x00b\ud83dc"
    gateway.settings = settings
    gateway.messages = [{"role": "user", "content": bad}]
    gateway.metadata = {"team": bad, "score": float("nan")}

    async def fail(**_kwargs):
        raise RuntimeError(bad)

    async def chat(**_kwargs):
        return {**ANSWER, "model": bad, "choices": [{"message": {"content": bad}}]}

    gateway.patch.setattr(tenant_proxy, "chat_completion", chat)
    await gateway.call()
    gateway.patch.setattr(tenant_proxy, "chat_completion", fail)
    with pytest.raises(HTTPException):
        await gateway.call()
    answered, failed = gateway.rows
    assert (answered["model"], answered["response_text"], failed["error_message"]) == ("ab?c",) * 3
    for row in gateway.rows:
        for value in row.values():
            if isinstance(value, str):
                assert "\x00" not in value and "\\u0000" not in value and "\\ud83d" not in value
                value.encode("utf-8")
    assert json.loads(answered["metadata"])["team"] == "ab?c"
    assert json.loads(answered["request_messages"])[-1]["content"] == "ab?c"
    assert "NaN" not in answered["metadata"]


async def test_a_row_the_database_refuses_is_logged_without_its_text(gateway, caplog):
    @asynccontextmanager
    async def get_db():
        raise RuntimeError(NAME)
        yield

    gateway.patch.setattr(tenant_proxy, "get_db", get_db)
    await gateway.call()
    assert "Failed to log spend: RuntimeError" in caplog.text
    assert NAME not in caplog.text
    assert gateway.budget == [(ESTIMATE, 0.001)]
