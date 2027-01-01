"""Guardrail rules on the answers of /v1/messages, streamed and not.

The real LiteLLM and a provider on this machine; the database, Redis and the
budget are fakes. The wait before a collected stream says something is patched,
so nothing sleeps for real."""

import asyncio
import json
import logging
import os
import sys
import time
from contextlib import asynccontextmanager
from random import Random

import pytest
from messages_test_support import (  # noqa: F401 (the fixtures)
    ANSWER, BEGIN, COST, END, STREAM, TEXT, TOOL, USAGE, event, failure, gateway, provider,
)
from stream_test_support import random_pieces

sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "src"))

import routers.messages as messages  # noqa: E402
from config import settings as app_settings  # noqa: E402
from services import answer_scan, collected_stream, detached, messages_service, proxy_service  # noqa: E402
from services.answer_scan import scanner_for  # noqa: E402
from utils.messages_format import StreamedAnswer  # noqa: E402

WORD = "SECRETWORD"
MASK = "[REDACTED]"
CARD_RULE = {"id": 2, "guardrail_type": "pii", "name": "Card numbers", "scope": "output", "action": "mask",
             "config": {"entities": {"CREDIT_CARD": "mask"}}}
REFUSAL = "Response blocked by guardrail: content_filter: word detected"
NOT_CHECKED = "Response blocked by guardrail: the answer could not be checked"
REFUSED = {"type": "error", "error": {"type": "invalid_request_error", "message": REFUSAL}}
STREAM_FAILED = {"type": "error", "error": {"type": "api_error", "message": "LLM provider request failed"}}
COMMENT = b": checking\n\n"
either_way = pytest.mark.parametrize("stream", [False, True])
# The same route without a rule for answers
no_rule = pytest.mark.parametrize("rules", [[], ["input"]], ids=["no rule", "a rule for prompts"])


def _rule(action="mask", scope="output"):
    return {"id": 1, "guardrail_type": "content_filter", "name": "word", "scope": scope,
            "config": {"type": "keyword", "pattern": WORD}, "action": action}


@pytest.fixture(autouse=True)
def detections(monkeypatch):
    """Where detections are logged: nowhere."""
    class Session:
        async def execute(self, *_args):
            pass

        async def commit(self):
            pass

    @asynccontextmanager
    async def get_db():
        yield Session()

    monkeypatch.setattr(proxy_service, "get_db", get_db)


@pytest.fixture
def masking(gateway):
    gateway.rules = [_rule("mask")]
    return gateway


@pytest.fixture
def blocking(gateway):
    gateway.rules = [_rule("block")]
    return gateway


@pytest.fixture
def no_wait(monkeypatch):
    """The provider is asked once the signs of life have begun, however fast it is."""
    begun, wait_for, send = asyncio.Event(), collected_stream._wait_for, messages_service.send

    def waits(*args):
        begun.set()
        return wait_for(*args)

    async def sends(*args, **kwargs):
        await begun.wait()
        return await send(*args, **kwargs)

    monkeypatch.setattr(collected_stream, "CHECK_WAIT_SECONDS", 0)
    monkeypatch.setattr(collected_stream, "_wait_for", waits)
    monkeypatch.setattr(messages_service, "send", sends)


def _settled_once(gateway):
    """The only row, when the whole reservation was settled with its cost."""
    [row] = gateway.rows
    assert gateway.budget == [(gateway.reserved[0][0], row["cost_usd"])]
    assert gateway.released == []
    return row


def _assert_blocked(gateway):
    row = _settled_once(gateway)
    assert row["status_code"] == 400 and row["metadata"]["response_blocked"] is True
    assert row["response_text"] is None
    assert row["cost_usd"] == pytest.approx(COST) and row["completion_tokens"] == 20


def _events(body: bytes) -> list:
    return [json.loads(line[6:]) for line in body.split(b"\n") if line.startswith(b"data: ")]


def _read(raw: bytes) -> StreamedAnswer:
    answer = StreamedAnswer(whole=True)
    answer.feed(raw)
    answer.rest()
    return answer


def _full_blocks(raw: bytes) -> list:
    return _read(raw).message()["content"]


def _rewritten(raw: bytes, blocks: list) -> bytes:
    answer = _read(raw)
    answer.message()
    return answer.rewritten(blocks)


def _start(index, **block):
    return event("content_block_start", index=index, content_block=block)


def _delta(index, **delta):
    return event("content_block_delta", index=index, delta=delta)


def _stop(index, **fields):
    return event("content_block_stop", index=index, **fields)


def _text(*parts, index=0):
    return [_start(index, type="text", text=""), *(_delta(index, type="text_delta", text=p) for p in parts), _stop(index)]


def _tool(*parts, index=1, **fields):
    return [_start(index, type="tool_use", id="toolu_1", name="Bash", input={}, **fields),
            *(_delta(index, type="input_json_delta", partial_json=p) for p in parts), _stop(index)]


def _answer(*blocks, **fields):
    return {**ANSWER, "content": list(blocks), **fields}


CALLER = {"type": "code_execution_20260120", "tool_id": "srvtoolu_1"}
CITATION = {"type": "char_location", "cited_text": "a source", "document_index": 0, "document_title": "T",
            "start_char_index": 0, "end_char_index": 8}
# Everything a stream of the format is known to hold
RICH = [
    BEGIN,
    event("ping"),
    _start(0, type="thinking", thinking="", signature=""),
    _delta(0, type="thinking_delta", thinking="The user ", estimated_tokens=None),
    _delta(0, type="thinking_delta", thinking="wants it", estimated_tokens=50),
    _delta(0, type="signature_delta", signature="EqQBsig=="),
    _stop(0),
    _start(1, type="redacted_thinking", data="EmwKAhgB"),
    _stop(1),
    _start(2, type="text", text="", citations=[]),
    _delta(2, type="citations_delta", citation=CITATION),
    _delta(2, type="text_delta", text="Dear "),
    event("ping"),
    _delta(2, type="text_delta", text="cafe\u0301 \U0001f600"),
    _stop(2),
    _start(3, type="server_tool_use", id="srvtoolu_1", name="web_search", input={}, caller={"type": "direct"}),
    _delta(3, type="input_json_delta", partial_json=""),
    _delta(3, type="input_json_delta", partial_json='{"query": "x"}'),
    _stop(3),
    _start(4, type="tool_use", id="toolu_1", name="Bash", input={}, caller=CALLER),
    _delta(4, type="input_json_delta", partial_json='{"command": "l'),
    _delta(4, type="input_json_delta", partial_json='s", "n": 1.50}'),
    _stop(4),
    _start(5, type="compaction", content=None, encrypted_content=None),
    _delta(5, type="compaction_delta", content="So far", encrypted_content="opaque"),
    _stop(5),
    event("message_delta", delta={"stop_reason": "tool_use", "stop_sequence": None, "container": {"id": "container_1", "expires_at": "2026-01-01T00:00:00Z"}},
          usage={"output_tokens": 20}, context_management={"applied_edits": []}),
    event("message_stop"),
]
RICH_BLOCKS = [
    {"type": "thinking", "thinking": "The user wants it", "signature": "EqQBsig=="},
    {"type": "redacted_thinking", "data": "EmwKAhgB"},
    {"type": "text", "text": "Dear cafe\u0301 \U0001f600", "citations": [CITATION]},
    {"type": "server_tool_use", "id": "srvtoolu_1", "name": "web_search", "input": {"query": "x"}, "caller": {"type": "direct"}},
    {"type": "tool_use", "id": "toolu_1", "name": "Bash", "input": {"command": "ls", "n": 1.5}, "caller": CALLER},
    {"type": "compaction", "content": "So far", "encrypted_content": "opaque"},
]


# ─── Reading and writing a stream ────────────────────────────────────────────


def test_the_blocks_of_a_stream_are_those_of_an_unstreamed_answer():
    assert _full_blocks(b"".join(RICH)) == RICH_BLOCKS


def test_a_rewritten_stream_spells_out_its_blocks():
    blocks = json.loads(json.dumps(RICH_BLOCKS).replace("The user wants it", "").replace("ls", MASK))
    blocks[2]["text"], blocks[2]["citations"] = MASK, []
    raw = _rewritten(b"".join(RICH), blocks)
    assert _full_blocks(raw) == blocks
    sent = _events(raw)
    assert sent[0] == _events(BEGIN)[0]
    assert sent[-2:] == [
        {"type": "message_delta", "delta": {"stop_reason": "tool_use", "stop_sequence": None}, "usage": {"output_tokens": 20}},
        {"type": "message_stop"},
    ]
    for index in range(len(blocks)):
        kinds = [e["type"] for e in sent if e.get("index") == index]
        assert kinds[0] == "content_block_start" and kinds[-1] == "content_block_stop"
        assert set(kinds[1:-1]) <= {"content_block_delta"}


def test_a_rewritten_stream_is_read_by_the_log_like_any_other():
    answer = StreamedAnswer()
    answer.feed(_rewritten(b"".join(STREAM), ANSWER["content"]))
    assert answer.begun and answer.counted and answer.completed and answer.model == ANSWER["model"]
    assert answer.usage == ANSWER["usage"]
    assert json.loads(answer.blocks()[1]["input"]) == {"command": "ls"}


def test_an_index_that_is_used_again_is_a_block_of_its_own():
    """A block the provider gave up is followed by one with the same index."""
    raw = b"".join([
        BEGIN, _start(0, type="text", text=""), _delta(0, type="text_delta", text="one"), _stop(0, incomplete=True),
        _start(0, type="fallback", reason="x"), _stop(0), *_text("two", index=1), *END,
    ])
    blocks = [{"type": "text", "text": "one"}, {"type": "fallback", "reason": "x"}, {"type": "text", "text": "two"}]
    assert _full_blocks(raw) == blocks
    again = _rewritten(raw, blocks)
    assert _full_blocks(again) == blocks
    stops = [e for e in _events(again) if e["type"] == "content_block_stop"]
    assert [(s["index"], s.get("incomplete")) for s in stops] == [(0, True), (0, None), (1, None)]


@pytest.mark.parametrize("raw", ['{"a": "cut', '{"a": 1, "a": 2}', "[" * 5000])
def test_an_input_that_is_no_plain_object_stays_as_it_was_written(raw):
    stream = b"".join([BEGIN, *_tool(raw), *END])
    [block] = _full_blocks(stream)
    assert block["input"] == raw
    assert _full_blocks(_rewritten(stream, [block])) == [block]


def test_a_tool_call_that_no_rule_changed_keeps_its_input_as_the_model_wrote_it():
    raw = '{"a": 0.12345678901234567890, "b": 1.50, "c":"\\u00e9"}'
    stream = b"".join([BEGIN, *_text(WORD), *_tool(raw[:9], raw[9:]), *_tool("{}", index=2), *_tool('{"d": "x"}', index=3), *END])
    blocks = json.loads(json.dumps(_full_blocks(stream)))
    blocks[0]["text"], blocks[3]["input"] = MASK, {"d": MASK}
    written = [e["delta"]["partial_json"] for e in _events(_rewritten(stream, blocks)) if "partial_json" in e.get("delta", {})]
    assert written == [raw, "{}", json.dumps({"d": MASK})]


def test_a_long_answer_is_joined_in_linear_time():
    def seconds(count):
        answer = _read(b"".join([BEGIN, *_text(*["some words " * 40] * count), *END]))
        taken = []
        for _ in range(3):
            started = time.perf_counter()
            answer.message()
            taken.append(time.perf_counter() - started)
        return min(taken)

    seconds(100)
    assert seconds(16000) < 20 * seconds(2000)  # 8 times as long


# ─── What the caller gets ────────────────────────────────────────────────────


@either_way
async def test_a_masked_answer_is_what_is_sent_and_logged(masking, provider, stream):
    provider.answers = [[BEGIN, *_text("a SECRET", "WORD b"), *_tool('{"command": "SEC', 'RETWORD"}'), *END] if stream
                        else _answer({"type": "text", "text": f"a {WORD} b"},
                                     {"type": "tool_use", "id": "toolu_1", "name": "Bash", "input": {"command": WORD}})]
    response = await masking.post(stream=stream)
    assert response.status_code == 200
    blocks = _full_blocks(response.content) if stream else response.json()["content"]
    assert blocks == [{"type": "text", "text": f"a {MASK} b"},
                      {"type": "tool_use", "id": "toolu_1", "name": "Bash", "input": {"command": MASK}}]
    row = _settled_once(masking)
    assert row["cost_usd"] == pytest.approx(COST) and row["completion_tokens"] == 20
    assert "response_blocked" not in row["metadata"] and "status_code" not in row
    logged = json.loads(row["response_text"])
    assert logged["content"] == f"a {MASK} b"
    assert json.loads(logged["tool_calls"][0]["function"]["arguments"]) == {"command": MASK}
    assert WORD not in str(row)


@either_way
async def test_a_blocked_answer_is_charged_and_kept_nowhere(blocking, provider, caplog, stream):
    provider.answers = [[BEGIN, *_text("a SECRET", "WORD b"), *END] if stream else _answer({"type": "text", "text": WORD})]
    with caplog.at_level(logging.DEBUG, "uvicorn"):
        response = await blocking.post(stream=stream)
    assert response.status_code == 400 and response.json() == REFUSED
    _assert_blocked(blocking)
    assert "SECRET" not in caplog.text


async def test_a_clean_answer_is_replayed_byte_for_byte(blocking, provider):
    provider.answers = [RICH]
    response = await blocking.post(stream=True)
    assert response.headers["content-type"].startswith("text/event-stream")
    assert response.content == b"".join(RICH)
    row = _settled_once(blocking)
    assert row["cost_usd"] == pytest.approx(COST) and row["model"] == ANSWER["model"]
    assert json.loads(row["response_text"])["content"] == "Dear cafe\u0301 \U0001f600"


async def test_a_clean_unstreamed_answer_is_as_it_came(blocking, provider):
    provider.answers = [_answer(*RICH_BLOCKS, container={"id": f"container_{WORD}", "expires_at": "2026"}, stop_details=None)]
    response = await blocking.post()
    assert response.json() == provider.answers[0]
    _settled_once(blocking)


@either_way
async def test_an_answer_without_blocks_passes(blocking, provider, stream):
    provider.answers = [[BEGIN, *END] if stream else _answer()]
    response = await blocking.post(stream=stream)
    assert response.status_code == 200
    assert response.content == b"".join([BEGIN, *END]) if stream else response.json()["content"] == []
    row = _settled_once(blocking)
    assert row["cost_usd"] == pytest.approx(COST) and "status_code" not in row


@either_way
async def test_masked_thinking_goes_and_its_signature_stays(masking, provider, stream):
    block = {"type": "thinking", "thinking": f"the {WORD}", "signature": "sig=="}
    provider.answers = [[
        BEGIN, _start(0, type="thinking", thinking="", signature=""), _delta(0, type="thinking_delta", thinking="the SECRET"),
        _delta(0, type="thinking_delta", thinking="WORD"), _delta(0, type="signature_delta", signature="sig=="), _stop(0),
        *_text("fine", index=1), *END,
    ] if stream else _answer(block, {"type": "text", "text": "fine"})]
    response = await masking.post(stream=stream)
    blocks = _full_blocks(response.content) if stream else response.json()["content"]
    assert blocks == [{**block, "thinking": ""}, {"type": "text", "text": "fine"}]


@no_rule
async def test_without_a_rule_for_answers_a_stream_stays_live(gateway, provider, rules, monkeypatch):
    """The provider never ends it, and its first events are there."""
    gateway.rules = [_rule("block", scope) for scope in rules]
    monkeypatch.setattr(messages, "respond", None, raising=False)  # never collected
    provider.answers = [[BEGIN, *_text(WORD), "hang"]]
    caller = _Caller(leaves_after=WORD.encode())
    await caller.post(gateway)
    assert b"".join(caller.received).startswith(b"".join([BEGIN, *_text(WORD)[:2]]))
    assert await asyncio.to_thread(provider.closed.wait, 5)
    row = _settled_once(gateway)
    assert row["metadata"]["client_aborted"] is True and row["response_text"] == WORD


@no_rule
async def test_without_a_rule_for_answers_bytes_nobody_can_read_pass(gateway, provider, rules):
    gateway.rules = [_rule("block", scope) for scope in rules]
    odd = [BEGIN, b"data: {not json\n\n", event("new", text=WORD), *TEXT, *END]
    provider.answers = [odd]
    assert (await gateway.post(stream=True)).content == b"".join(odd)
    _settled_once(gateway)


# ─── Nothing gets past the check ─────────────────────────────────────────────


HIDDEN = {
    "an unknown event": [event("new_event", text=WORD)],
    "the name of an event": [f"event: {WORD}\ndata: {{\"type\": \"ping\"}}\n\n".encode()],
    "an event name that another replaces": [f"event: {WORD}\nevent: ping\ndata: {{\"type\": \"ping\"}}\n\n".encode()],
    "a comment": [f": {WORD}\n\n".encode()],
    "a line after a lone carriage return": [f": x\rdata: {{\"t\": \"{WORD}\"}}\n\n".encode()],
    "a ping": [event("ping", note=WORD)],
    "a field beside a delta": [_start(0, type="text", text=""),
                               event("content_block_delta", index=0, delta={"type": "text_delta", "text": ""}, note=WORD)],
    "a field of a delta": [_start(0, type="text", text=""), _delta(0, type="text_delta", text="", note=WORD)],
    "a delta of an unknown type": [_start(0, type="text", text=""), _delta(0, type="new_delta", words="SECRET"),
                                   _delta(0, type="new_delta", words="WORD")],
    "text for a block that is not checked": [_start(0, type="web_search_tool_result", tool_use_id="s", content=[]),
                                             _delta(0, type="text_delta", text=WORD)],
    "a field of a stop": [_start(0, type="text", text=""), _stop(0, note=WORD)],
    "a field of a start": [event("content_block_start", index=0, content_block={"type": "text", "text": ""}, note=WORD)],
    "the text a block starts with": [_start(0, type="text", text=WORD)],
    "a citation": [_start(0, type="text", text=""), _delta(0, type="citations_delta", citation={**CITATION, "cited_text": WORD})],
    "a compaction": [_start(0, type="compaction", content=None), _delta(0, type="compaction_delta", content=WORD)],
    "a new block": [_start(0, type="new_block", words=WORD)],
    "content that is no block": [event("message_delta", delta={"content": WORD}, usage={"output_tokens": 20})],
    "the name of a label in another place": [event("ping", model=WORD)],
}


@pytest.mark.parametrize("name", HIDDEN)
async def test_no_event_slips_through(gateway, provider, name):
    provider.answers = [[BEGIN, *HIDDEN[name], *END]]
    for action in ("block", "mask"):
        gateway.rules = [_rule(action)]
        response = await gateway.post(stream=True)
        refuses = action == "block" or name == "a compaction"
        assert response.status_code == (400 if refuses else 200)
        assert WORD.encode() not in response.content and b"SECRET" not in response.content


SUMMARIES = {
    "when it begins": [_start(0, type="compaction", content=f"We spoke of {WORD}", signature="SIGNED")],
    "in its deltas": [_start(0, type="compaction", content=None), _delta(0, type="compaction_delta", content="SECRET"),
                      _delta(0, type="compaction_delta", content="WORD")],
    "in a delta of tomorrow": [_start(0, type="compaction", content="So far"), _delta(0, type="new_delta", note=WORD)],
    "in pieces of tomorrow": [_start(0, type="compaction", content="So far"), _delta(0, type="new_delta", note="SECRET"),
                              _delta(0, type="new_delta", note="WORD")],
}


@pytest.mark.parametrize("action", ["mask", "block"])
@pytest.mark.parametrize("name", SUMMARIES)
async def test_a_match_in_a_summary_refuses_the_answer(gateway, provider, name, action):
    """Changed it would be refused by the provider when it comes back."""
    gateway.rules = [_rule(action)]
    provider.answers = [[BEGIN, *SUMMARIES[name], _stop(0), *END]]
    response = await gateway.post(stream=True)
    assert response.status_code == 400 and WORD not in response.text
    assert answer_scan.NOT_CHECKED not in response.text


@pytest.mark.parametrize("action", ["mask", "block"])
async def test_a_match_in_a_summary_that_needs_the_known_text_before_it_refuses_the_answer(gateway, provider, action):
    gateway.rules = [{**_rule(action), "config": {"type": "regex", "pattern": "(?<=order )SECRETWORD"}}]
    provider.answers = [[BEGIN, _start(0, type="compaction", content=None), _delta(0, type="compaction_delta", content="the order "),
                         _delta(0, type="new_delta", content=WORD), _stop(0), *END]]
    response = await gateway.post(stream=True)
    assert response.status_code == 400 and WORD not in response.text
    assert answer_scan.NOT_CHECKED not in response.text


async def test_a_summary_goes_out_as_it_came_beside_a_masked_text(gateway, provider):
    """Anthropic sends some whole when the block begins, without deltas, and a client reads
    them there only."""
    whole = [_start(0, type="compaction", content="So far", signature="SIGNED"), _stop(0)]
    pieces = [_start(1, type="compaction", content=None), _delta(1, type="compaction_delta", content="So "),
              _delta(1, type="compaction_delta", content="far", encrypted_content="opaque"),
              _delta(1, type="new_delta", seal="abc"), _stop(1)]
    gateway.rules = [_rule("mask")]
    provider.answers = [[BEGIN, *whole, *pieces, _start(2, type="text", text=""), _delta(2, type="text_delta", text=WORD), _stop(2), *END]]
    sent = (await gateway.post(stream=True)).content
    assert b"".join([*whole, *pieces]) in sent and WORD.encode() not in sent and MASK.encode() in sent


def _new_events(*parts, **fields):
    return [event("new_delta", text=part, **fields) for part in parts]


def _beside_deltas(*parts, **fields):
    return [_start(0, type="text", text=""), *(event(
        "content_block_delta", index=0, delta={"type": "text_delta", "text": "x"}, note=part, **fields) for part in parts), _stop(0)]


def _new_block(*parts, **fields):
    return [_start(0, type="new_block", words=parts[0], **fields),
            *(_delta(0, type="new_delta", words=part, **fields) for part in parts[1:]), _stop(0)]


def _object_in_a_delta(*parts, **fields):
    return [_start(0, type="text", text=""),
            *(_delta(0, type="new_delta", part={"text": part, **fields}) for part in parts), _stop(0)]


def _two_new_events_by_turns(*parts):
    return [each for part in parts for each in (event("new_delta", index=0, text=part), event("new_delta", index=1, text="x"))]


def _beside_two_kinds_of_event(*parts):
    return [*(event("ping", note=part) for part in parts[:-1]), *TEXT,
            event("message_delta", delta={"note": parts[-1]}, usage={"output_tokens": 20})]


def _with_another_type_between(*parts):
    return [event("new_delta", text=part, n=n) for part, n in zip(parts, (1, "one", 2, [3]))]


def _in_lists(wrap):
    return lambda *parts: [event("new_delta", parts=wrap(part)) for part in parts]


def _after_the_text(*parts):
    return [_start(0, type="text", text=""), _delta(0, type="text_delta", text=parts[0]),
            *(_delta(0, type="new_delta", text=part) for part in parts[1:]), _stop(0)]


def _before_the_text(*parts):
    return [_start(0, type="text", text=""), *(_delta(0, type="new_delta", text=part) for part in parts[:-1]),
            _delta(0, type="text_delta", text=parts[-1]), _stop(0)]


def _after_a_start_with_text(*parts):
    return [_start(0, type="text", text=parts[0]), *(_delta(0, type="new_delta", text=part) for part in parts[1:]), _stop(0)]


def _by_turns_with_the_text(*parts):
    return [_start(0, type="text", text=""), *(each for part in parts for each in (
        _delta(0, type="new_delta", text=part), _delta(0, type="text_delta", text="hey "))), _stop(0)]


def _two_new_deltas_by_turns(*parts):
    return [_start(0, type="text", text=""), *(each for part in parts for each in (
        _delta(0, type="new_delta", note=part), _delta(0, type="other_delta", note="x "))), _stop(0)]


# Where a rule can find something that is known text in part
WITH_KNOWN_TEXT = ("a new delta after the text", "a new delta before the text", "a new delta after a start with text")
FRAGMENTS = {
    "a new delta by turns with the text": _by_turns_with_the_text,
    "two new deltas by turns": _two_new_deltas_by_turns,
    "objects with an index in lists": _in_lists(lambda part: [{"index": 0, "text": part}, {"index": 1, "text": "x "}]),
    "unknown events": _new_events,
    "unknown events by index": _two_new_events_by_turns,
    "two types of unknown events by turns": lambda *parts: [
        each for part in parts for each in (event("new_delta", text=part), event("other_delta", text="x "))],
    "unknown events by turns with a text as index": lambda *parts: [
        each for part in parts for each in (event("new_delta", index="0", text=part), event("new_delta", index="1", text="x "))],
    "a text as the index of unknown events": lambda *parts: [event("new_delta", index=part, text="x") for part in parts],
    "unknown events that differ in index": lambda *parts: [
        event("new_delta", index=index, text=part) for index, part in enumerate(parts)],
    "unknown events that differ in type": lambda *parts: [
        event(f"new_delta_{at}", index=0, text=part) for at, part in enumerate(parts)],
    "a field beside a delta": _beside_deltas,
    "a field beside two kinds of event": _beside_two_kinds_of_event,
    "a new block": _new_block,
    "an object in a delta": _object_in_a_delta,
    "events whose other field changes its type": _with_another_type_between,
    "events with a name": lambda *parts: [event("new_delta", name=part) for part in parts],
    "strings in lists": _in_lists(lambda part: [part]),
    "objects in lists": _in_lists(lambda part: [{"text": part}]),
    "lists in lists": _in_lists(lambda part: [[part]]),
    "a new delta after the text": _after_the_text,
    "a new delta before the text": _before_the_text,
    "a new delta after a start with text": _after_a_start_with_text,
}
in_fragments = pytest.mark.parametrize("name", FRAGMENTS)
# The whole word beside something else, and the word in pieces
PIECES = [(WORD, "x"), ("x", WORD), (WORD, WORD, "x"), ("x", WORD, "x"), ("SECRET", "WORD"), ("SE", "CRET", "WORD")]
KEYWORD = {"type": "keyword", "pattern": WORD}
BOUNDED = {"type": "regex", "pattern": rf"\b{WORD}\b"}


def _joined_texts(raw):
    """What a client reads that puts together the strings of each field of a stream."""
    texts = {}

    def walk(value, path):
        if isinstance(value, dict):
            for key, item in value.items():
                walk(item, (*path, key))
        elif isinstance(value, list):
            for item in value:
                walk(item, path)
        elif isinstance(value, str):
            texts[path] = texts.get(path, "") + value

    for each in _events(raw):
        walk(each.get("delta", each.get("content_block", each)), ())
    return texts.values()


async def _never_gets_out(gateway, provider, name, parts, config):
    stream = FRAGMENTS[name](*parts)
    provider.answers = [[BEGIN, *stream, *END]]
    gateway.rules = [{**_rule("block"), "config": config}]
    response = await gateway.post(stream=True)
    assert response.status_code == 400 and WORD not in response.text
    gateway.rules = [{**_rule("mask"), "config": config}]
    response = await gateway.post(stream=True)
    if response.status_code == 400:
        assert name in WITH_KNOWN_TEXT and WORD not in parts and WORD not in response.text
        return
    assert response.status_code == 200 and _events(response.content)[-1] == {"type": "message_stop"}
    assert WORD not in response.text and not any(WORD in text for text in _joined_texts(response.content))


@in_fragments
@pytest.mark.parametrize("config", [KEYWORD, BOUNDED], ids=["keyword", "regex"])
async def test_unknown_content_is_checked_as_it_came_and_joined(gateway, provider, name, config):
    for parts in PIECES:
        await _never_gets_out(gateway, provider, name, parts, config)


@in_fragments
async def test_equal_pieces_are_checked_both_ways(gateway, provider, name):
    provider.answers = [[BEGIN, *FRAGMENTS[name]("SECSEC", "SECSEC"), *END]]
    for pattern in ("SECSEC", "SECSECSECSEC"):
        gateway.rules = [{**_rule("block"), "config": {"type": "keyword", "pattern": pattern}}]
        assert (await gateway.post(stream=True)).status_code == 400


CONTAINER = {"id": "container_011CPR5CNjB747bTd36fQLFk", "expires_at": "2026-05-23T21:13:31.749448Z"}


def _times(action="block"):
    return {"id": 3, "guardrail_type": "pii", "name": "Times", "scope": "output", "action": action,
            "config": {"entities": {"DATE_TIME": action}}}


async def test_the_time_a_container_expires_is_no_text(gateway, provider):
    """It comes with every answer that ran code, at the start and at the end."""
    gateway.rules = [_times()]
    begin = event("message_start", message={**ANSWER, "content": [], "container": CONTAINER})
    end = event("message_delta", delta={"stop_reason": "end_turn", "container": CONTAINER}, usage={"output_tokens": 2})
    stream = [begin, *TEXT, end, event("message_stop")]
    provider.answers = [stream]
    assert (await gateway.post(stream=True)).content == b"".join(stream)
    provider.answers = [{**ANSWER, "container": CONTAINER}]
    assert (await gateway.post()).json()["container"] == CONTAINER


@pytest.mark.parametrize("fields", [
    {"container": {"expires_at": "on 2026-05-23T21:13:31Z"}}, {"container": {"expires_at": ["x", "2026-05-23"]}},
    {"container": {"note": "2026-05-23T21:13:31Z"}}, {"expires_at": "2026-05-23T21:13:31Z"},
])
async def test_a_time_elsewhere_is_checked(gateway, provider, fields):
    gateway.rules = [_times()]
    provider.answers = [[BEGIN, *TEXT, event("ping", **fields), *END]]
    assert (await gateway.post(stream=True)).status_code == 400
    provider.answers = [{**ANSWER, **fields}]
    assert (await gateway.post()).status_code == 400


async def test_a_new_event_has_no_labels_of_an_answer(gateway, provider):
    gateway.rules = [_times()]
    provider.answers = [[BEGIN, *TEXT, event("new_event", container=CONTAINER), *END]]
    assert (await gateway.post(stream=True)).status_code == 400


async def test_random_pieces_in_unknown_places(gateway, provider):
    random = Random(20261231)
    config = {"type": "regex", "pattern": WORD}
    for _ in range(150):
        name = random.choice(list(FRAGMENTS))
        parts = random_pieces(random, WORD)
        await _never_gets_out(gateway, provider, name, parts, config)


@pytest.mark.parametrize("name", WITH_KNOWN_TEXT)
async def test_a_mask_across_known_and_unknown_text_refuses_the_answer(gateway, provider, name):
    """The known part would go out. One that lies in either part alone is masked there."""
    gateway.rules = [{**_rule("mask"), "config": {"type": "regex", "pattern": WORD}}]
    for parts, status in ((("SECRET", "WORD"), 400), (("SE", "CRET", "WORD"), 400), ((WORD, "x"), 200), (("x", WORD), 200)):
        provider.answers = [[BEGIN, *FRAGMENTS[name](*parts), *END]]
        response = await gateway.post(stream=True)
        assert response.status_code == status and "SECRET" not in response.text


async def test_a_text_over_two_kinds_of_new_deltas_does_not_go_out(gateway, provider):
    """The known text before it stays."""
    gateway.rules = [{**_rule("mask"), "config": {"type": "regex", "pattern": WORD}}]
    provider.answers = [[BEGIN, *TEXT[:2], _delta(0, type="one", text="SECRET"), _delta(0, type="two", text="WORD"), _stop(0), *END]]
    response = await gateway.post(stream=True)
    assert _full_blocks(response.content) == [{"type": "text", "text": "Dear"}] and "SECRET" not in response.text


async def test_a_mask_in_the_input_of_a_tool_and_an_unknown_delta_refuses_the_answer(gateway, provider):
    gateway.rules = [{**_rule("mask"), "config": {"type": "regex", "pattern": WORD}}]
    provider.answers = [[BEGIN, *TOOL[:1], _delta(1, type="input_json_delta", partial_json='{"a": "SECRET'),
                         _delta(1, type="new_delta", partial_json='WORD"}'), _stop(1), *END]]
    assert (await gateway.post(stream=True)).status_code == 400


async def test_what_matched_in_a_delta_is_not_left_in_a_label_of_the_start(masking, provider):
    provider.answers = [[BEGIN, _start(0, type="new_block", x_id=WORD, y_id="b"), _delta(0, type="new_delta", x_id=WORD), _stop(0), *END]]
    assert _full_blocks((await masking.post(stream=True)).content) == [{"type": "new_block", "x_id": "", "y_id": "b"}]
    provider.answers = [[BEGIN, _start(0, type="new_block", id=WORD), _delta(0, type="new_delta", id=WORD), _stop(0), *END]]
    assert (await masking.post(stream=True)).status_code == 400


async def test_a_new_block_goes_out_as_it_began_when_another_is_masked(masking, provider):
    provider.answers = [[BEGIN, *_new_block("ha ", "ha "), *_text(WORD, index=1), *END]]
    blocks = _full_blocks((await masking.post(stream=True)).content)
    assert blocks == [{"type": "new_block", "words": "ha "}, {"type": "text", "text": MASK}]


async def test_the_first_piece_of_a_card_number_does_not_go_out(gateway, provider):
    """Only the text that was joined has it, so only there a rule finds it."""
    gateway.rules = [CARD_RULE]
    for kind, sent in (("new_block", {"words": ""}), ("text", {"text": "", "words": ""})):
        text = {"text": ""} if kind == "text" else {}
        provider.answers = [[
            BEGIN, _start(0, type=kind, **text, words="4111 1111 1111 ", more={"note": "one ", "status": "done"}),
            _delta(0, type="new_delta", words="1111", more={"note": "two"}), _stop(0), *END,
        ]]
        response = await gateway.post(stream=True)
        assert _full_blocks(response.content) == [{"type": kind, **sent, "more": {"note": "one ", "status": "done"}}]


@pytest.mark.parametrize("action", ["mask", "block"])
@pytest.mark.parametrize("literal", ["1e16", "1.50", "-0", "41111111111111112222"])
async def test_a_number_in_the_input_of_a_tool_is_read_as_it_was_written(gateway, provider, action, literal):
    half = len(literal) // 2
    in_deltas = [_start(0, type="tool_use", id="t", name="f", input={}),
                 _delta(0, type="input_json_delta", partial_json='{"a": [' + literal[:half]),
                 _delta(0, type="input_json_delta", partial_json=literal[half:] + "]}"), _stop(0)]
    at_once = [_start(0, type="tool_use", id="t", name="f", input={"a": "HERE"}).replace(b'"HERE"', literal.encode()), _stop(0)]
    for events in (in_deltas, at_once):
        for pattern, status in ((f"^{literal}$", 400), ("^(1e[+]16|1[.]5|0)$", 200)):  # as the gateway would write it
            gateway.rules = [{**_rule(action), "config": {"type": "regex", "pattern": pattern}}]
            provider.answers = [[BEGIN, *events, *END]]
            response = await gateway.post(stream=True)
            assert response.status_code == status
            assert response.content == b"".join([BEGIN, *events, *END]) if status == 200 else REFUSAL in response.text


@pytest.mark.parametrize("action", ["mask", "block"])
async def test_a_number_in_an_answer_that_is_not_streamed_is_read_as_it_goes_out(gateway, provider, action):
    """LiteLLM has read it before the gateway gets it."""
    gateway.rules = [{**_rule(action), "config": {"type": "regex", "pattern": "^(1e[+]16|-7|4711)$"}}]
    for number in (1e16, -7, 4711, 4712):
        block = {"type": "tool_use", "id": "t", "name": "f", "input": {"a": [{"b": number}], "c": True}}
        provider.answers = [{**ANSWER, "content": [block]}]
        assert (await gateway.post()).status_code == (200 if number == 4712 else 400)


async def test_numbers_stay_as_they_were_written_beside_a_masked_text(gateway, provider):
    written = '{"a": 1e16, "b": 1.50, "c": [12345678901234567890123]}'
    gateway.rules = [_rule("mask")]
    provider.answers = [[BEGIN, _start(0, type="text", text=""), _delta(0, type="text_delta", text=WORD), _stop(0),
                         _start(1, type="tool_use", id="t", name="f", input={}),
                         _delta(1, type="input_json_delta", partial_json=written), _stop(1), *END]]
    sent = (await gateway.post(stream=True)).content
    assert json.dumps(written).encode() in sent and WORD.encode() not in sent


async def test_known_fields_stay_when_a_new_delta_repeats_them(gateway, provider):
    """Such as a last delta with the whole text. The signature covers the whole thinking."""
    gateway.rules = [{**_rule("mask"), "config": {"type": "regex", "pattern": WORD}}]
    provider.answers = [[
        BEGIN, _start(0, type="thinking", thinking="", signature=""), _delta(0, type="thinking_delta", thinking="Hm"),
        _delta(0, type="signature_delta", signature="c2ln"), _delta(0, type="done", thinking=WORD), _stop(0),
        _start(1, type="text", text=""), _delta(1, type="text_delta", text=f"Dear {WORD}"),
        _delta(1, type="done", text=f"Dear {WORD}"), _stop(1),
        _start(2, type="tool_use", id="t", name="get", input={}), _delta(2, type="done", name=WORD), _stop(2), *END,
    ]]
    assert _full_blocks((await gateway.post(stream=True)).content) == [
        {"type": "thinking", "thinking": "Hm", "signature": "c2ln"}, {"type": "text", "text": f"Dear {MASK}"},
        {"type": "tool_use", "id": "t", "name": "get", "input": {}},
    ]


async def test_what_a_new_delta_holds_is_not_put_into_a_known_block(masking, provider):
    provider.answers = [[
        BEGIN, _start(0, type="tool_use", id="t", name="get", input={}), _delta(0, type="new_delta", name="get"), _stop(0),
        _start(1, type="text", text=""), _delta(1, type="text_delta", text="Dear"), _delta(1, type="done", text="Dear"), _stop(1),
        *_text(WORD, index=2), *END,
    ]]
    assert _full_blocks((await masking.post(stream=True)).content) == [
        {"type": "tool_use", "id": "t", "name": "get", "input": {}}, {"type": "text", "text": "Dear"},
        {"type": "text", "text": MASK},
    ]


@in_fragments
async def test_a_clean_stream_in_fragments_is_replayed_byte_for_byte(gateway, provider, name):
    stream = [BEGIN, *FRAGMENTS[name]("one ", "two ", "three"), *END]
    provider.answers = [stream]
    for action in ("block", "mask"):
        gateway.rules = [_rule(action)]
        assert (await gateway.post(stream=True)).content == b"".join(stream)


@pytest.mark.parametrize("fields", [
    {"status": "ABAB"}, {"provider": "ABAB"}, {"obfuscation": "ABAB"},
], ids=lambda fields: next(iter(fields)))
@pytest.mark.parametrize("of", [_new_events, _beside_deltas, _new_block])
async def test_a_label_of_every_event_is_not_read_as_one_text(gateway, provider, of, fields):
    """Joined they would read ABABABAB."""
    stream = [BEGIN, *of("one ", "two ", "three", **fields), *END]
    provider.answers = [stream]
    gateway.rules = [{**_rule("block"), "config": {"type": "regex", "pattern": "ABABABAB"}}]
    assert (await gateway.post(stream=True)).content == b"".join(stream)


@pytest.mark.parametrize("of", [_new_events, _beside_deltas, _new_block, _object_in_a_delta])
async def test_a_clean_stream_with_an_unknown_label_in_every_event_stays(gateway, provider, of):
    stream = [BEGIN, *of("one ", "two ", "three", label="ABAB", name="n"), *END]
    provider.answers = [stream]
    for action in ("block", "mask"):
        gateway.rules = [_rule(action)]
        assert (await gateway.post(stream=True)).content == b"".join(stream)


@pytest.mark.parametrize("label", ["status", "provider", "obfuscation", "citations"])
async def test_every_value_that_another_replaces_is_checked(blocking, provider, label):
    """A label, or a list that is sent again each time."""
    for values in ((WORD, "x"), ("x", WORD)):
        values = [[{"status": value}] for value in values] if label == "citations" else values
        provider.answers = [[BEGIN, *(event("new_delta", **{label: value}) for value in values), *END]]
        assert (await blocking.post(stream=True)).json() == REFUSED


END_FIELDS = {
    "stop_details": {"type": "refusal", "explanation": f"about {WORD}"},
    "stop_sequence": WORD,
    "context_management": {"applied_edits": [{"type": "x", "note": WORD}]},
    "container": {"id": "container_1", "note": WORD},
    "unknown": [WORD],
}


@either_way
@pytest.mark.parametrize("name", END_FIELDS)
async def test_what_stands_beside_the_blocks_is_checked(gateway, provider, stream, name):
    fields = {name: END_FIELDS[name]}
    provider.answers = [[
        BEGIN, *TEXT, event("message_delta", delta={"stop_reason": "end_turn", **fields}, usage={"output_tokens": 20}), END[1],
    ] if stream else _answer({"type": "text", "text": "Dear"}, **fields)]
    gateway.rules = [_rule("block")]
    assert (await gateway.post(stream=stream)).json() == REFUSED
    gateway.rules = [_rule("mask")]
    response = await gateway.post(stream=stream)
    assert response.status_code == 200 and WORD not in response.text
    message = _events(response.content)[-2]["delta"] if stream else response.json()
    assert message["stop_reason"] and message.get("stop_sequence") is None
    assert name == "stop_sequence" or name not in message
    assert (_full_blocks(response.content) if stream else message["content"]) == [{"type": "text", "text": "Dear"}]


@pytest.mark.parametrize("name", ["stop_details", "context_management", "unknown"])
async def test_what_stands_beside_the_blocks_in_other_events_is_checked(blocking, provider, name):
    field = {name: END_FIELDS[name]}
    for stream in (
        [event("message_start", message={**ANSWER, "content": [], "usage": USAGE, **field}), *TEXT, *END],
        [BEGIN, *TEXT, event("message_delta", delta={"stop_reason": "x"}, usage={"output_tokens": 20}, **field), END[1]],
        [BEGIN, *TEXT, END[0], event("message_stop", **field)],
    ):
        provider.answers = [stream]
        assert (await blocking.post(stream=True)).json() == REFUSED


@either_way
async def test_once_a_block_changed_only_labels_stay_beside_it(masking, provider, stream):
    fields = {"stop_details": {"explanation": "it quotes part of it"}, "container": {"id": "c"}, "stop_sequence": "x"}
    provider.answers = [[
        BEGIN, *_text(WORD), event("new", text="a quote"), b": a quote\n\n",
        event("message_delta", delta={"stop_reason": "end_turn", **fields}, usage={"output_tokens": 20}, context_management={}),
        END[1],
    ] if stream else _answer({"type": "text", "text": WORD}, **fields, context_management={})]
    response = await masking.post(stream=stream)
    if stream:
        assert b"quote" not in response.content
        assert _events(response.content)[-2:] == [
            {"type": "message_delta", "delta": {"stop_reason": "end_turn", "stop_sequence": None}, "usage": {"output_tokens": 20}},
            {"type": "message_stop"},
        ]
    else:
        assert response.json() == _answer({"type": "text", "text": MASK}, stop_sequence=None)


UNREADABLE = {
    "no JSON": [b"data: {" + WORD.encode() + b"\n\n"],
    "no UTF-8": [b"data: {\"type\": \"ping\"}\n: \xff\n\n"],
    "no object": [b"data: [1]\n\n"],
    "a repeated key": [b'data: {"type": "content_block_delta", "type": "ping"}\n\n'],
    "a delta for no block": [_delta(5, type="text_delta", text=WORD)],
    "an index that is no number": [_start(WORD, type="text", text=""), _stop(WORD)],
    "an index that is true": [_start(1, type="text", text=""), _delta(True, type="text_delta", text="x"), _stop(1)],
    "no index": [event("content_block_start", content_block={"type": "text", "text": ""})],
    "an error behind a lone carriage return": [b": x\rdata: " + json.dumps(failure("api_error", "x")).encode() + b"\n\n"],
    "text of another type": [_start(0, type="text", text=""), _delta(0, type="text_delta", text=[WORD])],
    "a block in the first event": [event("message_start", message={**ANSWER, "content": [{"type": "text", "text": "x"}]})],
}


@pytest.mark.parametrize("name", UNREADABLE)
async def test_what_nobody_can_read_refuses_the_answer(masking, provider, caplog, name):
    provider.answers = [[BEGIN, *UNREADABLE[name], *END]]
    with caplog.at_level(logging.DEBUG):
        response = await masking.post(stream=True)
    assert response.status_code == 400 and response.json()["error"]["message"] == NOT_CHECKED
    _assert_blocked(masking)
    own = [r for r in caplog.records if not r.name.startswith("LiteLLM")]  # at DEBUG that prints every answer
    assert [r.getMessage() for r in own if WORD in r.getMessage() + str(r.exc_info)] == []


@either_way
async def test_an_answer_whose_scan_breaks_is_refused(masking, provider, monkeypatch, stream):
    async def broken(*_args, **_kwargs):
        raise RuntimeError(WORD)

    monkeypatch.setattr(answer_scan, "scan_with", broken)
    provider.answers = [STREAM if stream else ANSWER]
    response = await masking.post(stream=stream)
    assert response.status_code == 400 and response.json()["error"]["message"] == NOT_CHECKED
    _assert_blocked(masking)


@pytest.mark.parametrize("kind", ["tool_use", "server_tool_use", "web_fetch_tool_result", "web_search_tool_result"])
async def test_the_caller_of_a_tool_stays_where_the_provider_writes_it(kind):
    block = {"type": kind, "id": "t", "caller": {"type": "code_execution_20260120", "tool_id": WORD}}
    blocks = [block]
    assert await scanner_for(1, 7, ([_rule("block")], {})).message_blocks(blocks) is blocks


# ─── Errors of the provider ──────────────────────────────────────────────────


@either_way
async def test_a_refusal_that_quotes_the_answer_is_shown_and_logged_without_it(masking, provider, caplog, stream):
    provider.answers = [(400, failure("invalid_request_error", f"bad tool call {WORD}"), {})]
    with caplog.at_level(logging.DEBUG, "uvicorn"):
        response = await masking.post(stream=stream)
    assert response.status_code == 400
    assert response.json() == {"type": "error", "error": {
        "type": "invalid_request_error", "message": "The LLM provider refused the request"}}
    row = _settled_once(masking)
    assert (row["status_code"], row["cost_usd"]) == (400, 0)
    assert "LLM provider error: The model provider failed (" in caplog.text
    assert WORD not in caplog.text and WORD not in str(row)


@either_way
async def test_a_prompt_that_is_too_long_is_told_as_such(masking, provider, stream):
    """Clients look for these words and shorten the conversation."""
    text = "prompt is too long: 205000 tokens > 200000 maximum"
    for said, told in ((text, text), (f"{text} {WORD}", "The LLM provider refused the request")):
        provider.answers = [(400, failure("invalid_request_error", said), {})]
        assert (await masking.post(stream=stream)).json()["error"]["message"] == told


@either_way
async def test_a_429_keeps_its_text_in_the_log(masking, provider, caplog, stream):
    provider.answers = [(429, failure("rate_limit_error", "40 requests per minute"), {"retry-after": "7"})]
    with caplog.at_level(logging.ERROR, "uvicorn"):
        response = await masking.post(stream=stream)
    assert response.status_code == 429 and response.headers["retry-after"] == "7"
    assert "40 requests per minute" in caplog.text


async def test_a_body_that_is_no_json_is_not_logged(masking, provider, caplog):
    provider.answers = [(200, f"<html>{WORD}</html>", {})]
    with caplog.at_level(logging.DEBUG, "uvicorn"):
        response = await masking.post()
    assert response.status_code == 502 and WORD not in response.text + caplog.text
    _settled_once(masking)


@pytest.mark.parametrize("rules", [[], ["output"]])
async def test_an_error_has_no_text_in_its_traceback(monkeypatch, rules):
    async def refused(**_kwargs):
        raise ValueError(json.dumps(failure("invalid_request_error", WORD)))

    monkeypatch.setattr(messages_service.litellm.anthropic.messages, "acreate", refused)
    endpoint = {"model": "anthropic/claude-sonnet-4-5", "decrypted_key": "k"}
    with pytest.raises(messages_service.MessagesCallError) as raised:
        await messages_service.send(
            endpoint, messages.Prompt(None, []), {}, {}, False, **({"checked": True} if rules else {}))
    error = raised.value
    assert (WORD in str(error) + error.message) == (not rules)
    assert error.__context__ is None and error.__cause__ is None


BROKEN_OFF = {
    "an error event": [event("error", **{"error": {"type": "invalid_request_error", "message": WORD}})],
    "an error event of an overload": [event("error", **{"error": {"type": "overloaded_error", "message": WORD}})],
    "a cut": ["cut"],
    "an end too early": [],
}


@pytest.mark.parametrize("name", BROKEN_OFF)
async def test_a_provider_that_fails_halfway(masking, provider, caplog, name):
    provider.answers = [[BEGIN, *_text("partial SECRET"), *BROKEN_OFF[name]]]
    with caplog.at_level(logging.DEBUG, "uvicorn"):
        response = await masking.post(stream=True)
    assert (response.status_code, response.json()) == (502, STREAM_FAILED)
    row = _settled_once(masking)
    assert row["status_code"] == 502 and row["metadata"]["cost_estimated"] is True
    assert "response_blocked" not in row["metadata"] and row["response_text"] is None
    assert row["prompt_tokens"] == 1110 and 0 < row["completion_tokens"] < 20
    assert "Stream error" in caplog.text and "SECRET" not in caplog.text + str(row)


async def test_an_error_while_streaming_is_logged_without_its_text(masking, monkeypatch, caplog):
    async def broken():
        yield BEGIN
        raise RuntimeError(f"bad chunk {WORD}")

    async def send(*_args, **_kwargs):
        return broken()

    monkeypatch.setattr(messages_service, "send", send)
    with caplog.at_level(logging.DEBUG, "uvicorn"):
        response = await masking.post(stream=True)
    assert (response.status_code, response.json()) == (502, STREAM_FAILED)
    assert "Stream error: The model provider failed (RuntimeError)." in caplog.text and WORD not in caplog.text
    assert _settled_once(masking)["metadata"]["cost_estimated"] is True


async def test_a_failure_after_the_last_usage_is_charged_exactly(masking, provider):
    provider.answers = [[BEGIN, *TEXT, END[0], "cut"]]
    assert (await masking.post(stream=True)).status_code == 502
    row = _settled_once(masking)
    assert row["cost_usd"] == pytest.approx(COST) and "cost_estimated" not in row["metadata"]


@pytest.mark.parametrize("after", [
    ["hang"], ["stall"], ["cut"], [event("error", error={"type": "api_error", "message": WORD})], [b"data: {cut off"],
], ids=["open", "silent", "cut", "an error", "half an event"])
@pytest.mark.parametrize("at_once", [False, True])
async def test_an_answer_that_is_complete_is_sent_whatever_comes_after_it(blocking, provider, monkeypatch, after, at_once):
    monkeypatch.setattr(app_settings, "llm_request_timeout_seconds", 0.5)
    provider.answers = [[b"".join([*STREAM, *(each for each in after if isinstance(each, bytes))]), *after] if at_once
                        else [*STREAM, *after]]
    response = await asyncio.wait_for(blocking.post(stream=True), 10)
    assert response.status_code == 200 and response.content == b"".join(STREAM)
    row = _settled_once(blocking)
    assert row["cost_usd"] == pytest.approx(COST) and row["completion_tokens"] == 20
    assert "status_code" not in row and not {"cost_estimated", "timed_out"} & row["metadata"].keys()


@pytest.mark.parametrize("line_end", [b"\n", b"\r\n"])
@pytest.mark.parametrize("at", [1, 2, 3, 30])
async def test_the_last_event_is_whole_wherever_it_was_cut_in_chunks(blocking, monkeypatch, at, line_end):
    raw = b"".join(STREAM).replace(b"\n", line_end)

    async def chunks():
        yield raw[:-at]
        yield raw[-at:]
        await asyncio.Event().wait()

    async def send(*_args, **_kwargs):
        return chunks()

    monkeypatch.setattr(messages_service, "send", send)
    response = await asyncio.wait_for(blocking.post(stream=True), 10)
    assert response.content == raw


@pytest.mark.parametrize("rules", [[], ["output"]], ids=["live", "collected"])
async def test_a_call_refused_in_its_first_event_is_free_when_the_caller_leaves(gateway, provider, monkeypatch, rules):
    gateway.rules = [_rule("mask", scope) for scope in rules]
    provider.answers = [[event("error", error={"type": "overloaded_error", "message": WORD}), "hang"]]
    caller = _Caller()
    _when_read(monkeypatch, b"overloaded", caller.gone.set)
    await caller.post(gateway)
    row = _settled_once(gateway)
    assert (row["status_code"], row["cost_usd"]) == (529, 0) and "client_aborted" not in (row.get("metadata") or {})


async def test_a_failure_in_the_first_event_is_free(masking, provider):
    provider.answers = [[event("error", error={"type": "overloaded_error", "message": WORD})]]
    response = await masking.post(stream=True)
    assert response.status_code == 529
    assert response.json()["error"] == {"type": "overloaded_error", "message": "The LLM provider is overloaded"}
    row = _settled_once(masking)
    assert (row["status_code"], row["cost_usd"]) == (529, 0)


async def test_a_refusal_in_the_first_event_is_told_without_its_text(masking, provider, caplog):
    provider.answers = [[event("error", error={"type": "invalid_request_error", "message": WORD})]]
    with caplog.at_level(logging.DEBUG, "uvicorn"):
        response = await masking.post(stream=True)
    assert response.status_code == 400
    assert response.json() == failure("invalid_request_error", "The LLM provider refused the request")
    row = _settled_once(masking)
    assert (row["status_code"], row["cost_usd"]) == (400, 0) and WORD not in caplog.text


@pytest.mark.parametrize("begun", [False, True])
async def test_a_provider_that_falls_silent_costs_at_least_the_estimate(masking, provider, monkeypatch, begun):
    monkeypatch.setattr(app_settings, "llm_request_timeout_seconds", 0.3)
    provider.answers = [[BEGIN, *_text("partial"), "stall"] if begun else "hang"]
    response = await masking.post(stream=True)
    assert response.status_code == 504 and response.json()["error"]["type"] == "timeout_error"
    row = _settled_once(masking)
    estimate = masking.reserved[0][0]
    assert row["status_code"] == 504 and row["cost_usd"] >= estimate > 0
    assert row["metadata"]["timed_out"] is True and row["metadata"]["cost_estimated"] is True


async def test_a_request_refused_before_it_was_sent_is_free(masking, monkeypatch):
    def refuse(_sources):
        raise messages.VertexRequestError("Files by address are not supported")

    monkeypatch.setattr(messages, "check_messages", refuse)
    masking.endpoints[7]["vertex"] = {"project": "p", "location": "l", "credentials": None}
    response = await masking.post(stream=True)
    assert response.status_code == 400 and "Files by address" in response.text
    assert masking.rows == [] and masking.released == [masking.reserved[0][0]]


# ─── Fallbacks ───────────────────────────────────────────────────────────────


@either_way
async def test_the_answer_of_a_fallback_is_checked_as_its_own(blocking, provider, monkeypatch, stream):
    logged = []

    async def log_detections(_org_id, endpoint_id, *_args):
        logged.append(endpoint_id)

    monkeypatch.setattr(answer_scan, "log_detections", log_detections)
    blocking.fallback()
    provider.answers = [(500, failure("api_error"), {}), [BEGIN, *_text(WORD), *END] if stream else _answer({"type": "text", "text": WORD})]
    response = await blocking.post(stream=stream)
    assert response.status_code == 400 and response.json() == REFUSED
    assert set(logged) == {8}
    first, second = blocking.rows
    assert first["endpoint_id"] == 7 and second["endpoint_id"] == 8
    assert second["metadata"]["response_blocked"] is True and second["cost_usd"] == pytest.approx(COST)
    assert len(blocking.budget) == 2 and blocking.budget[1][0] == 0


@either_way
async def test_a_block_leads_to_no_fallback(blocking, provider, stream):
    blocking.fallback()
    provider.answers = [[BEGIN, *_text(WORD), *END] if stream else _answer({"type": "text", "text": WORD}), ANSWER]
    assert (await blocking.post(stream=stream)).status_code == 400
    assert len(provider.requests) == 1
    _assert_blocked(blocking)


# ─── After the wait ──────────────────────────────────────────────────────────


def _after_comments(response):
    """What came after the signs of life."""
    assert response.status_code == 200 and response.content.startswith(COMMENT)
    return response.content.replace(COMMENT, b"")


async def test_a_clean_stream_after_the_wait(blocking, provider, no_wait):
    provider.answers = [RICH]
    assert _after_comments(await blocking.post(stream=True)) == b"".join(RICH)
    _settled_once(blocking)


@pytest.mark.parametrize("answer, error", [
    ([BEGIN, *_text(WORD), *END], REFUSED),
    ([BEGIN, *_text(WORD), "cut"], STREAM_FAILED),
    ((400, failure("invalid_request_error", WORD), {}), failure("invalid_request_error", "The LLM provider refused the request")),
    ((429, failure("rate_limit_error", WORD), {}), failure("rate_limit_error", "The LLM provider's rate limit was reached")),
])
async def test_an_error_after_the_wait_is_the_last_event_and_the_only_one(blocking, provider, no_wait, answer, error):
    provider.answers = [answer]
    rest = _after_comments(await blocking.post(stream=True))
    assert rest == f"event: error\ndata: {json.dumps(error)}\n\n".encode()
    _settled_once(blocking)


# ─── A caller who leaves ─────────────────────────────────────────────────────


class _Caller:
    """A client that leaves when told to, or once it has read certain bytes."""

    def __init__(self, leaves_after=None):
        self.received, self.status, self.gone, self.leaves_after = [], None, asyncio.Event(), leaves_after

    async def post(self, gateway, **fields):
        body = json.dumps({"model": "claude-prod", "max_tokens": 50, "stream": True,
                           "messages": [{"role": "user", "content": "Hello"}], **fields}).encode()
        sent = [{"type": "http.request", "body": body, "more_body": False}]

        async def receive():
            if sent:
                return sent.pop()
            await self.gone.wait()
            return {"type": "http.disconnect"}

        async def send(message):
            self.status = message.get("status", self.status)
            self.received.append(message.get("body", b""))
            if self.leaves_after and self.leaves_after in b"".join(self.received):
                self.gone.set()  # seen while the gateway waits for the next bytes

        call = gateway.app({
            "type": "http", "asgi": {"version": "3.0", "spec_version": "2.3"}, "http_version": "1.1", "method": "POST",
            "path": "/v1/messages", "raw_path": b"/v1/messages", "query_string": b"", "root_path": "", "scheme": "http",
            "server": ("gateway", 80), "client": ("127.0.0.1", 1),
            "headers": [(b"content-type", b"application/json"), (b"x-api-key", b"sk-vw-1")],
        }, receive, send)
        await asyncio.wait_for(call, 10)
        assert await detached.wait_for_stream_accounting(5)


def _assert_cut_off(gateway, exact=False):
    row = _settled_once(gateway)
    assert row["metadata"]["client_aborted"] is True and "cost_estimated" not in row["metadata"]
    assert row["response_text"] is None and "status_code" not in row
    assert row["cost_usd"] == pytest.approx(COST) if exact else row["cost_usd"] > 0 and row["completion_tokens"] > 0


def _when_read(monkeypatch, text, then):
    """Calls then() once the gateway has read this from the provider."""
    feed = StreamedAnswer.feed

    def spy(answer, chunk):
        ready = feed(answer, chunk)
        if text in chunk:
            then()
        return ready

    monkeypatch.setattr(StreamedAnswer, "feed", spy)


async def test_a_caller_who_leaves_before_the_wait_is_settled_as_cut_off(masking, provider, monkeypatch):
    provider.answers = [[BEGIN, *_text("partial SECRET"), "hang"]]
    caller = _Caller()
    _when_read(monkeypatch, b"partial", caller.gone.set)
    await caller.post(masking)
    assert b"SECRET" not in b"".join(caller.received)
    _assert_cut_off(masking)
    assert await asyncio.to_thread(provider.closed.wait, 5)


async def test_a_caller_who_leaves_after_the_wait_is_settled_as_cut_off(masking, provider, no_wait, monkeypatch):
    provider.answers = [[BEGIN, *_text("partial SECRET"), "hang"]]
    caller = _Caller()
    _when_read(monkeypatch, b"partial", caller.gone.set)
    await caller.post(masking)
    assert set(b"".join(caller.received).split(b"\n\n")) <= {b": checking", b""}
    _assert_cut_off(masking)
    assert await asyncio.to_thread(provider.closed.wait, 5)


async def test_a_caller_who_leaves_before_the_first_byte_keeps_the_estimate(masking, provider, monkeypatch):
    provider.answers = ["hang"]
    caller = _Caller()
    send = messages_service.send

    def noticed(*args, **kwargs):
        asyncio.get_running_loop().call_soon(caller.gone.set)
        return send(*args, **kwargs)

    monkeypatch.setattr(messages_service, "send", noticed)
    await caller.post(masking)
    row = _settled_once(masking)
    assert row["metadata"]["client_aborted"] is True and row["cost_usd"] == masking.reserved[0][0]


async def test_a_caller_who_leaves_before_the_first_event_pays_the_prompt(masking, monkeypatch):
    caller = _Caller()

    async def silent():
        caller.gone.set()
        await asyncio.Event().wait()
        yield b""

    async def send(*_args, **_kwargs):
        return silent()

    monkeypatch.setattr(messages_service, "send", send)
    await caller.post(masking)
    row = _settled_once(masking)
    assert row["metadata"]["client_aborted"] is True
    assert row["prompt_tokens"] > 0 and row["completion_tokens"] == 0 and row["cost_usd"] > 0


async def test_a_caller_who_leaves_during_the_check_pays_the_providers_cost(masking, provider, monkeypatch):
    provider.answers = [STREAM]
    caller = _Caller()

    async def never(*_args, **_kwargs):
        caller.gone.set()
        await asyncio.Event().wait()

    monkeypatch.setattr(answer_scan, "scan_with", never)
    await caller.post(masking)
    _assert_cut_off(masking, exact=True)


async def test_an_unstreamed_call_cancelled_during_the_check_is_charged_once(masking, provider, monkeypatch):
    checking = asyncio.Event()

    async def never(*_args, **_kwargs):
        checking.set()
        await asyncio.Event().wait()

    monkeypatch.setattr(answer_scan, "scan_with", never)
    call = asyncio.create_task(masking.post())
    await asyncio.wait_for(checking.wait(), 5)
    call.cancel()
    with pytest.raises(asyncio.CancelledError):
        await call
    assert await detached.wait_for_stream_accounting(5)
    _assert_cut_off(masking, exact=True)


@either_way
@pytest.mark.parametrize("word, blocked", [("fine", False), (WORD, True)])
async def test_a_caller_who_leaves_during_the_settlement_is_settled_once(blocking, provider, monkeypatch, word, blocked, stream):
    settling, go_on = asyncio.Event(), asyncio.Event()
    settle = messages.proxy._settle

    async def slowly(*args, **spend):
        settling.set()
        await go_on.wait()
        await settle(*args, **spend)

    monkeypatch.setattr(messages.proxy, "_settle", slowly)
    provider.answers = [[BEGIN, *_text(word), *END] if stream else _answer({"type": "text", "text": word})]
    caller = _Caller()
    call = asyncio.create_task(caller.post(blocking, stream=stream))
    await asyncio.wait_for(settling.wait(), 5)
    if stream:
        caller.gone.set()
    elif blocked:
        call.cancel()
    asyncio.get_running_loop().call_later(0.05, go_on.set)
    await asyncio.wait({call})
    assert await detached.wait_for_stream_accounting(5)
    row = _settled_once(blocking)
    assert row["cost_usd"] == pytest.approx(COST) and ("response_blocked" in row["metadata"]) == blocked


# ─── The spend row ───────────────────────────────────────────────────────────


@either_way
async def test_an_app_cannot_mark_its_call_as_blocked(gateway, provider, stream):
    provider.answers = [STREAM if stream else ANSWER]
    marks = {name: True for name in proxy_service.GATEWAY_FIELDS}
    await gateway.post(
        stream=stream, metadata={"user_id": "u-1", **marks}, **marks,
        headers={f"x-{name.replace('_', '-')}": "true" for name in marks},
    )
    assert _settled_once(gateway)["metadata"] == {"end_user": "u-1", "virtual_key_id": "3"}


@either_way
async def test_an_answer_is_not_logged_when_answers_are_not(masking, provider, stream):
    masking.settings = {**masking.settings, "log_response_body": False}
    provider.answers = [[BEGIN, *_text(WORD), *END] if stream else _answer({"type": "text", "text": WORD})]
    await masking.post(stream=stream)
    assert _settled_once(masking)["response_text"] is None
