"""log_redaction: what the normal logs may store of a prompt."""

import asyncio
import copy
import json
import multiprocessing
import os
import re
import sys
import threading
import time
import weakref
from types import SimpleNamespace
from unittest.mock import AsyncMock

import pytest

from services import log_redaction as lr
from services import tenant_proxy
from services.log_redaction import NOT_REDACTED
from services.log_redaction import ensure_started as real_ensure_started
from services.worker_pool import serve, start_worker

sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))
from credential_samples import NEAR_MISSES, ORDINARY, PREFIXED  # noqa: E402

ORG = 7
SETTINGS = {"pii_replacement_format": "<ENTITY_TYPE>", "content_filter_replacement": "[REDACTED]"}
RULE = {
    "id": 1, "name": "words", "guardrail_type": "content_filter", "action": "block",
    "scope": "input", "is_active": True, "config": {"type": "keyword", "pattern": "Falcon"},
}


# --- A worker without a model: marks the text, and misbehaves on request ------

def _fake_handle(payload):
    text, _context, rules, _settings = payload
    names, text = isinstance(text, tuple), " ".join(text) if isinstance(text, tuple) else text
    if "raise" in text:
        raise ValueError(text)
    if "die" in text:
        os._exit(1)
    if "slow" in text:
        time.sleep(1.0)
    if "late" in text:
        return lr._OUT_OF_TIME
    if "nap" in text:
        time.sleep(0.05)
    if "hang" in text:
        time.sleep(60)
    if names:  # the real check: it needs the organization's rules and no model
        lr._engine_entities = frozenset()
        return lr._redact(payload)
    if text.isdigit():
        return "<CARD>" if len(text) == 16 else text
    return f"t{len(rules)}({text})"


def _fake_main(conn):
    serve(conn, _fake_handle)


@pytest.fixture
async def worker(monkeypatch):
    """The fake worker, up and running. .seen holds every text sent to it."""
    seen = []
    monkeypatch.setattr(lr, "_start_worker", lambda: start_worker(_fake_main))
    monkeypatch.setattr(lr, "_last_problem_log", None)
    pool = lr._running_pool()
    assert (await pool.run(ORG, ("ready", (), [], {}), 20)).value == "t0(ready)"
    run = pool.run

    async def recording_run(org_id, payload, limit):
        seen.append(payload[0])
        return await run(org_id, payload, limit)

    monkeypatch.setattr(pool, "run", recording_run)
    yield SimpleNamespace(pool=pool, seen=seen, pids=lambda: {w.process.pid for w in pool.workers})
    await lr.shutdown()
    assert multiprocessing.active_children() == []


async def _messages(messages, rules=(), settings=SETTINGS):
    return await lr.start(ORG, messages, list(rules), settings).messages()


async def _content(content):
    (message,) = await _messages([{"role": "user", "content": content}])
    return message["content"]


# --- What is covered ----------------------------------------------------------

@pytest.mark.parametrize("role", ["system", "developer", "user", "assistant", "tool"])
async def test_every_role_is_redacted(worker, role):
    assert await _messages([{"role": role, "content": "hi"}]) == [{"role": role, "content": "t0(hi)"}]


async def test_an_unknown_role_is_checked_like_text(worker):
    assert await _messages([{"role": "Jane", "content": None}]) == [{"role": "t0(Jane)", "content": None}]


async def test_null_empty_and_missing_content_stay(worker):
    messages = [{"role": "assistant", "content": None}, {"role": "user", "content": ""}, {"role": "user"}]
    assert await _messages(messages) == messages
    assert worker.seen == []


async def test_text_parts_are_redacted_and_media_is_replaced_by_type_and_size(worker):
    assert await _content([
        {"type": "text", "text": "a", "cache_control": {"type": "b"}},
        {"type": "image_url", "image_url": {"url": "data:image/png;base64,AAAA"}},
        {"type": "input_audio", "input_audio": {"data": "é", "format": "wav"}},
        {"type": "file", "file": {"file_data": "12345"}},
    ]) == [
        {"type": "text", "text": "t0(a)", "cache_control": {"type": "t0(b)"}},
        {"type": "image_url", "omitted": "image_url, 26 bytes"},
        {"type": "input_audio", "omitted": "input_audio, 5 bytes"},
        {"type": "file", "omitted": "file, 5 bytes"},
    ]


async def test_the_size_of_a_redaction_is_the_text_it_keeps(worker):
    image = {"type": "image_url", "image_url": {"url": "data:image/png;base64," + "A" * 300_000}}
    pending = lr.start(ORG, [
        {"role": "user", "content": "x" * 300_000},  # over the limit: only the marker is kept
        {"role": "user", "content": [image, {"type": "text", "text": "abc"}]}, {"role": "user", "content": "de"},
    ], [], SETTINGS)
    assert pending.body_chars == lr.MAX_REQUEST_CHARS  # not read yet
    await pending.messages()
    assert pending.body_chars == 5
    named = lr.start(ORG, [{"role": "tool", "tool_call_id": "call_a", "content": "abc"}], [RULE], SETTINGS)
    await named.messages()
    assert named.body_chars == len("call_a" + "abc")


async def test_what_is_not_known_becomes_the_marker(worker):
    unknown = [{"type": "hologram", "text": "a"}, {"text": "a"}, {"type": ["text"], "text": "a"}, "a", 5, None]
    assert await _content(unknown) == [NOT_REDACTED] * len(unknown)
    assert await _content([{"type": "text", "text": {"a": 1}}]) == [{"type": "text", "text": NOT_REDACTED}]
    assert await _content({"text": "a"}) == NOT_REDACTED
    assert await _content(42) == NOT_REDACTED
    assert await _messages(["a", 5, None, ["b"]]) == [NOT_REDACTED] * 4
    assert await _messages("not a list") == NOT_REDACTED
    assert worker.seen == []


async def test_tool_calls_keep_ids_and_names_and_their_arguments_stay_a_string(worker):
    message = {
        "role": "assistant", "content": None,
        "tool_calls": [
            {"id": "call_1", "type": "function", "index": 0, "function": {"name": "send_mail", "arguments": '{"to": "x"}'}},
            {"id": "jane@example.com", "type": "function", "function": {"name": "Jane Miller", "arguments": "{not json"}},
            {"id": "c", "type": "function", "function": {"name": "f", "arguments": {"to": "x"}}},
            {"id": "c", "type": "function", "function": "x"},
            "x",
        ],
        "function_call": {"name": "send_mail", "arguments": "{}"},
    }
    (out,) = await _messages([message])
    assert out == {
        "role": "assistant", "content": None,
        "tool_calls": [
            {"id": "call_1", "type": "function", "index": 0, "function": {"name": "send_mail", "arguments": 't0({"to": "x"})'}},
            {"id": "t0(jane@example.com)", "type": "function", "function": {"name": "t0(Jane Miller)", "arguments": "t0({not json)"}},
            {"id": "c", "type": "function", "function": {"name": "f", "arguments": NOT_REDACTED}},
            {"id": "c", "type": "function", "function": NOT_REDACTED},
            NOT_REDACTED,
        ],
        "function_call": {"name": "send_mail", "arguments": "t0({})"},
    }


async def test_the_blocks_of_the_messages_format_are_redacted(worker):
    image = {"type": "image", "source": {"type": "base64", "media_type": "image/png", "data": "AAAA"}}
    assert await _content([
        {"type": "tool_use", "id": "toolu_1", "name": "Bash", "input": {"command": "ls", "n": 3, "password": ["x"]}},
        {"type": "tool_result", "tool_use_id": "toolu_1", "is_error": False, "content": "a"},
        {"type": "tool_result", "tool_use_id": "jane@example.com", "content": [{"type": "text", "text": "b"}, image, 5]},
        {"type": "tool_result", "tool_use_id": "toolu_1", "content": {"text": "c"}},
        {"type": "thinking", "thinking": "d", "signature": "EqQB"},
        {"type": "redacted_thinking", "data": "EqQB"},
        {"type": "search_result", "title": "e", "source": "f", "content": [{"type": "text", "text": "g"}]},
        {"type": "web_search_tool_result", "tool_use_id": "srvtoolu_1", "content": [{"type": "web_search_result", "title": "h"}]},
    ]) == [
        {"type": "tool_use", "id": "toolu_1", "name": "Bash",
         "input": {"command": "t0(ls)", "n": 3, "password": "[redacted]"}},
        {"type": "tool_result", "tool_use_id": "toolu_1", "is_error": False, "content": "t0(a)"},
        {"type": "tool_result", "tool_use_id": "t0(jane@example.com)", "content": [
            {"type": "text", "text": "t0(b)"}, {"type": "image", "omitted": "image, 19 bytes"}, NOT_REDACTED,
        ]},
        {"type": "tool_result", "tool_use_id": "toolu_1", "content": NOT_REDACTED},
        {"type": "thinking", "thinking": "t0(d)", "signature": "[omitted]"},
        {"type": "redacted_thinking", "data": "[omitted]"},
        {"type": "search_result", "title": "t0(e)", "source": "t0(f)", "content": [{"type": "text", "text": "t0(g)"}]},
        {"type": "web_search_tool_result", "tool_use_id": "srvtoolu_1", "content": [NOT_REDACTED]},
    ]


async def test_a_persons_name_field_is_checked_and_a_tools_is_kept(worker):
    out = await _messages([
        {"role": "user", "name": "Miller", "content": None},
        {"role": "tool", "name": "get_weather", "tool_call_id": "call_9", "content": None},
        {"role": "tool", "tool_call_id": "sk-abcdefghijkl1", "content": None},
    ])
    assert out[0]["name"] == "t0(Miller)"
    assert (out[1]["name"], out[1]["tool_call_id"]) == ("get_weather", "call_9")
    assert out[2]["tool_call_id"] == "t0(sk-abcdefghijkl1)"


async def test_other_fields_of_a_message_are_checked_too(worker):
    (out,) = await _messages([{"role": "assistant", "content": None, "reasoning_content": "r", "x": [{"y": "z"}]}])
    assert out == {"role": "assistant", "content": None, "reasoning_content": "t0(r)", "x": [{"y": "t0(z)"}]}


async def test_keys_that_can_be_data_are_checked(worker):
    values = {
        "a b": 1, "deep": [{"raise c": {"raise d": "x", "e f": None}, "raise g": 2, "plain": 3}], 4111111111111111: 4, 1766500000: 5, "": 6,
        ("t",): 7,
    }
    before = copy.deepcopy(values)
    expected = {
        "t0(a b)": 1, "deep": [{NOT_REDACTED: {NOT_REDACTED: "t0(x)", "t0(e f)": None}, f"{NOT_REDACTED} 2": 2, "plain": 3}],
        "<CARD>": 4, 1766500000: 5, "": 6, NOT_REDACTED: 7,
    }
    assert await lr.redact_values(ORG, values, [], SETTINGS) == expected
    assert values == before
    (out,) = await _messages([{"role": "user", "content": "a", "raise 1": 1, "raise 2": {"g h": 2}}])
    assert out == {"role": "user", "content": "t0(a)", NOT_REDACTED: 1, f"{NOT_REDACTED} 2": {"t0(g h)": 2}}
    # Nothing is known about any key when the rules cannot be read.
    assert await lr.redact_values(ORG, {"k": 1, "a b": 2, "c d": 3}, [None], SETTINGS) == {NOT_REDACTED: NOT_REDACTED}


async def test_a_plain_key_that_an_own_rule_matches_is_replaced(worker):
    values = {"Falcon": 1, "x": [{"falcon": {"y": 2}, "falcon_id": 5}], "Falcons": 3}
    assert await lr.redact_values(ORG, values, [RULE], SETTINGS) == {
        "[REDACTED]": 1, "x": [{"[REDACTED]": {"y": 2}, "falcon_id": 5}], "Falcons": 3,
    }
    # One job for all names, and none the second time.
    assert worker.seen == [("Falcon", "Falcons", "falcon", "falcon_id", "x", "y")]
    await lr.redact_values(ORG, {"y": 1, **values}, [RULE], SETTINGS)
    assert len(worker.seen) == 1
    assert await lr.redact_values(ORG, values, [{**RULE, "is_active": False}], SETTINGS) == values
    assert await lr.redact_values(ORG, {"Falcon": 1, "FALCON": 2, 7: 3}, [RULE], SETTINGS) == {
        "[REDACTED]": 1, "[REDACTED] 2": 2, 7: 3,
    }


def _own(pattern):
    return {**RULE, "config": {"type": "regex", "pattern": pattern}}


def _with_ids():
    return [
        {"role": "assistant", "content": [{"type": "text", "text": "a"}], "idea": 1, "function_call": {"name": "f", "arguments": "b"}},
        {"role": "assistant", "tool_calls": [{"id": "call_9", "type": "function", "function": {"name": "find_falcon", "arguments": "c"}}]},
        {"role": "tool", "tool_call_id": "call_9", "name": "find_falcon", "content": "d"},
    ]


async def test_the_names_the_api_gives_its_own_fields_stay(worker):
    out = await _messages(_with_ids(), [_own("content|text|name|arguments|function|id|type|role|tool")])
    assert out == [
        {"role": "assistant", "content": [{"type": "text", "text": "t1(a)"}], "[REDACTED]ea": 1, "function_call": {"name": "f", "arguments": "t1(b)"}},
        {"role": "assistant", "tool_calls": [{"id": "call_9", "type": "function", "function": {"name": "find_falcon", "arguments": "t1(c)"}}]},
        {"role": "tool", "tool_call_id": "call_9", "name": "find_falcon", "content": "t1(d)"},
    ]


async def test_ids_and_tool_names_are_checked_against_the_own_rules(worker):
    _, call, answer = await _messages(_with_ids(), [_own("falcon")])
    assert call["tool_calls"][0]["function"]["name"] == answer["name"] == "find_[REDACTED]"
    assert call["tool_calls"][0]["id"] == answer["tool_call_id"] == "call_9"
    _, call, answer = await _messages(_with_ids(), [_own(r"call_\d")])
    assert call["tool_calls"][0]["id"] == answer["tool_call_id"] == "[REDACTED]"
    assert call["tool_calls"][0]["function"]["name"] == answer["name"] == "find_falcon"
    assert len([names for names in worker.seen if isinstance(names, tuple)]) == 2


async def test_no_own_pattern_is_evaluated_in_the_gateway_process(worker, monkeypatch):
    for name in ("detect_text", "_scan_content_filter"):
        monkeypatch.setattr(lr.guardrail_service, name, lambda *a, **k: pytest.fail("evaluated in the gateway process"))
    values = {"Falcon": 1, "a b": {"falcon": "x"}}
    assert await lr.redact_values(ORG, values, [RULE], SETTINGS) == {"[REDACTED]": 1, "t1(a b)": {"[REDACTED]": "t1(x)"}}
    _, _, answer = await _messages(_with_ids(), [_own("falcon")])
    assert answer["name"] == "find_[REDACTED]"
    assert await lr.redact_text(ORG, "Falcon", [RULE], SETTINGS) == "t1(Falcon)"


async def test_an_own_pattern_that_never_ends_holds_up_nothing_but_the_worker(worker, monkeypatch):
    monkeypatch.setattr(lr, "TEXT_SECONDS", 1.0)
    longest, last = 0.0, time.monotonic()
    pending = lr.start(ORG, [{"role": "user", "content": None, "a" * 40 + "b": 1}], [_own("(a+)+$")], SETTINGS)
    answer = asyncio.ensure_future(pending.messages())
    while not answer.done():
        await asyncio.sleep(0.01)
        longest, last = max(longest, time.monotonic() - last), time.monotonic()
    assert answer.result() == [{"role": "user", "content": None, NOT_REDACTED: 1}]
    assert longest < 0.8  # the worker needed all of its second


async def test_without_own_rules_no_names_are_sent(worker):
    pii = {**RULE, "guardrail_type": "pii", "config": {"entities": {"PERSON": "block"}}}
    for rules in ([], [pii]):
        await _messages(_with_ids(), rules)
    assert worker.seen and not any(isinstance(names, tuple) for names in worker.seen)


@pytest.mark.parametrize("name, rule, again", [
    ("raise", RULE, True), ("late", RULE, False), ("ok", {**RULE, "config": {"type": "regex", "pattern": "("}}, True),
])
async def test_names_that_could_not_be_checked_are_left_out(worker, name, rule, again):
    message = {"role": "tool", "tool_call_id": "call_9", "name": "f", "content": None, name: 1, "b": {"c": 2}}
    for _ in range(2):
        assert await _messages([message], [rule]) == [{
            "role": "tool", "tool_call_id": NOT_REDACTED, "name": NOT_REDACTED, "content": None,
            NOT_REDACTED: 1, f"{NOT_REDACTED} 2": {NOT_REDACTED: 2},
        }]
    assert len(worker.seen) == (2 if again else 1)


async def test_names_that_ran_out_of_time_do_not_stall_the_worker_with_the_next_id(worker):
    def message(number):
        return {"role": "tool", "tool_call_id": f"call_{number}", "content": None, "late": 1}

    replaced = [{"role": "tool", "tool_call_id": NOT_REDACTED, "content": None, NOT_REDACTED: 1}]
    for number in range(3):
        assert await _messages([message(number)], [RULE]) == replaced
    assert len(worker.seen) == 1
    # Only for these rules, and texts are still checked.
    assert await lr.redact_text(ORG, "a", [RULE], SETTINGS) == "t1(a)"
    await _messages([message(1)], [_own("x")])
    assert len(worker.seen) == 3


async def test_names_that_take_too_long_do_not_hold_up_the_answer(worker, monkeypatch):
    monkeypatch.setattr(lr, "GRACE_SECONDS", 0.2)
    pending = lr.start(ORG, [{"role": "user", "content": None, "slow": {"b": 1}}], [RULE], SETTINGS)
    assert await pending.messages() == [{"role": "user", "content": None, NOT_REDACTED: {NOT_REDACTED: 1}}]
    assert lr._waiting[ORG] == 1
    await asyncio.gather(*lr._scans.values())


def test_the_check_of_the_names_stops_at_its_own_deadline(without_model, monkeypatch):
    monkeypatch.setattr(lr, "TEXT_SECONDS", 0.0)
    assert lr._redact((("a", "b"), (), [RULE], SETTINGS)) is lr._OUT_OF_TIME


async def test_more_names_than_one_request_may_have_are_left_out(worker, monkeypatch):
    monkeypatch.setattr(lr, "MAX_REQUEST_CHARS", 4)
    assert await lr.redact_values(ORG, {"aa": 1, "bb": 2, "cc": 3}, [RULE], SETTINGS) == {NOT_REDACTED: 1, "bb": 2, "cc": 3}


async def test_the_names_of_the_fields_go_with_a_value_and_into_its_key(worker, monkeypatch):
    sent, run = [], worker.pool.run

    async def recording_run(org_id, payload, limit):
        sent.append(payload[:2])
        return await run(org_id, payload, limit)

    monkeypatch.setattr(worker.pool, "run", recording_run)
    values = {"ssn": "a", "x": {"y": [{"ssn": "a"}], "z": "a"}, "pin": 1234, "password": 1234, "secret": {"n": [5, None, True]}, "passwd": 5}
    await lr.redact_values(ORG, values, [], SETTINGS)
    await lr.redact_values(ORG, values, [], SETTINGS)
    assert sorted(sent) == [("1234", ("password",)), ("5", ("passwd",)), ("a", ("ssn",)), ("a", ("x", "y", "ssn")), ("a", ("x", "z"))]
    await _messages([{"role": "user", "content": "b", "user_phone": "c"}])
    assert sorted(sent[5:]) == [("b", ()), ("c", ("user_phone",))]


async def test_metadata_under_the_key_of_a_secret_goes_as_a_whole(worker):
    values = {"password": {"hunter2x": True}, "a": [{"dbPassword": [None]}, {"token": []}], "key": {"b": 1}}
    assert await lr.redact_values(ORG, values, [], SETTINGS) == {
        "password": "[redacted]", "a": [{"dbPassword": "[redacted]"}, {"token": []}], "key": {"b": 1},
    }


async def test_metadata_keeps_its_keys_and_every_value_is_checked(worker):
    values = {
        "Jane": "a", "deep": {"list": ["b", {"c": None}], "on": True}, "n": 12, "f": 0.5,
        "card": 4111111111111111, "time": 1766500000, "odd": {1, 2},
    }
    assert await lr.redact_values(ORG, values, [], SETTINGS) == {
        "Jane": "t0(a)", "deep": {"list": ["t0(b)", {"c": None}], "on": True}, "n": 12, "f": 0.5,
        "card": "<CARD>", "time": 1766500000, "odd": NOT_REDACTED,
    }


async def test_metadata_nested_very_deep_becomes_the_marker_there(worker):
    values = inner = {}
    for _ in range(5000):
        inner["k"] = {}
        inner = inner["k"]
    out = await lr.redact_values(ORG, {"deep": values, "a": "b"}, [], SETTINGS)
    assert out["a"] == "t0(b)"
    for _ in range(lr.MAX_DEPTH - 1):
        out = out.get("deep") or out["k"]
    assert out["k"] == NOT_REDACTED


async def test_one_text(worker):
    assert await lr.redact_text(ORG, "error", [], SETTINGS) == "t0(error)"
    assert await lr.redact_text(ORG, "", [], SETTINGS) == ""
    assert await lr.redact_text(ORG, "x" * (lr.MAX_REQUEST_CHARS + 1), [], SETTINGS) == NOT_REDACTED


async def test_what_was_passed_in_never_changes(worker):
    messages = [
        {"role": "user", "content": [{"type": "text", "text": "a"}, {"type": "image_url", "image_url": {"url": "u"}}]},
        {"role": "assistant", "content": None, "tool_calls": [{"id": "1", "function": {"name": "f", "arguments": "{}"}}]},
        "odd",
    ]
    rules = [{**RULE, "config": {**RULE["config"]}}]
    before = copy.deepcopy((messages, rules))
    out = await _messages(messages, rules)
    assert out != messages
    assert (messages, rules) == before


async def test_rules_that_cannot_be_read_leave_everything_out(worker):
    assert await _messages([{"role": "user", "content": "a"}], [{"guardrail_type": "pii"}]) == NOT_REDACTED
    assert await lr.redact_values(ORG, {"k": "a"}, [None], SETTINGS) == {NOT_REDACTED: NOT_REDACTED}
    assert await lr.redact_values(ORG, {}, [None], SETTINGS) == {}


# --- Limits -------------------------------------------------------------------

async def test_the_newest_messages_are_checked_first_and_the_rest_gets_the_marker(worker):
    third = lr.MAX_REQUEST_CHARS // 2
    out = await _messages([{"role": "user", "content": c * third} for c in "abc"])
    assert [m["content"][:4] for m in out] == [NOT_REDACTED[:4], "t0(b", "t0(c"]
    assert [t[0] for t in worker.seen] == ["c", "b"]


async def test_a_text_that_fails_does_not_affect_the_others(worker, monkeypatch, caplog, capfd):
    monkeypatch.setattr(lr, "GRACE_SECONDS", 60)  # a new worker can take long to start
    out = await _messages([{"role": "user", "content": c} for c in ("one", "raise SECRETWORD", "die SECRETWORD", "two")])
    assert [m["content"] for m in out] == ["t0(one)", NOT_REDACTED, NOT_REDACTED, "t0(two)"]
    assert "could not be redacted: " in caplog.text
    printed = capfd.readouterr()
    assert "SECRETWORD" not in caplog.text + printed.out + printed.err


async def test_a_text_over_its_time_is_stopped_and_not_tried_again(worker, monkeypatch):
    monkeypatch.setattr(lr, "TEXT_SECONDS", 0.3)
    messages = [{"role": "user", "content": "hang"}, {"role": "user", "content": "fine"}]
    assert [m["content"] for m in await _messages(messages)] == [NOT_REDACTED, "t0(fine)"]
    pids = worker.pids()
    assert [m["content"] for m in await _messages(messages)] == [NOT_REDACTED, "t0(fine)"]
    assert worker.seen == ["fine", "hang"]
    assert worker.pids() == pids


async def test_a_text_that_gave_up_by_itself_is_not_tried_again_either(worker, caplog):
    for _ in range(2):
        assert await lr.redact_text(ORG, "too late", [], SETTINGS) == NOT_REDACTED
    assert worker.seen == ["too late"]
    assert "ran out of time" in caplog.text and "too late" not in caplog.text


class _Message(dict):
    """A dict that can be watched."""


async def test_the_request_is_let_go_once_it_is_read_and_the_answer_keeps_nothing(worker, monkeypatch):
    monkeypatch.setattr(lr, "GRACE_SECONDS", 0.3)
    image = _Message(url="data:" + "A" * 1000)
    message = _Message(role="user", content=[{"type": "text", "text": "slow"}, {"type": "image_url", "image_url": image}])
    message["Jane M"] = "x"  # a key that is checked keeps the object open until the end
    watched = [weakref.ref(message), weakref.ref(image)]
    pending = lr.start(ORG, [message], [], SETTINGS)
    del message, image
    began = time.monotonic()
    while any(ref() is not None for ref in watched) and time.monotonic() - began < 5:
        await asyncio.sleep(0.01)
    assert [ref() for ref in watched] == [None, None]
    assert not pending._work.done() or lr._scans  # the scan is still going on

    assert (await pending.messages())[0]["content"][0]["text"] == NOT_REDACTED
    assert pending._work.done() and not lr._redactions  # nobody waits any more
    assert lr._scans
    assert not pending._open and pending._copy is None
    await asyncio.gather(*lr._scans.values())
    assert await lr.redact_text(ORG, "slow", [], SETTINGS) == "t0(slow)"
    assert worker.seen.count("slow") == 1


async def test_a_small_answer_does_not_wait_for_a_thread(worker, monkeypatch):
    pending = lr.start(ORG, [{"role": "user", "content": "slow", "Jane M": 1}], [], SETTINGS)
    await asyncio.sleep(0.2)
    monkeypatch.setattr(asyncio, "to_thread", AsyncMock(side_effect=AssertionError("a thread was used")))
    assert await pending.messages() == [{"role": "user", "content": "t0(slow)", "t0(Jane M)": 1}]


@pytest.mark.parametrize("value, stays", [
    ("call_9", True), ("call_a1b2c3d4e5f6a7b8", True), ("get_weather_2026", True),
    ("call_536--90--4399", False), ("call_536-_.90--4399", False), ("call_2125550123", False), ("call_212-555-0123", False), ("id.536-90-4399", False),
])
async def test_ids_and_tool_names_that_hold_a_long_number_are_checked(worker, value, stays):
    (out,) = await _messages([{"role": "tool", "tool_call_id": value, "name": value, "content": None}])
    assert out["tool_call_id"] == out["name"] == (value if stays else f"t0({value})")


async def test_a_worker_that_does_not_start_gives_the_marker(monkeypatch):
    def fail():
        raise RuntimeError("no memory")

    monkeypatch.setattr(lr, "_start_worker", fail)
    monkeypatch.setattr(lr, "QUEUE_SECONDS", 0.1)
    try:
        assert await _content("a") == NOT_REDACTED
    finally:
        await lr.shutdown()


async def test_after_the_grace_period_the_scan_goes_on_and_its_result_is_kept(worker, monkeypatch):
    monkeypatch.setattr(lr, "GRACE_SECONDS", 0.3)
    pids = worker.pids()
    messages = [{"role": "user", "content": "slow"}, {"role": "user", "content": "fine"}]
    pending = lr.start(ORG, messages, [], SETTINGS)
    began = time.monotonic()
    first = await pending.messages()
    assert time.monotonic() - began < 0.9
    assert [m["content"] for m in first] == [NOT_REDACTED, "t0(fine)"]

    await asyncio.gather(*lr._scans.values())
    await asyncio.sleep(0)
    # The answer that was given stays the same.
    assert [m["content"] for m in await pending.messages()] == [NOT_REDACTED, "t0(fine)"]
    assert worker.pids() == pids
    assert [m["content"] for m in await _messages(messages)] == ["t0(slow)", "t0(fine)"]
    assert worker.seen == ["fine", "slow"]


async def test_several_callers_get_the_same_answer_and_a_cancelled_one_takes_it_from_nobody(worker):
    pending = lr.start(ORG, [{"role": "user", "content": "slow"}], [], SETTINGS)
    waiting = [asyncio.create_task(pending.messages()) for _ in range(3)]
    await asyncio.sleep(0.05)
    waiting[0].cancel()
    answers = await asyncio.gather(*waiting, return_exceptions=True)
    assert isinstance(answers[0], asyncio.CancelledError)
    assert answers[1] == answers[2] == await pending.messages() == [{"role": "user", "content": "t0(slow)"}]


async def test_a_text_that_finds_the_line_full_gets_the_marker_at_once(worker, monkeypatch):
    monkeypatch.setattr(lr, "GRACE_SECONDS", 0.2)
    first = lr.start(ORG, [{"role": "user", "content": "slow"}], [], SETTINGS)
    await first.messages()
    for org, count in ((ORG, lr.MAX_WAITING_PER_ORG - 1), (ORG + 2, lr.MAX_WAITING - lr.MAX_WAITING_PER_ORG)):
        line = lr.start(org, [{"role": "user", "content": f"t{i}"} for i in range(count)], [], SETTINGS)
        await line.messages()
    assert len(lr._scans) == lr.MAX_WAITING
    monkeypatch.setattr(lr, "GRACE_SECONDS", 10.0)
    assert await lr.redact_text(ORG + 1, "one more", [], SETTINGS) == NOT_REDACTED
    assert "one more" not in worker.seen
    assert len(lr._scans) > lr.MAX_WAITING // 2  # it did not wait for the line to empty
    # A text already in line is waited for, not refused.
    assert await lr.redact_text(ORG, "t3", [], SETTINGS) == "t0(t3)"


async def test_one_organization_leaves_room_and_turns_for_the_others(worker, monkeypatch):
    # Each text takes 0.05 s, so the first organization's line is 5 s long.
    texts = [{"role": "user", "content": f"nap {i}"} for i in range(lr.MAX_WAITING_PER_ORG + 20)]
    first = lr.start(ORG, texts, [], SETTINGS)
    await asyncio.sleep(0.2)
    assert lr._waiting[ORG] > lr.MAX_WAITING_PER_ORG - 10
    before = len(worker.seen)
    assert await lr.redact_text(ORG + 1, "other", [], SETTINGS) == "t0(other)"
    assert lr._waiting[ORG] > lr.MAX_WAITING_PER_ORG - 20  # it did not wait for them
    assert before == lr.MAX_WAITING_PER_ORG  # the oldest 20 were never taken
    monkeypatch.setattr(lr, "GRACE_SECONDS", 20.0)
    out = [m["content"] for m in await first.messages()]
    assert out == [NOT_REDACTED] * 20 + [f"t0({t['content']})" for t in texts[20:]]
    assert not lr._waiting


async def test_a_full_line_is_not_given_up_early():
    # 200,000 characters take 3.4 s in the measurements of the design.
    assert lr.QUEUE_SECONDS >= (lr.MAX_WAITING - 1) * 3


# --- Results kept -------------------------------------------------------------

async def test_a_text_is_scanned_once_until_the_rules_or_formats_change(worker):
    messages = [{"role": "user", "content": "a"}, {"role": "user", "content": "a"}]
    for _ in range(2):
        assert [m["content"] for m in await _messages(messages)] == ["t0(a)", "t0(a)"]
    assert worker.seen == ["a"]
    assert await lr.redact_text(ORG, "a", [RULE], SETTINGS) == "t1(a)"
    await lr.redact_text(ORG, "a", [RULE], {**SETTINGS, "content_filter_replacement": "[X]"})
    await lr.redact_text(ORG + 1, "a", [], SETTINGS)
    assert worker.seen == ["a"] * 4


async def test_inactive_rules_and_other_types_are_not_sent(worker):
    rules = [{**RULE, "is_active": False}, {**RULE, "guardrail_type": "other"}]
    assert await lr.redact_text(ORG, "a", rules, SETTINGS) == "t0(a)"


async def test_the_key_of_a_kept_result_depends_on_a_secret_of_the_process(monkeypatch):
    def key():
        return lr._plan(ORG, "some text", lr._Copy.text, [], SETTINGS)[1][0].key

    first = key()
    assert first == key() and len(first) == 32
    monkeypatch.setattr(lr, "_CACHE_KEY", b"x" * 32)
    assert key() != first


def test_kept_results_are_bounded_in_size_and_time(monkeypatch):
    assert (lr.CACHE_BYTES, lr.CACHE_SECONDS) == (16 * 1024 * 1024, 600)
    now = [1000.0]
    monkeypatch.setattr(lr.time, "monotonic", lambda: now[0])
    cache = lr._Cache()
    for i in range(20):
        cache.put(bytes([i]), "x" * 1024 * 1024)
    assert cache.bytes <= lr.CACHE_BYTES
    assert cache.get(bytes([0])) is None and cache.get(bytes([19])) is not None
    now[0] += 599
    assert cache.get(bytes([19])) is not None
    now[0] += 1
    assert cache.get(bytes([19])) is None
    assert cache.bytes == 0


# --- Start and stop -----------------------------------------------------------

async def test_start_and_ensure_started_make_one_worker_between_them(monkeypatch):
    started = []

    def start():
        started.append(1)
        return start_worker(_fake_main)

    monkeypatch.setattr(lr, "_start_worker", start)
    pending = lr.start(ORG, [{"role": "user", "content": "a"}], [], SETTINGS)
    await asyncio.gather(real_ensure_started(), real_ensure_started())
    monkeypatch.setattr(lr, "GRACE_SECONDS", 20.0)
    assert await pending.messages() == [{"role": "user", "content": "t0(a)"}]
    assert started == [1]
    await lr.shutdown()


async def test_shutdown_answers_what_waits_and_starts_nothing_new(worker):
    pending = lr.start(ORG, [{"role": "user", "content": c} for c in ("a slow", "b slow", "c slow")], [], SETTINGS)
    answer = asyncio.create_task(pending.messages())
    await asyncio.sleep(0.1)
    late = lr.start(ORG, [{"role": "user", "content": "late"}], [], SETTINGS)
    await lr.shutdown()
    assert [m["content"] for m in await answer] == [NOT_REDACTED] * 3
    assert await late.messages() == NOT_REDACTED
    assert lr._pool is None and not lr._scans


async def test_the_request_is_read_and_hashed_off_the_event_loop(worker, monkeypatch):
    threads, plan = [], lr._plan

    def recording_plan(*args):
        threads.append(threading.get_ident())
        return plan(*args)

    monkeypatch.setattr(lr, "_plan", recording_plan)
    pending = lr.start(ORG, [{"role": "user", "content": "a"}], [], SETTINGS)
    assert threads == []  # start() itself only hands the work over
    assert await pending.messages() == [{"role": "user", "content": "t0(a)"}]
    assert threads and threading.get_ident() not in threads


@pytest.mark.parametrize("row, starts", [((1,), 1), (None, 0)])
async def test_startup_starts_the_worker_when_an_organization_keeps_originals(monkeypatch, row, starts):
    import app
    from conftest import FakeSession, make_get_db

    session = FakeSession([SimpleNamespace(first=lambda: row)])
    monkeypatch.setattr(app, "get_db", make_get_db(session))
    await app._start_log_redaction()
    assert lr.ensure_started.await_count == starts
    assert "store_raw_prompts" in session.queries[0][0]


async def test_a_database_that_is_not_ready_does_not_stop_the_start(monkeypatch):
    import app
    from conftest import FakeSession, make_get_db

    session = FakeSession()
    session.execute = AsyncMock(side_effect=OSError("refused"))
    monkeypatch.setattr(app, "get_db", make_get_db(session))
    await app._start_log_redaction()
    assert lr.ensure_started.await_count == 0


@pytest.mark.parametrize("body, stored, starts", [
    ({"store_raw_prompts": True}, True, 1),
    ({"store_raw_prompts": False}, False, 0),
    ({"log_retention_days": 5}, True, 0),
])
async def test_switching_the_store_on_starts_the_worker(monkeypatch, body, stored, starts):
    from routers import guardrails_crud as router

    monkeypatch.setattr(router, "upsert_guardrail_settings_with_previous", AsyncMock(return_value=({"store_raw_prompts": stored}, {})))
    monkeypatch.setattr(router, "notify_config_change", AsyncMock())
    await router.write_guardrail_settings(SimpleNamespace(
        state=SimpleNamespace(organization_id=ORG, user_id=3, role="Admin"), headers={}, json=AsyncMock(return_value=body),
    ))
    assert lr.ensure_started.await_count == starts


# --- The worker's own work, without a model -----------------------------------

ENGINE = frozenset({*lr.STANDARD_LIMITS, "LOCATION", "URL", "UK_NINO"})


def _pii(entities, scores=None, **more):
    return {"id": 2, "name": "p", "guardrail_type": "pii", "config": {"entities": entities, "score_thresholds": scores or {}, **more}}


def _joined(*rules):
    config = lr._with_standard_list(list(rules), ENGINE)[0]["config"]
    return config["entities"], config["score_thresholds"]


def test_the_standard_list_is_always_there_with_national_ids_the_engine_adds():
    entities, scores = _joined()
    assert set(entities) == {*lr.STANDARD_LIMITS, "UK_NINO"}
    assert (scores["PERSON"], scores["EMAIL_ADDRESS"], scores["CREDIT_CARD"], scores["UK_NINO"]) == (0.6, 0.7, 0.8, 0.4)


def test_an_own_rule_never_makes_the_standard_weaker():
    entities, scores = _joined(
        _pii({"PERSON": "mask"}, {"ALL": 0.99}), _pii({"US_SSN": "mask"}, {"US_SSN": 0.3}), _pii({"LOCATION": "mask"}, {"ALL": 0.5}),
    )
    assert (scores["PERSON"], scores["US_SSN"], scores["LOCATION"]) == (0.6, 0.3, 0.5)
    assert set(entities) == {*lr.STANDARD_LIMITS, "UK_NINO", "LOCATION"}


def test_an_own_rule_without_entities_looks_for_every_entity():
    entities, scores = _joined(_pii({}, {"ALL": 0.65, "URL": 0.9}), _pii({"LOCATION": "mask"}, {"ALL": 0.95}))
    assert entities == {}  # every entity
    assert (scores["ALL"], scores["URL"], scores["LOCATION"]) == (0.65, 0.9, 0.65)
    assert (scores["PERSON"], scores["CREDIT_CARD"]) == (0.6, 0.65)


def test_an_own_rule_the_engine_cannot_check_is_a_failure():
    with pytest.raises(lr.GuardrailScanError):
        _joined(_pii({"NO_SUCH_ENTITY": "mask"}))


@pytest.fixture
def without_model(monkeypatch):
    """_redact with a PII scan that finds what the test names."""
    from services import presidio_engine

    found = {}

    def analyze(text, **_):
        return [
            {"entity_type": e, "start": m.start(), "end": m.end(), "score": 1.0, "text": m[0]}
            for pattern, e in found.items() for m in re.finditer(pattern, text)
        ]

    monkeypatch.setattr(presidio_engine, "is_available", lambda: True)
    monkeypatch.setattr(presidio_engine, "analyze_text", analyze)
    monkeypatch.setattr(lr, "_engine_entities", ENGINE)
    return found


def _redact(text, rules=(), settings=SETTINGS, context=()):
    return lr._redact((text, context, lr.guardrail_service.as_masking_rules(list(rules)), settings))


def test_block_rules_mask(without_model):
    assert _redact("Project Falcon starts", [RULE]) == "Project [REDACTED] starts"


def test_without_the_engine_nothing_is_returned(monkeypatch):
    monkeypatch.setattr(lr, "_engine_entities", None)
    with pytest.raises(lr.GuardrailScanError):
        _redact("a")


def test_a_rule_that_cannot_be_checked_is_a_failure(without_model):
    with pytest.raises(lr.GuardrailScanError):
        _redact("a", [{**RULE, "config": {"type": "regex", "pattern": "("}}])


def test_secrets_are_removed_before_and_after_masking(without_model):
    # Before: the match would leave the end of the password behind.
    without_model["Miller"] = "PERSON"
    assert _redact("password=Miller99x") == "password=[redacted]"
    # After: the key can be seen only once the text glued to it is masked.
    without_model["Zed_"] = "PERSON"
    assert _redact("Zed_sk-abcdefghijk1") == "<PERSON>[redacted]"


@pytest.mark.parametrize("text, expected", [
    ("password=<PERSON>", None),
    ("password: [REDACTED], next", None),
    ("api_key=[redacted].", None),
    ("postgres://admin:[REDACTED]@db/x", None),
    ('{"password": "<PERSON>"}', None),
    ("password=<PERSON><EMAIL_ADDRESS> ok", None),
    ("password=<PERSON>tail9 ok", "password=[redacted] ok"),
    ("password=head<PERSON> ok", "password=[redacted] ok"),
    ("https://x.example/<PERSON>/y", None),
])
def test_a_placeholder_that_is_a_whole_value_stays(without_model, text, expected):
    assert _redact(text) == (expected or text)


FORMATS = ["<ENTITY_TYPE>", "[REDACTED]", "[ENTITY_TYPE removed]", "***", "ENTITY_TYPE", "{{ENTITY_TYPE}}", "secret=ENTITY_TYPE", "(PII) ENTITY_TYPE #1", ""]


@pytest.mark.parametrize("pii_format", FORMATS)
@pytest.mark.parametrize("filter_format", ["[REDACTED]", "Falcon", "# hidden by Jane #", ""])
def test_a_second_pass_changes_nothing_in_any_format(without_model, pii_format, filter_format):
    # Everything that is a word counts as a match, so only placeholders survive.
    without_model[r"Jane|Miller|j@x\.example"] = "PERSON"
    settings = {"pii_replacement_format": pii_format, "content_filter_replacement": filter_format}
    once = _redact("Jane met Falcon and Miller, j@x.example. password=Jane", [RULE], settings)
    without_model[r"[^\n]+"] = "PERSON"  # now the model calls the whole line a name
    placeholders = [p for p in (pii_format.replace("ENTITY_TYPE", "PERSON"), filter_format) if p]
    twice = _redact("\n".join([once, *placeholders]), [RULE], settings)
    assert twice.split("\n")[1:] == placeholders
    without_model.pop(r"[^\n]+")
    assert _redact(once, [RULE], settings) == once


def test_a_match_that_covers_a_placeholder_is_masked_around_it(without_model):
    without_model["PERSON> and Jane"] = "PERSON"
    assert _redact("<PERSON> and Jane") == "<PERSON> <PERSON>"


def test_escaped_arguments_are_checked_as_they_read(without_model):
    without_model[r"\bJane\b|j@x\.example"] = "PERSON"
    out = _redact(json.dumps({"to": "j@x.example", "body": "Hi\nJane"}).replace("@", "\\u0040"))
    assert json.loads(out) == {"to": "<PERSON>", "body": "Hi\n<PERSON>"}
    assert _redact('{"to": "Jane\\') == '{"to": "<PERSON>\\'
    assert _redact('{"n":  1}') == '{"n":  1}'



@pytest.fixture
def jane(without_model):
    without_model[r"\bJane\b|\w+@x\.example"] = "PERSON"
    return without_model


@pytest.mark.parametrize("text, expected", [
    ("Hi\\nJane", "Hi\\n<PERSON>"),  # not JSON
    ("mail j\\u0040x.example now", "mail <PERSON> now"),
    ('{"to": "j\\u0040x.example", "a":  [1,2.50, "\\u00e9"]}', '{"to": "<PERSON>", "a":  [1,2.50, "\\u00e9"]}'),
    ('{"to": "j\\u0040x.example", "bo', '{"to": "<PERSON>", "bo'),  # cut off
    ('{"a": "{\\"b\\": \\"\\\\nJane\\"}"}', '{"a": "{\\"b\\": \\"\\\\n<PERSON>\\"}"}'),  # JSON in JSON
    ('x "{\\"b\\": \\"\\\\nJane', 'x "{\\"b\\": \\"\\\\n<PERSON>'),
    ("\\ud83d\\ude00\\nJane\\ud83d", "\\ud83d\\ude00\\n<PERSON>\\ud83d"),  # a pair, and half of one
    ('{"a": "\\"Jane\\"\\/\\\\"}', '{"a": "\\"<PERSON>\\"\\/\\\\"}'),
])
def test_escapes_do_not_hide_a_match_and_the_rest_stays_as_sent(jane, text, expected):
    assert _redact(text) == expected
    assert _redact(expected) == expected


@pytest.mark.parametrize("text", [
    r"C:\new\table\users\bin\readme.txt", r"^\d{3}\.\w+\b[\"\\/]\u00zz$", '{ "a" :1.0,\n"b":"\\u00e9\\/", "c":[ ]}', "\\", "[1, 2",
])
def test_text_without_a_match_comes_back_as_sent(jane, text):
    assert _redact(text) == text


@pytest.mark.parametrize("text", [
    "\x00Jane\x00", "Hi Ja\x00ne, bye", "\x00", "password=Mil\x00ler99x", "Fal\x00con", '{"a": "\x00Jane\x00", "n": 1}',
    '{"pass\x00word": "two words"}', "Hi\\\x00nJane",
])
def test_a_nul_changes_nothing(jane, text):
    assert _redact(text, [RULE]) == _redact(text.replace("\x00", ""), [RULE])


def test_a_nul_in_a_name_changes_nothing(without_model):
    assert json.loads(_redact(("Fal\x00con", "a\x00"), [RULE])) == ["[REDACTED]", "a"]
    assert _redact("two words", context=("pass\x00word",)) == "[redacted]"


@pytest.mark.parametrize("text, expected", [
    (r"\u0000Jane\u0000", r"\u0000<PERSON>\u0000"),
    (r"Hi Ja\u0000ne, bye", "Hi <PERSON>, bye"),
    (r'{"a": "\u0000Jane\u0000", "b": "Ja\u0000ne", "c": "\u0000"}',
     r'{"a": "\u0000<PERSON>\u0000", "b": "<PERSON>", "c": "\u0000"}'),
    (r'{"pass\u0000word": "two words"}', r'{"pass\u0000word": "[redacted]"}'),
    (r'{"in": "{\"b\": \"Ja\\u0000ne\"}"}', r'{"in": "{\"b\": \"<PERSON>\"}"}'),
])
def test_an_escaped_nul_does_not_hide_a_match(jane, text, expected):
    assert _redact(text) == expected
    assert _redact(expected) == expected


HIDDEN = ["\u200b", "\u200d", "\u2060", "\ufeff", "\u00ad", "\u202e", "\u2066", "\ufe0f", "\U000e0101", "\U000e0041",
          "\x01", "\x0c", "\x1b", "\x7f", "\x85"]


def _is_an_escape_in(text, hidden):
    """\\f is one in JSON only; elsewhere it can be a path or code."""
    return hidden != "\x0c" or text.startswith("{")


@pytest.mark.parametrize("hidden", HIDDEN, ids=ascii)
@pytest.mark.parametrize("text", [
    "Hi Ja~ne, bye", "~Jane~", "password=Mil~ler99x", "pass~word: two", "Fal~con", '{"a": "~Ja~ne~", "n": 1}',
    '{"pass~word": "two words"}', '{"a": "{\\"b\\": \\"Ja~ne\\"}"}', "a\tb~\n\r\nJane", "~",
])
def test_an_invisible_character_changes_nothing(jane, text, hidden):
    plain = _redact(text.replace("~", ""), [RULE])
    assert _redact(text.replace("~", hidden), [RULE]) == plain
    if not _is_an_escape_in(text, hidden):
        return
    # As an escape, where only what is replaced goes with it.
    escaped = _redact(text.replace("~", json.dumps(hidden)[1:-1]), [RULE])
    assert escaped.replace(json.dumps(hidden)[1:-1], "") == plain


@pytest.mark.parametrize("text", [
    r"C:\projects\boston\frontend", r"re.compile(r'\bfoo\b')", r'{"cmd": "grep \\bfoo\\b"}', "a b",
])
def test_code_is_read_as_it_is(jane, monkeypatch, text):
    """As it was sent (JSON: with its strings read) and with its escapes undone, by every check alike."""
    read, detect = [], lr.guardrail_service.detect_text
    monkeypatch.setattr(
        lr.guardrail_service, "detect_text", lambda text, *args, **kw: read.append(text) or detect(text, *args, **kw)
    )
    assert _redact(text, [RULE]) == text
    sent = text.replace("\\\\", "\\") if text.startswith("{") else text
    undone = sent.replace(r"\b", "\b").replace(r"\f", "\f")
    assert list(dict.fromkeys(read)) == list(dict.fromkeys([sent, undone]))


@pytest.mark.parametrize("text", ['{"a": "Ja~ne"}', '{"a": "{\\"b\\": \\"Ja\\~ne\\"}"}'])
@pytest.mark.parametrize("escape", [r"\b", r"\f"])
def test_a_backspace_in_json_does_not_hide_a_match(jane, text, escape):
    assert _redact(text.replace("~", escape)) == text.replace("\\~", "~").replace("Ja~ne", "<PERSON>")


@pytest.mark.parametrize("hidden", ["\x00", *HIDDEN], ids=ascii)
def test_an_invisible_character_in_a_name_changes_nothing(without_model, hidden):
    assert json.loads(_redact((f"Fal{hidden}con", f"a{hidden}"), [RULE])) == ["[REDACTED]", "a"]
    assert _redact("two words", context=(f"pass{hidden}word",)) == "[redacted]"
    assert "password" in lr.field_name(f"pass{hidden * 300}word")
    assert lr.field_name(hidden) == ()


def test_a_rule_that_holds_an_invisible_character_still_finds_its_word(without_model):
    word = "\u0645\u06cc\u200c\u062e\u0648\u0627\u0647\u0645"  # Persian, with a joiner in it
    for kind, pattern in (("keyword", word), ("regex", word), ("regex", "[y\u200c]x|" + word), ("regex", word.replace("\u200c", "\u200c?"))):
        rule = {**RULE, "config": {"type": kind, "pattern": pattern}}
        assert _redact(f"a {word} b", [rule]) == "a [REDACTED] b"
    # One of nothing else, or not valid without it, does not stop the log.
    for kind, pattern in (("keyword", "\u200c"), ("regex", "[\u200c]"), ("regex", "(?:\u200c)+a"), ("regex", "zx\u200c*? y")):
        assert _redact("x y", [{**RULE, "config": {"type": kind, "pattern": pattern}}]) == "x y"


@pytest.mark.parametrize("pattern", ["[\u200b-\u200f]", "[\u200b-\u200f\ufeff]+", "x\\\u200bb", "word|\u200b", "[a-\u200b]"])
def test_a_rule_about_invisible_characters_finds_nothing_else(without_model, pattern):
    assert "-" in _redact("a-b c", [{**RULE, "config": {"type": "regex", "pattern": pattern}}])


def _as_escapes(text):
    return json.dumps(text)[1:-1]


@pytest.mark.parametrize("hidden", ["\x00", *HIDDEN], ids=ascii)
@pytest.mark.parametrize("text, expected", [
    ("AcctMr~Jane", "AcctMr<PERSON>"),  # a word of its own only as it was sent
    ("Mr Ja~ne", "Mr <PERSON>"),  # and only without the character
    ("x one two~x three y", "x <PERSON> y"),  # overlapping: "one two" as sent, "twox three" without
    ("a Ja~ne b~Jane", "a <PERSON> b<PERSON>"),
    ('{"a": "AcctMr~Jane", "b": "one two~x three", "~n": 12}', '{"a": "AcctMr<PERSON>", "b": "<PERSON>", "n": 12}'),
    ('~{"a": "b~Jane"}', '{"a": "b<PERSON>"}'),  # JSON only without it
])
def test_both_readings_are_checked(without_model, text, expected, hidden):
    without_model[r"\bJane\b|\bone two\b|\btwox three\b"] = "PERSON"
    assert _redact(text.replace("~", hidden)) == expected
    if not text.startswith("~{") and _is_an_escape_in(text, hidden):
        escaped = _redact(text.replace("~", _as_escapes(hidden)))
        assert escaped.replace(_as_escapes(hidden), "") == expected
    nested = json.dumps({"x": json.dumps({"y": text.replace("~", hidden)})})
    out = json.loads(json.loads(_redact(nested))["x"])["y"]
    assert "Jane" not in out and "one" not in out and "three" not in out


@pytest.mark.parametrize("hidden", ["\x00", *HIDDEN], ids=ascii)
def test_only_the_engine_reads_a_space_for_an_invisible_character(monkeypatch, without_model, hidden):
    from services import presidio_engine

    seen = []
    monkeypatch.setattr(presidio_engine, "analyze_text", lambda text, **_: seen.append(text) or [])
    rule = {**RULE, "config": {"type": "keyword", "pattern": "x y"}}
    assert _redact(f"a x{hidden}y\tb\r\n", [rule]) == "a xy\tb\r\n"
    assert seen == ["a xy\tb\r\n", "a x y\tb\r\n"]
    # A secret pattern and a label: "pass word" would be none.
    assert _redact(f"pass{hidden}word: two") == "password: [redacted]"
    assert _redact(f"x{hidden}sk-abcdefghijk1") == "x[redacted]"


def test_an_own_rule_with_an_invisible_character_matches_the_text_as_sent(without_model):
    for kind, pattern in (("keyword", "x\u200by"), ("regex", "x\u200by"), ("regex", r"x\u200by"), ("regex", "x[\u200b-\u200f]y")):
        rule = {**RULE, "config": {"type": kind, "pattern": pattern}}
        assert _redact("a x\u200by b", [rule]) == "a [REDACTED] b"
        assert _redact('{"a": "x\\u200by"}', [rule]) == '{"a": "[REDACTED]"}'
        assert json.loads(_redact(("x\u200by", "xy"), [rule])) == ["[REDACTED]", "xy"]
        assert _redact("a xy b", [rule]) == "a xy b"


@pytest.mark.parametrize("name", ["pass\u200bword", "db\u200bpassword", "x\u200bsecret"])
def test_a_field_name_counts_in_either_reading(without_model, name):
    assert _redact("two words", context=(name,)) == "[redacted]"
    assert _redact("two words", context=lr.field_name(name)) == "[redacted]"
    clean = name.replace("\u200b", "")
    assert _redact(json.dumps({name: "two words"}, ensure_ascii=False)) == json.dumps({clean: "[redacted]"})
    assert json.loads(_redact(json.dumps({name: "two words"}))) == {name: "[redacted]"}
    assert _redact("\ufeff" + json.dumps({name: "two words"}, ensure_ascii=False)) == json.dumps({clean: "[redacted]"})


def test_a_text_is_checked_twice_only_when_it_holds_such_a_character(monkeypatch, without_model):
    seen = []
    mask = lr._mask
    monkeypatch.setattr(lr, "_mask", lambda masked, *a, **k: (seen.append(masked.reading.text), mask(masked, *a, **k))[1])
    for text, times in (("Hi é \U0001f600", 1), ("Hi\\nyou", 2), ("Hi\u200b", 2), ("Hi\\u200b", 3)):
        seen.clear()
        _redact(text)
        assert len(seen) == times, text


@pytest.mark.parametrize("failing", [1, 2])
def test_a_reading_that_fails_or_takes_too_long_fails_the_text(monkeypatch, without_model, failing):
    calls = []

    def check(*args, **kwargs):
        calls.append(1)
        if len(calls) == failing:
            raise lr.GuardrailScanError("no time", too_long=too_long)

    monkeypatch.setattr(lr, "_mask", check)
    too_long = True
    assert _redact("Hi\u200b") is lr._OUT_OF_TIME
    calls.clear()
    too_long = False
    with pytest.raises(lr.GuardrailScanError):
        _redact("Hi\u200b")


def test_a_secret_behind_escapes_goes(without_model):
    assert _redact('{"h": "Bearer\\u0020abc123def456"}') == '{"h": "Bearer\\u0020[redacted]"}'
    assert _redact('{"password":12345, "n": 1}') == '{"password":"[redacted]", "n": 1}'


def test_json_stays_json(without_model):
    without_model[r'Jane", "b": "Miller|5551234|\d+\], "z'] = "PERSON"
    settings = {**SETTINGS, "pii_replacement_format": '"ENTITY_TYPE"\\'}
    text = '{"a": "Jane", "b": "Miller x", "n": -5551234.0, "l": [1, 77], "z": 1, "in": "{\\"n\\": 5551234}"}'
    out = json.loads(_redact(text, settings=settings))
    new = '"PERSON"\\'
    assert {k: v for k, v in out.items() if k != "in"} == {"a": new, "b": f"{new} x", "n": new, "l": [1, new], "z": 1}
    assert json.loads(out["in"]) == {"n": new}


def test_plain_keys_in_json_stay_and_others_are_checked(jane):
    text = '{"Jane": "Jane", "j@x.example": 1, "k@x.example": {"l@x.example": 2, "<PERSON> 2": 3}, "Jane M": 4}'
    out = _redact(text)
    assert out == '{"Jane": "<PERSON>", "<PERSON>": 1, "<PERSON> 2": {"<PERSON>": 2, "<PERSON> 2": 3}, "<PERSON> M": 4}'
    assert _redact(out) == out
    inner = _redact(json.dumps({"x": '{"j@x.example": "\\n", "k@x.example": 2, "Jane": 0}'}))
    assert json.loads(json.loads(inner)["x"]) == {"<PERSON>": "\n", "<PERSON> 2": 2, "Jane": 0}


def test_the_name_of_a_field_makes_a_secret(without_model):
    assert _redact("two words", context=("db", "password")) == "[redacted]"
    assert _redact("two words", context=("password", "hint")) == "[redacted]"
    assert _redact(", two & words", context=("password",)) == "[redacted]"
    assert _redact("two words", context=("passwords_hint", "note")) == "two words"
    assert _redact("two words", context=("x" * 200 + "_password",)) == "[redacted]"
    assert _redact("<PERSON>", context=("password",)) == "<PERSON>"
    assert _redact("sk-abcdefghijk1 is old", context=("note",)) == "[redacted] is old"


def _escaped(text, times):
    for _ in range(times):
        text = json.dumps(text)[1:-1]
    return text


@pytest.mark.parametrize("wrap", [lambda t: f"x {t}", lambda t: t], ids=["escapes", "json"])
def test_text_with_more_escapes_than_are_undone_is_left_out(jane, wrap):
    def nested(times):
        value = '{"to": "j\\u0040x.example"}'
        for _ in range(times - 1):
            value = json.dumps({"in": value})
        return value

    make = nested if wrap("") == "" else lambda times: wrap(_escaped("j\\u0040x.example", times - 1))
    text = make(lr.MAX_ESCAPED)
    assert "0040x" in text and "0040x" not in _redact(text) and _redact(text) != NOT_REDACTED
    assert _redact(make(lr.MAX_ESCAPED + 1)) == NOT_REDACTED


HARD_VALUES = ["two words", "a, b", ",x1", "&x1", "a&b;c d", ";x", 'say \\"hi\\" now', '\\"x', "'x' y"]


@pytest.mark.parametrize("value", HARD_VALUES)
def test_all_of_a_value_that_a_key_makes_a_secret_goes(without_model, value):
    for text in (
        f'{{"password": "{value}", "n": 1}}', f'{{"password": ["{value}", 5], "n": 1}}',
        f'{{"password": {{"value": {{"v": "{value}"}}, "n": 77}}, "n": 1}}', f'{{"pass\\u0077ord": "{value}", "n": 1}}',
    ):
        out = json.loads(_redact(text))
        assert out.pop("n") == 1
        assert list(out.values()) == ["[redacted]"]
        inner = json.loads(_redact(json.dumps({"in": text})))["in"]
        assert json.loads(inner) == json.loads(_redact(text))
    # Not JSON: cut off, or in a sentence.
    assert _redact(f'{{"n": 1, "password": "{value}", "b": "ok') == '{"n": 1, "password": "[redacted]", "b": "ok'
    assert _redact(f'set password = "{value}" here') == 'set password = "[redacted]" here'
    cut = json.dumps({"in": f'{{"password": "{value}", "b": "ok"}}'})[:-2]
    assert _redact(cut) == cut.split("password")[0] + 'password\\": \\"[redacted]\\", \\"b\\": \\"ok\\"}'


def test_secrets_in_text_that_a_quote_does_not_end(without_model):
    assert _redact('{"password": "two wor') == '{"password": "[redacted]'
    assert _redact("password: 'two words\nnext line") == "password: '[redacted]\nnext line"
    assert _redact("password=,x1 ok") == "password=[redacted] ok"
    assert _redact("password: 'it is \"x\", ok' then") == "password: '[redacted]' then"


def test_many_labels_in_one_word_are_read_once(without_model):
    def seconds(labels):
        began = time.process_time()
        assert _redact("password=," * labels) == "password=[redacted]"
        return time.process_time() - began

    # Four times the labels take about 4 times as long, and about 11 times when
    # each label reads the rest. A limit in seconds depends on the machine, and
    # the best of three leaves out a run that something else slowed down.
    assert min(seconds(20_000) for _ in range(3)) < 8 * min(seconds(5_000) for _ in range(3))
    assert _redact('password=,token="a b" c') == 'password=[redacted]" c'


def test_the_key_alone_says_what_is_a_secret(without_model):
    text = '{"token": "be", "api_key": "", "secret": null, "password": true, "note": "a, b", "tokenizer": "x y"}'
    assert _redact(text) == text.replace('"be"', '"[redacted]"')
    for text in ('{"password": "<PERSON>", "secret": "<PERSON><EMAIL_ADDRESS>", "token": [], "passwd": {}}', 'password="<PERSON>" x', "note: 'two words'"):
        assert _redact(text) == text
    # A list or an object goes as a whole, with its keys.
    for value in ('{"hunter2x": true}', '[null, {"a": [1]}, "}"]', '["<PERSON>"]'):
        assert _redact(f'{{"a": [{{"secret": {value}, "b": 1}}, 2], "c": "d"}}') == '{"a": [{"secret": "[redacted]", "b": 1}, 2], "c": "d"}'


@pytest.mark.parametrize("text, expected", [
    (r'password=\"hunter2x\"', r'password=\"[redacted]\"'),
    (r'{"cmd": "login --password=\"hunter2x\" -v", "cut', r'{"cmd": "login --password=\"[redacted]\" -v", "cut'),
    (r'api_key: \"blue horse\" ok', r'api_key: \"[redacted]\" ok'),
    (r"password=\'two words\' ok", r"password=\'[redacted]\' ok"),
    ('password=""two words"" ok', 'password=""[redacted]"" ok'),
    ('a,"password=""two words"" ok",b', 'a,"password=""[redacted]"" ok",b'),
    ("password='it''s two' ok", "password='[redacted]' ok"),
    ('password="""two\nwords""" ok', 'password="""[redacted]""" ok'),
    (r'password="ends in \\" ok', 'password="[redacted]" ok'),
    (r'"password=\"two words" ok', r'"password=\"[redacted]" ok'),  # the outer quote ends it
    ('password="" user="" x=\'\'', 'password="" user="" x=\'\''),
    ("password=O'Brien1 ok", "password=[redacted] ok"),
    ("{'password' => 'two words', 'a' => 'b'}", "{'password' => '[redacted]', 'a' => 'b'}"),
    ('env["password"] = "two words"', 'env["password"] = "[redacted]"'),
    ("password: `two words` ok", "password: `[redacted]` ok"),
    ("Authorization: Basic abcdefgh ok\nnext", "Authorization: [redacted]\nnext"),
    ("mysql --user me --password two -v", "mysql --user me --password [redacted] -v"),
    ("tool --password --verbose, the password works", "tool --password --verbose, the password works"),
    ('x {"password": {"a]": "two }", "b": ["words"]}, "c": 1', 'x {"password": [redacted], "c": 1'),
    ('{"n": 1, "password": ["two", "wor', '{"n": 1, "password": [redacted]'),
])
def test_a_value_after_a_label_goes_up_to_where_it_ends(without_model, text, expected):
    assert _redact(text) == expected
    assert _redact(expected) == expected


def _cut(text, end):
    return text[: text.index(end) + len(end)]


@pytest.mark.parametrize("label", ["password={}", "password: {}", '"password": {}', "--password {}"])
@pytest.mark.parametrize("quote", ["", "'", '"', "`", r"\"", r"\'", r"\\\"", '""', "''", r'\"\"', '"""'])
@pytest.mark.parametrize("form", [
    lambda t: t,
    lambda t: _cut(t, "two wor"),
    lambda t: json.dumps({"cmd": t}),
    lambda t: json.dumps({"in": json.dumps({"cmd": t})}),
    lambda t: json.dumps({"cmd": t, "b": 1})[:-1],
    lambda t: _cut(json.dumps({"cmd": t}), "two wor"),
    lambda t: json.dumps({"in": json.dumps({"cmd": t})})[:-1],
], ids=["plain", "plain cut", "json", "json in json", "json cut after", "json cut inside", "json in json cut"])
def test_no_form_of_a_label_and_its_value_gets_through(without_model, label, quote, form):
    out = _redact(form(f"login {label.format(quote + 'two words' + quote)} -v"))
    if out == NOT_REDACTED:
        return
    assert "login" in out and "[redacted]" in out and "two" not in out
    # Without quotes the value is one word.
    assert bool(re.search(r"\bwor", out)) == (quote == "")


@pytest.mark.parametrize("value", ['{"value": "two words"}', '["blue horse"]', '"two words"', '{"hunter2x": true}'])
def test_the_structure_is_read_at_every_level_that_is_checked(without_model, value):
    text, expected = f'{{"password": {value}}}', '{"password": "[redacted]"}'
    for _ in range(lr.MAX_ESCAPED):
        assert _redact(text) == expected
        text, expected = json.dumps({"in": text}), json.dumps({"in": expected})
    assert _redact(text) == expected
    assert _redact(json.dumps({"in": text})) == NOT_REDACTED


SECRET_LOOKING = "abc123def456xx"


@pytest.mark.parametrize("name", ["key", "sort_key", "sortKey", "sort-key"])
def test_a_key_is_a_secret_only_when_its_value_looks_like_one(without_model, name):
    for value in ("created_at", "reports/q3.csv", "reports/2026/q3.csv", "Enter", "two words"):
        for text in (f'{{"{name}": "{value}"}}', f'{{"{name}": ["{value}", 5]}}', f'{name}: "{value}" x', f'{{"{name}": "{value}", "b'):
            assert _redact(text) == text
        assert _redact(value, context=(name,)) == value
    for text in (f'{{"{name}": "{SECRET_LOOKING}"}}', f'{{"{name}": ["{SECRET_LOOKING}"]}}', f'{name}: "{SECRET_LOOKING}" x', f"{name}={SECRET_LOOKING} x"):
        assert _redact(text) == text.replace(SECRET_LOOKING, "[redacted]")
    assert _redact(SECRET_LOOKING, context=(name, "value")) == "[redacted]"


@pytest.mark.parametrize("name", ["ssh_key", "signingKey", "encryption-key", "master_key", "LICENSE_KEY", "tls_key", "PassWd", "passWord"])
def test_the_key_of_anything_else_is_always_a_secret(without_model, name):
    for text in (f'{{"{name}": "blue"}}', f'{{"{name}": ["blue", 5]}}', f'{name}: "blue" x', f"{name}=blue x", f'{{"{name}": "blue", "b'):
        assert "blue" not in _redact(text) and "[redacted]" in _redact(text)
    assert _redact("blue", context=(name,)) == "[redacted]"


PRIVATE_KEY = "-----BEGIN RSA PRIVATE KEY-----\nProc-Type: 4,ENCRYPTED\n\nblue/horse+\nhorse==\n-----END RSA PRIVATE KEY-----"


@pytest.mark.parametrize("key", [
    PRIVATE_KEY, PRIVATE_KEY.replace("RSA ", ""), PRIVATE_KEY.replace("RSA ", "OPENSSH "), PRIVATE_KEY.replace("\n", "\r\n"),
    PRIVATE_KEY.replace("RSA PRIVATE KEY", "PGP PRIVATE KEY BLOCK"), PRIVATE_KEY.replace("\n", " "),
])
def test_a_private_key_goes_with_or_without_a_label(without_model, key):
    assert _redact(f"here:\n{key}\nthanks") == "here:\n[redacted]\nthanks"
    assert _redact(f"{key}\n{key} ok") == "[redacted]\n[redacted] ok"
    assert _redact(json.dumps({"a": f"x {key} y", "b": 1})) == '{"a": "x [redacted] y", "b": 1}'
    assert _redact(json.dumps({"in": json.dumps({"a": key, "b": 1})})) == json.dumps({"in": '{"a": "[redacted]", "b": 1}'})
    escaped = json.dumps(key)[1:-1]
    assert _redact(f'KEY="{escaped}" ok') == 'KEY="[redacted]" ok'
    assert _redact(f"x {escaped} ok") == "x [redacted] ok"
    # Cut off: up to the end.
    for text in (f"x {key}", f"x {escaped}", json.dumps({"in": f"x {key}"})):
        for end in ("KEY", "blue", "horse="):
            out = _redact(_cut(text, end))
            assert "blue" not in out and "horse" not in out
    for name in ("public_key", "key"):
        assert _redact(key, context=(name,)) == "[redacted]"


def test_a_public_key_block_and_words_about_one_stay(without_model):
    for text in ("-----BEGIN CERTIFICATE-----\nblue\n-----END CERTIFICATE-----", "the PRIVATE KEY is in the vault", "-----BEGIN PUBLIC KEY-----\nblue"):
        assert _redact(text) == text


AWS = "AWS4-HMAC-SHA256 Credential=blue/20261224/us-east-1/s3/aws4_request, SignedHeaders=host;range, Signature=horse"
DIGEST = 'Digest username="blue", realm="a b", response="horse"'


@pytest.mark.parametrize("name", ["Authorization", "Proxy-Authorization", "authorization", "proxyAuthorization"])
@pytest.mark.parametrize("value", [AWS, DIGEST, "ApiKey blue horse", "Bearer blue; horse", "blue's horse", "[blue] horse", "{blue}, horse"])
def test_all_of_an_authorization_goes_whatever_its_scheme(without_model, name, value):
    def gone(text):
        out = _redact(text)
        assert "blue" not in out and "horse" not in out
        return out

    assert gone(f"GET /\n{name}: {value}\nHost: x") == f"GET /\n{name}: [redacted]\nHost: x"
    assert gone(f"{name}: {value}") == f"{name}: [redacted]"
    assert gone(json.dumps({"in": f"GET /\n{name}: {value}\nHost: x", "b": 1})) == json.dumps({"in": f"GET /\n{name}: [redacted]\nHost: x", "b": 1})
    assert gone(json.dumps({name: value, "b": 1})) == json.dumps({name: "[redacted]", "b": 1})
    gone(json.dumps({"in": json.dumps({"in": f"{name}: {value}"})})[:-2])
    assert gone(f"{name}: <PERSON> {value}") == f"{name}: [redacted]"
    if value[0] not in "[{":
        gone(f'{{"{name}": {value}')
    if "'" not in value:
        for text in (f"curl -H '{name}: {value}' https://x.example", f"curl -H 'X: 1; {name}: {value}' https://x.example"):
            assert gone(text) == text.replace(value, "[redacted]")
    if '"' not in value:
        text = f'curl -H "{name}: {value}" https://x.example'
        assert gone(text) == text.replace(value, "[redacted]")
        assert gone(json.dumps({"in": text})[:-1]) == json.dumps({"in": text.replace(value, "[redacted]")})[:-1]


@pytest.mark.parametrize("text, expected", [
    ("password={abc}def ok", "password=[redacted] ok"),
    ("password=[abc]def ok", "password=[redacted] ok"),
    ("password=[]secret ok", "password=[redacted] ok"),
    ("password={}secret; ok", "password=[redacted]; ok"),
    ("Driver={SQL Server};Server=db;PWD={ab}}c d;e}};f};Encrypt=yes", "Driver={SQL Server};Server=db;PWD=[redacted];Encrypt=yes"),
    ("PWD={ab}}};Encrypt=yes", "PWD=[redacted];Encrypt=yes"),
    ("Pwd={ab}}c d;e\nnext", "Pwd=[redacted]\nnext"),  # cut off
    ("pwd=[] ok", "pwd=[] ok"),
    ("f(pwd=[], token={})", "f(pwd=[], token={})"),
    ("{'a': {'pwd': []}}", "{'a': {'pwd': []}}"),
    ("{'a': {'password': {'b': 1}}, 'c': 2", "{'a': {'password': [redacted]}, 'c': 2"),
])
def test_a_bracket_does_not_end_the_value_by_itself(without_model, text, expected):
    assert _redact(text) == expected
    assert _redact(expected) == expected


@pytest.mark.parametrize("before, after", [
    *((before, "") for before in ("b", "f", "r", "R", "rb", "Rb", "u", "$", "@", "$@", "L")), ("(", ")"), ("( ", " )"), ("<", ">"), ("(b", ")"),
])
@pytest.mark.parametrize("quote", ['"', "'", '"""', r"\""])
def test_what_stands_before_a_quote_does_not_hide_the_value(without_model, before, after, quote):
    for name in ("password=", "password = ", "api_key: ", "--password "):
        text = f"{name}{before}{quote}two words{quote}{after} ok"
        assert _redact(text) == text.replace("two words", "[redacted]")
        assert _redact(_redact(text)) == _redact(text)
        assert "wor" not in _redact(_cut(text, "two wor")).replace("password", "")
    text = f"password={before}{quote}{quote}{after} ok"
    assert _redact(text) == text


def test_a_short_value_before_the_closing_quote_is_no_prefix(without_model):
    for value in ("fr", "b", "$@"):
        assert _redact(json.dumps({"cmd": f"password={value}", "b": 1})) == '{"cmd": "password=[redacted]", "b": 1}'
        for text in (f'x "password={value}" ok', f'x "password={value}"', f'password={value}" two words"'):
            out = _redact(text)
            assert f"={value}" not in out and "two" not in out


@pytest.mark.parametrize("text", [
    "max_token=100", "max_tokens = 4096", "num_token: 12", "num_tokens=12", "token_count=5", "token_limit: 8000", '{"max_token": 100, "maxToken": "2_000"}',
    '{"max_token": 100, "b', "llm(max_token=100, n=1)", "if (token === null) return;", "token == None", "Unexpected token: identifier",
    "SyntaxError: Unexpected token: }", "Unexpected token: < in JSON at position 0", "const token = getToken();", "token: string;",
    "for token in tokens:", "sort_key = 'created_at'", "cacheKey: `user:${id}`", "KeyError: 'name'", "dict(key=lambda x: x[1])",
])
def test_ordinary_code_and_error_lines_stay(without_model, text):
    assert _redact(text) == text


@pytest.mark.parametrize("text", [
    'token="blue"', "token = 'blue'", '{"token": "blue"}', '{"token": "blue", "b', "{'token': blue}", "token=blue$abc123def456", "token: Bearer abc123blue456",
    "access_token=blue", "csrf_token: blue", "tool --token blue", 'max_token="blue"', '{"max_token": "blue"}', "max_token=blue",
])
def test_a_token_that_can_be_one_goes(without_model, text):
    assert "blue" not in _redact(text) and "[redacted]" in _redact(text)


def test_the_name_of_a_token_in_metadata_says_enough(without_model):
    assert _redact("blue", context=("token",)) == "[redacted]"
    assert _redact("100", context=("max_token",)) == "100"
    assert _redact("blue", context=("max_token",)) == "[redacted]"


@pytest.mark.parametrize("text", [
    "TOKEN=swordfish", "token=hunter2", "token=abc123", "token: 483920", "token = ab1", "token:swordfish", "token= swordfish", "token =swordfish",
    "x token=swordfish", "Token: hunter2", "token == ab1", "token=(swordfish)",
])
def test_a_token_written_like_a_setting_or_with_a_digit_goes(without_model, text):
    out = _redact(text)
    assert "[redacted]" in out and not re.search("swordfish|hunter|abc|ab1|483", out)
    assert _redact(out) == out


@pytest.mark.parametrize("text, expected", [
    ("token: pwd=blue", "token: pwd=[redacted]"),
    ("token=ssh_key=blue", "token=[redacted]"),
    ("key: pwd=blue", "key: pwd=[redacted]"),
    ("key:pwd=blue", "key:pwd=[redacted]"),
    ("sort_key=a:token=blue ok", "sort_key=a:token=[redacted] ok"),
    ("token = key:pwd=blue; ok", "token = key:pwd=[redacted]; ok"),
    ("key: [pwd=blue]", "key: [pwd=[redacted]]"),
    ("key: {a: b, pwd: 'two words'} ok", "key: {a: b, pwd: '[redacted]'} ok"),
    ("key: [a, key: {b: c, token=blue}] ok", "key: [a, key: {b: c, token=[redacted]}] ok"),
    ("token === pwd=blue", "token === pwd=[redacted]"),
])
def test_a_value_that_stays_hides_no_label_in_it(without_model, text, expected):
    assert _redact(text) == expected
    assert _redact(expected) == expected


def test_a_comparison_gives_a_key_no_value(without_model):
    for text in (
        "if (event.key === 'Enter') {", "event.key == 'Enter'", 'e.key==="Escape"', "if translation_key == home_title:", "row.webhook_key === null",
        "key === 'Enter'", "key==2026-12-24T10:00:00Z", "if (token===null) return;", "(sortKey == [a, b])",
    ):
        assert _redact(text) == text
    for text in (
        "event.key === 'abc123blue456'", "webhook_key == abc123blue456", "webhook_key = 'blue'", "webhook_key => 'blue'", "webhook_key: 'blue'",
        "password == 'blue'", "ssh_key == 'blue'", "token === 'blue'", "secret == blue",
    ):
        assert "blue" not in _redact(text) and "[redacted]" in _redact(text)


K = "Zq7mVb2xLp9s"


@pytest.mark.parametrize("text", [
    *(form.replace("token", name) for name in ("token", "input_token", "prompt_token", "total_token", "max_token", "sort_key", "key") for form in (
        "token=[K]", "token: {K}", 'token = ["K"]', "TOKEN={K}", "token={{K}}", 'const token = ["K"];', 'token={"a": "K"}', "--token [K]",
        '{"token": ["K"], "b', '{"token": {K}, "b', "token: [\n  1,\n  'a K b'\n]", 'token: {\\"a\\": \\"K\\"}', "token: [a]K", "token: [[1], {b: `K`", "token=[a, K",
    )),
    "max_token: [blue]", "max_token={'a': 5}", "max_token: [5, blue]", "token=[blue]", "token: [hunter2]", 'key: ["Zq7m,Vb2]xLp9s"]',
])
def test_a_value_in_brackets_is_judged_by_what_is_in_them(without_model, text):
    out = _redact(re.sub(r"\bK\b", K, text))
    assert "[redacted]" in out and not re.search("Zq7m|Lp9s|blue|hunter|'a'", out)
    assert _redact(out) == out


@pytest.mark.parametrize("text", [
    "max_token: [100, 200]", "max_token={100}", "max_token = [1_000, 2.5].", "max_token: []", "token = {}", "token: []", "sort_key={}", "key: [1, 2, 3]",
    'key: ["created_at", "reports/q3.csv"]', '{"sort_key": {"id": 1, "name": "created_at", "at": "2026-12-24T10:00:00Z"}, "b', 'key: {"a":"x1","b":"hello","c":"two"}',
    'x key: {\\"a\\":\\"x1\\",\\"b\\":\\"hello\\"}', "token: [string, null]", "max_token: [<PERSON>]", "key = [event.name, 'Enter']",
])
def test_ordinary_values_in_brackets_stay(without_model, text):
    assert _redact(text) == text


@pytest.mark.parametrize("text, expected", [
    ('Authorization: Custom a;"horse" x', "Authorization: [redacted]"),
    ("Authorization: Custom a|'horse' x\nnext", "Authorization: [redacted]\nnext"),
    ("Authorization: Custom blue' horse", "Authorization: [redacted]"),
    ("curl -H 'X: 1; Authorization: Custom a;\"horse\" x' https://x.example", "curl -H 'X: 1; Authorization: [redacted]' https://x.example"),
    ('curl -H "Authorization: Custom a;\'horse\' x" https://x.example', 'curl -H "Authorization: [redacted]" https://x.example'),
    ("curl -A 'a' -H 'Authorization: Custom it's x' https://x.example", "curl -A 'a' -H 'Authorization: [redacted]' https://x.example"),
    ('a="b" Authorization: Custom a "horse" x', 'a="b" Authorization: [redacted]'),
    ('say "a"\nAuthorization: Custom a;"horse" x', 'say "a"\nAuthorization: [redacted]'),
    (r'{"in": "-H \"Authorization: Custom a;\\\"horse\\\" x\" ok", "b', r'{"in": "-H \"Authorization: [redacted]\" ok", "b'),
])
def test_an_authorization_ends_only_at_the_quote_around_it(without_model, text, expected):
    assert _redact(text) == expected
    assert _redact(expected) == expected


@pytest.mark.parametrize("text", [
    "max_token: 100.", "It was max_token=100, then max_token=200.", "(max_token: 100).", "sort_key: 2026-12-24T10:00:00Z.", "key=2026-12-24T10:00:00.123+01:00, ok",
    "key: '2026-12-24T10:00:00Z'", "The key: reports/2026/q3.csv.", "(see key: reports/2026/q3.csv).", "key: 'see reports/2026/q3.csv, or 2026-12-24T10:00:00Z.'",
    "cache_key: 2026-12-24T10:00!", '{"sort_key": "2026-12-24T10:00:00+01:00"}', "monkey: blue", "Turkey: 85 million", "hotkey=ctrl", "if (event.shiftKey = true)",
])
def test_numbers_times_and_file_names_in_a_sentence_stay(without_model, text):
    assert _redact(text) == text


def test_what_only_begins_like_a_time_or_a_file_name_goes(without_model):
    for value in ("2026-12-24T10:00:00Z-blue", "2026-12-24T10blue", "reports/2026/q3.csv=blue"):
        for text in (f"sort_key: {value}", f"sort_key: '{value}.'", f'{{"sort_key": "{value}"}}', f"sort_key: [{value}]"):
            assert "blue" not in _redact(text)


# A value that looks like a credential goes in every form. An ordinary word stays
# in prose, code or a comparison.
@pytest.mark.parametrize("name", ["token", "TOKEN", "input_token", "max_token", "access_token", "api_key", "webhook_key", "webhookkey", "password", "key", "sort_key"])
@pytest.mark.parametrize("separator", ["=", ":", ": ", " = ", " := ", " => ", " == ", "===", "= ", " ="])
@pytest.mark.parametrize("form", ["{}", "'{}'", "[{}]", "{{{}}}", '["{}"]', "{}.", "({})", "{} b=1", '{{"a": "{}"}}', "pwd={}"])
def test_what_every_name_and_form_does_to_a_value(without_model, name, separator, form):
    harmless = name in ("key", "sort_key")
    for value in (K, "hunter2", "swordfish"):
        out = _redact(f"x {name}{separator}{form.format(value)}")
        as_in_code = separator in (": ", " = ", " := ", " => ", " == ", "===")
        stays = value != K and "pwd" not in form and (
            harmless
            or name.startswith("webhook") and "==" in separator
            or name.lower() == "token" and value == "swordfish" and as_in_code and form != "'{}'"
        )
        assert (value in out) == stays, out
        assert _redact(out) == out


@pytest.mark.parametrize("text", [
    "passkey: password=[a, K]", "deploykey: password=[ K ]", "passkey: password=Bearer K", "webhookkey: token={ K }", "webhook_key: token={ K }",
    "password: token=[ 1, K ]", "password: token = [ 1, K ]", "password: token = K", "--password token=[a, K]", "password=[a]token=[b, K]", "password=[]key={ K }",
    "password=authorization:a b K", "password=key='a K'", 'password=note="a K"', "password=note=[a, K]", "password: note: K", "password=a:token=b:pwd=[ K ]",
    "password=Bearer token=Bearer K", "password=Bearer [ K ]", 'pwd: Bearer "a K"', "passkey: password=Bearer { K }", "api_key=token 'a K'", "password=Bearer [redacted]K", "password=Bearer <PERSON>K", "Authorization: a password=[\n K ]",
])
def test_a_secret_goes_up_to_the_end_of_a_label_in_it(without_model, text):
    for value in (K, "swordfish"):
        out = _redact(f"x {text}; ok".replace("K", value))
        assert value not in out and "[redacted]" in out
        assert _redact(out) == out


BEARER, DIGEST_K = 'Bearer "K"', 'Digest username="u", realm="a r", response="K"'


@pytest.mark.parametrize("value", [
    BEARER, DIGEST_K, 'Bearer "a K"', 'Custom a;"b" K', 'Custom "a "b" K', 'Custom " K"', "Custom 'a\" K' b", 'Custom a="", b="K"', 'Custom a=",K"',
])
@pytest.mark.parametrize("line", [
    'echo "sending Authorization: {}', 'echo "sending Authorization: {} to host"', "don 't send Authorization: {}", '"Authorization: {}"', "rock 'n roll Authorization: {}",
    'a "b" c "d Authorization: {} e"', 'say "Authorization: {}', 'Authorization: "{}"', '{{"Authorization": "{}", "b', "Authorization: {}", 'x="a"Authorization: {}',
])
def test_no_quote_in_an_authorization_ends_it(without_model, line, value):
    for text in (line.format(value), line.format(value).replace('"', "\0").replace("'", '"').replace("\0", "'")):
        assert _redact(f"{text}\nnext").endswith("\nnext")
        for form in (lambda t: t, lambda t: json.dumps({"in": t, "b": 1}), lambda t: json.dumps({"in": json.dumps({"in": t})}), lambda t: json.dumps({"in": t})[:-2]):
            out = _redact(form(f"{text}\nnext".replace("K", "swordfish")))
            assert "swordfish" not in out and "[redacted]" in out
            assert "swordfish" not in _redact(out)


def test_the_borders_of_a_json_string_end_an_authorization(without_model):
    for before in ("", "sent ", "it's ", 'a "b '):
        text = json.dumps({"a": "x", "in": f"{before}Authorization: {DIGEST_K}", "b": "c", "d": ["e"]})
        assert _redact(text) == json.dumps({"a": "x", "in": f"{before}Authorization: [redacted]", "b": "c", "d": ["e"]})


def test_an_authorization_in_quotes_still_ends_there(without_model):
    for value in ("Bearer blue", "Basic Ymx1ZQ==", "Basic Ymx1ZTI=", "Digest a='b', c='d'"):
        for text in (f'curl -H "Authorization: {value}" https://x.example', f'{{"Authorization": "{value}", "b": "ok', f'f(authorization="{value}", n="1")'):
            assert _redact(text) == text.replace(value, "[redacted]")


@pytest.mark.parametrize("text", [
    "-----BEGIN ", "-----BEGIN PRIVATE KEY-----", "-----BEGIN A PRIVATE ", "-----BEGIN PRIVATE KEY----- -----END ", "password=[]a[ ", "password={a}} ", "password={a}b ",
    "password=['a ", "Authorization: a' ", 'Authorization: a=" ', "''authorization:x\n", '"authorization:x" ', 'authorization:a="""\n', "password=b'' ", "password=((( ", "token: a ", "key: a$1 ",
    "key:", "key:a=", "token==", "key: [", "key: [a ", "token: {a: ", "max_token: [1 ", "key: ['a ", "key: []", "key: {\\\"", "[\\", "sort_key: \"\\", "Authorization: ' ", "x' Authorization: <PERSON> ",
    "'a \"b ' authorization:\n", "\"authorization:\" ", "key: 2026-12-24T10:00:00Z", "key:2026-12-24T10:00:00Z.", "key: a/b1.", "webhookkey", "monkey_", "max_token: 1.", "token: pwd ",
    "password=token=", "password=token=[", "password=a:[b]", "password=[a]b=", "password: a: ", "password=Bearer token=Bearer ", "password=Bearer [", "password=Bearer \"", "password=a='", "password=a=\"b ", "authorization:\"a ",
    "authorization:a \"b ", "\"a authorization:b=\"", "'a \"b ", "authorization:\\\"", "password=authorization:", "authorization:password=[", "authorization:[a]password=[b] ", '"authorization:x" ', "a \"",
])
@pytest.mark.parametrize("before", ["", "\U0001f600", "key: [", "\U0001f600 'a \"b passkey: authorization:"])
def test_text_made_to_be_slow_is_not(without_model, text, before):
    placeholders = lr._placeholders(frozenset({"PERSON"}), ("<ENTITY_TYPE>", "[redacted]"))
    began = time.process_time()
    lr._secret_spans((before + text * (200_000 // len(text) + 1))[:200_000], placeholders)
    assert time.process_time() - began < 3  # each under 0.5 s


@pytest.mark.parametrize("text", NEAR_MISSES)
def test_near_misses_of_the_known_prefixes_are_not_slow(without_model, text):
    placeholders = lr._placeholders(frozenset({"PERSON"}), ("<ENTITY_TYPE>", "[redacted]"))
    began = time.process_time()
    lr._secret_spans((text * (200_000 // len(text) + 1))[:200_000], placeholders)
    assert time.process_time() - began < 3


@pytest.mark.parametrize("secret", PREFIXED.values(), ids=PREFIXED)
def test_a_secret_with_a_known_prefix_goes_whole(without_model, secret):
    without_model["Miller"] = "PERSON"
    for before, after in (("Please use ", " for it"), ("It stopped with ", "."), ("", ""), ("a\n", "\nb"), ("Miller, ", "!")):
        assert _redact(before + secret + after) == f"{before}[redacted]{after}".replace("Miller", "<PERSON>")
    for text in ("Use {} now", "first\n{}\nlast", 'say "{}"'):
        for document in ({"note": text, "n": 3}, {"in": json.dumps({"note": text})}, [text]):
            document = json.dumps(document)
            # "xoxe." is the same in every token: only what follows it is secret.
            redacted = _redact(document.replace("{}", secret)).replace("xoxe.[redacted]", "[redacted]")
            assert redacted == document.replace("{}", "[redacted]")


@pytest.mark.parametrize("secret", PREFIXED.values(), ids=PREFIXED)
def test_the_cut_of_a_long_text_leaves_no_part_of_a_secret(without_model, secret):
    limit = tenant_proxy.MAX_LOG_TEXT_LENGTH
    head = int(limit * 0.8)
    tail = limit - head - 60
    for offset in (1, 8, len(secret) // 2, len(secret) - 1, len(secret)):
        for text in (
            ("x " * limit)[: head - offset - 1] + " " + secret + " y" * limit,
            "x " * limit + secret + (" y" * limit)[: tail - offset],
        ):
            logged = tenant_proxy._truncate_log_text(_redact(text), limit, ([], SETTINGS))
            assert len(logged) <= limit
            assert not re.search(r"[^xy .\[\]()]", re.sub(r"\[redacted\]|truncated \d+ chars", "", logged)), logged


@pytest.mark.parametrize("text", ORDINARY)
def test_ordinary_words_versions_file_names_and_code_stay(without_model, text):
    assert _redact(text) == text
    assert _redact(json.dumps({"note": text})) == json.dumps({"note": text})


def test_a_plain_key_in_json_that_an_own_rule_matches_goes(jane):
    text = '{"Falcon": 1, "falcon": {"Jane": "Falcon"}, "x": "{\\"Falcon\\": 2}"}'
    expected = '{"[REDACTED]": 1, "[REDACTED] 2": {"Jane": "[REDACTED]"}, "x": "{\\"[REDACTED]\\": 2}"}'
    assert _redact(text, [RULE]) == expected
    jane["Falcon"] = "PERSON"  # the scan calls it a name as well
    assert "alcon" not in _redact(text, [RULE])
    assert _redact('{"Falcon": 1}') == '{"Falcon": 1}'


def test_a_scan_that_ran_out_of_time_says_so(without_model, monkeypatch):
    monkeypatch.setattr(lr, "TEXT_SECONDS", 0.0)
    assert _redact("a") is lr._OUT_OF_TIME
    monkeypatch.undo()


@pytest.mark.parametrize("key, plain", [
    ("user_id", True), ("a.b-c", True), ("Miller", True), ("42", True), ("x" * 64, True), ("x" * 65, False),
    ("", False), ("Jane Miller", False), ("j@x.example", False), ("1234567", False), ("id_1234567", False),
    ("536-90-4399", False), ("10.1.2.3", False), ("sk-abcdefghijk1", False), ("é", False),
    (12, True), (5551234567, False), (None, True), ((1,), False),
])
def test_which_keys_are_plain(key, plain):
    assert lr.is_plain_key(key) is plain


def test_placeholder_for():
    assert lr.placeholder_for("pii", "PERSON", {}) == "<PERSON>"
    assert lr.placeholder_for("pii", "PERSON", {"pii_replacement_format": "[ENTITY_TYPE]"}) == "[PERSON]"
    assert lr.placeholder_for("content_filter", "rule", {}) == "[REDACTED]"
    assert lr.placeholder_for("content_filter", "rule", {"content_filter_replacement": "x"}) == "x"


# --- The real engine ----------------------------------------------------------

def _model_missing() -> bool:
    from services import presidio_engine

    return not presidio_engine.is_available() or bool(presidio_engine._missing_spacy_models())


needs_model = pytest.mark.skipif(_model_missing(), reason="Presidio or its language model is not installed")


@pytest.fixture(scope="module")
def engine():
    lr._prepare()
    yield lr._engine_entities
    lr._engine_entities = None


@needs_model
def test_the_engine_still_finds_every_entity_of_the_standard_list(engine):
    from services import presidio_engine

    assert set(lr.STANDARD_LIMITS) <= set(presidio_engine.supported_entities("en"))
    assert set(lr.standard_limits(engine)) == {
        "PERSON", "EMAIL_ADDRESS", "PHONE_NUMBER", "EU_PHONE", "CREDIT_CARD", "IBAN_CODE", "US_BANK_NUMBER",
        "IP_ADDRESS", "US_SSN", "US_PASSPORT", "US_DRIVER_LICENSE", "US_ITIN", "UK_NHS", "TR_TCKN",
    }


NEXT_TO_A_NAME = {
    "PERSON": ("My name is Jane Miller", "Jane Miller"),
    "EMAIL_ADDRESS": ("Email me at jane@example.com", "jane@example.com"),
    "PHONE_NUMBER": ("My phone number is 212-555-0123", "212-555-0123"),
    "EU_PHONE": ("My mobile is +44 7911 123456", "+44 7911 123456"),
    "CREDIT_CARD": ("My credit card is 4111 1111 1111 1111", "4111 1111 1111 1111"),
    "IBAN_CODE": ("The IBAN is GB29 NWBK 6016 1331 9268 19", "GB29 NWBK 6016 1331 9268 19"),
    "US_BANK_NUMBER": ("My bank account number is 945456787654", "945456787654"),
    "IP_ADDRESS": ("The ip address is 10.1.2.3", "10.1.2.3"),
    "US_SSN": ("My social security number is 536-90-4399", "536-90-4399"),
    "US_PASSPORT": ("My passport number is 912803456", "912803456"),
    "US_DRIVER_LICENSE": ("My driver license is H12234567", "H12234567"),
    "US_ITIN": ("My itin is 911-70-1234", "911-70-1234"),
    "UK_NHS": ("My NHS number is 943 476 5919", "943 476 5919"),
    "TR_TCKN": ("My TCKN is 10000000146", "10000000146"),
}


def _found_as(text):
    from services import presidio_engine

    limits = lr.standard_limits(lr._engine_entities)
    return {(d["entity_type"], d["text"]) for d in presidio_engine.analyze_text(text, list(limits), "en", limits)}


@needs_model
@pytest.mark.parametrize("entity", sorted(lr.STANDARD_LIMITS))
def test_each_entity_is_found_next_to_a_word_that_names_it(engine, entity):
    text, data = NEXT_TO_A_NAME[entity]
    assert (entity, data) in _found_as(text)
    assert data not in _redact(text)


@needs_model
@pytest.mark.parametrize("text", ["Write to Joanna Doe", "My name is Jane Miller"])
def test_a_nul_does_not_hide_a_name_from_the_engine(engine, text):
    redacted = _redact(text)
    assert "<PERSON>" in redacted
    assert _redact(f"\x00{text}\x00") == redacted
    assert _redact(f"\\u0000{text}\\u0000") == f"\\u0000{redacted}\\u0000"
    arguments = json.dumps({"body": f"\x00{text}\x00"})
    assert json.loads(_redact(arguments)) == {"body": f"\x00{redacted}\x00"}


@needs_model
@pytest.mark.parametrize("hidden", HIDDEN, ids=ascii)
def test_an_invisible_character_does_not_hide_a_name_or_number_from_the_engine(engine, hidden):
    for text in ("Write to Joanna ~Doe", "Write to Jo~anna Doe", "My name is ~Jane~ Miller~", "SSN 536~-90-4399", "call 212-555~-0123"):
        plain = _redact(text.replace("~", ""))
        assert "<" in plain
        assert _redact(text.replace("~", hidden)) == plain
        if _is_an_escape_in(text, hidden):
            escaped = json.dumps(hidden)[1:-1]
            assert _redact(text.replace("~", escaped)).replace(escaped, "") == plain
        inner = json.dumps({"b": json.dumps({"c": text.replace("~", hidden)})})
        assert json.loads(json.loads(_redact(inner))["b"])["c"].replace(hidden, "") == plain
    assert "536" not in _redact("536904399", context=(f"s{hidden}sn",))


@needs_model
@pytest.mark.parametrize("hidden", ["\x00", *HIDDEN], ids=ascii)
def test_an_invisible_character_that_joins_two_words_hides_no_number(engine, hidden):
    for text, data in (
        ("My ssn is A~536-90-4399", "536-90-4399"), ("call me~212-555-0123", "212-555-0123"),
        ("My ssn is A~536-90-4399~b", "536-90-4399"), ("write to~jane@example.com~now", "jane@example"),
    ):
        assert data not in _redact(text.replace("~", hidden))
        assert data not in _redact(text.replace("~", _as_escapes(hidden)))


@needs_model
def test_a_soft_hyphen_inside_a_word_makes_no_match(engine):
    text = "The inter~national organ~ization wrote a docu~mentation of photo~synthesis for the govern~ment."
    assert _redact(text.replace("~", "\u00ad")) == text.replace("~", "")


@needs_model
@pytest.mark.parametrize("entity, data", [("US_SSN", "536904399"), ("US_ITIN", "911701234")])
def test_forms_without_separators_are_found_next_to_a_word(engine, entity, data):
    assert (entity, data) in _found_as(f"My {entity[3:].lower()} is {data}")
    assert data not in _redact(f"My {entity[3:].lower()} is {data}")
    assert _redact(f"It says {data} here") == f"It says {data} here"


@needs_model
@pytest.mark.parametrize("entity, data", [
    ("PHONE_NUMBER", "212-555-0123"), ("IP_ADDRESS", "10.1.2.3"), ("US_SSN", "536-90-4399"), ("TR_TCKN", "10000000146"),
])
def test_some_are_found_without_such_a_word(engine, entity, data):
    assert (entity, data) in _found_as(f"It says {data} here")
    assert data not in _redact(f"It says {data} here") and data not in _redact(data)


@needs_model
@pytest.mark.parametrize("name, data", [
    ("ssn", "536-90-4399"), ("ssn", "536904399"), ("itin", "911701234"), ("bankAccount", "945456787654"), ("passport_no", "912803456"), ("driver_license", "H12234567"),
])
def test_the_name_of_a_field_counts_as_such_a_word(engine, name, data):
    assert data not in _redact(data, context=("customer", name))
    assert data not in _redact(json.dumps({name: data}))
    if data.isdigit():
        assert _redact(data) == data


@needs_model
def test_escapes_do_not_hide_real_data(engine):
    for text in ("write to jane\\u0040example.com", '{"to": "jane\\u0040example.com"}', '{"to": "jane\\u0040example.com'):
        assert "example.com" not in _redact(text)
    assert "Miller" not in _redact("Contact:\\nJane\\nMiller, please")
    for text in (r"C:\new\table\report.txt", r"^\d{3}\.\w+\b$", '{"a":"x\\ty",  "b":[1,2]}'):
        assert _redact(text) == text


@needs_model
@pytest.mark.parametrize("settings", [
    SETTINGS,
    {"pii_replacement_format": "[REDACTED]", "content_filter_replacement": "[REDACTED]"},
    {"pii_replacement_format": "ENTITY_TYPE", "content_filter_replacement": "***"},
    {"pii_replacement_format": "[Mr. ENTITY_TYPE Smith]", "content_filter_replacement": "John Smith"},
])
def test_real_data_goes_and_placeholders_stay(engine, settings):
    person, email = (lr.placeholder_for("pii", e, settings) for e in ("PERSON", "EMAIL_ADDRESS"))
    out = _redact("Contact Jane Miller at jane@example.com", settings=settings)
    assert out == f"Contact {person} at {email}"

    hidden = lr.placeholder_for("content_filter", "", settings)
    text = f"{person} wrote to {email} about {hidden}"
    assert _redact(text, settings=settings) == text
    mixed = _redact(f"{text}. {person} Jane Miller, {email} jane@example.com", settings=settings)
    assert mixed.startswith(text)
    assert "Jane" not in mixed and "Miller" not in mixed and "example.com" not in mixed
    assert mixed.count(person) >= 3 and mixed.count(email) >= 3
    assert _redact(mixed, settings=settings) == mixed


@needs_model
def test_an_own_rule_with_a_high_limit_leaves_the_standard_in_force(engine):
    rule = {**RULE, "guardrail_type": "pii", "config": {"entities": {"PERSON": "block"}, "score_thresholds": {"ALL": 1.0}}}
    assert _redact("I met Jane Miller", [rule]) == "I met <PERSON>"


@needs_model
async def test_the_real_worker_redacts_a_conversation(monkeypatch):
    monkeypatch.setattr(lr, "GRACE_SECONDS", 90.0)
    try:
        assert await _messages([
            {"role": "user", "content": "Contact Jane Miller at jane@example.com"},
            {"role": "user", "content": "<PERSON> wrote to <EMAIL_ADDRESS>"},
        ]) == [
            {"role": "user", "content": "Contact <PERSON> at <EMAIL_ADDRESS>"},
            {"role": "user", "content": "<PERSON> wrote to <EMAIL_ADDRESS>"},
        ]
    finally:
        await lr.shutdown()
