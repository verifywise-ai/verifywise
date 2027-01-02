"""
No rule for personal data finds something in the fixed values a provider writes: each that
the types of an answer allow goes through the scanner at its place. A new one in a new
version of openai or LiteLLM, or a new reading by the recognizer, fails here. Then it is a
label: see utils/provider_labels.py. Anthropic's are a list (tests/fixed_values.py).
"""

import json
from itertools import chain

import pytest
from fixed_values import BESIDE, BLOCKS, MODELS, at, examples, strings
from litellm.types.llms.anthropic import AnthropicResponse
from litellm.types.utils import ModelResponse, ModelResponseStream
from openai.types.chat import ChatCompletion, ChatCompletionChunk
from openai.types.responses import (
    ResponseCodeInterpreterToolCall, ResponseFunctionWebSearch, ResponseOutputMessage, ResponseReasoningItem,
)

from services import answer_scan
from services.chat_chunks import checked_chat_stream
from services.messages_service import checked_stream
from utils.messages_format import StreamedAnswer, event_bytes

ENTITIES = (
    "PERSON", "LOCATION", "DATE_TIME", "NRP", "EMAIL_ADDRESS", "PHONE_NUMBER", "CREDIT_CARD", "US_SSN", "IBAN_CODE",
    "IP_ADDRESS", "MEDICAL_LICENSE", "EU_PHONE", "TR_TCKN",
)
DONE = "data: [DONE]\n\n"
# Where LiteLLM puts Anthropic's blocks in a chat answer
IN_CHAT = {
    "web_fetch_tool_result": ("web_search_results",), "compaction": ("compaction_blocks", "compaction_start"),
    **{kind: ("tool_results",) for kind in BLOCKS if kind.endswith("_result") and not kind.startswith("web_")},
}


@pytest.fixture(autouse=True)
def no_log(monkeypatch):
    async def log_detections(*_args):
        pass

    monkeypatch.setattr(answer_scan, "log_detections", log_detections)


@pytest.fixture(autouse=True, scope="module")
def each_text_once():
    """A text goes through the same rule once, which keeps this under a few seconds."""
    scan, found = answer_scan.scan_with, {}

    async def scan_once(text, rules, *args, **options):
        key = (text, repr(rules), repr(args), repr(options))
        if key not in found:
            found[key] = await scan(text, rules, *args, **options)
        return found[key]

    with pytest.MonkeyPatch.context() as patch:
        patch.setattr(answer_scan, "scan_with", scan_once)
        yield


def _scanner(**rule):
    rule = {"id": 1, "name": "a rule", "scope": "output", "action": "mask", **rule}
    return answer_scan.scanner_for(1, 2, ([rule], {}))


def _pii():
    """Without a threshold, so with every match of the recognizer."""
    return _scanner(guardrail_type="pii", config={"entities": dict.fromkeys(ENTITIES, "mask"), "language": "en"})


def _word(word):
    return _scanner(guardrail_type="content_filter", config={"type": "keyword", "pattern": word})


def _message(**fields):
    return {"id": "m", "type": "message", "role": "assistant", "model": "c", "content": [], "stop_reason": "end_turn",
            "stop_sequence": None, "usage": {}, **fields}


async def _is_same(check, answer):
    """A refused answer does not go out either, as one with a match in a compaction block."""
    try:
        sent = await check
    except answer_scan.AnswerBlocked:
        return False
    return (sent[0] if isinstance(sent, tuple) else sent) is answer


async def _message_goes_out(scanner, *blocks, **beside):
    """Whether an answer on /v1/messages is sent as it came: plain, and streamed with
    the fields beside the blocks in the first event or in the last."""
    message = _message(content=list(blocks), **beside)
    sent = [await _is_same(scanner.message(message), message)]
    for first, last in ((beside, {}), ({}, beside)):
        stream = StreamedAnswer(whole=True)
        stream.feed(event_bytes({"type": "message_start", "message": _message(**first)}))
        for index, block in enumerate(blocks):
            stream.feed(event_bytes({"type": "content_block_start", "index": index, "content_block": block}))
            stream.feed(event_bytes({"type": "content_block_stop", "index": index}))
        stream.feed(event_bytes({"type": "message_delta", "delta": {"stop_reason": "end_turn"}, "usage": {}, **last}))
        stream.feed(event_bytes({"type": "message_stop"}))
        sent.append(await _is_same(checked_stream(stream, scanner), stream.received))
    return sent


async def _chat_goes_out(scanner, **fields):
    """Whether a chat answer with these fields of the provider is sent as it came:
    plain, and streamed with them in two chunks, but for the start of a block, which comes once."""
    sent = []
    for message in (fields, {"provider_specific_fields": fields}):
        answer = {"choices": [{"index": 0, "message": {"content": "ok", **message}}]}
        sent.append(await _is_same(scanner.chat_completion(answer), answer))
        chunk = f"data: {json.dumps({'id': 'c', 'choices': [{'index': 0, 'delta': message}]})}\n\n"
        chunks = [chunk, *([] if "compaction_start" in fields else [chunk]), DONE]
        sent.append(await _is_same(checked_chat_stream(chunks, scanner), chunks))
    return sent


PLACES = [(kind, path, value) for kind, fields in BLOCKS.items() for path, values in fields.items() for value in values.split()]


@pytest.mark.parametrize("kind", BLOCKS)
async def test_no_value_in_a_block_of_anthropic_is_personal_data(kind):
    misread = []
    for _, path, value in (place for place in PLACES if place[0] == kind):
        block = {"type": kind, **at(path, value)}
        sent = await _message_goes_out(_pii(), block)
        for field in IN_CHAT.get(kind, ()):
            sent += await _chat_goes_out(_pii(), **{field: block if field == "compaction_start" else [block]})
        if not all(sent):
            misread.append((path, value, sent))
    assert misread == []


async def test_no_value_beside_the_blocks_of_anthropic_is_personal_data():
    places = [(path, value) for path, values in BESIDE.items() for value in values.split()]
    assert [place for place in places if not all(await _message_goes_out(_pii(), **at(*place)))] == []


@pytest.mark.parametrize("kind, known", [
    (ChatCompletion, "url_citation"), (ChatCompletionChunk, "tool_calls"), (ModelResponse, "tool_calls"),
    (ModelResponseStream, "ok"),  # without fixed values so far
    (AnthropicResponse, "tool_use"), (ResponseFunctionWebSearch, "in_progress"),
    (ResponseCodeInterpreterToolCall, "interpreting"), (ResponseReasoningItem, "incomplete"),
    (ResponseOutputMessage, "file_citation"),
], ids=lambda value: getattr(value, "__name__", ""))
async def test_no_value_in_the_types_of_the_libraries_is_personal_data(kind, known):
    answers = examples(kind)
    assert known in {text for answer in answers for _, text in strings(answer)}
    misread = []
    for answer in answers:
        if kind in (ChatCompletion, ModelResponse):
            sent = [await _pii().chat_completion(answer) is answer]
        elif kind in (ChatCompletionChunk, ModelResponseStream):
            chunks = [f"data: {json.dumps(answer)}\n\n"] * 2 + [DONE]
            sent = [(await checked_chat_stream(chunks, _pii()))[0] is chunks]
        elif kind is AnthropicResponse:
            sent = await _message_goes_out(_pii(), *answer["content"])
        elif kind is ResponseOutputMessage:
            sent = await _chat_goes_out(_pii(), annotations=[*chain.from_iterable(
                part.get("annotations", ()) for part in answer["content"])])
        else:
            field = {ResponseFunctionWebSearch: "web_search_calls", ResponseReasoningItem: "reasoning_items"}.get(
                kind, "code_interpreter_results")
            sent = await _chat_goes_out(_pii(), **{field: [answer]})
        if not all(sent):
            misread.append(answer)
    assert misread == []


LABELS = [
    ("web_fetch_tool_result", "content.type", "web_fetch_result"),
    ("web_fetch_tool_result", "content.type", "web_fetch_tool_result_error"),
    ("text_editor_code_execution_tool_result", "content.error_code", "file_not_found"),
    ("advisor_tool_result", "content.type", "advisor_tool_result_error"),
    ("advisor_tool_result", "content.error_code", "prompt_too_long"),
    ("compaction", "tool_changes.tool.definition.type", "web_search_20250305"),
    ("fallback", "to.model", "claude-opus-5"),
]


@pytest.mark.parametrize("kind, path, value", LABELS)
async def test_a_value_is_a_label_only_as_it_is_and_in_its_place(kind, path, value):
    assert all(await _message_goes_out(_word(value), {"type": kind, **at(path, value)}))
    for block in (
        {"type": kind, **at(path, f"{value} x")},  # another text
        {"type": kind, **at(f"{path}.note", value)},  # deeper
        {"type": kind, **at(f"note.{path}", value)},
        {"type": kind, "note": value},
        {"type": "mcp_tool_result", **at(path, value)},  # in a block that can hold any data
    ):
        assert not any(await _message_goes_out(_word(value), block)), block
        for field in IN_CHAT.get(kind, ()) if block["type"] == kind else ():
            assert not any(await _chat_goes_out(_word(value), **{field: block if field == "compaction_start" else [block]})), (field, block)


MODEL_PLACES = [
    ("fallback", "from.model"), ("fallback", "to.model"), ("compaction", "tool_changes.tool.definition.model"),
]


async def _model_goes_out(scanner, kind, path, model):
    block = {"type": kind, **at(path, model)}
    sent = await _message_goes_out(scanner, block)
    for field in IN_CHAT.get(kind, ()):
        sent += await _chat_goes_out(scanner, **{field: block if field == "compaction_start" else [block]})
    return sent


@pytest.mark.parametrize("kind, path", MODEL_PLACES)
@pytest.mark.parametrize("model", ["claude-paris-9-20290704", "claude-maria.lopez-7.5", "claude-" + "a" * 57])
async def test_a_model_in_no_list_is_a_label(kind, path, model):
    assert model not in MODELS.split()
    assert all(await _model_goes_out(_pii(), kind, path, model))
    assert all(await _model_goes_out(_word(model), kind, path, model))


@pytest.mark.parametrize("kind, path", MODEL_PLACES)
@pytest.mark.parametrize("model", [
    "claude-secret x", "claude-secret-X", "claude-secret\n", "claude-secret@example.com", "claude-secret-" + "a" * 51,
    "claude-", "my-claude-secret", "secret",
], ids=repr)
async def test_any_other_text_in_the_place_of_a_model_is_checked(kind, path, model):
    word = "secret" if "secret" in model else "claude"
    assert not any(await _model_goes_out(_word(word), kind, path, model))


async def test_why_thinking_was_dropped_is_a_label_only_in_its_place():
    value = "end_user_binding_mismatch"
    assert all(await _message_goes_out(_word(value), input_transformations=[{"reason": value}]))
    for fields in ({"input_transformations": [{"note": value}]}, {"diagnostics": {"reason": value}}, {"reason": value}):
        sent = await _message_goes_out(_word(value), **fields)
        assert not any(sent[:2]), fields


@pytest.mark.parametrize("field, key, value", [
    ("reasoning_details", "format", "anthropic-claude-v1"), ("reasoning_items", "status", "in_progress"),
    ("reasoning_items", "status", "completed"), ("reasoning_items", "status", "incomplete"),
])
async def test_what_a_provider_writes_beside_reasoning_is_a_label(field, key, value):
    entry = {"type": "reasoning", "id": "r", "index": 0, key: value}
    assert all(await _chat_goes_out(_word(value), **{field: [entry]}))
    assert not any(await _chat_goes_out(_word("SECRET"), **{field: [{**entry, key: "SECRET"}]}))


async def test_a_state_is_a_label_only_in_an_item_of_openai():
    for kind, passes in (("reasoning", True), ("thinking", False)):
        block = {"type": kind, "id": "r", "status": "in_progress"}
        plain, streamed, *_ = await _chat_goes_out(_word("in_progress"), content=[block])
        assert (plain, streamed) == (passes, passes), kind
    block = {"type": "reasoning", "id": "r", "status": "SECRET"}
    assert not any(await _chat_goes_out(_word("SECRET"), content=[block]))
    chunks = [  # the caller sees the first value too
        f"data: {json.dumps({'id': 'c', 'choices': [{'index': 0, 'delta': {'content': [{**block, 'index': 0, 'status': each}]}}]})}\n\n"
        for each in ("SECRET", "completed")
    ]
    sent, _ = await checked_chat_stream([*chunks, DONE], _word("SECRET"))
    assert "SECRET" not in str(sent)


async def test_the_role_beside_reasoning_is_a_label():
    item = {"type": "reasoning", "id": "r", "role": "assistant"}
    assert all(await _chat_goes_out(_word("assistant"), reasoning_items=[item]))


@pytest.mark.parametrize("key", ["format", "status", "role"])
@pytest.mark.parametrize("field", ["reasoning_details", "reasoning_items", "thinking_blocks", "tool_results"])
async def test_any_other_string_beside_reasoning_is_checked(field, key):
    block = {"type": "thinking", "thinking": "Hm", key: "SECRET"}
    assert not any(await _chat_goes_out(_word("SECRET"), **{field: [block]}))
    assert "SECRET" not in json.dumps(await _word("SECRET").message(_message(content=[block])))
