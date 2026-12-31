"""Guardrail rules on a finished model answer (services/answer_scan.py), part
by part. No live services: the detection log goes to a recording session."""

import asyncio
import json
import os
import sys
from contextlib import asynccontextmanager

import pytest
from fastapi import HTTPException

sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "src"))

from services import answer_scan, presidio_engine, proxy_service  # noqa: E402
from services.answer_scan import AnswerBlocked, scanner_for  # noqa: E402

ORG, ENDPOINT = 7, 3
WORD = "SECRETWORD"
MASK = "[REDACTED]"
REFUSAL = "Response blocked by guardrail: content_filter: word detected"


def _rule(action="mask", scope="output", **changes):
    return {"id": 1, "guardrail_type": "content_filter", "name": "word", "scope": scope,
            "config": {"type": "keyword", "pattern": WORD}, "action": action, **changes}


PII_RULE = _rule(guardrail_type="pii", name="personal data", config={"entities": {"PERSON": "mask"}})


def _scanner(action="mask", **settings):
    return scanner_for(ORG, ENDPOINT, ([_rule(action)], settings))


@pytest.fixture(autouse=True)
def logged(monkeypatch):
    """The detections stored in the guardrail log."""
    rows = []

    class Session:
        async def execute(self, _statement, params):
            rows.append(params)

        async def commit(self):
            pass

    @asynccontextmanager
    async def get_db():
        yield Session()

    monkeypatch.setattr(proxy_service, "get_db", get_db)
    return rows


def _call(arguments, **function):
    return {"id": "call_1", "type": "function", "function": {"name": "send", "arguments": arguments, **function}}


# ─── Which rules ─────────────────────────────────────────────────────────────


@pytest.mark.parametrize("scope, checks", [("output", True), ("both", True), ("input", False), (None, False)])
def test_there_is_a_scanner_only_when_a_rule_covers_answers(scope, checks):
    assert (scanner_for(ORG, ENDPOINT, ([_rule(scope=scope)], {})) is not None) is checks


def test_without_rules_there_is_no_scanner():
    assert scanner_for(ORG, ENDPOINT, ([], {})) is None


async def test_a_rule_for_prompts_is_not_used_on_an_answer(logged):
    rules = [_rule("block", "input", id=1), _rule("mask", "output", id=2)]
    assert await scanner_for(ORG, ENDPOINT, (rules, {})).text(WORD) == MASK
    assert [row["guardrail_id"] for row in logged] == [2]


# ─── Text ────────────────────────────────────────────────────────────────────


async def test_text_is_masked_and_logged_as_an_answer(logged):
    assert await _scanner().text(f"a {WORD} b") == f"a {MASK} b"
    [row] = logged
    assert (row["org_id"], row["endpoint_id"], row["direction"]) == (ORG, ENDPOINT, "output")
    assert (row["action_taken"], row["matched_text"]) == ("masked", WORD)


async def test_blocked_text_is_refused_without_quoting_it(logged):
    with pytest.raises(AnswerBlocked) as refused:
        await _scanner("block").text(f"a {WORD} b")
    assert isinstance(refused.value, HTTPException)
    assert (refused.value.status_code, refused.value.detail) == (400, REFUSAL)
    assert [(row["action_taken"], row["direction"]) for row in logged] == [("blocked", "output")]


def test_a_refusal_without_a_reason():
    assert AnswerBlocked().detail == "Response blocked by guardrail: policy violation"


async def test_a_mask_with_an_empty_replacement_is_still_a_mask():
    assert await _scanner(content_filter_replacement="").text(WORD) == ""


async def test_with_original_prompts_kept_the_logged_match_is_the_placeholder(logged):
    assert await _scanner(store_raw_prompts=True).text(WORD) == MASK
    assert [row["matched_text"] for row in logged] == [MASK]


# ─── Tool call arguments ─────────────────────────────────────────────────────


async def test_every_string_value_in_arguments_is_masked():
    raw = json.dumps({"to": WORD, "rows": [{"note": f"x {WORD}"}, [WORD, "clean"]], "ok": True, "none": None})
    assert json.loads(await _scanner().arguments(raw)) == {
        "to": MASK, "rows": [{"note": f"x {MASK}"}, [MASK, "clean"]], "ok": True, "none": None,
    }


async def test_numbers_keys_and_spacing_are_not_touched():
    raw = '{ "%s" : 1.10, "big":12345678901234567890, "e": 1e400, "to":"%s" }' % (WORD, WORD)
    assert await _scanner().arguments(raw) == raw.replace(f'"to":"{WORD}"', f'"to":"{MASK}"')


async def test_a_number_that_matches_a_rule_is_not_checked(logged):
    rule = _rule("block", config={"type": "regex", "pattern": r"\d+"})
    raw = '{"id": 4711}'
    assert await scanner_for(ORG, ENDPOINT, ([rule], {})).arguments(raw) is raw
    assert logged == []


async def test_both_values_of_a_repeated_key_are_checked():
    # A JSON parser keeps the last one only, so the first would go out unseen.
    raw = '{"to": "%s", "to": "clean"}' % WORD
    assert await _scanner().arguments(raw) == '{"to": "%s", "to": "clean"}' % MASK


async def test_an_escaped_value_is_read_before_it_is_checked():
    raw = r'{"a\"b": "\u0053ECRETWORD", "c": "say \"SECRETWORD\" \\"}'
    masked = json.loads(await _scanner().arguments(raw))
    assert masked == {'a"b': MASK, "c": f'say "{MASK}" \\'}


async def test_a_replacement_with_quotes_leaves_valid_json():
    masked = await _scanner(content_filter_replacement='"\\\n').arguments(json.dumps({"a": WORD}))
    assert json.loads(masked) == {"a": '"\\\n'}


@pytest.mark.parametrize("raw", ['{"a": "clean", "b": [1, 2.50]}', "{}", "", "12", "not json"])
async def test_clean_arguments_are_returned_as_they_came(raw):
    assert await _scanner().arguments(raw) is raw


async def test_arguments_that_are_not_json_are_checked_as_text():
    assert await _scanner().arguments('{"to": "%s' % WORD) == '{"to": "%s' % MASK
    with pytest.raises(AnswerBlocked) as refused:
        await _scanner("block").arguments('{"to": "%s' % WORD)
    assert refused.value.__context__ is None  # the JSON error holds the arguments


# ─── Reasoning ───────────────────────────────────────────────────────────────


async def test_reasoning_with_a_match_is_removed_whole():
    assert await _scanner().reasoning(f"the user is {WORD}") == ""
    assert await _scanner().reasoning("nothing here") == "nothing here"
    with pytest.raises(AnswerBlocked):
        await _scanner("block").reasoning(WORD)


# ─── A chat message ──────────────────────────────────────────────────────────


CHAT_PARTS = {
    "text": (
        {"content": f"a {WORD}"},
        {"content": f"a {MASK}"},
    ),
    "text parts": (
        {"content": [{"type": "text", "text": WORD}, {"type": "image_url", "image_url": {"url": WORD}}]},
        {"content": [{"type": "text", "text": MASK}, {"type": "image_url", "image_url": {"url": WORD}}]},
    ),
    "a refusal part": (
        {"content": [{"type": "refusal", "refusal": WORD}]},
        {"content": [{"type": "refusal", "refusal": MASK}]},
    ),
    "a reasoning part": (
        {"content": [{"type": "thinking", "thinking": [{"type": "text", "text": WORD}]}]},
        {"content": [{"type": "thinking", "thinking": [{"type": "text", "text": ""}]}]},
    ),
    "refusal": (
        {"content": None, "refusal": WORD},
        {"content": None, "refusal": MASK},
    ),
    "tool calls": (
        {"content": None, "tool_calls": [_call('{"a": 1}'), _call('{"a": "%s"}' % WORD, name=WORD)]},
        {"content": None, "tool_calls": [_call('{"a": 1}'), _call('{"a": "%s"}' % MASK, name=WORD)]},
    ),
    "a custom tool call": (
        {"tool_calls": [{"id": "c", "type": "custom", "custom": {"name": "sql", "input": f"select {WORD}"}}]},
        {"tool_calls": [{"id": "c", "type": "custom", "custom": {"name": "sql", "input": f"select {MASK}"}}]},
    ),
    "function call": (
        {"function_call": {"name": "send", "arguments": '{"a": "%s"}' % WORD}},
        {"function_call": {"name": "send", "arguments": '{"a": "%s"}' % MASK}},
    ),
    "reasoning": (
        {"content": "hi", "reasoning_content": WORD},
        {"content": "hi", "reasoning_content": ""},
    ),
    "thinking blocks": (
        {"thinking_blocks": [{"type": "thinking", "thinking": WORD, "signature": "sig"},
                             {"type": "redacted_thinking", "data": WORD}]},
        {"thinking_blocks": [{"type": "thinking", "thinking": "", "signature": "sig"},
                             {"type": "redacted_thinking", "data": WORD}]},
    ),
    # Where LiteLLM puts a provider's own names for its reasoning, and copies of it.
    "provider fields": (
        {"provider_specific_fields": {
            "reasoning": WORD, "thinking_blocks": [{"type": "thinking", "thinking": WORD, "signature": "sig"}],
            "reasoningContentBlocks": [{"reasoningText": {"text": WORD, "signature": "sig"}}], "other": 1}},
        {"provider_specific_fields": {
            "reasoning": "", "thinking_blocks": [{"type": "thinking", "thinking": "", "signature": "sig"}],
            "reasoningContentBlocks": [{"reasoningText": {"text": "", "signature": "sig"}}], "other": 1}},
    ),
}


@pytest.mark.parametrize("part", CHAT_PARTS)
async def test_each_part_of_a_chat_message(part):
    message, expected = ({"role": "assistant", **m} for m in CHAT_PARTS[part])
    before = json.dumps(message)

    assert await _scanner().chat_message(message) == expected
    assert json.dumps(message) == before  # the provider's answer is not written to

    with pytest.raises(AnswerBlocked) as refused:
        await _scanner("block").chat_message(message)
    assert refused.value.detail == REFUSAL


async def test_a_clean_chat_message_is_the_same_object(logged):
    message = {
        "role": "assistant", "content": [{"type": "text", "text": "hello"}], "refusal": None,
        "tool_calls": [_call('{"a": ["b"]}')], "function_call": None, "reasoning_content": "so",
        "thinking_blocks": [{"type": "thinking", "thinking": "so", "signature": "sig"}],
        "provider_specific_fields": {"thinking_blocks": None}, "audio": None,
    }
    assert await _scanner("block").chat_message(message) is message
    assert logged == []


@pytest.mark.parametrize("message", [
    {}, {"role": "assistant", "content": None}, {"role": "assistant", "content": "", "tool_calls": []},
])
async def test_an_empty_answer_passes(message):
    assert await _scanner("block").chat_message(message) is message


async def test_reasoning_that_comes_twice_is_logged_once(logged):
    thinking = [{"type": "thinking", "thinking": WORD, "signature": "sig"}]
    out = await _scanner().chat_message({
        "reasoning_content": WORD, "thinking_blocks": thinking,
        "provider_specific_fields": {"thinking_blocks": thinking},
    })
    assert WORD not in json.dumps(out)
    assert len(logged) == 1


# ─── Anthropic blocks ────────────────────────────────────────────────────────


async def test_each_anthropic_block():
    blocks = [
        {"type": "thinking", "thinking": WORD, "signature": "sig"},
        {"type": "redacted_thinking", "data": WORD},
        {"type": "text", "text": f"a {WORD}"},
        {"type": "tool_use", "id": "t", "name": WORD, "input": {WORD: [WORD, {"n": 5}], "clean": "x"}},
        {"type": "server_tool_use", "id": "s", "name": "web_search", "input": {"query": WORD}},
    ]
    before = json.dumps(blocks)
    assert await _scanner().message_blocks(blocks) == [
        {"type": "thinking", "thinking": "", "signature": "sig"},
        {"type": "redacted_thinking", "data": WORD},
        {"type": "text", "text": f"a {MASK}"},
        {"type": "tool_use", "id": "t", "name": WORD, "input": {WORD: [MASK, {"n": 5}], "clean": "x"}},
        {"type": "server_tool_use", "id": "s", "name": "web_search", "input": {"query": MASK}},
    ]
    assert json.dumps(blocks) == before


@pytest.mark.parametrize("block", [
    {"type": "text", "text": WORD},
    {"type": "thinking", "thinking": WORD, "signature": "sig"},
    {"type": "tool_use", "id": "t", "name": "send", "input": {"to": [{"name": WORD}]}},
    {"type": "tool_use", "id": "t", "name": "send", "input": '{"to": "%s' % WORD},  # cut off, never parsed
])
async def test_any_anthropic_block_can_refuse_the_answer(block):
    with pytest.raises(AnswerBlocked):
        await _scanner("block").message_blocks([{"type": "text", "text": "hi"}, block])


@pytest.mark.parametrize("blocks", [
    [], [{"type": "text", "text": ""}],
    [{"type": "text", "text": "hi"}, {"type": "tool_use", "id": "t", "name": "send", "input": {"a": ["b"]}}],
])
async def test_clean_blocks_are_the_same_object(blocks):
    assert await _scanner("block").message_blocks(blocks) is blocks


# ─── A scanner that fails ────────────────────────────────────────────────────


async def test_an_unexpected_error_refuses_the_answer_and_is_not_quoted(monkeypatch, caplog):
    async def broken(**_kwargs):
        raise RuntimeError(f"cannot read {WORD}")

    monkeypatch.setattr(proxy_service, "scan_text_async", broken)
    with caplog.at_level("DEBUG"), pytest.raises(AnswerBlocked) as refused:
        await _scanner().chat_message({"content": "hello"})

    assert refused.value.status_code == 400
    assert refused.value.detail == f"Response blocked by guardrail: {answer_scan.NOT_CHECKED}"
    # Nothing a traceback would print holds the text either.
    assert refused.value.__cause__ is None and refused.value.__context__ is None
    assert "RuntimeError" in caplog.text and WORD not in caplog.text


async def test_arguments_nested_too_deep_to_read_are_refused():
    with pytest.raises(AnswerBlocked):
        await _scanner().arguments("[" * 200_000 + "]" * 200_000)


async def test_a_cancelled_scan_stays_cancelled(monkeypatch):
    async def cancelled(**_kwargs):
        raise asyncio.CancelledError()

    monkeypatch.setattr(proxy_service, "scan_text_async", cancelled)
    with pytest.raises(asyncio.CancelledError):
        await _scanner().text("hello")


@pytest.mark.parametrize("on_error, refused", [("block", True), ("allow", False), (None, True)])
async def test_a_failing_pii_scan_follows_pii_on_error(monkeypatch, caplog, on_error, refused):
    def broken(**_kwargs):
        raise RuntimeError(f"cannot read {WORD}")

    monkeypatch.setattr(presidio_engine, "is_available", lambda: True)
    monkeypatch.setattr(presidio_engine, "analyze_text", broken)
    scanner = scanner_for(ORG, ENDPOINT, ([PII_RULE], {} if on_error is None else {"pii_on_error": on_error}))

    with caplog.at_level("DEBUG"):
        if refused:
            with pytest.raises(AnswerBlocked):
                await scanner.text(WORD)
        else:
            assert await scanner.text(WORD) == WORD
    assert "Presidio analysis failed" in caplog.text
    assert WORD not in caplog.text


@pytest.mark.parametrize("on_error, refused", [("block", True), ("allow", False), (None, False)])
async def test_a_broken_content_rule_follows_content_filter_on_error(on_error, refused):
    rule = _rule(config={"type": "regex", "pattern": "(unclosed"})
    settings = {} if on_error is None else {"content_filter_on_error": on_error}
    scanner = scanner_for(ORG, ENDPOINT, ([rule], settings))
    if refused:
        with pytest.raises(AnswerBlocked):
            await scanner.text("hello")
    else:
        assert await scanner.text("hello") == "hello"


async def test_an_answer_too_long_to_check_is_refused_whatever_the_setting(monkeypatch):
    def too_long(**_kwargs):
        raise presidio_engine.PiiTextTooLong("too long")

    monkeypatch.setattr(presidio_engine, "is_available", lambda: True)
    monkeypatch.setattr(presidio_engine, "analyze_text", too_long)
    with pytest.raises(AnswerBlocked) as refused:
        await scanner_for(ORG, ENDPOINT, ([PII_RULE], {"pii_on_error": "allow"})).text("hello")
    assert refused.value.detail == "Response blocked by guardrail: pii: text too long to check"
