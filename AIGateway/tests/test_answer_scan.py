"""Guardrail rules on a finished model answer (services/answer_scan.py), part
by part. No live services: the detection log goes to a recording session."""

import asyncio
import json
import os
import random
import re
import string
import sys
import threading
import time
from contextlib import asynccontextmanager

import pytest
from fastapi import HTTPException

sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "src"))

from services import answer_scan, guardrail_service, presidio_engine, proxy_service, text_positions  # noqa: E402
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


NUMBER = "4111111111111111"
NUMBERS = {  # arguments with this number in them
    "a value": '{"id": %s}',
    "in a list": '{"rows": [{"a": "x"}, [1, %s]]}',
    "alone": "%s",
    "under a repeated key": '{"id": %s, "id": 1}',
    "cut off after it": '{"to": "x", "id": %s, "b": "cut',
    "cut off in a key": '{"to": "x", "id": %s, "b',
    "cut off after a key": '{"to": "x", "id": [%s], "b"',
    "cut off in a word": '{"to": "x", "id": {"n": %s, "b": fal',
    "cut off in it": '{"to": "x", "id": %s',
    "JSON in a value": '{"body": "{\\"id\\": %s}"}',
    "JSON in JSON in a value": '{"body": "{\\"b\\": \\"[%s]\\"}"}',
    "JSON in a value cut off": '{"body": "{\\"id\\": %s, \\"b\\": \\"\\u00',
}


@pytest.mark.parametrize("action", ["mask", "block"])
@pytest.mark.parametrize("name", NUMBERS)
async def test_a_match_in_a_number_refuses_the_answer(logged, name, action):
    """A mask in its place would be no JSON any more."""
    scanner = scanner_for(ORG, ENDPOINT, ([_rule(action, config={"type": "regex", "pattern": "^4111[0-9]+$"})], {}))
    raw = NUMBERS[name] % NUMBER
    with pytest.raises(AnswerBlocked) as refused:
        await scanner.arguments(raw)
    assert refused.value.detail == REFUSAL and [row["action_taken"] for row in logged] == ["blocked"]
    clean = NUMBERS[name] % "42"
    assert await scanner.arguments(clean) is clean
    if name not in ("under a repeated key",) and "cut" not in name:
        parsed = json.loads(raw)
        for block in ({"type": "tool_use", "input": parsed}, {"type": "server_tool_use", "input": {"deep": [parsed]}}):
            with pytest.raises(AnswerBlocked):
                await scanner.message_blocks([block])


@pytest.mark.parametrize("literal", [
    "1e16", "1E+16", "-7", "-0", "0.10", "1.50", "12345678901234567890123", "0.1234567890123456789", "1e400",
])
async def test_a_number_is_read_as_the_model_wrote_it(literal):
    rule = _rule("block", config={"type": "regex", "pattern": f"^{re.escape(literal)}$"})
    with pytest.raises(AnswerBlocked):
        await scanner_for(ORG, ENDPOINT, ([rule], {})).arguments('{"n": [%s]}' % literal)
    if literal[0] == "-":
        return  # a keyword stands at a word boundary, and a minus at none
    rule = _rule("block", config={"type": "keyword", "pattern": literal})
    with pytest.raises(AnswerBlocked):
        await scanner_for(ORG, ENDPOINT, ([rule], {})).arguments('{"n": [%s]}' % literal)


def test_the_numbers_of_json_cut_off_anywhere_are_found():
    """Whole, each value comes as a parser has it. Cut off, all that came before."""
    rng = random.Random(3)

    def value(depth):
        kind = rng.randrange(8 if depth < 4 else 5)
        if kind > 5:
            return {rng.choice(["a", "b\"", "\u00e9", "c,1"]) + str(n): value(depth + 1) for n in range(rng.randrange(4))}
        if kind == 5:
            return [value(depth + 1) for _ in range(rng.randrange(4))]
        return [rng.randint(-99, 10 ** 12), rng.random(), rng.choice([True, None]), "x 12, \\ \" [3]", "\u00e9"][kind]

    def numbers(item):
        if isinstance(item, (dict, list)):
            return [n for one in (item.values() if isinstance(item, dict) else item) for n in numbers(one)]
        return [json.dumps(item)] if type(item) in (int, float) else []

    for _ in range(150):
        given = {"k": value(0), "l": [value(0)]}
        raw = json.dumps(given, indent=rng.choice([None, 1]))
        whole = [n for n, _ in answer_scan._json_in(raw).numbers]
        assert whole == numbers(given)
        for end in range(1, len(raw)):
            *before, last = [n for n, _ in answer_scan._json_in(raw[:end]).numbers] or [""]
            assert before == whole[:len(before)] and (whole[len(before):] or [""])[0].startswith(last)


async def test_what_is_no_number_of_its_own_is_masked_as_text():
    """Text that only starts like JSON, and keys, true and null."""
    scanner = scanner_for(ORG, ENDPOINT, ([_rule(config={"type": "regex", "pattern": "4111[0-9]*|true"})], {}))
    for text in ("[Note] call 4111", "{4111}", "[4111-22]", "[1 4111", '["a"] 4111', '"a" 4111', r'["C:\d", 4111]', "[1}4111", "[[1}, 4111", "[" * 600 + "4111", "4111 x", "4111"):
        assert json.loads(await scanner.arguments(json.dumps({"a": text, "4111": True}))) == {
            "a": text.replace("4111", MASK), "4111": True}
    parsed = {"4111": True, "a": [None, False, 1]}
    assert (await scanner.message_blocks([{"type": "tool_use", "input": parsed}]))[0]["input"] is parsed


async def test_a_mask_rule_that_matches_nothing_in_a_number_lets_it_pass(logged):
    raw = '{"n": 42}'
    scanner = scanner_for(ORG, ENDPOINT, ([_rule(config={"type": "regex", "pattern": "x*"})], {}))
    assert await scanner.arguments(raw) is raw and logged == []


@pytest.mark.parametrize("on_error, refused", [("block", True), ("allow", False)])
async def test_a_broken_rule_on_a_number_follows_the_setting(logged, on_error, refused):
    rule = _rule(config={"type": "regex", "pattern": "("})
    scanner = scanner_for(ORG, ENDPOINT, ([rule], {"content_filter_on_error": on_error}))
    raw = '{"n": [1, 2, 3]}'
    if refused:
        with pytest.raises(AnswerBlocked):
            await scanner.arguments(raw)
        assert len(logged) == 1
    else:
        assert await scanner.arguments(raw) is raw


async def test_too_many_numbers_for_the_time_are_refused_whatever_the_setting(monkeypatch):
    monkeypatch.setattr(guardrail_service, "REGEX_SCAN_SECONDS", -1)
    with pytest.raises(AnswerBlocked):
        await _scanner(content_filter_on_error="allow").arguments('{"n": 1}')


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


# ─── The shipped rules on tool calls, with the real engine ───────────────────


# As the guardrails page creates them (Guardrails/index.tsx, pii-ssn and pii-phone).
SSN_RULE = _rule("block", guardrail_type="pii", name="US Social Security numbers", config={
    "entities": {"US_SSN": "block"}, "score_thresholds": {"ALL": 0.8}, "language": "en"})
PHONE_RULE = _rule("mask", guardrail_type="pii", name="Phone numbers", config={
    "entities": {"PHONE_NUMBER": "mask"}, "score_thresholds": {"ALL": 0.7}, "language": "en"})
SSN, PHONE = "536-22-1234", "416-555-1234"


@pytest.fixture(scope="module")
def engine():
    if not presidio_engine.is_available() or presidio_engine._missing_spacy_models():
        pytest.skip("Presidio or its spaCy model is not installed")
    presidio_engine.warm_up()


@pytest.mark.parametrize("arguments", [
    {"ssn": SSN}, {"customer": {"ssn": [SSN]}}, {"ssn": {"value": SSN}}, {"a": [{"b": 1}], "rows": [{"SSN": SSN}]},
])
@pytest.mark.parametrize("read", [False, True])
async def test_the_field_name_counts_for_a_number_in_arguments(engine, arguments, read):
    scanner = scanner_for(ORG, ENDPOINT, ([SSN_RULE], {}))
    with pytest.raises(AnswerBlocked) as refused:
        if read:
            await scanner.message_blocks([{"type": "tool_use", "id": "t", "name": "f", "input": arguments}])
        else:
            await scanner.arguments(json.dumps(arguments))
    assert refused.value.detail == "Response blocked by guardrail: pii: US_SSN detected"


async def test_only_the_names_around_a_value_count(engine):
    scanner = scanner_for(ORG, ENDPOINT, ([PHONE_RULE], {}))
    raw = '{"phone": ["%s", {"x": "%s"}], "order": "%s", "list": [{"phone": "1"}, "%s"]}' % ((PHONE,) * 4)
    masked = {"phone": ["<PHONE_NUMBER>", {"x": "<PHONE_NUMBER>"}], "order": PHONE, "list": [{"phone": "1"}, PHONE]}
    assert json.loads(await scanner.arguments(raw)) == masked
    [block] = await scanner.message_blocks([{"type": "tool_use", "input": json.loads(raw)}])
    assert block["input"] == masked


def _pii(*types, action="block", **config):
    rule = _rule(action, guardrail_type="pii", config={"entities": dict.fromkeys(types, action), **config})
    return scanner_for(ORG, ENDPOINT, ([rule], {}))


@pytest.mark.parametrize("action", ["mask", "block"])
async def test_personal_data_in_a_whole_number_refuses_the_answer(engine, logged, action):
    for raw in ('{"a": 1, "card": %s}', '{"card": [%s', '{"body": "{\\"card\\": %s}"}'):
        logged.clear()
        with pytest.raises(AnswerBlocked) as refused:
            await _pii("CREDIT_CARD", action=action).arguments(raw % NUMBER)
        assert refused.value.detail == "Response blocked by guardrail: pii: CREDIT_CARD detected" and len(logged) == 1
    for literal in (f"{NUMBER}.5", f"{NUMBER}e0", f"{NUMBER}.0", f"0.{NUMBER}"):
        raw = '{"card": %s}' % literal
        assert await _pii("CREDIT_CARD", action=action).arguments(raw) is raw


async def test_names_places_and_dates_are_not_looked_for_in_numbers(engine):
    raw = json.dumps({"created": 1767225600, "year": 2026, "ms": [1767225600123, 20260101], "person": 1234567})
    for types in (("PERSON", "LOCATION", "DATE_TIME", "NRP"), ("DATE_TIME", "CREDIT_CARD")):
        assert await _pii(*types).arguments(raw) is raw


async def test_the_field_names_around_json_in_a_value_count_for_its_numbers(engine):
    scanner = scanner_for(ORG, ENDPOINT, ([PHONE_RULE], {}))
    for raw, refused in (('{"phone": "[4165551234]"}', True), ('{"x": "{\\"phone\\": 4165551234}"}', True),
                         ('{"phone": 4165551234}', True), ('{"phone": "x", "order": 4165551234}', False)):
        if refused:
            with pytest.raises(AnswerBlocked):
                await scanner.arguments(raw)
        else:
            assert await scanner.arguments(raw) is raw


def test_only_sorted_types_with_a_format_are_asked_for_in_numbers(engine, monkeypatch):
    asked = []
    monkeypatch.setattr(presidio_engine._analyzer, "analyze", lambda **options: asked.append(options["entities"]) or [])
    for types in (["DATE_TIME", "US_SSN", "A_NEW_TYPE"], None, ["PERSON"]):
        presidio_engine.analyze_numbers([("1", ())], types)
    by_format = {t for t, by in presidio_engine.PII_FOUND_BY.items() if by == "format"}
    assert asked[0] == ["US_SSN"] and set(asked[1]) == by_format and len(asked) == 2


def test_numbers_done_after_the_deadline_are_refused_too(engine, monkeypatch):
    monkeypatch.setattr(presidio_engine._analyzer, "analyze", lambda **options: time.sleep(0.02) or [])
    with pytest.raises(presidio_engine.PiiTextTooLong):
        presidio_engine.analyze_numbers([("1", ())], ["US_SSN"], deadline=time.monotonic() + 0.01)


async def test_a_rule_without_types_reads_numbers_for_all_with_a_format(engine):
    with pytest.raises(AnswerBlocked):
        await _pii().arguments('{"n": %s}' % NUMBER)
    raw = '{"year": 2026}'
    assert await _pii().arguments(raw) is raw


def test_every_type_of_personal_data_is_sorted(engine):
    """A new one: is it found by its format, or by language? See PII_FOUND_BY."""
    assert set(presidio_engine.supported_entities()) == set(presidio_engine.PII_FOUND_BY)
    assert set(presidio_engine.PII_FOUND_BY.values()) == {"format", "language"}


async def test_numbers_read_together_are_found_as_each_one_alone(engine):
    """One run of the analyzer for all of them, each with its own names only."""
    rng = random.Random(7)
    names = [(), ("ssn",), ("phone",), ("id",), ("account",), ("itin", "tax"), ("passport",), ("nhs",)]
    numbers = [(f"{rng.choice(['', '', '-'])}{rng.randrange(10 ** rng.randint(1, 19))}", rng.choice(names)) for _ in range(600)]
    numbers += [(NUMBER, ()), ("536904399", ("ssn",)), ("10000000146", ()), ("4165551234", ("phone",))]
    types = [t for t, by in presidio_engine.PII_FOUND_BY.items() if by == "format"]
    together = {}
    for d in presidio_engine.analyze_numbers(numbers, None):
        together.setdefault(d["number"], set()).add((d["entity_type"], d["start"], d["end"], d["score"], d["text"]))
    for at, (literal, around) in enumerate(numbers):
        alone = presidio_engine.analyze_text(literal, entities=types, context=list(around))
        assert together.get(at, set()) == {(d["entity_type"], d["start"], d["end"], d["score"], d["text"]) for d in alone}, literal


async def test_many_numbers_take_few_runs_of_the_analyzer(engine, monkeypatch):
    runs, analyze = [], presidio_engine._analyzer.analyze
    monkeypatch.setattr(presidio_engine._analyzer, "analyze", lambda **options: runs.append(1) or analyze(**options))
    raw = json.dumps({f"id_{n}": 10 ** 7 + n for n in range(5000)})
    assert await _pii("US_SSN", "CREDIT_CARD").arguments(raw) is raw
    assert len(runs) <= 10


async def test_numbers_that_take_too_long_are_refused(engine, monkeypatch):
    monkeypatch.setattr(presidio_engine, "PII_SCAN_SECONDS", -1)
    with pytest.raises(AnswerBlocked) as refused:
        await _pii("CREDIT_CARD").arguments('{"n": 1}')
    assert "too long" in refused.value.detail


# ─── Arguments that are not JSON ─────────────────────────────────────────────


@pytest.mark.parametrize("raw", [
    r'{"a": "x \u0053ECRETWORD", "b": "cut',
    r'{"a": "clean", "b": "\u0053ECRETWORD',  # the last string never ends
    r'{"a": "SECRETWORD", "b": "\u0053ECRETWORD',  # one is seen, one is not
    r'{"a": "x \u0053ECRETWORD \u00',
])
@pytest.mark.parametrize("action", ["mask", "block"])
async def test_a_match_behind_escapes_refuses_arguments_cut_off(logged, raw, action):
    with pytest.raises(AnswerBlocked) as refused:
        await _scanner(action).arguments(raw)
    assert refused.value.detail == REFUSAL
    assert logged[-1]["action_taken"] == "blocked"


async def test_what_is_seen_in_the_raw_text_is_masked_once(logged):
    raw = r'{"a": "one\nSECRETWORD\ttwo \"x\"", "b": "cut \u00'
    rule = _rule(config={"type": "regex", "pattern": WORD})
    assert await scanner_for(ORG, ENDPOINT, ([rule], {})).arguments(raw) == raw.replace(WORD, MASK)
    assert len(logged) == 1


@pytest.mark.parametrize("raw", [r'{"a": "clean\n\u00e9", "b": "cut \u00', '{"a": "\\', r'{"a": "\ud83d'])
async def test_clean_arguments_cut_off_in_an_escape_pass(logged, raw):
    assert await _scanner("block").arguments(raw) is raw
    assert logged == []


async def test_the_field_name_counts_behind_escapes(engine):
    raw = r'{"ssn": "\u0035\u0033\u0036-22-1234", "b": "cut'
    with pytest.raises(AnswerBlocked):
        await scanner_for(ORG, ENDPOINT, ([SSN_RULE], {})).arguments(raw)


# ─── Reasoning, all or nothing ───────────────────────────────────────────────


@pytest.mark.parametrize("field, clean, emptied", [
    ("reasoning_items", [{"id": "r", "summary": ["ok", WORD]}], [{"id": "r", "summary": ["", ""]}]),
    ("reasoning_details", [{"type": "reasoning.text", "text": WORD}], [{"type": "reasoning.text", "text": ""}]),
])
async def test_strings_in_a_list_of_reasoning_are_checked(field, clean, emptied):
    assert await _scanner().chat_message({field: clean}) == {field: emptied}
    with pytest.raises(AnswerBlocked):
        await _scanner("block").chat_message({field: clean})
    message = {field: [{"id": "r", "summary": ["ok"]}]}
    assert await _scanner("block").chat_message(message) is message


async def test_one_match_empties_all_reasoning_of_a_message():
    thinking = [{"type": "thinking", "thinking": "first", "signature": "s1"},
                {"type": "thinking", "thinking": WORD, "signature": "s2"}]
    emptied = [{**block, "thinking": ""} for block in thinking]
    out = await _scanner().chat_message({
        "content": [{"type": "thinking", "thinking": [{"type": "text", "text": "clean"}]}, {"type": "text", "text": "hi"}],
        "reasoning_content": f"first{WORD}", "thinking_blocks": thinking,
        "provider_specific_fields": {"reasoning": "first", "thinking": "first", "reasoning_text": "first"},
    })
    assert out == {
        "content": [{"type": "thinking", "thinking": [{"type": "text", "text": ""}]}, {"type": "text", "text": "hi"}],
        "reasoning_content": "", "thinking_blocks": emptied,
        "provider_specific_fields": {"reasoning": "", "thinking": "", "reasoning_text": ""},
    }
    text = {"type": "text", "text": "hi"}
    assert await _scanner().message_blocks([*thinking, text]) == [*emptied, text]


# ─── Audio ───────────────────────────────────────────────────────────────────


@pytest.mark.parametrize("action", ["mask", "block"])
async def test_a_match_in_a_transcript_refuses_the_answer(logged, action):
    audio = {"id": "a", "data": "UklGRg==", "transcript": f"it is {WORD}", "expires_at": 1}
    with pytest.raises(AnswerBlocked) as refused:
        await _scanner(action).chat_message({"content": None, "audio": audio})
    assert refused.value.detail == REFUSAL
    assert [(row["action_taken"], row["direction"]) for row in logged] == [("blocked", "output")]


async def test_a_clean_transcript_passes_and_the_sound_is_not_checked(logged):
    message = {"content": None, "audio": {"id": "a", "data": WORD, "transcript": "hello", "expires_at": 1}}
    assert await _scanner("block").chat_message(message) is message
    assert logged == []


# ─── Citations ───────────────────────────────────────────────────────────────


def _cited(text, *citations):
    return [{"type": "text", "text": text, "citations": list(citations)}]


GOOD = {"type": "char_location", "cited_text": "a source", "document_title": "Report", "start_char_index": 0}


@pytest.mark.parametrize("field", ["cited_text", "document_title", "url"])
async def test_a_citation_with_a_match_is_removed(field):
    bad = {**GOOD, field: f"x {WORD}"}
    assert await _scanner().message_blocks(_cited("hi", GOOD, bad)) == _cited("hi", GOOD)
    with pytest.raises(AnswerBlocked):
        await _scanner("block").message_blocks(_cited("hi", GOOD, bad))


async def test_the_citations_of_a_changed_text_are_removed():
    blocks = _cited(WORD, GOOD) + _cited("hi", GOOD)
    assert await _scanner().message_blocks(blocks) == _cited(MASK) + _cited("hi", GOOD)


async def test_clean_citations_are_the_same_object():
    for blocks in (_cited("hi", GOOD), [{"type": "text", "text": "hi", "citations": None}]):
        assert await _scanner("block").message_blocks(blocks) is blocks


ANNOTATION = {"type": "url_citation", "url_citation": {"title": "Report", "url": "https://example.com", "start_index": 0}}
SOURCES = {
    "citations": [[{**GOOD, "supported_text": "hi"}], ["https://example.com"]],
    "citationsContent": [{"content": [{"text": "hi"}], "citations": [{"title": "Report", "source": "x"}]}],
}


async def test_annotations_and_provider_citations():
    clean = {"content": "hi", "annotations": [ANNOTATION], "provider_specific_fields": SOURCES}
    assert await _scanner("block").chat_message(clean) is clean

    # The text changed: none of them stays.
    out = await _scanner().chat_message({**clean, "content": WORD})
    assert out == {"content": MASK, "annotations": [],
                   "provider_specific_fields": {"citations": [], "citationsContent": []}}

    # One of them has a match: that one goes.
    bad = {"type": "url_citation", "url_citation": {"title": WORD, "url": "https://example.com"}}
    message = {"content": "hi", "annotations": [ANNOTATION, bad], "provider_specific_fields": {
        "citations": [[GOOD, {**GOOD, "cited_text": WORD}], [f"https://example.com/{WORD}"]],
        "citationsContent": [*SOURCES["citationsContent"], {"content": [{"text": WORD}], "citations": []}],
    }}
    assert await _scanner().chat_message(message) == {
        "content": "hi", "annotations": [ANNOTATION],
        "provider_specific_fields": {"citations": [[GOOD], []], "citationsContent": SOURCES["citationsContent"]},
    }
    with pytest.raises(AnswerBlocked):
        await _scanner("block").chat_message(message)


# ─── Results of tools the provider ran, and other blocks ─────────────────────


BLOCKS = {
    "code output": lambda word: {
        "type": "bash_code_execution_tool_result", "tool_use_id": WORD,
        "content": {"type": "bash_code_execution_result", "stdout": word, "stderr": f"e {word}", "return_code": 0}},
    "lines of a file": lambda word: {
        "type": "text_editor_code_execution_tool_result", "tool_use_id": "t",
        "content": {"type": "text_editor_code_execution_str_replace_result", "lines": ["-a", word]}},
    "text of a tool": lambda word: {
        "type": "mcp_tool_result", "tool_use_id": "t", "is_error": False, "content": [{"type": "text", "text": word}]},
    "a plain string": lambda word: {"type": "mcp_tool_result", "tool_use_id": "t", "content": word},
    "a fetched page": lambda word: {
        "type": "web_fetch_tool_result", "tool_use_id": "t", "content": {"type": "web_fetch_result", "content": {
            "type": "document", "source": {"type": "text", "media_type": "text/plain", "data": word}}}},
    "a type of tomorrow": lambda word: {"type": "new_block", "words": [word], "signature": WORD},
}


@pytest.mark.parametrize("name", BLOCKS)
async def test_other_blocks_are_checked_like_text(name):
    block = BLOCKS[name]
    assert await _scanner().message_blocks([block(WORD)]) == [block(MASK)]
    with pytest.raises(AnswerBlocked):
        await _scanner("block").message_blocks([block(WORD)])
    clean = [block("fine")]
    assert await _scanner("block").message_blocks(clean) is clean


# A provider refuses a summary that comes back changed, and the app has dropped its
# history by then. The signature stays the original one.
SUMMARIES = {
    "its text": lambda word: {"type": "compaction", "content": f"We spoke of {word}", "signature": "SIGNED"},
    "with an encrypted one": lambda word: {"type": "compaction", "content": word, "encrypted_content": WORD},
    "a tool in it": lambda word: {"type": "compaction", "content": "So far", "tool_changes": [
        {"type": "tool_addition", "tool": {"type": "tool_definition", "definition": {"description": word}}}]},
    "a field of tomorrow": lambda word: {"type": "compaction", "content": "So far", "input": {"a": [word]}, "text": word},
    "a citation in it": lambda word: {"type": "compaction", "content": "So far", "citations": [{"title": word}]},
}


@pytest.mark.parametrize("action", ["mask", "block"])
@pytest.mark.parametrize("name", SUMMARIES)
async def test_a_summary_is_never_changed(logged, name, action):
    block = SUMMARIES[name]

    def places(word):
        yield "message_blocks", [block(word)]
        yield "message", {"type": "message", "role": "assistant", "content": [{"type": "text", "text": "hi"}, block(word)]}
        for fields in ({"compaction_blocks": [block(word)]}, {"compaction_start": block(word)},
                       {"compaction_delta": {**block(word), "type": "compaction_delta"}}):
            yield "chat_message", {"content": "hi", "provider_specific_fields": fields}
            yield "chat_message", {"content": "hi", **fields}

    for check, value in places(WORD):
        logged.clear()
        with pytest.raises(AnswerBlocked) as refused:
            await getattr(_scanner(action), check)(value)
        assert refused.value.detail == REFUSAL and logged
    for check, value in places("fine"):
        assert await getattr(_scanner(action), check)(value) is value


async def test_a_summary_goes_out_whole_beside_a_masked_text():
    summary = SUMMARIES["its text"]("the order")
    blocks = [{"type": "text", "text": WORD}, summary]
    assert await _scanner().message_blocks(blocks) == [{"type": "text", "text": MASK}, summary]


@pytest.mark.parametrize("raw", [
    json.dumps({"content": "a\\b " * 20_000}), json.dumps({"content": "a\\b " * 20_000})[:-2],
    json.dumps({"body": json.dumps({"content": "a\\b " * 20_000})}),
], ids=["text with a backslash", "cut off", "JSON in it"])
async def test_long_arguments_are_read_off_the_event_loop(monkeypatch, raw):
    """What takes longer with a longer text would hold up every other request."""
    loop, here = threading.get_ident(), []

    def noted(work):
        def call(text, *args, **kwargs):
            if threading.get_ident() == loop and isinstance(text, str) and len(text) > 20_000:
                here.append(work.__name__)
            return work(text, *args, **kwargs)
        return call

    monkeypatch.setattr(text_positions, "visible", noted(text_positions.visible))
    monkeypatch.setattr(answer_scan, "visible", noted(answer_scan.visible))
    monkeypatch.setattr(text_positions, "_escapes", noted(text_positions._escapes))
    monkeypatch.setattr(answer_scan.json, "loads", noted(json.loads))
    assert await _scanner("block").arguments(raw) is raw
    assert here == []


async def test_web_search_results_and_files_are_not_checked():
    blocks = [
        {"type": "web_search_tool_result", "tool_use_id": "t", "content": [
            {"type": "web_search_result", "title": WORD, "url": "https://example.com", "encrypted_content": "x"}]},
        {"type": "web_fetch_tool_result", "tool_use_id": "t", "content": {"type": "web_fetch_result", "content": {
            "type": "document", "source": {"type": "base64", "media_type": "application/pdf", "data": f"{WORD}+A"}}}},
    ]
    assert await _scanner("block").message_blocks(blocks) is blocks
    message = {"content": "hi", "provider_specific_fields": {"web_search_results": blocks}}
    assert await _scanner("block").chat_message(message) is message


def _code(word):
    return [{"type": "code_interpreter_call", "id": "c", "code": f"print('{word}')", "container_id": WORD,
             "status": "completed", "outputs": [{"type": "logs", "logs": word}]}]


# Each field as LiteLLM gives it, with a word; the word is masked in its place.
PROVIDER_FIELDS = {
    "code_interpreter_results": _code,
    "tool_results": lambda word: [BLOCKS["code output"](word), BLOCKS["lines of a file"](word)],
    "server_tool_calls": lambda word: [_call('{"command": "%s"}' % word)],
    "web_search_calls": lambda word: [{"type": "web_search_call", "id": "w", "status": "completed", "action": {
        "type": "search", "query": word, "queries": [word], "sources": [{"type": "url", "url": WORD}]}}],
}


@pytest.mark.parametrize("field", PROVIDER_FIELDS)
async def test_provider_fields_are_checked_by_kind(field):
    value = PROVIDER_FIELDS[field]
    assert await _scanner().chat_message({"provider_specific_fields": {field: value(WORD)}}) == {
        "provider_specific_fields": {field: value(MASK)}}
    with pytest.raises(AnswerBlocked):
        await _scanner("block").chat_message({"provider_specific_fields": {field: value(WORD)}})
    clean = {"provider_specific_fields": {field: value("fine")}}
    assert await _scanner("block").chat_message(clean) is clean


async def test_an_unknown_field_with_a_match_is_dropped():
    fields = {"notes": {"a": [WORD]}, "stop_details": {"explanation": "fine", "n": 1}, "signature": WORD}
    kept = {"stop_details": fields["stop_details"], "signature": WORD}
    assert await _scanner().chat_message({"provider_specific_fields": fields}) == {"provider_specific_fields": kept}
    assert await _scanner().chat_message({"content": "hi", "notes": WORD}) == {"content": "hi"}
    with pytest.raises(AnswerBlocked):
        await _scanner("block").chat_message({"provider_specific_fields": fields})
    message = {"provider_specific_fields": kept}
    assert await _scanner("block").chat_message(message) is message


# ─── Shapes the scanner does not know ────────────────────────────────────────


class Model:
    """An object with the text in an attribute, as a provider library returns it."""

    text = content = arguments = WORD


@pytest.mark.parametrize("message", [
    Model(), None, [], "text",
    {"content": Model()}, {"content": {"text": "hi"}}, {"content": [Model()]}, {"content": ["hi"]},
    {"content": [{"type": "text", "text": Model()}]}, {"refusal": Model()}, {"audio": Model()},
    {"audio": {"transcript": Model()}}, {"tool_calls": Model()}, {"tool_calls": [Model()]},
    {"tool_calls": [{"function": Model()}]}, {"tool_calls": [{"function": {"arguments": Model()}}]},
    {"tool_calls": [{"custom": {"input": Model()}}]}, {"function_call": Model()}, {"reasoning_content": Model()},
    {"thinking_blocks": [Model()]}, {"annotations": Model()}, {"annotations": [Model()]},
    {"provider_specific_fields": Model()}, {"provider_specific_fields": {"notes": Model()}},
    {"provider_specific_fields": {"tool_results": Model()}},
], ids=str)
async def test_a_chat_message_of_another_shape_is_refused(message):
    with pytest.raises(AnswerBlocked) as refused:
        await _scanner().chat_message(message)
    assert answer_scan.NOT_CHECKED in refused.value.detail


@pytest.mark.parametrize("blocks", [
    Model(), None, {}, "text", [Model()], [None], ["hi"], [{"type": "text", "text": Model()}],
    [{"type": "text", "text": "hi", "citations": Model()}], [{"type": "tool_use", "input": Model()}],
    [{"type": "thinking", "thinking": Model()}], [{"type": "new", "content": Model()}],
])
async def test_blocks_of_another_shape_are_refused(blocks):
    with pytest.raises(AnswerBlocked) as refused:
        await _scanner().message_blocks(blocks)
    assert answer_scan.NOT_CHECKED in refused.value.detail


@pytest.mark.parametrize("call", ["text", "arguments", "reasoning"])
@pytest.mark.parametrize("value", [None, 5, Model()])
async def test_a_part_that_is_no_string_is_refused(call, value):
    with pytest.raises(AnswerBlocked):
        await getattr(_scanner(), call)(value)


async def test_an_error_is_hidden_without_changing_the_settings(monkeypatch):
    given = {}

    async def scan(**kwargs):
        given.update(kwargs)
        return proxy_service.ScanResult()

    monkeypatch.setattr(proxy_service, "scan_text_async", scan)
    settings = {"pii_on_error": "allow"}
    await scanner_for(ORG, ENDPOINT, ([_rule()], settings)).text("hi")
    assert given["settings"] == settings and given["hide_text"] is True
    given.clear()
    await proxy_service.run_guardrails(
        ORG, [{"role": "user", "content": "hi"}], ENDPOINT, config=([_rule(scope="input")], settings))
    assert set(given) == {"text", "guardrail_rules", "settings"}  # a prompt as before


async def test_arguments_deeper_than_the_limit_are_refused():
    def nested(depth):
        return '{"a":' * depth + '"x"' + "}" * depth

    assert await _scanner().arguments(nested(answer_scan._MAX_DEPTH - 1)) == nested(answer_scan._MAX_DEPTH - 1)
    with pytest.raises(AnswerBlocked):
        await _scanner().arguments(nested(answer_scan._MAX_DEPTH))


# ─── Ids and encrypted content inside what a tool returned ───────────────────


@pytest.fixture
def scanned(monkeypatch):
    """The texts given to the scan."""
    texts = []
    scan = proxy_service.scan_text_async

    async def recorded(**kwargs):
        texts.append(kwargs["text"])
        return await scan(**kwargs)

    monkeypatch.setattr(proxy_service, "scan_text_async", recorded)
    return texts


def _result(content):
    return [{"type": "mcp_tool_result", "tool_use_id": WORD, "id": WORD, "content": content}]


@pytest.mark.parametrize("data", [
    {"customer_id": WORD}, {"id": WORD}, {"rows": [{"signature": WORD}]}, {"media_type": WORD}, {"encrypted_x": WORD},
    {"type": "base64", "data": WORD}, {"type": "base64", "media_type": "text/plain", "data": WORD},
    {"type": "document", "source": {"type": "base64", "data": WORD}},
    {"file_id": WORD}, {"type": "other", "file_id": WORD}, {"type": "other", "encrypted_content": WORD},
    {"type": "code_execution_output", "file_id": [WORD]},
])
async def test_a_value_in_a_tools_data_is_not_exempt_by_its_name(data):
    masked = json.loads(json.dumps(data).replace(WORD, MASK))
    assert await _scanner().message_blocks(_result(data)) == _result(masked)
    with pytest.raises(AnswerBlocked):
        await _scanner("block").message_blocks(_result([data]))


async def test_known_files_and_encrypted_content_stay(scanned):
    pdf = WORD * 200_000
    blocks = [
        {"type": "web_fetch_tool_result", "tool_use_id": "t", "content": {"type": "web_fetch_result", "content": {
            "type": "document", "source": {"type": "base64", "media_type": "application/pdf", "data": pdf}}}},
        {"type": "code_execution_tool_result", "tool_use_id": "t", "content": {
            "type": "encrypted_code_execution_result", "encrypted_stdout": WORD, "stderr": "", "return_code": 0,
            "content": [{"type": "code_execution_output", "file_id": WORD}]}},
        {"type": "bash_code_execution_tool_result", "tool_use_id": "t", "content": {
            "type": "bash_code_execution_result", "stdout": "ok", "stderr": "", "return_code": 0,
            "content": [{"type": "bash_code_execution_output", "file_id": WORD}]}},
    ]
    assert await _scanner("block").message_blocks(blocks) is blocks
    assert not any(WORD in text for text in scanned)
    message = {"content": "hi", "provider_specific_fields": {"tool_results": blocks}}
    assert await _scanner("block").chat_message(message) is message


async def test_the_rest_of_an_encrypted_result_is_checked():
    def block(word):
        return [{"type": "code_execution_tool_result", "tool_use_id": "t", "content": {
            "type": "encrypted_code_execution_result", "encrypted_stdout": WORD, "stderr": word, "content": []}}]

    assert await _scanner().message_blocks(block(WORD)) == block(MASK)


# ─── JSON in a string of the arguments ───────────────────────────────────────


def _nested(text, levels):
    """text as the value in JSON in a string in JSON..., its first letter escaped."""
    inner = '{"note": "\\u%04x%s"}' % (ord(text[0]), text[1:])
    for _ in range(levels - 1):
        inner = json.dumps({"note": inner})
    return inner


@pytest.mark.parametrize("action", ["mask", "block"])
@pytest.mark.parametrize("read", [False, True])
@pytest.mark.parametrize("value", [
    _nested(WORD, 1), _nested(WORD, 2), _nested(WORD, 3), "\n " + _nested(WORD, 1), f"[{_nested(WORD, 1)}, 1]",
    '{"note": "\\u0053ECRETWORD',  # cut off
])
async def test_a_match_behind_escapes_in_a_value_refuses(logged, action, read, value):
    arguments = {"rows": [{"body": value}]}
    with pytest.raises(AnswerBlocked) as refused:
        if read:
            await _scanner(action).message_blocks([{"type": "tool_use", "id": "t", "name": "f", "input": arguments}])
        else:
            await _scanner(action).arguments(json.dumps(arguments))
    assert refused.value.detail == REFUSAL
    assert [row["action_taken"] for row in logged] == ["blocked"]


async def test_more_levels_than_are_read_refuse():
    for raw in (json.dumps({"body": _nested("clean", 5)}), '{"body": "cut ' + "\\" * 32):
        with pytest.raises(AnswerBlocked) as refused:
            await _scanner().arguments(raw)
        assert answer_scan.NOT_CHECKED in refused.value.detail


async def test_json_in_a_value_that_is_seen_as_it_stands_is_masked(logged):
    raw = json.dumps({"body": json.dumps({"a": f'say "{WORD}"\n', "b": "é"})})
    assert await _scanner().arguments(raw) == raw.replace(WORD, MASK)
    assert len(logged) == 1
    clean = raw.replace(WORD, "x")
    assert await _scanner("block").arguments(clean) is clean


@pytest.mark.parametrize("value", [
    r"C:\u0053ECRETWORD\new", r"^\u0053ECRETWORD\d+$", r'print("\u0053ECRETWORD")',
])
async def test_another_value_with_a_backslash_is_read_once(scanned, value):
    raw = json.dumps({"value": value})
    assert await _scanner("block").arguments(raw) is raw
    assert scanned == [value]


async def test_the_names_around_json_in_a_value_count(engine):
    raw = json.dumps({"ssn": r'["\u0035\u0033\u0036-22-1234"]'})
    with pytest.raises(AnswerBlocked):
        await scanner_for(ORG, ENDPOINT, ([SSN_RULE], {})).arguments(raw)


async def test_the_work_for_escaped_arguments_grows_with_their_size():
    async def work(matches):
        steps = 0

        def trace(frame, _event, _arg):
            nonlocal steps
            if frame.f_code.co_filename != answer_scan.__file__:
                return None
            steps += 1
            return trace

        raw = '{"a": "' + f"{WORD} \\n " * matches
        before = sys.gettrace()
        sys.settrace(trace)
        try:
            masked = await _scanner().arguments(raw)
        finally:
            sys.settrace(before)
        assert masked == raw.replace(WORD, MASK)
        return steps

    assert await work(200) < 3 * await work(100)


# ─── Unknown keys of a tool call, reasoning in results ───────────────────────


@pytest.mark.parametrize("call", [
    lambda word: {"id": WORD, "type": "mcp", "index": 0, "mcp": {"server": "s", "arguments": {"to": word}}},
    lambda word: _call("{}", parsed_arguments={"to": [word]}),
    lambda word: {**_call("{}"), "output": word},
    lambda word: {"id": "c", "type": "custom", "custom": {"name": WORD, "input": "x", "note": word}},
], ids=["another type", "of the function", "of the call", "of a custom tool"])
@pytest.mark.parametrize("field", ["tool_calls", "server_tool_calls"])
async def test_unknown_keys_of_a_tool_call_are_checked(call, field):
    def message(word):
        calls = {field: [call(word)]}
        return calls if field == "tool_calls" else {"provider_specific_fields": calls}

    assert await _scanner().chat_message(message(WORD)) == message(MASK)
    with pytest.raises(AnswerBlocked):
        await _scanner("block").chat_message(message(WORD))
    clean = message("fine")
    assert await _scanner("block").chat_message(clean) is clean


async def test_unknown_keys_of_a_function_call_are_checked():
    message = {"function_call": {"name": WORD, "arguments": "{}", "parsed_arguments": {"a": WORD}}}
    out = await _scanner().chat_message(message)
    assert out == {"function_call": {"name": WORD, "arguments": "{}", "parsed_arguments": {"a": MASK}}}


async def test_what_stands_beside_a_transcript_is_checked():
    audio = {"id": WORD, "data": WORD, "expires_at": 1, "transcript": "fine", "note": WORD}
    assert (await _scanner().chat_message({"audio": audio}))["audio"] == {**audio, "note": MASK}


@pytest.mark.parametrize("field", ["tool_results", "compaction_blocks", "code_interpreter_results", "web_search_results"])
@pytest.mark.parametrize("kind", ["thinking", "reasoning"])
async def test_reasoning_among_results_is_checked(field, kind):
    def message(text, other="first"):
        return {"reasoning_content": other, "provider_specific_fields": {
            field: [{"type": kind, "thinking": text, "signature": "s"}]}}

    assert await _scanner().chat_message(message(WORD)) == message("", "")
    with pytest.raises(AnswerBlocked):
        await _scanner("block").chat_message(message(WORD))
    clean = message("fine")
    assert await _scanner("block").chat_message(clean) is clean


# ─── Files and encrypted content only where a provider puts them ─────────────


BASE64 = "U1NOIDUzNi0yMi0xMjM0"
PRETENDED = {
    "a file": {"type": "document", "source": {"type": "base64", "media_type": "x", "data": WORD}},
    "a file id": {"type": "code_execution_output", "file_id": WORD},
    "a file id of bash": {"type": "bash_code_execution_output", "file_id": WORD},
    "encrypted output": {"type": "encrypted_code_execution_result", "encrypted_stdout": WORD},
    "an encrypted page": {"type": "web_search_result", "encrypted_content": WORD},
    "an encrypted index": {"type": "web_search_result_location", "encrypted_index": WORD},
}


@pytest.mark.parametrize("shape", PRETENDED)
@pytest.mark.parametrize("kind", ["mcp_tool_result", "new_block"])
async def test_a_tool_cannot_copy_an_exempt_shape(shape, kind):
    def blocks(data):
        return [{"type": kind, "tool_use_id": "t", "content": data}]

    masked = json.loads(json.dumps(PRETENDED[shape]).replace(WORD, MASK))
    assert await _scanner().message_blocks(blocks(PRETENDED[shape])) == blocks(masked)
    with pytest.raises(AnswerBlocked):
        await _scanner("block").message_blocks(blocks([PRETENDED[shape]]))


@pytest.mark.parametrize("kind, shape", [
    ("web_fetch_tool_result", "a file id"), ("web_fetch_tool_result", "encrypted output"),
    ("bash_code_execution_tool_result", "a file"), ("code_execution_tool_result", "an encrypted index"),
])
async def test_one_provider_tool_has_not_the_shapes_of_another(kind, shape):
    with pytest.raises(AnswerBlocked):
        await _scanner("block").message_blocks([{"type": kind, "tool_use_id": "t", "content": PRETENDED[shape]}])


async def test_encrypted_content_of_an_unknown_block_is_checked():
    block = {"type": "new_block", "encrypted_content": WORD}
    assert await _scanner().message_blocks([block]) == [{**block, "encrypted_content": MASK}]


async def test_the_encrypted_index_of_a_citation_stays():
    blocks = _cited("hi", {"type": "web_search_result_location", "url": "https://example.com", "encrypted_index": WORD})
    assert await _scanner("block").message_blocks(blocks) is blocks


def _fetched(data):
    return [{"type": "web_fetch_tool_result", "tool_use_id": "t", "content": {"type": "web_fetch_result", "content": {
        "type": "document", "source": {"type": "base64", "media_type": "application/pdf", "data": data}}}}]


@pytest.mark.parametrize("data", [
    f"ssn {WORD}", f"{WORD}é", f"{BASE64}={WORD}", f"{BASE64}==={BASE64}{WORD}", f"{WORD}x",
    "A" * (4 << 20) + f"{WORD} x",
], ids=["text", "no ASCII", "padding", "more padding", "a wrong length", "after a long part"])
async def test_a_file_that_is_no_base64_is_checked_as_text(data):
    with pytest.raises(AnswerBlocked):
        await scanner_for(ORG, ENDPOINT, ([_rule("block", config={"type": "regex", "pattern": WORD})], {})).message_blocks(
            _fetched(data))


@pytest.mark.parametrize("data", ["", BASE64, "QQ==", "A" * (4 << 20) + "QQ=="])
async def test_a_real_file_is_not_scanned_nor_read_on_the_event_loop(monkeypatch, scanned, data):
    threads = []
    is_base64 = answer_scan._is_base64

    def recorded(text):
        threads.append(threading.current_thread())
        return is_base64(text)

    monkeypatch.setattr(answer_scan, "_is_base64", recorded)
    blocks = _fetched(data)
    assert await _scanner("block").message_blocks(blocks) is blocks
    assert data not in [text for text in scanned if text]
    assert len(threads) == 1 and threads[0] is not threading.current_thread()


# ─── Which values are read again ─────────────────────────────────────────────


@pytest.mark.parametrize("value", [
    r'"\u0053ECRETWORD"', ' "\\u0053ECRETWORD"\n', '"two\nlines \\u0053ECRETWORD"',
    '\ufeff{"a": "\\u0053ECRETWORD"}', '\u200b\u2060 ["\\u0053ECRETWORD"]', '\ufeff\u200b"\\u0053ECRETWORD"',
    '\ufeff{"a": "\\u0053ECRETWORD',  # cut off
    json.dumps(r'"\u0053ECRETWORD"'),
])
@pytest.mark.parametrize("read", [False, True])
async def test_any_json_in_a_value_is_read_again(value, read):
    with pytest.raises(AnswerBlocked) as refused:
        if read:
            await _scanner().message_blocks([{"type": "tool_use", "id": "t", "name": "f", "input": {"a": value}}])
        else:
            await _scanner().arguments(json.dumps({"a": value}))
    assert refused.value.detail == REFUSAL


@pytest.mark.parametrize("value", [
    r'"C:\u0053ECRETWORD\new" /s', r'\ufeff\u0053ECRETWORD', r'"a" + "\u0053ECRETWORD"', "\ufeffC:\\u0053ECRETWORD",
    r'"\d+\u0053ECRETWORD"',  # not JSON: \d is no escape
])
async def test_paths_and_code_with_quotes_are_read_once(scanned, value):
    raw = json.dumps({"value": value})
    assert await _scanner("block").arguments(raw) is raw
    assert scanned == [value]


# ─── Ordinary answers that the shape checks could break ──────────────────────


ANY_TYPE = [["string", "null"], {"enum": ["a"]}, 5, None]


@pytest.mark.parametrize("kind", ANY_TYPE, ids=str)
async def test_a_type_that_is_no_string_is_no_type(kind):
    def parts(word):
        schema = {"type": kind, "description": word, "items": {"type": kind, "note": word}}
        call = {"id": "c", "type": "function", "function": {"name": "f", "arguments": "{}", "schema": schema}}
        return (
            [{"type": "mcp_tool_result", "tool_use_id": "t", "content": schema}, {"type": "new_block", "schema": schema},
             {"type": kind, "text": word, "schema": schema}],
            {"content": [{"type": kind, "text": word}], "tool_calls": [call, {"type": kind, "note": word}],
             "annotations": [{"type": kind, "title": "fine"}],
             "provider_specific_fields": {
                 "tool_results": [{"type": kind, "content": schema}], "web_search_calls": [{"type": kind, "note": word}],
                 "notes": [schema] if word == "fine" else []}},
        )

    blocks, message = parts("fine")
    assert await _scanner("block").message_blocks(blocks) is blocks
    assert await _scanner("block").chat_message(message) is message
    blocks, message = parts(WORD)
    masked_blocks, masked_message = parts(MASK)
    assert await _scanner().message_blocks(blocks) == masked_blocks
    # The text changed, so its annotations go.
    assert await _scanner().chat_message(message) == {**masked_message, "annotations": []}


def _calls(caller):
    """The caller in each place where a provider writes one."""
    return {
        "a tool call": {"tool_calls": [{**_call("{}"), "caller": caller}]},
        "a server tool call": {"provider_specific_fields": {"server_tool_calls": [{**_call("{}"), "caller": caller}]}},
        "tool_use": [{"type": "tool_use", "id": "t", "name": "f", "input": {}, "caller": caller}],
        "server_tool_use": [{"type": "server_tool_use", "id": "t", "name": "f", "input": {}, "caller": caller}],
        "web_fetch_tool_result": [{"type": "web_fetch_tool_result", "tool_use_id": "t", "content": {}, "caller": caller}],
    }


def _checked(answer, action="mask"):
    scanner = _scanner(action)
    return scanner.message_blocks(answer) if isinstance(answer, list) else scanner.chat_message(answer)


@pytest.mark.parametrize("place", _calls(None))
async def test_only_the_tool_id_of_a_caller_stays(place):
    clean = _calls({"type": "code_execution_20260120", "tool_id": WORD})[place]
    assert await _checked(clean, "block") is clean
    for caller in (
        {"type": "direct", "note": WORD}, {"type": WORD}, {"tool_id": [WORD]}, {"tool_id": {"tool_id": WORD}},
        {"a": {"tool_id": WORD}}, {"a": {"caller": {"tool_id": WORD}}}, [{"tool_id": WORD}], WORD,
    ):
        masked = json.loads(json.dumps(caller).replace(WORD, MASK))
        assert await _checked(_calls(caller)[place]) == _calls(masked)[place]


@pytest.mark.parametrize("answer", [
    [{"type": "tool_use", "id": "t", "name": "f", "input": {"caller": {"tool_id": WORD}}}],
    [{"type": "mcp_tool_result", "tool_use_id": "t", "content": {"caller": {"tool_id": WORD}}}],
    [{"type": "new_block", "caller": {"tool_id": WORD}}],
    {"tool_calls": [_call("{}", caller={"tool_id": WORD})]},
    {"content": [{"type": "new_part", "caller": {"tool_id": WORD}}]},
])
async def test_a_caller_elsewhere_is_checked(answer):
    with pytest.raises(AnswerBlocked):
        await _checked(answer, "block")


def _tools_found(references, kind="tool_search_tool_result", key="tool_references"):
    return [{"type": kind, "tool_use_id": "t", "content": {"type": "tool_search_tool_search_result", key: references}}]


async def test_the_names_of_tools_found_stay():
    blocks = _tools_found([{"type": "tool_reference", "tool_name": WORD}])
    assert await _scanner("block").message_blocks(blocks) is blocks
    message = {"content": "hi", "provider_specific_fields": {"tool_results": blocks}}
    assert await _scanner("block").chat_message(message) is message


@pytest.mark.parametrize("blocks", [
    _tools_found([{"type": "tool_reference", "tool_name": "f", "note": WORD}]),
    _tools_found([{"type": "tool_reference", "tool_name": [WORD]}]),
    _tools_found([{"type": "tool_reference", "a": {"tool_name": WORD}}]),
    _tools_found([{"type": "tool_reference", "tool_name": WORD}], key="other"),
    _tools_found([{"type": "tool_reference", "tool_name": WORD}], kind="mcp_tool_result"),
])
async def test_a_tool_name_elsewhere_in_a_result_is_checked(blocks):
    with pytest.raises(AnswerBlocked):
        await _scanner("block").message_blocks(blocks)


# As the guardrails page creates them, and a keyword that is in none of the answers.
SHIPPED_RULES = [
    _rule(action, id=number, guardrail_type="pii", name=entity, config={
        "entities": {entity: action}, "score_thresholds": {"ALL": threshold}, "language": "en"})
    for number, (entity, action, threshold) in enumerate([
        ("EMAIL_ADDRESS", "mask", 0.7), ("PHONE_NUMBER", "mask", 0.7), ("CREDIT_CARD", "block", 0.8),
        ("US_SSN", "block", 0.8), ("PERSON", "mask", 0.6), ("IBAN_CODE", "block", 0.8),
    ], start=2)
] + [_rule("block")]
SCHEMA = {
    "type": "object", "required": ["path"], "additionalProperties": False,
    "properties": {"path": {"type": ["string", "null"], "description": "the file to read"},
                   "limit": {"type": "integer", "minimum": 1}},
}
CODE = "import re\nrows = open('C:\\\\data\\\\new.csv').read().split('\\n')\nprint(len(rows), re.findall(r'\\d+\\s', rows[0]))"


def _ids(seed):
    """Ids in the form the providers give them."""
    rnd = random.Random(seed)
    return lambda prefix: prefix + "".join(rnd.choices(string.ascii_letters + string.digits, k=22))


def _full_blocks(new_id):
    search, run, fetch, find, ask = (new_id("srvtoolu_01") for _ in range(5))
    page = {"type": "web_search_result", "title": "Release notes", "url": "https://example.com/notes",
            "encrypted_content": new_id("Eq"), "page_age": "2 days ago"}
    return [
        {"type": "thinking", "thinking": "I should read the file first.", "signature": new_id("Eu")},
        {"type": "text", "text": "I will look at the data and the release notes.", "citations": None},
        {"type": "server_tool_use", "id": search, "name": "web_search", "input": {"query": "release notes"},
         "caller": {"type": "direct"}},
        {"type": "web_search_tool_result", "tool_use_id": search, "content": [page], "caller": {"type": "direct"}},
        {"type": "text", "text": "The new version is faster.", "citations": [
            {"type": "web_search_result_location", "url": page["url"], "title": page["title"],
             "cited_text": "The new version is faster.", "encrypted_index": new_id("Eo")}]},
        {"type": "server_tool_use", "id": run, "name": "code_execution", "input": {"code": CODE}},
        {"type": "code_execution_tool_result", "tool_use_id": run, "content": {
            "type": "code_execution_result", "stdout": "42 ['7 ']\n", "stderr": "", "return_code": 0,
            "content": [{"type": "code_execution_output", "file_id": new_id("file_01")}]}},
        {"type": "server_tool_use", "id": fetch, "name": "web_fetch", "input": {"url": "https://example.com/a.pdf"}},
        {"type": "web_fetch_tool_result", "tool_use_id": fetch, "content": {
            "type": "web_fetch_result", "url": "https://example.com/a.pdf", "retrieved_at": "2026-12-31T10:00:00Z",
            "content": {"type": "document", "title": "Report", "citations": {"enabled": True}, "source": {
                "type": "base64", "media_type": "application/pdf", "data": "JVBERi0xLjcK" * 5000}}}},
        {"type": "server_tool_use", "id": find, "name": "tool_search_tool_regex", "input": {"query": "file"}},
        *[{**block, "tool_use_id": find} for block in _tools_found([
            {"type": "tool_reference", "tool_name": name} for name in ("read_file", "Jordan_lookup")])],
        {"type": "mcp_tool_use", "id": ask, "name": "describe", "server_name": "files", "input": {"tool": "read_file"}},
        {"type": "mcp_tool_result", "tool_use_id": ask, "is_error": False, "content": [
            {"type": "text", "text": json.dumps(SCHEMA)}, SCHEMA]},
        {"type": "tool_use", "id": new_id("toolu_01"), "name": "write_file",
         "input": {"path": "src/new.py", "content": CODE, "limit": None},
         "caller": {"type": "code_execution_20260120", "tool_id": run}},
    ]


def _full_message(new_id):
    """The same answer as a chat completion, in the fields LiteLLM uses."""
    blocks = _full_blocks(new_id)

    def of(*kinds):
        return [block for block in blocks if block["type"] in kinds]

    def call(block):
        arguments = json.dumps(block["input"])
        made = {"id": block["id"], "type": "function", "function": {"name": block["name"], "arguments": arguments}}
        return {**made, "caller": block["caller"]} if "caller" in block else made

    [thinking], [used] = of("thinking"), of("tool_use")
    return {
        "role": "assistant", "content": "The new version is faster.", "refusal": None, "function_call": None,
        "tool_calls": [{**call(used), "index": 0}], "reasoning_content": thinking["thinking"],
        "thinking_blocks": [thinking], "annotations": [{"type": "url_citation", "url_citation": {
            "start_index": 0, "end_index": 26, "title": "Release notes", "url": "https://example.com/notes"}}],
        "provider_specific_fields": {
            "citations": [[{**c, "supported_text": block["text"]} for c in block["citations"]]
                          for block in of("text") if block["citations"]],
            "thinking_blocks": [thinking], "server_tool_calls": [call(block) for block in of("server_tool_use")],
            "web_search_results": of("web_search_tool_result", "web_fetch_tool_result"),
            "tool_results": of("code_execution_tool_result", "tool_search_tool_result", "mcp_tool_result"),
            "code_interpreter_results": [{
                "type": "code_interpreter_call", "id": new_id("ci_"), "code": CODE, "container_id": new_id("cntr_"),
                "status": "completed", "outputs": [{"type": "logs", "logs": "42\n"}]}],
            "web_search_calls": [{"type": "web_search_call", "id": new_id("ws_"), "status": "completed", "action": {
                "type": "search", "query": "release notes", "sources": [{"type": "url", "url": "https://example.com"}]}}],
        },
    }


@pytest.mark.parametrize("seed", range(6))
async def test_a_full_answer_without_a_match_comes_back_as_it_was(engine, logged, seed):
    scanner = scanner_for(ORG, ENDPOINT, (SHIPPED_RULES, {}))
    blocks, message = _full_blocks(_ids(seed)), _full_message(_ids(seed))
    before = json.dumps([blocks, message])
    # Not only the same object: compared by content first, so that a change can be read.
    assert await scanner.message_blocks(blocks) == blocks
    assert await scanner.chat_message(message) == message
    assert await scanner.message_blocks(blocks) is blocks
    assert json.dumps([blocks, message]) == before
    assert logged == []


# ─── A whole chat completion ─────────────────────────────────────────────────


def _completion(*choices, **fields):
    return {"id": "c", "object": "chat.completion", "created": 1, "model": "m", "choices": list(choices),
            "usage": {"prompt_tokens": 1}, "cost_usd": 0.1, **fields}


def _choice(content, index=0, **fields):
    return {"index": index, "finish_reason": "stop", "message": {"role": "assistant", "content": content}, **fields}


async def test_a_clean_completion_is_the_same_object():
    completion = _completion(_choice("fine", logprobs={"content": [{"token": "fine"}]}), citations=["u"])
    assert await _scanner().chat_completion(completion) is completion


async def test_every_choice_is_checked_and_a_masked_one_loses_its_logprobs():
    logprobs = {"content": [{"token": "SECRET"}, {"token": "WORD"}]}
    completion = _completion(_choice("fine", logprobs=logprobs), _choice(WORD, 1, logprobs=logprobs))
    checked = await _scanner().chat_completion(completion)
    assert checked["choices"] == [_choice("fine", logprobs=logprobs), _choice(MASK, 1)]
    assert completion["choices"][1]["logprobs"] is logprobs


async def test_fields_beside_the_message_and_the_choices_are_checked():
    fields = {"finish_message": WORD, "native_finish_reason": "STOP"}
    completion = _completion(
        _choice("fine", provider_specific_fields=fields, note=WORD), grounding=[{"text": WORD}], kept=["a"],
    )
    checked = await _scanner().chat_completion(completion)
    assert checked["choices"] == [_choice("fine", provider_specific_fields={"native_finish_reason": "STOP"})]
    assert "grounding" not in checked and checked["kept"] == ["a"]


def _quoting(**top):
    """Two choices, one with text a rule masks. The fields beside them hold what is
    left of it without the words that make it a match."""
    fields = {"grounding": [{"segment": {"text": "John Smith was seen"}}]}
    return _completion(
        _choice("Patient: John Smith was seen", **fields), _choice("fine", 1, note="John Smith", logprobs={"content": []}),
        citations=["John Smith"], service_tier="default", **top,
    )


def _patient_scanner(*more):
    rule = _rule(config={"type": "regex", "pattern": r"Patient: \w+ \w+"})
    return scanner_for(ORG, ENDPOINT, ([rule, *more], {}))


async def test_quotes_of_a_masked_text_go_with_it():
    completion = _quoting()
    checked = await _patient_scanner().chat_completion(completion)
    assert checked == _completion(
        _choice(f"{MASK} was seen"), _choice("fine", 1, logprobs={"content": []}), service_tier="default",
    )
    assert completion == _quoting()


@pytest.mark.parametrize("place", ["choice", "top"])
async def test_a_field_that_would_go_can_still_block(place):
    completion = _quoting(**({"more": WORD} if place == "top" else {}))
    if place == "choice":
        completion["choices"][1]["more"] = WORD
    with pytest.raises(AnswerBlocked) as refused:
        await _patient_scanner(_rule("block", id=2)).chat_completion(completion)
    assert refused.value.detail == REFUSAL


async def test_a_match_in_any_choice_blocks_the_completion():
    with pytest.raises(AnswerBlocked) as refused:
        await _scanner("block").chat_completion(_completion(_choice("fine"), _choice(WORD, 1)))
    assert refused.value.detail == REFUSAL


@pytest.mark.parametrize("choices", ["x", ["x"], [{"index": 0, "message": "x"}]])
async def test_a_completion_of_an_unknown_shape_is_refused(choices):
    with pytest.raises(AnswerBlocked) as refused:
        await _scanner().chat_completion({**_completion(), "choices": choices})
    assert answer_scan.NOT_CHECKED in refused.value.detail


@pytest.mark.parametrize("choices", [None, [], [_choice(None)], [_choice("")], [{"index": 0, "message": None}]])
async def test_an_empty_completion_passes(choices):
    completion = {**_completion(), "choices": choices}
    assert await _scanner().chat_completion(completion) is completion


# ─── The time limit of a whole answer ────────────────────────────────────────


async def test_an_answer_whose_checks_take_too_long_is_refused(monkeypatch):
    async def never(*_args, **_options):
        await asyncio.Event().wait()

    monkeypatch.setattr(answer_scan, "scan_with", never)
    monkeypatch.setattr(answer_scan, "ANSWER_SCAN_SECONDS", 0)
    # Neither setting lets it pass: they are for one text whose scan fails.
    scanner = _scanner(pii_on_error="allow", content_filter_on_error="allow")
    with pytest.raises(AnswerBlocked) as refused:
        await scanner.chat_completion(_completion(_choice("fine")))
    assert answer_scan.NOT_CHECKED in refused.value.detail


async def test_the_parts_of_an_answer_share_one_time_limit(monkeypatch):
    scanner = _scanner()
    await scanner.text("one")
    # The first check started the clock; a later one does not start it again.
    monkeypatch.setattr(scanner, "_deadline", asyncio.get_running_loop().time() - 1)
    with pytest.raises(AnswerBlocked):
        await scanner.text("two")


async def test_the_limit_leaves_time_for_the_longest_scan_of_one_text():
    longest = presidio_engine.PII_SCAN_SECONDS + guardrail_service.REGEX_SCAN_SECONDS
    assert answer_scan.ANSWER_SCAN_SECONDS > longest


@pytest.mark.parametrize("field", ["function", "custom", "function_call"])
@pytest.mark.parametrize("key", ["x_id", "type", "signature", "id", "note"])
async def test_a_function_has_no_labels(field, key):
    """Its call has them."""
    def message(**more):
        function = {"name": WORD, "arguments": "{}", "input": "x", **more}
        return {"content": None, field: function} if field == "function_call" else {
            "content": None, "tool_calls": [{"id": "call_1", "type": "function", field: function}]}

    with pytest.raises(AnswerBlocked):
        await _scanner("block").chat_message(message(**{key: WORD}))
    masked = await _scanner().chat_message(message(**{key: WORD}))
    assert json.dumps(masked).count(WORD) == 1  # the name of the tool
    real = message(type="function", id="call_9f3cA1b2C3d4", item_id="fc_68a1b2c3d4e5f6")
    for entity in ("PERSON", "LOCATION", "DATE_TIME", "PHONE_NUMBER", "CREDIT_CARD"):
        rule = _rule("block", guardrail_type="pii", config={"entities": {entity: "block"}})
        assert await scanner_for(ORG, ENDPOINT, ([rule], {})).chat_message(real) is real
