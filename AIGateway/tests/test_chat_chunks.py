"""The chunks of a streamed chat completion (services/chat_chunks.py): the message
put together from them, and the stream written for one that was changed."""

import json
import os
import sys
import threading
from random import Random

import pytest
from stream_test_support import (
    SNAPSHOTS, UNKNOWN, chunk as _chunk, delta as _delta, inside, labelled as _labelled, random_pieces,
)

sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "src"))

from services import answer_scan, chat_chunks  # noqa: E402
from services.chat_chunks import (  # noqa: E402
    _IN_PIECES, _KNOWN_INSIDE, _PAGES, chat_answer, checked_chat_stream, rewrite_chat_stream,
)
from utils.fragments import Readings  # noqa: E402


# ─── The message of a stream ─────────────────────────────────────────────────


COST = 'data: {"cost_usd": 0.5, "usage": {"prompt_tokens": 1, "completion_tokens": 2}}\n\n'
DONE = "data: [DONE]\n\n"


def _message(*deltas):
    answer, _unknown = chat_answer([_chunk(_delta(**delta)) for delta in deltas])
    [choice] = answer["choices"]
    return choice["message"]


def test_text_is_joined_and_labels_are_not():
    assert _message(
        {"role": "assistant", "content": "ha"}, {"role": "assistant", "content": "ha"},
        {"content": None, "refusal": "n"}, {"refusal": "o"},
    ) == {"role": "assistant", "content": "haha", "refusal": "no"}


def test_choices_are_kept_apart():
    answer, _unknown = chat_answer([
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
    answer, unknown = chat_answer([_chunk(_delta(content="a"), citations=["u"], note="x"), _chunk(citations=["u"], note="y")])
    assert (answer["citations"], answer["note"]) == (["u"], "x")
    assert unknown == [(answer, Readings([{"note": "x"}, {"note": "y"}], [{"note": "xy"}], []))]


FILTERED = {"hate": {"filtered": False, "severity": "safe"}}


@pytest.fixture
def no_log(monkeypatch):
    async def log_detections(*_args):
        pass

    monkeypatch.setattr(answer_scan, "log_detections", log_detections)


def _scanner(pattern, action="block", type="keyword"):
    rule = {"id": 1, "guardrail_type": "content_filter", "name": "word", "scope": "output",
            "config": {"type": type, "pattern": pattern}, "action": action}
    return answer_scan.scanner_for(1, 2, ([rule], {}))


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


@pytest.mark.parametrize("padding", [{"note": "SECRET"}, ["SECRET"]])
async def test_padding_that_is_no_string_is_checked(no_log, padding):
    chunks = [_chunk(_delta(content="a", obfuscation="x")), _chunk(_delta(content="b", obfuscation=padding))]
    with pytest.raises(answer_scan.AnswerBlocked):
        await checked_chat_stream(chunks, _scanner("SECRET"))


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
    ("provider", {"name": "SECRET"}), ("content_filter_results", {"custom": {"severity": "SECRET"}}),
])
async def test_every_value_of_a_label_is_checked(no_log, at, label, value):
    """Also one that others replaced."""
    chunks = [_labelled(at, **{label: "a"}), _labelled(at, **{label: value}), _labelled(at, **{label: "b"})]
    with pytest.raises(answer_scan.AnswerBlocked):
        await checked_chat_stream(chunks, _scanner("SECRET"))


@pytest.mark.parametrize("field", [{"name": "12"}, {"tag": {"name": "12"}}])
@pytest.mark.parametrize("at", ["chunk", "choice", "delta"])
async def test_a_name_in_equal_fragments_is_checked_as_a_whole_too(no_log, at, field):
    """And by itself: it can be repeated, or come in pieces."""
    chunks = [_labelled(at, **field), _labelled(at, **field), DONE]
    for pattern in ("1212", "12"):
        with pytest.raises(answer_scan.AnswerBlocked):
            await checked_chat_stream(chunks, _scanner(pattern))
    sent, _ = await checked_chat_stream(chunks, _scanner("1212", "mask"))
    assert sent is not chunks and '"12"' not in "".join(sent)
    assert (await checked_chat_stream(chunks, _scanner("SECRET")))[0] is chunks


@pytest.mark.parametrize("place", UNKNOWN)
async def test_unknown_fields_are_checked_as_they_came_and_joined(no_log, place):
    word = "SECRETWORD"
    for parts in ((word, "x"), ("x", word), (word, word, "x"), ("SECRET", "WORD"), ("SE", "CRET", "WORD")):
        chunks = [*map(UNKNOWN[place], parts), DONE]
        for config in ({"type": "keyword", "pattern": word}, {"type": "regex", "pattern": rf"\b{word}\b"}):
            with pytest.raises(answer_scan.AnswerBlocked):
                await checked_chat_stream(chunks, _scanner(**config))
            sent, messages = await checked_chat_stream(chunks, _scanner(**config, action="mask"))
            for said in ("".join(sent), json.dumps(messages)):
                assert word not in said and "SECRET" not in said
        assert (await checked_chat_stream(chunks, _scanner("OTHER", "mask")))[0] is chunks


@pytest.mark.parametrize("place", SNAPSHOTS)
async def test_each_string_of_a_list_that_comes_whole_is_checked(no_log, place):
    word = "SECRETWORD"
    for parts in ((word, "x"), ("x", word), ("x", word, "x"), (word, word + "x")):
        chunks = [*map(SNAPSHOTS[place], parts), DONE]
        with pytest.raises(answer_scan.AnswerBlocked):
            await checked_chat_stream(chunks, _scanner(rf"\b{word}\b", type="regex"))
        sent, messages = await checked_chat_stream(chunks, _scanner(rf"\b{word}\b", "mask", type="regex"))
        assert f'"{word}"' not in "".join(sent) and f'"{word}"' not in json.dumps(messages)
        assert (await checked_chat_stream(chunks, _scanner("OTHER")))[0] is chunks


@pytest.mark.parametrize("key", sorted((_KNOWN_INSIDE | _PAGES | {"type", "id"}) - _IN_PIECES - {"index"}))
async def test_a_whole_word_under_a_name_that_is_known_elsewhere_is_found(no_log, key):
    word = "SECRETWORD"
    for place, chunk in inside(key).items():
        if key in ("type", "id") and place != "caller":  # labels of a block
            continue
        for parts in ((word, "x"), ("x", word), ("x", word, "x")):
            chunks = [*map(chunk, parts), DONE]
            with pytest.raises(answer_scan.AnswerBlocked):
                await checked_chat_stream(chunks, _scanner(rf"\b{word}\b", type="regex"))
            sent, messages = await checked_chat_stream(chunks, _scanner(rf"\b{word}\b", "mask", type="regex"))
            assert word not in "".join(sent) and word not in json.dumps(messages), place
            assert (await checked_chat_stream(chunks, _scanner("OTHER")))[0] is chunks


@pytest.mark.parametrize("key", sorted(_IN_PIECES))
async def test_a_text_that_streams_in_pieces_is_read_as_one(no_log, key):
    """A piece by itself says nothing: a rule for SECRET does not see SECRETARY."""
    chunks = [inside(key)["reasoning_details"](part) for part in ("SECRET", "ARY")]
    assert (await checked_chat_stream([*chunks, DONE], _scanner(r"\bSECRET\b", type="regex")))[0] == [*chunks, DONE]


@pytest.mark.parametrize("at", [lambda fields: fields, lambda fields: {"provider_specific_fields": fields}], ids=["message", "provider"])
@pytest.mark.parametrize("field", ["compaction_start", "compaction_delta"])
@pytest.mark.parametrize("kind, key", [
    ("thinking", "thinking"), ("redacted_thinking", "data"), ("reasoning", "text"), ("image", "url"), ("image_url", "title"),
    ("web_search_tool_result", "content"), ("text", "text"), (None, "note"),
])
async def test_a_summary_is_one_only_by_its_type(no_log, at, field, kind, key):
    """A block of another type there is a field nobody knows."""
    fields = at({field: {"type": kind, key: "SECRET"}})
    answer = {"choices": [{"index": 0, "message": {"content": "ok", **fields}}]}
    streams = [[_chunk(_delta(content="ok", **fields)), DONE]]
    if key not in _IN_PIECES:
        streams.append([_chunk(_delta(content="ok", **fields)), _chunk(_delta(**at({field: {"type": kind, key: "x"}}))), DONE])
    with pytest.raises(answer_scan.AnswerBlocked):
        await _scanner("SECRET").chat_completion(answer)
    assert "SECRET" not in json.dumps(await _scanner("SECRET", "mask").chat_completion(answer))
    for chunks in streams:
        with pytest.raises(answer_scan.AnswerBlocked):
            await checked_chat_stream(chunks, _scanner("SECRET"))
        sent, messages = await checked_chat_stream(chunks, _scanner("SECRET", "mask"))
        assert "SECRET" not in "".join(sent) and "SECRET" not in json.dumps(messages)


def _views(number):
    """What LiteLLM sends of Anthropic's file tools: all results so far, with each new one."""
    results = [{"type": "text_editor_code_execution_tool_result", "tool_use_id": f"srvtoolu_{at}", "content": {
        "type": "text_editor_code_execution_view_result", "file_type": "text", "content": f"x = {at}",
        "num_lines": 1, "start_line": 1, "total_lines": 1, "lines": ["-x = 1", "+x = 2"]}} for at in range(number)]
    return [*(_chunk(_delta(provider_specific_fields={"tool_results": results[:at + 1]})) for at in range(number)), DONE]


async def test_files_that_were_viewed_are_no_place_or_name(no_log):
    for number in range(1, 21):
        chunks = _views(number)
        for sent in (chunks, chunks[-2:]):  # one by one, and all at once
            assert (await checked_chat_stream(sent, _pii(*ENTITIES)))[0] is sent, number


SOURCES = [
    {"title": title, "url": url, "date": None, "last_updated": None, "snippet": snippet, "source": "web"}
    for title, url, snippet in (
        ("How solar panels work", "https://www.energy.gov/eere/solar/how-does-solar-work", "Panels turn sunlight into electricity."),
        ("Solar cell", "https://en.wikipedia.org/wiki/Solar_cell", "A device that turns light into electricity."),
        ("Solar explained", "https://www.eia.gov/energyexplained/solar/", "Uses of solar energy"),
        ("Panel efficiency guide", "https://docs.example.org/guides/efficiency.html", "Typical values by type"),
    )
]


async def test_the_sources_of_perplexity_are_read_as_in_a_plain_answer(no_log):
    """They come whole with every chunk."""
    quiet = []
    for entity in ENTITIES:
        try:
            await _pii(entity).chat_completion({"choices": [], "search_results": SOURCES})
            quiet.append(entity)
        except answer_scan.AnswerBlocked:
            pass  # a link can hold a name
    assert "LOCATION" in quiet and "NRP" in quiet
    for number in range(1, 21):
        chunks = [*[_beside(search_results=SOURCES)] * number, DONE]
        assert (await checked_chat_stream(chunks, _pii(*quiet)))[0] is chunks, number


async def test_a_word_in_a_source_of_perplexity_is_found(no_log):
    for key in ("title", "url", "snippet", "source"):
        chunks = [_beside(search_results=SOURCES), _beside(search_results=[*SOURCES, {key: "SECRET"}]), _beside(search_results=SOURCES), DONE]
        with pytest.raises(answer_scan.AnswerBlocked):
            await checked_chat_stream(chunks, _scanner("SECRET"))


@pytest.mark.parametrize("field", ["file_type", "content"])
@pytest.mark.parametrize("at", [0, 3, 7])
async def test_a_word_in_any_viewed_file_is_found(no_log, field, at):
    chunks = _views(8)
    for number, chunk in enumerate(chunks[at:-1], start=at):
        results = json.loads(chunk[6:])
        result = results["choices"][0]["delta"]["provider_specific_fields"]["tool_results"][at]
        result["content"][field] = "a SECRET b"
        chunks[number] = f"data: {json.dumps(results)}\n\n"
        if at < 7:
            with pytest.raises(answer_scan.AnswerBlocked):  # also when only one chunk has it
                await checked_chat_stream([*_views(8)[:number], chunks[number], *_views(8)[number + 1:]], _scanner("SECRET"))
    with pytest.raises(answer_scan.AnswerBlocked):
        await checked_chat_stream(chunks, _scanner("SECRET"))


async def test_a_refusal_in_pieces_is_read_as_one(no_log):
    chunks = [_chunk(_delta(refusal="SECRET")), _chunk(_delta(refusal="ARY")), DONE]
    assert (await checked_chat_stream(chunks, _scanner("SECRET")))[0] is chunks
    with pytest.raises(answer_scan.AnswerBlocked):
        await checked_chat_stream(chunks, _scanner("SECRETARY"))


@pytest.mark.parametrize("field, value", [("function", "arguments"), ("custom", "input"), ("function_call", "arguments")])
async def test_a_call_in_pieces_is_read_as_one_and_its_tool_is_no_text(no_log, field, value):
    def part(text, **name):
        call = {field: {**name, value: text}}
        return _chunk(_delta(**(call if field == "function_call" else {"tool_calls": [{"index": 0, "id": "t", **call}]})))

    chunks = [part("SECRET", name="get"), part("ARY"), DONE]
    for word in ("SECRET", "get"):
        assert (await checked_chat_stream(chunks, _scanner(word)))[0] is chunks
    with pytest.raises(answer_scan.AnswerBlocked):
        await checked_chat_stream(chunks, _scanner("SECRETARY"))


@pytest.mark.parametrize("name, word", [
    ("unknown", "unknown"), ("openai-responses-v1", "openai"), ("azure-openai-responses-v1", "azure"),
    ("bedrock-openai-responses-v1", "bedrock"), ("bedrock-xai-responses-v1", "bedrock"), ("xai-responses-v1", "xai"),
    ("meta-responses-v1", "meta"), ("anthropic-claude-v1", "claude"), ("google-gemini-v1", "google"),
])
async def test_the_formats_of_reasoning_are_no_text(no_log, name, word):
    """OpenRouter names one beside each piece. Any other word there is checked."""
    def stream(value):
        return [*(_chunk(_delta(reasoning_details=[{"type": "reasoning.text", "index": 0, "text": "Hm ", "format": value}]))
                  for _ in range(3)), DONE]

    chunks = stream(name)
    assert (await checked_chat_stream(chunks, _scanner(word)))[0] is chunks
    with pytest.raises(answer_scan.AnswerBlocked):
        await checked_chat_stream(stream(f"by {word}"), _scanner(word))


async def test_the_id_in_what_made_a_call_is_no_text(no_log):
    call = {"index": 0, "id": "t", "function": {"name": "f", "arguments": "{}"}, "caller": {"type": "new", "tool_id": "SECRET"}}
    chunks = [_chunk(_delta(tool_calls=[call])), DONE]
    assert (await checked_chat_stream(chunks, _scanner("SECRET")))[0] is chunks


async def test_known_strings_of_blocks_that_come_whole_are_not_joined(no_log):
    chunks = [*[_chunk(_delta(content=[{"type": "document", "title": "ABAB"}]))] * 2, DONE]
    assert (await checked_chat_stream(chunks, _scanner("ABABABAB")))[0] is chunks


async def test_a_match_in_a_citation_removes_all_of_it(no_log):
    """As Bedrock streams them."""
    cited = [{"title": title, "location": {"web": {"url": f"u{at}"}}} for at, title in enumerate(("SECRET", "a page"))]
    chunks = [_chunk(_delta(provider_specific_fields={"citationsContent": {"citations": cited}})), DONE]
    sent, _ = await checked_chat_stream(chunks, _scanner("SECRET", "mask"))
    assert "SECRET" not in "".join(sent) and "u0" not in "".join(sent)


async def test_encrypted_reasoning_is_no_text(no_log):
    """As OpenAI and Anthropic send it."""
    fields = {"reasoning_items": [{"type": "reasoning", "id": "rs", "encrypted_content": "SECRET", "status": "completed", "summary": []}],
              "compaction_delta": {"type": "compaction_delta", "content": None, "encrypted_content": "SECRET"}}
    chunks = [_chunk(_delta(content="a", **fields)), DONE]
    for word in ("SECRET", "completed"):
        assert (await checked_chat_stream(chunks, _scanner(word)))[0] is chunks


async def test_only_one_name_of_a_company_is_a_label_in_a_stream(no_log):
    def stream(*names):
        return [*(_beside(provider=name) for name in names), DONE]

    for names in (["SECRET"] * 3, [None, "SECRET", None, "SECRET"], ["SECRET", "Azure"]):
        chunks = stream(*names)
        assert (await checked_chat_stream(chunks, _scanner("SECRET")))[0] is chunks
    for names in (["Azure", "SECRET"], ["the plan is", "a SECRET", "the plan is"], ["a" * 64, "b" * 64, "SECRET"]):
        with pytest.raises(answer_scan.AnswerBlocked):
            await checked_chat_stream(stream(*names), _scanner("SECRET"))
        assert "SECRET" not in "".join((await checked_chat_stream(stream(*names), _scanner("SECRET", "mask")))[0])


async def test_random_pieces_in_unknown_fields(no_log):
    random, word = Random(20261231), "SECRETWORD"
    for _ in range(400):
        place = random.choice(list(UNKNOWN))
        chunks = [*map(UNKNOWN[place], random_pieces(random, word)), DONE]
        with pytest.raises(answer_scan.AnswerBlocked):
            await checked_chat_stream(chunks, _scanner(word, type="regex"))
        sent, messages = await checked_chat_stream(chunks, _scanner(word, "mask", type="regex"))
        for said in ("".join(sent), json.dumps(messages)):
            assert word not in said, place


async def test_a_tool_call_that_loses_its_id_or_type_refuses_the_answer(no_log):
    for label in ({"id": {"x": "SECRET"}}, {"id": "t", "type": ["SECRET"]}):
        chunks = [_chunk(_delta(tool_calls=[{"index": 0, **label, "function": {"name": "f", "arguments": "{}"}}])), DONE]
        with pytest.raises(answer_scan.AnswerBlocked):
            await checked_chat_stream(chunks, _scanner("SECRET", "mask"))


async def test_a_summary_keeps_its_whole_text_when_another_part_is_masked(no_log):
    """As LiteLLM streams the compaction of Anthropic."""
    def part(**fields):
        return _chunk(_delta(content="SECRET ", provider_specific_fields=fields))

    chunks = [
        part(compaction_start={"type": "compaction", "content": None}),
        part(compaction_delta={"type": "compaction_delta", "content": "The user asked for "}),
        part(compaction_delta={"type": "compaction_delta", "content": "the order."}),
        part(compaction_delta={"type": "compaction_delta", "content": None, "encrypted_content": "SECRET"}), DONE,
    ]
    _, messages = await checked_chat_stream(chunks, _scanner("SECRET", "mask"))
    assert messages[0]["provider_specific_fields"] == {
        "compaction_start": {"type": "compaction", "content": None},
        "compaction_delta": {
            "type": "compaction_delta", "content": "The user asked for the order.", "encrypted_content": "SECRET"},
    }


@pytest.mark.parametrize("action", ["mask", "block"])
@pytest.mark.parametrize("pieces", [
    [("compaction_start", {"content": "SECRET"})],
    [("compaction_start", {"content": None}), ("compaction_delta", {"content": "the SEC"}), ("compaction_delta", {"content": "RET order"})],
    [("compaction_start", {"content": "x", "note": "SECRET"})],
    [("compaction_start", {"content": "x"}), ("compaction_delta", {"note": "SECRET"}), ("compaction_delta", {"note": "x"})],
    [("compaction_blocks", {"content": "SECRET"})],
    [("compaction_blocks", {"content": "x", "note": "SECRET"}), ("compaction_blocks", {"content": "x", "note": "y"})],
], ids=["start", "pieces", "unknown field", "unknown field in pieces", "list", "replaced in a list"])
async def test_a_match_in_a_streamed_summary_refuses_the_answer(no_log, pieces, action):
    """Changed it would be refused by the provider when it comes back."""
    for at in (lambda fields: fields, lambda fields: {"provider_specific_fields": fields}):
        chunks = []
        for field, block in pieces:
            block = {"type": "compaction_delta" if field == "compaction_delta" else "compaction", **block}
            chunks.append(_chunk(_delta(**at({field: [block] if field == "compaction_blocks" else block}))))
        with pytest.raises(answer_scan.AnswerBlocked) as refused:
            await checked_chat_stream([*chunks, DONE], _scanner("SECRET", action))
        assert answer_scan.NOT_CHECKED not in refused.value.detail


async def test_an_unknown_field_goes_out_as_it_came_first(no_log):
    """A signature in a field of a call is needed in the next request; a name stays a string."""
    signed = {"google": {"thought_signature": "c2ln"}}
    call = {"index": 0, "id": "t", "type": "function", "function": {"name": "f", "arguments": "{}"}}
    chunks = [
        _chunk(_delta(content="SECRET", name="bot", tool_calls=[{**call, "extra_content": signed}])),
        _chunk(_delta(content=" x", name="bot", obfuscation="abc")), DONE,
    ]
    sent, messages = await checked_chat_stream(chunks, _scanner("SECRET", "mask"))
    assert messages[0]["name"] == "bot" and messages[0]["tool_calls"][0]["extra_content"] == signed
    assert "abc" not in "".join(sent)


# The rules the guardrails page offers
ENTITIES = (
    "PERSON", "LOCATION", "DATE_TIME", "NRP", "EMAIL_ADDRESS", "PHONE_NUMBER", "CREDIT_CARD", "US_SSN", "IBAN_CODE",
    "IP_ADDRESS", "MEDICAL_LICENSE", "EU_PHONE", "TR_TCKN",
)
RATINGS = [[
    {"category": f"HARM_CATEGORY_{kind}", "probability": "NEGLIGIBLE", "probabilityScore": 0.1, "severity": "HARM_SEVERITY_NEGLIGIBLE"}
    for kind in ("SEXUALLY_EXPLICIT", "HATE_SPEECH", "HARASSMENT", "DANGEROUS_CONTENT")
]]
# As LiteLLM passes them on, in every chunk or answer
LABELS = {
    "gemini": {"vertex_ai_safety_ratings": RATINGS, "vertex_ai_safety_results": RATINGS},
    "perplexity": {"search_results": [{"title": "a page", "source": "web"}, {"title": "more", "source": "web"}]},
    "openrouter": {"provider": "OpenAI"},
}


def _pii(*entities):
    return answer_scan.scanner_for(1, 2, ([{
        "id": 2, "guardrail_type": "pii", "name": "personal data", "scope": "output", "action": "block",
        "config": {"entities": dict.fromkeys(entities, "block"), "score_thresholds": {"ALL": 0.6}, "language": "en"},
    }], {}))


def _beside(**fields):
    """A chunk with these fields beside its choices."""
    return f"data: {json.dumps({'id': 'c1', 'choices': [_delta(content='ok ')], **fields})}\n\n"


@pytest.mark.parametrize("action", ["mask", "block"])
async def test_a_number_in_the_pieces_of_a_tool_call_refuses_the_answer(no_log, action):
    def stream(number):
        calls = [{"index": 0, "id": "t", "type": "function", "function": {"name": "f", "arguments": '{"n": ' + number[:2]}},
                 {"index": 0, "function": {"arguments": number[2:]}}, {"index": 0, "function": {"arguments": "}"}}]
        return [*(_chunk(_delta(tool_calls=[call])) for call in calls), DONE]

    for number in ("1e16", "4711", "-4711"):
        with pytest.raises(answer_scan.AnswerBlocked) as refused:
            await checked_chat_stream(stream(number), _scanner(f"^{number}$", action, type="regex"))
        assert answer_scan.NOT_CHECKED not in refused.value.detail
    chunks = stream("4712")
    assert (await checked_chat_stream(chunks, _scanner("^4711$", action, type="regex")))[0] is chunks


@pytest.mark.parametrize("number", [60, 400])
@pytest.mark.parametrize("provider", LABELS)
async def test_labels_of_a_provider_in_every_chunk_are_no_text(no_log, provider, number):
    chunks = [*[_beside(**LABELS[provider])] * number, DONE]
    for entity in ENTITIES:
        assert (await checked_chat_stream(chunks, _pii(entity)))[0] is chunks, entity


@pytest.mark.parametrize("labels", [
    *LABELS.values(),
    {"context_management": {"applied_edits": [
        {"type": kind} for kind in ("clear_tool_uses_20250919", "clear_thinking_20251015", "compact_20260112")]}},
    {"block_reason": "PROHIBITED_CONTENT"},
])
async def test_labels_of_a_provider_in_a_whole_answer_are_no_text(no_log, labels):
    answers = [{"choices": [{"index": 0, "message": {"content": "ok"}}], **labels}]
    if "provider" not in labels:
        answers += [{"choices": [{"index": 0, "message": {"content": "ok", "provider_specific_fields": labels}}]}]
    for entity in ENTITIES:
        for answer in answers:
            assert await _pii(entity).chat_completion(answer) is answer, entity


@pytest.mark.parametrize("fields", [
    {"vertex_ai_safety_ratings": [[{"category": "SECRET", "probability": "LOW"}]]},
    {"vertex_ai_safety_results": [[{"category": "HARM_CATEGORY_HARASSMENT", "note": "SECRET"}]]},
    {"search_results": [{"title": "SECRET", "source": "web"}]},
    {"provider": "x" * 60 + " SECRET"}, {"provider": "a\nSECRET"}, {"provider": ["SECRET"]}, {"provider": {"name": "SECRET"}},
])
async def test_other_words_in_place_of_a_label_are_checked(no_log, fields):
    chunk = _beside(**fields)
    with pytest.raises(answer_scan.AnswerBlocked):
        await checked_chat_stream([chunk, chunk, DONE], _scanner("SECRET"))
    with pytest.raises(answer_scan.AnswerBlocked):
        await _scanner("SECRET").chat_completion({"choices": [], **fields})


@pytest.mark.parametrize("fields", [
    {"source": "web"}, {"provider": "OpenAI"}, {"tag": {"provider": "OpenAI"}}, {"category": "HARM_CATEGORY_HARASSMENT"},
    {"tag": {"block_reason": "SAFETY"}}, {"tag": {"expires_at": "2026-05-23T21:13:31Z"}},
])
async def test_a_label_is_one_only_in_its_place(no_log, fields):
    value = json.dumps(fields).rsplit('"', 2)[1]
    with pytest.raises(answer_scan.AnswerBlocked):
        await _scanner(value).chat_completion({"choices": [{"index": 0, "message": {"content": "ok", **fields}}]})
    with pytest.raises(answer_scan.AnswerBlocked):
        await checked_chat_stream([_chunk(_delta(content="ok", **fields)), DONE], _scanner(value))


@pytest.mark.parametrize("fields", [
    {"web_search_calls": [{"id": "w", "action": {"query": "q", "sources": [{"note": "SECRET"}]}}]},
    {"tool_results": [{"type": "web_search_tool_result", "content": [{"note": "SECRET"}]}]},
    {"web_search_results": [{"type": "web_search_tool_result", "content": [{"note": "SECRET"}]}]},
])
async def test_pages_of_a_search_are_not_checked(no_log, fields):
    chunks = [*[_chunk(_delta(provider_specific_fields=fields))] * 2, DONE]
    assert (await checked_chat_stream(chunks, _scanner("SECRET")))[0] is chunks


async def test_a_call_has_no_labels_of_an_answer(no_log):
    chunks = [_chunk(_delta(tool_calls=[{"index": 0, "id": "t", "container": {"expires_at": time}}]))
              for time in ("2026-05-23T21:13:31Z", "2026-05-24T21:13:31Z")]
    with pytest.raises(answer_scan.AnswerBlocked):
        await checked_chat_stream(chunks, _scanner("2026-05-24", type="regex"))


async def test_an_id_of_a_call_is_no_text(no_log):
    call = {"index": 0, "id": "t", "type": "function", "item_id": "SECRET", "function": {"name": "f", "arguments": "{}"}}
    chunks = [_chunk(_delta(tool_calls=[call])), _chunk(_delta(tool_calls=[call])), DONE]
    assert (await checked_chat_stream(chunks, _scanner("SECRET")))[0] is chunks


def test_an_unknown_field_that_begins_empty_has_its_first_value():
    assert _message({"tag": None}, {"tag": "a"}, {"tag": "b"}) == {"tag": "a"}


async def test_the_first_piece_of_a_card_number_does_not_go_out(no_log):
    """Only the text that was joined has it. What stands beside it stays."""
    rule = {"id": 2, "guardrail_type": "pii", "name": "Card numbers", "scope": "output", "action": "mask",
            "config": {"entities": {"CREDIT_CARD": "mask"}}}
    chunks = [_chunk(_delta(content="a", tag={"note": note, "status": "done", "more": "b"}, lists=[{"note": note}, {"c": "d"}]))
              for note in ("4111 1111 1111 ", "1111")]
    _sent, messages = await checked_chat_stream(chunks, answer_scan.scanner_for(1, 2, ([rule], {})))
    assert messages[0] == {"content": "aa", "tag": {"status": "done", "more": "b"}, "lists": [{}, {"c": "d"}]}


@pytest.mark.parametrize("delta", [
    {"function_call": {"name": "f", "arguments": "{}"}},
    {"tool_calls": [{"index": 0, "id": "t", "type": "custom", "custom": {"name": "f", "input": "x"}}]},
])
def test_the_name_of_a_tool_that_is_repeated_stays_a_name(delta):
    """Names of tools are not checked, and the call must name its tool."""
    message = _message(delta, delta)
    call = message["function_call"] if "function_call" in message else message["tool_calls"][0]["custom"]
    assert call["name"] == "f"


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


USAGE = {"prompt_tokens": 1, "completion_tokens": 2, "total_tokens": 3,
         "completion_tokens_details": {"reasoning_tokens": 1}, "prompt_tokens_details": None}


async def test_a_masked_stream_keeps_both_usages(no_log):
    """That of the provider has details the gateway's own leaves out."""
    chunks = [_chunk(_delta(content="a SECRET")), _chunk(_delta(finish="stop")), _chunk(usage=USAGE, note="n"), COST, DONE]
    events, _messages = await checked_chat_stream(chunks, _scanner("SECRET", "mask"))
    assert "SECRET" not in "".join(events) and events[-2:] == [COST, DONE]
    provider, own = [json.loads(event[6:]) for event in events[-3:-1]]
    assert provider == {
        "id": "c1", "object": "chat.completion.chunk", "created": 5, "model": "m", "choices": [], "usage": USAGE,
    }
    assert own["usage"] == {"prompt_tokens": 1, "completion_tokens": 2}


def test_only_the_last_of_growing_usages_is_kept():
    chunks = [_chunk(_delta(content="a"), usage={"total_tokens": n}) for n in (1, 2)]
    events = rewrite_chat_stream(chunks, {0: {"content": "A"}})
    assert [json.loads(event[6:]).get("usage") for event in events] == [None, {"total_tokens": 2}]


async def test_a_stream_is_rewritten_off_the_event_loop(no_log, monkeypatch):
    threads, real = [], chat_chunks.rewrite_chat_stream

    def rewrite(*args):
        threads.append(threading.get_ident())
        return real(*args)

    monkeypatch.setattr(chat_chunks, "rewrite_chat_stream", rewrite)
    await checked_chat_stream([_chunk(_delta(content="SECRET")), DONE], _scanner("SECRET", "mask"))
    assert threads and threading.get_ident() not in threads


async def test_a_stream_that_cannot_be_rewritten_is_refused(no_log, monkeypatch, caplog):
    def rewrite(*_args):
        raise RuntimeError("quoted SECRET")

    monkeypatch.setattr(chat_chunks, "rewrite_chat_stream", rewrite)
    with pytest.raises(answer_scan.AnswerBlocked) as refused:
        await checked_chat_stream([_chunk(_delta(content="SECRET")), DONE], _scanner("SECRET", "mask"))
    assert answer_scan.NOT_CHECKED in refused.value.detail and refused.value.__context__ is None
    assert "SECRET" not in caplog.text
