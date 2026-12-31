"""Streams collected for a check (services/collected_stream.py): what is sent
while the caller waits, and the chat message put together from its chunks. The
wait is a module constant the tests patch, so nothing sleeps for real."""

import asyncio
import json
import os
import sys

import pytest
from fastapi import HTTPException

sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "src"))

from services import answer_scan, collected_stream  # noqa: E402
from services.collected_stream import chat_answer, checked_chat_stream, respond, rewrite_chat_stream  # noqa: E402

COMMENT = b": checking\n\n"


@pytest.fixture
def no_wait(monkeypatch):
    """Work that is not done at once is waited for with comments."""
    monkeypatch.setattr(collected_stream, "CHECK_WAIT_SECONDS", 0)


class Client:
    """The caller's end of a response."""

    def __init__(self):
        self.sent, self.gone = [], asyncio.Event()
        self.comment = asyncio.Event()

    async def receive(self):
        await self.gone.wait()
        return {"type": "http.disconnect"}

    async def send(self, message):
        self.sent.append(message)
        if message.get("body") == COMMENT:
            self.comment.set()
        await asyncio.sleep(0)

    async def read(self, response):
        await response({"type": "http", "asgi": {"spec_version": "2.3"}}, self.receive, self.send)
        return b"".join(message.get("body", b"") for message in self.sent)


class Work:
    """Work that waits until it is told how to end."""

    def __init__(self):
        self.end = asyncio.get_running_loop().create_future()
        self.started = self.cancelled = self.closed = False

    async def run(self):
        self.started = True
        try:
            return await self.end
        except asyncio.CancelledError:
            self.cancelled = True
            await asyncio.sleep(0)  # what a settlement does
            self.closed = True
            raise


def _error(error):
    return f"error: {type(error).__name__}\n\n"


async def _done(result):
    return result


# ─── respond ─────────────────────────────────────────────────────────────────


async def test_work_done_in_time_is_sent_without_a_comment():
    response = await respond(_done(["a\n\n", b"b\n\n"]), _error)
    assert response.media_type == "text/event-stream"
    assert await Client().read(response) == b"a\n\nb\n\n"


async def test_an_error_in_time_is_raised():
    async def fails():
        raise HTTPException(status_code=400, detail="no")

    with pytest.raises(HTTPException) as refused:
        await respond(fails(), _error)
    assert refused.value.status_code == 400


async def test_late_work_is_waited_for_with_comments(no_wait):
    work, client = Work(), Client()
    reading = asyncio.create_task(client.read(await respond(work.run(), _error)))
    await client.comment.wait()
    client.comment.clear()
    await client.comment.wait()  # and again
    work.end.set_result(["a\n\n"])
    body = await reading
    assert body.endswith(b"a\n\n")
    assert body.replace(COMMENT, b"") == b"a\n\n"


async def test_a_late_error_is_an_event(no_wait):
    work, client = Work(), Client()
    reading = asyncio.create_task(client.read(await respond(work.run(), _error)))
    await client.comment.wait()
    work.end.set_exception(ValueError("quoted text"))
    assert (await reading).replace(COMMENT, b"") == b"error: ValueError\n\n"


async def test_the_wait_and_the_comments_have_the_same_interval(monkeypatch):
    waits, real_wait = [], asyncio.wait
    work, client = Work(), Client()

    async def wait(tasks, timeout=None, **options):
        if timeout is not None:
            waits.append(timeout)
            if len(waits) == 3:
                work.end.set_result(["a\n\n"])
        return await real_wait(tasks, timeout=timeout and 0, **options)

    monkeypatch.setattr(collected_stream.asyncio, "wait", wait)
    await client.read(await respond(work.run(), _error))
    assert collected_stream.CHECK_WAIT_SECONDS == 15
    assert len(waits) >= 3 and set(waits) == {15}


async def test_a_caller_who_leaves_a_waiting_stream_ends_the_work(no_wait):
    work, client = Work(), Client()
    reading = asyncio.create_task(client.read(await respond(work.run(), _error)))
    await client.comment.wait()
    client.gone.set()
    await reading
    assert work.cancelled and work.closed


async def test_a_caller_who_leaves_before_the_wait_is_over_ends_the_work():
    from starlette.requests import Request

    work, client = Work(), Client()
    client.gone.set()
    response = await respond(work.run(), _error, request=Request({"type": "http"}, client.receive))
    assert response.status_code == 499
    assert work.cancelled and work.closed


async def test_a_cancelled_call_ends_the_work():
    work = Work()
    call = asyncio.create_task(respond(work.run(), _error))
    while not work.started:
        await asyncio.sleep(0)
    call.cancel()
    with pytest.raises(asyncio.CancelledError):
        await call
    assert work.cancelled and work.closed


async def test_work_has_begun_when_the_call_is_cancelled_at_once():
    """Work settles its call itself, which it cannot when it never ran."""
    work = Work()
    call = asyncio.create_task(respond(work.run(), _error))
    await asyncio.sleep(0)
    call.cancel()
    await asyncio.wait([call])
    assert work.started and work.closed


async def test_work_ends_when_its_response_is_never_read(no_wait):
    work = Work()
    response = await respond(work.run(), _error)

    async def send(_message):
        raise OSError("gone")

    with pytest.raises(BaseException):
        await response({"type": "http", "asgi": {"spec_version": "2.3"}}, Client().receive, send)
    assert work.closed


# ─── The message of a stream ─────────────────────────────────────────────────


def _chunk(*choices, **fields):
    return f"data: {json.dumps({'id': 'c1', 'created': 5, 'model': 'm', 'choices': list(choices), **fields})}\n\n"


def _delta(index=0, finish=None, **delta):
    return {"index": index, "finish_reason": finish, "delta": delta}


COST = 'data: {"cost_usd": 0.5, "usage": {"prompt_tokens": 1, "completion_tokens": 2}}\n\n'
DONE = "data: [DONE]\n\n"


def _message(*deltas):
    [choice] = chat_answer([_chunk(_delta(**delta)) for delta in deltas])["choices"]
    return choice["message"]


def test_text_is_joined_and_labels_are_not():
    assert _message(
        {"role": "assistant", "content": "ha"}, {"role": "assistant", "content": "ha"},
        {"content": None, "refusal": "n"}, {"refusal": "o"},
    ) == {"role": "assistant", "content": "haha", "refusal": "no"}


def test_choices_are_kept_apart():
    answer = chat_answer([
        _chunk(_delta(1, content="b"), _delta(0, content="a")), _chunk(_delta(1, "stop", content="B")), COST, DONE,
    ])
    assert [(c["index"], c["message"]["content"], c["finish_reason"]) for c in answer["choices"]] == [
        (0, "a", None), (1, "bB", "stop"),
    ]


def test_a_tool_call_keeps_all_its_fields():
    first = {"index": 0, "id": "t", "type": "function", "function": {"name": "f", "arguments": '{"a"'},
             "caller": {"type": "direct"}, "provider_specific_fields": {"note": "x"}}
    second = {"index": 0, "id": None, "type": None, "function": {"name": None, "arguments": ":1}"}}
    third = {"index": 1, "id": "u", "type": "custom", "custom": {"name": "g", "input": "in"}}
    fourth = {"index": 1, "custom": {"input": "put"}}
    assert _message(*({"tool_calls": [call]} for call in (first, second, third, fourth)))["tool_calls"] == [
        {"id": "t", "type": "function", "function": {"name": "f", "arguments": '{"a":1}'},
         "caller": {"type": "direct"}, "provider_specific_fields": {"note": "x"}},
        {"id": "u", "type": "custom", "custom": {"name": "g", "input": "input"}},
    ]


def test_a_legacy_function_call_is_joined():
    call = _message({"function_call": {"name": "f", "arguments": "{"}}, {"function_call": {"arguments": "}"}})
    assert call["function_call"] == {"name": "f", "arguments": "{}"}


def test_reasoning_fragments_are_joined_up_to_the_signature():
    def thought(**fields):
        return {"thinking_blocks": [{"type": "thinking", **fields}]}

    blocks = _message(
        thought(thinking="a"), thought(thinking="b"), thought(thinking="", signature="s"), thought(thinking="c"),
        {"thinking_blocks": [{"type": "redacted_thinking", "data": "d"}]},
    )["thinking_blocks"]
    assert blocks == [
        {"type": "thinking", "thinking": "ab", "signature": "s"}, {"type": "thinking", "thinking": "c"},
        {"type": "redacted_thinking", "data": "d"},
    ]


def test_entries_with_an_index_are_joined():
    def detail(index, text):
        return {"reasoning_details": [{"type": "reasoning.text", "index": index, "text": text}]}

    details = _message(detail(0, "a"), detail(0, "a"), detail(1, "c"))["reasoning_details"]
    assert [entry["text"] for entry in details] == ["aa", "c"]


def _fields(*values):
    return _message(*({"provider_specific_fields": value} for value in values))["provider_specific_fields"]


def test_a_growing_list_counts_once():
    grown = [{"type": "compaction", "content": "sum"}], [{"type": "compaction", "content": "summary"}]
    assert _fields(*({"compaction_blocks": value} for value in grown)) == {"compaction_blocks": grown[1]}


def test_an_entry_that_was_replaced_is_still_checked():
    before, after = [{"id": "a", "text": "one"}], [{"id": "a", "text": "two"}]
    assert _fields({"tool_results": before}, {"tool_results": after})["tool_results"] == before + after


def test_web_searches_get_the_shape_of_a_finished_answer():
    """LiteLLM streams them by id, and lists them in an answer that is not streamed."""
    search = {"id": "ws", "type": "web_search_call", "status": "in_progress", "action": {"query": ""}}
    found = {**search, "status": "completed", "action": {"query": "q"}}
    assert _fields({"web_search_calls": {"ws": search}}, {"web_search_calls": {"ws": found}}) == {
        "web_search_calls": [found],
    }


def test_each_citation_is_kept():
    assert _fields({"citation": {"cited_text": "a"}}, {"citation": {"cited_text": "b"}}) == {
        "citations": [{"cited_text": "a"}, {"cited_text": "b"}],
    }


def test_fields_beside_the_choices_are_kept():
    answer = chat_answer([_chunk(_delta(content="a"), citations=["u"], note="x"), _chunk(citations=["u"], note="y")])
    assert (answer["citations"], answer["note"]) == (["u"], "xy")


FILTERED = {"hate": {"filtered": False, "severity": "safe"}}


@pytest.fixture
def no_log(monkeypatch):
    async def log_detections(*_args):
        pass

    monkeypatch.setattr(answer_scan, "log_detections", log_detections)


def _scanner(pattern, action="block"):
    rule = {"id": 1, "guardrail_type": "content_filter", "name": "word", "scope": "output",
            "config": {"type": "keyword", "pattern": pattern}, "action": action}
    return answer_scan.scanner_for(1, 2, ([rule], {}))


def _labelled(at, **labels):
    """A chunk with the labels where LiteLLM passes them on: chunk, choice or delta."""
    choice = _delta(content="a ")
    {"chunk": {}, "choice": choice, "delta": choice["delta"]}[at].update(labels)
    return _chunk(choice, **(labels if at == "chunk" else {}))


@pytest.mark.parametrize("at", ["chunk", "choice", "delta"])
@pytest.mark.parametrize("label, first, second, joined", [
    ("obfuscation", "SEC", "RET", "SECRET"),
    ("provider", "OpenAI", "OpenAI", "OpenAIOpenAI"),
    ("provider", "OpenAI", "Azure", "OpenAIAzure"),
    ("content_filter_results", FILTERED, FILTERED, "safesafe"),
])
async def test_a_label_of_every_chunk_is_not_read_as_one_text(no_log, at, label, first, second, joined):
    chunks = [_labelled(at, **{label: first}), _labelled(at, **{label: second}), DONE]
    assert (await checked_chat_stream(chunks, _scanner(joined)))[0] is chunks


@pytest.mark.parametrize("at", ["chunk", "choice", "delta"])
async def test_text_split_over_a_field_nobody_named_is_found(no_log, at):
    chunks = [_labelled(at, tag="a SEC"), _labelled(at, tag="RET b")]
    with pytest.raises(answer_scan.AnswerBlocked):
        await checked_chat_stream(chunks, _scanner("SECRET"))


async def test_a_label_inside_another_field_is_joined(no_log):
    chunks = [_labelled("chunk", tag={"provider": "SEC"}), _labelled("chunk", tag={"provider": "RET"})]
    with pytest.raises(answer_scan.AnswerBlocked):
        await checked_chat_stream(chunks, _scanner("SECRET"))


@pytest.mark.parametrize("at", ["chunk", "choice", "delta"])
@pytest.mark.parametrize("label, value", [
    ("provider", "SECRET"), ("content_filter_results", {"custom": {"severity": "SECRET"}}),
])
async def test_every_value_of_a_label_is_checked(no_log, at, label, value):
    """Also one that others replaced."""
    chunks = [_labelled(at, **{label: "a"}), _labelled(at, **{label: value}), _labelled(at, **{label: "b"})]
    with pytest.raises(answer_scan.AnswerBlocked):
        await checked_chat_stream(chunks, _scanner("SECRET"))


@pytest.mark.parametrize("chunk", [
    "event: x\n\n", "data: {\n\n", "data: []\n\n", _chunk("x"), _chunk({"delta": "x"}), _chunk({"delta": {"tool_calls": ["x"]}}),
    _chunk({"delta": {"tool_calls": "x"}}), _chunk({"delta": {"tool_calls": [{"function": "x"}]}}),
])
def test_a_chunk_of_an_unknown_shape_is_an_error(chunk):
    with pytest.raises((ValueError, TypeError)):
        chat_answer([_chunk(_delta(content="a")), chunk])


def test_types_that_do_not_go_together_are_an_error():
    with pytest.raises(TypeError):
        _message({"content": "a"}, {"content": [{"type": "text", "text": "b"}]})


def test_a_long_answer_is_joined_in_linear_time():
    text = _message(*({"content": "0123456789"} for _ in range(20_000)))["content"]
    assert len(text) == 200_000


# ─── The rewritten stream ────────────────────────────────────────────────────


def test_a_rewritten_stream_per_choice():
    chunks = [
        _chunk(_delta(0, role="assistant", content="x")), _chunk(_delta(1, content="y")),
        _chunk(_delta(0, "tool_calls")), _chunk(_delta(1, "stop")), COST, DONE,
    ]
    call = {"id": "t", "type": "function", "function": {"name": "f", "arguments": "{}"}}
    events = rewrite_chat_stream(chunks, {
        0: {"role": "assistant", "content": "A", "reasoning_content": "", "tool_calls": [call]}, 1: {"content": "B"},
    })
    assert events[-2:] == [COST, DONE]
    parsed = [json.loads(event[6:]) for event in events[:-2]]
    assert all(event.endswith("\n\n") for event in events)
    assert {(p["id"], p["model"], p["created"], p["object"]) for p in parsed} == {
        ("c1", "m", 5, "chat.completion.chunk"),
    }
    assert [p["choices"][0] for p in parsed] == [
        _delta(0, role="assistant", content="A", reasoning_content=""),
        _delta(0, tool_calls=[{"index": 0, **call}]),
        _delta(0, "tool_calls"),
        _delta(1, role="assistant", content="B"),
        _delta(1, "stop"),
    ]


def test_a_rewritten_legacy_function_call():
    events = rewrite_chat_stream([_chunk(_delta(0, "function_call")), DONE], {
        0: {"content": None, "function_call": {"name": "f", "arguments": "{}"}},
    })
    deltas = [json.loads(event[6:])["choices"][0]["delta"] for event in events[:-1]]
    assert {"function_call": {"name": "f", "arguments": "{}"}} in deltas
    assert events[-1] == DONE
