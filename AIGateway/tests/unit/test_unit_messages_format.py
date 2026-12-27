"""Anthropic's Messages format: what is scanned, counted, refused and logged."""

import json
from types import SimpleNamespace

import pytest
from fastapi import HTTPException
from starlette.datastructures import Headers

from utils.agent_path import extract_agent_path
from utils.agent_run_id import extract_run_id
from utils.messages_format import (
    MAX_DEPTH, Prompt, StreamedAnswer, as_chat_message, check_request, countable, error_body,
    forwarded_headers, provider_error, scan,
)

IMAGE = {"type": "image", "source": {"type": "base64", "media_type": "image/png", "data": "A" * 40_000}}


def user(*content):
    return {"role": "user", "content": list(content)}


# ─── Scanning ────────────────────────────────────────────────────────────────

async def _upper(sent):
    [message] = sent
    assert message["role"] == "user"
    return [{**message, "content": [{**part, "text": part["text"].upper()} for part in message["content"]]}]


async def test_every_text_of_the_caller_is_scanned_and_put_back_in_its_place():
    system = [{"type": "text", "text": "a"}]
    sent = [
        {"role": "user", "content": "b"},
        {"role": "assistant", "content": [{"type": "text", "text": "mine"}]},
        {"role": "system", "content": "c"},
        user(
            {"type": "text", "text": "d", "citations": [{"type": "char_location", "cited_text": "p"}]},
            {"type": "new_result", "content": {"inner": {"lines": ["q"]}}},
            {"type": "tool_result", "tool_use_id": "t1", "content": "e"},
            {"type": "tool_result", "tool_use_id": "t2", "content": [{"type": "text", "text": "f"}, IMAGE]},
            {"type": "document", "title": "g", "context": "h", "source": {"type": "text", "media_type": "text/plain", "data": "i"}},
            {"type": "document", "source": {"type": "content", "content": [{"type": "text", "text": "j"}]}},
            {"type": "document", "source": {"type": "content", "content": "k"}},
            {"type": "search_result", "title": "l", "source": "n", "new_field": "o", "content": [{"type": "text", "text": "m"}]},
        ),
    ]
    prompt = Prompt(system, sent)
    before = json.dumps([system, sent])
    scanned = await scan(prompt, _upper)
    after = json.dumps([scanned.system, scanned.messages])
    for letter in "abcdefghijklmnopq":
        assert f'"{letter.upper()}"' in after and f'"{letter}"' not in after
    assert '"mine"' in after and IMAGE["source"]["data"] in after
    assert json.dumps([system, sent]) == before


async def test_a_system_prompt_given_as_text_is_masked():
    assert (await scan(Prompt("a", [user()]), _upper)).system == "A"


async def test_nothing_to_scan():
    async def never(_sent):
        raise AssertionError

    assert (await scan(Prompt(None, [user(IMAGE)]), never)).messages == [user(IMAGE)]


# ─── The endpoint's system prompt ────────────────────────────────────────────

@pytest.mark.parametrize("system, expected", [
    (None, ["Rules"]),
    ("Mine", ["Rules", "Mine"]),
    ([{"type": "text", "text": "x-anthropic-billing-header: v"}, {"type": "text", "text": "Mine"}],
     ["x-anthropic-billing-header: v", "Rules", "Mine"]),
])
def test_the_endpoints_system_prompt_comes_first(system, expected):
    assert [block["text"] for block in Prompt(system, []).with_system("Rules").system] == expected


def test_without_a_system_prompt_nothing_changes():
    prompt = Prompt("Mine", [])
    assert prompt.with_system(None) is prompt


# ─── Counting ────────────────────────────────────────────────────────────────

def test_files_are_counted_by_what_they_cost_and_not_as_text():
    pdf = {"type": "document", "source": {"type": "base64", "media_type": "application/pdf", "data": "B" * 100_000}}
    result = {"type": "tool_result", "tool_use_id": "t", "content": [IMAGE]}
    call = {"type": "tool_use", "id": "t", "name": "Bash", "input": {"command": "ls"}}
    text, files = countable(Prompt("Rules", [user({"type": "text", "text": "Hi"}, IMAGE, pdf), user(result, call)]))
    assert files == 1600 + 5000 + 1600
    assert sorted(text.split("\n")) == ["Bash", "Hi", "Rules", "ls"]


# ─── Refusals ────────────────────────────────────────────────────────────────

def test_a_request_with_too_many_levels_is_refused():
    deep = {}
    for _ in range(5000):
        deep = {"a": deep}
    with pytest.raises(HTTPException) as refused:
        check_request({"messages": [deep]})
    assert refused.value.status_code == 400
    fits = {}
    for _ in range(MAX_DEPTH - 3):
        fits = {"a": fits}
    check_request({"messages": [fits]})


def test_a_thread_at_the_provider_cannot_be_continued():
    with pytest.raises(HTTPException) as refused:
        check_request({"thread": {"type": "continue", "id": "x"}})
    assert refused.value.status_code == 404
    check_request({"thread": {"type": "start"}, "tools": [{"type": "bash_20250124", "name": "bash"}, {"name": "x"}]})


# ─── Headers ─────────────────────────────────────────────────────────────────

def test_only_the_formats_own_headers_are_sent_on():
    headers = Headers(raw=[
        (b"anthropic-beta", b"b1, b2,b1"), (b"anthropic-beta", b"b3,<bad>"),
        (b"anthropic-version", b"2023-06-01"), (b"x-api-key", b"sk-vw-1"),
    ])
    assert forwarded_headers(headers, vertex=False) == {"anthropic-beta": "b1,b2,b3", "anthropic-version": "2023-06-01"}
    assert forwarded_headers(headers, vertex=True) == {"anthropic-beta": "b1,b2,b3"}
    assert forwarded_headers(Headers({"anthropic-version": "x\ny"}), vertex=False) == {}


def _request(**headers):
    return SimpleNamespace(headers=Headers({name.replace("_", "-"): value for name, value in headers.items()}))


def test_claude_code_names_its_session_and_its_sub_agents():
    session = _request(x_claude_code_session_id="s-1")
    assert extract_run_id(session) == "s-1" and extract_agent_path(session) is None
    assert extract_run_id(_request(x_claude_code_session_id="s-1", x_vw_agent_run_id="r-1")) == "r-1"
    assert extract_agent_path(_request(x_claude_code_agent_type="Explore", x_claude_code_agent_id="a4")) == "Explore:a4"
    named = _request(x_claude_code_agent_type="Explore", x_vw_agent_path="planner")
    assert extract_agent_path(named) == "planner"


# ─── Errors ──────────────────────────────────────────────────────────────────

def test_the_type_of_a_provider_error_decides_its_status():
    text = f"litellm.BadRequestError: AnthropicException - {json.dumps(error_body(413, 'Too big'))}. Handle with `x`"
    assert provider_error(text) == (413, "Too big")
    assert provider_error(json.dumps(error_body(500, "x"))) == (500, "x")
    for other in ("", "{", '{"error": 1}', '{"error": {"type": "invalid_request_error", "message": 5}}', "[" * 9999):
        assert provider_error(other) is None


# ─── Answers ─────────────────────────────────────────────────────────────────

def test_a_streamed_answer_is_read_however_it_is_cut():
    events = [
        {"type": "message_start", "message": {"model": "claude-x", "usage": {"input_tokens": 5, "output_tokens": 1}}},
        {"type": "content_block_start", "index": 0, "content_block": {"type": "thinking", "thinking": ""}},
        {"type": "content_block_delta", "index": 0, "delta": {"type": "thinking_delta", "thinking": "Hm"}},
        {"type": "content_block_start", "index": 1, "content_block": {"type": "text", "text": ""}},
        {"type": "content_block_delta", "index": 1, "delta": {"type": "text_delta", "text": "Olé"}},
        {"type": "content_block_start", "index": 2, "content_block": {"type": "tool_use", "id": "t", "name": "Go", "input": {}}},
        {"type": "content_block_delta", "index": 2, "delta": {"type": "input_json_delta", "partial_json": "{}"}},
        {"type": "message_delta", "delta": {}, "usage": {"output_tokens": 9, "input_tokens": None}},
        {"type": "message_stop"},
    ]
    sent = b"".join(f"event: x\r\ndata: {json.dumps(e, ensure_ascii=False)}\r\n\r\n".encode() for e in events)
    for size in (1, 7, len(sent)):
        answer = StreamedAnswer()
        passed_on = b""
        for at in range(0, len(sent), size):
            passed_on += answer.feed(sent[at:at + size])
        assert passed_on + answer.rest() == sent
        assert (answer.model, answer.usage) == ("claude-x", {"input_tokens": 5, "output_tokens": 9})
        assert answer.begun and answer.counted and answer.completed and not answer.failed
        assert (answer.written(thinking=True), answer.written(thinking=False)) == ("Hm", "OléGo{}")
        assert as_chat_message(answer.blocks()) == {"content": "Olé", "tool_calls": [
            {"id": "t", "type": "function", "function": {"name": "Go", "arguments": "{}"}},
        ]}


def test_unreadable_events_are_left_out():
    answer = StreamedAnswer()
    answer.feed(b'data: {"type": "message_start"}\ndata: nope\ndata: []\ndata: {"type": "content_block_delta", "index": 4, "delta": {"text": "x"}}\n')
    answer.feed(b'data: {"type": "error", "error": {}}\n')
    assert answer.failed and not answer.begun and answer.blocks() == []


def test_an_answer_without_text_or_calls():
    assert as_chat_message(None) == {"content": None, "tool_calls": []}


@pytest.mark.parametrize("client_left, seconds", [(True, 12.0), (False, 7.0)])
def test_only_the_time_without_visible_writing_counts_as_thinking(monkeypatch, client_left, seconds):
    now = [100.0]
    monkeypatch.setattr("utils.messages_format.time", SimpleNamespace(monotonic=lambda: now[0]))
    answer = StreamedAnswer()

    def arrives(after, **event):
        now[0] += after
        answer.feed(f"data: {json.dumps(event)}\n".encode())

    arrives(9, type="message_start", message={})
    arrives(0, type="content_block_start", index=0, content_block={"type": "thinking", "thinking": ""})
    arrives(5, type="content_block_stop", index=0)
    arrives(0, type="content_block_start", index=1, content_block={"type": "text", "text": ""})
    arrives(55, type="content_block_stop", index=1)
    arrives(2, type="ping")
    now[0] += 5
    assert answer.thinking_seconds(client_left) == seconds


def test_an_answer_without_thinking_has_no_thinking_time():
    answer = StreamedAnswer()
    answer.feed(b'data: {"type": "message_start", "message": {}}\n')
    assert answer.thinking_seconds(client_left=True) == 0
