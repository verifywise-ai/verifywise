"""
The chunks of a streamed chat completion, in OpenAI's format as LiteLLM gives them.

chat_answer() puts them together into the answer they spell out, and
rewrite_chat_stream() writes a stream for messages that were changed.
merge_tool_call_deltas() joins the tool calls, also for the log of a live stream.
"""

import json
from itertools import chain
from typing import Any, Callable, Iterable, Optional

from services.answer_scan import (
    CHAT_FIELDS, CHOICE_LABELS, CITATIONS, NO_TEXT_FIELDS, NOT_CHECKED, PROVIDER_FIELDS, UNCHECKED_BLOCKS, AnswerBlocked,
    AnswerScanner, completion_labels, is_label, is_summary, off_the_loop,
)
from utils.fragments import PADDING, SNAPSHOTS, WHOLE, Part, Readings, joined_dicts, readings, without
from utils.provider_labels import is_block_label

_DONE = "data: [DONE]"
# Where LiteLLM puts the summaries of Anthropic
_SUMMARIES = frozenset({"compaction_blocks", "compaction_start", "compaction_delta"})
# What a rule has to see in both readings, with the object that holds the first value of each field
Unknown = list[tuple[dict, Readings]]


async def checked_chat_stream(chunks: list[str], scanner: AnswerScanner) -> tuple[list[str], dict[int, dict]]:
    """The chunks that may be sent, and the message of each choice in them. The
    very list it was given when nothing changed. Raises AnswerBlocked, also when
    the chunks do not add up to an answer."""
    answer, unknown = await off_the_loop(chat_answer, chunks)
    calls = _labels_of_calls(answer)
    changed = False
    for holder, texts in unknown:
        summaries = {field for field in _SUMMARIES if any(map(is_summary, _as_list(holder.get(field))))}
        found = await scanner.matches(texts, kept=lambda text, summaries=summaries: not summaries.isdisjoint(text))
        changed = changed or any(found)
        kept = holder
        for reading in found.joined:  # the first value is the first piece of it
            kept = without(kept, reading)
        for reading in found.came:
            kept = without(kept, reading, holding=True)
        if kept is not holder:
            holder.clear()
            holder.update(kept)
    if _labels_of_calls(answer) != calls:  # no client can use such a call
        raise AnswerBlocked(NOT_CHECKED)
    checked = await scanner.chat_completion(answer)
    messages = {choice["index"]: choice["message"] for choice in checked["choices"]}
    if changed or checked is not answer:
        chunks = await off_the_loop(rewrite_chat_stream, chunks, messages)
    return chunks, messages


def _as_list(value: Any) -> list:
    return value if isinstance(value, list) else [value]


def _labels_of_calls(answer: dict) -> list[tuple]:
    return [
        (call["id"], call["type"]) for choice in answer["choices"] for call in choice["message"].get("tool_calls") or []
    ]


def chat_answer(chunks: list[str]) -> tuple[dict, Unknown]:
    """The answer a stream spells out, in the shape of one that is not streamed, and
    the texts in the fields nobody knows, of which the answer has the first value only.
    Nothing that was streamed is left out, but logprobs, which repeat the text, and
    OpenAI's padding: random characters, other ones in each chunk, so they are not
    checked. They are not in a rewritten stream; a clean one is sent as it came.
    Raises for a chunk it cannot read."""
    fields: list[dict] = []
    choices: dict[int, list[dict]] = {}
    unknown: Unknown = []
    company = ""  # the one that answered is a label, and any other name after it is checked
    for chunk in _parsed(chunks):
        labels = completion_labels(chunk)
        if "provider" in labels:
            company = company or chunk["provider"]
            if chunk["provider"] != company:
                labels -= {"provider"}
        fields.append({k: v for k, v in chunk.items() if k not in labels and k != "choices"})
        for choice in _list(chunk.get("choices")):
            choices.setdefault(_dict(choice).get("index") or 0, []).append(choice)
    answer = _joined_fields(fields, PROVIDER_FIELDS, unknown)
    answer["choices"] = [_joined_choice(index, parts, unknown) for index, parts in sorted(choices.items())]
    return answer, unknown


def _joined_choice(index: int, parts: list[dict], unknown: Unknown) -> dict:
    if any(part.get("message") is not None for part in parts):
        raise ValueError("a whole message in a stream")
    deltas = [_dict(part.get("delta") or {}) for part in parts]
    beside = [{k: v for k, v in part.items() if k not in CHOICE_LABELS and k != "delta"} for part in parts]
    message = _joined_fields([{k: v for k, v in delta.items() if k != "tool_calls"} for delta in deltas], CHAT_FIELDS, unknown)
    if calls := _joined_calls(chain.from_iterable(_list(delta.get("tool_calls")) for delta in deltas), unknown):
        message["tool_calls"] = calls
    joined = _joined_fields(beside, PROVIDER_FIELDS, unknown)
    finish = next((part["finish_reason"] for part in reversed(parts) if part.get("finish_reason")), None)
    joined |= {"index": index, "finish_reason": finish, "message": message}
    return joined


# Objects with unknown fields among the known ones
_INSIDE = {
    "provider_specific_fields": PROVIDER_FIELDS,
    "function": frozenset({"name", "arguments", "provider_specific_fields"}),
    "function_call": frozenset({"name", "arguments", "provider_specific_fields"}),
    "custom": frozenset({"name", "input", "provider_specific_fields"}),
}


# Fields of the objects and lists in the known fields: of text, sources, tool calls, tool
# results and sound. A string in any other is unknown, as is all below one.
_KNOWN_INSIDE = frozenset({
    "text", "thinking", "summary", "content", "refusal", "data", "encrypted_content", "format", "status", "role", "index",
    "input", "name", "arguments", "function", "custom", "caller", "reasoningText", "redactedContent", "image_url",
    "url_citation", "file_citation", "url", "title", "cited_text", "document_title", "encrypted_index", "quote", "filename",
    "source", "citationsContent", "citations", "location", "sourceContent",
    "action", "query", "queries", "stdout", "stderr", "encrypted_stdout", "error_code", "media_type", "retrieved_at",
    "code", "outputs", "logs", "tool_references", "tool_name", "transcript", "expires_at",
})
# Those that a known provider streams in pieces. A piece by itself is no text yet, so
# these are checked joined only.
_IN_PIECES = frozenset({
    "text",  # OpenRouter's reasoning.text, blocks of Mistral and Databricks
    "thinking",  # Anthropic, Mistral
    "summary",  # OpenRouter's reasoning.summary
    "content",  # the summary of a conversation by Anthropic
    "data",  # encrypted reasoning of Anthropic and OpenRouter, the sound of OpenAI
    "transcript",  # OpenAI
})
# Pages that a search found, which no rule is asked about
_PAGES = frozenset({"web_search_results", "sources"})
# No text in OpenAI's reasoning and Anthropic's summaries, by the type of the object
_NO_TEXT_INSIDE = frozenset({
    ("reasoning", "encrypted_content"),
    ("compaction", "encrypted_content"), ("compaction_delta", "encrypted_content"),
})


def _inside(field: str, value: Any) -> tuple[Any, Any]:
    """What a rule has to see of a known object or list beside its check as a whole:
    (each string as it came, those to read joined too), in their places; None for nothing."""
    if (field == "content" or field in SNAPSHOTS) and isinstance(value, list):
        value = [item for item in value if not (isinstance(item, dict) and str(item.get("type")) in UNCHECKED_BLOCKS)]
    if field in SNAPSHOTS:  # every chunk has all of it, so nothing in it comes in pieces
        return _strings_in(field, value, WHOLE, lambda key, item: key in _PAGES or is_label(key, item)), None
    label = _is_tool_id if field == "caller" else is_label
    return _strings_in(field, value, _KNOWN_INSIDE - _IN_PIECES, label), _strings_in(field, value, frozenset(), label)


def _is_tool_id(key: Any, value: Any) -> bool:
    return key == "tool_id" and isinstance(value, str)


def _strings_in(key: Any, value: Any, names: frozenset, label: Callable[[Any, Any], bool]) -> Any:
    """The value with what is unknown, and the strings under these names. Those of a
    citation are left out: a match in one removes the whole citation."""
    if isinstance(value, str):
        return value if key in names else None
    if key in CITATIONS:
        names = names & WHOLE
    if isinstance(value, list):
        return [inner for item in value if (inner := _strings_in(key, item, names, label)) is not None] or None
    if not isinstance(value, dict):
        return None
    found = {}
    for name, item in value.items():
        kind = str(value.get("type"))
        if label(name, item) or (kind, name) in _NO_TEXT_INSIDE:
            continue
        if kind == "reasoning" and isinstance(item, str) and is_block_label(kind, (name,), item):
            continue
        inner = _strings_in(name, item, names, label) if name in _KNOWN_INSIDE else item
        if inner is not None:
            found[name] = inner
    if found and type(value.get("index")) is int:
        found["index"] = value["index"]
    return found or None


def _joined_fields(parts: list[dict], known: frozenset, unknown: Unknown) -> dict:
    """The fields of the chunks, the choices, the deltas or an object in them: the
    known ones joined, of each other one the first value."""
    parts = [_provider_fields(part) for part in parts]
    rest = [
        {k: v for k, v in part.items() if k not in known and not (k == PADDING and isinstance(v, str))} for part in parts
    ]
    joined = joined_dicts([{k: v for k, v in part.items() if k in known and k not in _INSIDE} for part in parts])
    for part in rest:
        for key, value in part.items():
            if value is not None:
                joined.setdefault(key, value)
    for key in _INSIDE.keys() & known:
        if inside := [_dict(part[key]) for part in parts if part.get(key) is not None]:
            joined[key] = _joined_fields(inside, _INSIDE[key], unknown)
    inside = known - _INSIDE.keys() - NO_TEXT_FIELDS - _PAGES
    every = [dict(fields) for fields in rest]
    for part, came, pieces in zip(parts, every, rest):
        for key in part.keys() & inside:
            if isinstance(part[key], str):  # the text, a name or the arguments
                continue
            for fields, inner in zip((came, pieces), _inside(key, part[key])):
                if inner is not None:
                    fields[key] = inner
    if any(every):
        labels = known >= PROVIDER_FIELDS
        found = readings([Part(fields) for fields in rest], labels=labels)
        unknown.append((joined, found._replace(came=readings([Part(fields) for fields in every], labels=labels).came)))
    return joined


def _provider_fields(part: dict) -> dict:
    """The part with its provider_specific_fields named and shaped as in an answer
    that is not streamed, where LiteLLM streams them differently."""
    fields = part.get("provider_specific_fields")
    if not isinstance(fields, dict):
        return part
    fields = dict(fields)
    if fields.get("citation") is not None:  # one at a time
        fields["citations"] = [*_list(fields.get("citations")), fields.pop("citation")]
    if isinstance(fields.get("web_search_calls"), dict):  # by id
        fields["web_search_calls"] = list(fields["web_search_calls"].values())
    return {**part, "provider_specific_fields": fields}


_CALL_FIELDS = frozenset({"caller", *_INSIDE})


def _joined_calls(deltas: Iterable, unknown: Unknown) -> list[dict]:
    """The tool calls with every field their deltas have."""
    calls: dict[int, dict] = {}
    parts: dict[int, list[dict]] = {}
    for delta in deltas:
        _dict(_dict(delta).get("function") or {})
        [key] = merge_tool_call_deltas(calls, [delta])
        parts.setdefault(key, []).append({k: v for k, v in delta.items() if k != "index"})
    joined = []
    for key in sorted(calls):
        labels = {k for part in parts[key] for k, v in part.items() if is_label(k, v)}
        call = _joined_fields(parts[key], _CALL_FIELDS | labels, unknown)
        call |= {"id": calls[key]["id"], "type": call.get("type") or "function"}
        if call.get("function"):
            # The merge above has put these together
            call["function"] |= {k: calls[key]["function"][k] for k in ("name", "arguments")}
        joined.append(call)
    return joined


def rewrite_chat_stream(chunks: list[str], messages: dict[int, dict]) -> list[str]:
    """A stream for these messages, by choice index, in place of the one that was
    collected: per choice one delta with its text and its other fields, one with
    its tool calls and one with its finish reason. The provider's last usage, with
    its details, and the gateway's usage and cost are the original ones. All else
    of the chunks is left out."""
    parsed = list(_parsed(chunks))
    first = next((chunk for chunk in parsed if chunk.get("id")), {})
    head = {"id": first.get("id"), "object": "chat.completion.chunk", "created": first.get("created"),
            "model": first.get("model")}
    finish: dict[int, str] = {}
    usage = None
    for chunk in parsed:
        if not _is_own(chunk) and isinstance(chunk.get("usage"), dict):
            usage = chunk["usage"]
        for choice in _list(chunk.get("choices")):
            if choice.get("finish_reason"):
                finish[choice.get("index") or 0] = choice["finish_reason"]

    def event(index: int, delta: dict, finish_reason: Optional[str] = None) -> str:
        choice = {"index": index, "finish_reason": finish_reason, "delta": delta}
        return f"data: {json.dumps({**head, 'choices': [choice]})}\n\n"

    events = []
    for index, message in sorted(messages.items()):
        calls = {k: message[k] for k in ("tool_calls", "function_call") if message.get(k)}
        if "tool_calls" in calls:
            calls["tool_calls"] = [{"index": at, **call} for at, call in enumerate(calls["tool_calls"])]
        text = {k: v for k, v in message.items() if k not in ("tool_calls", "function_call")}
        events.append(event(index, {**text, "role": message.get("role") or "assistant"}))
        if calls:
            events.append(event(index, calls))
        if index in finish:
            events.append(event(index, {}, finish[index]))
    if usage is not None:
        events.append(f"data: {json.dumps({**head, 'choices': [], 'usage': usage})}\n\n")
    return [*events, *(chunk for chunk in chunks if chunk.strip() == _DONE or _is_own(json.loads(chunk[6:])))]


def _is_own(chunk: dict) -> bool:
    """The gateway's own chunk, with the usage and the cost."""
    return chunk.keys() <= {"cost_usd", "usage"}


def _parsed(chunks: list[str]) -> Iterable[dict]:
    for chunk in chunks:
        if chunk.strip() == _DONE:
            continue
        if not chunk.startswith("data: "):
            raise ValueError("a chunk of an unknown format")
        yield _dict(json.loads(chunk[6:]))


def _dict(value: Any) -> dict:
    if not isinstance(value, dict):
        raise TypeError("an object expected")
    return value


def _list(value: Any) -> list:
    if value is not None and not isinstance(value, list):
        raise TypeError("a list expected")
    return value or []


# ─── Streamed tool calls ─────────────────────────────────────────────────────


def merge_tool_call_deltas(
    calls: dict[int, dict], deltas: Optional[list], legacy: bool = False,
) -> list[int]:
    """Rebuild streamed tool calls from their deltas. Returns the key of the call
    each delta went to; one that is no dict is skipped.

    The id and name normally arrive in a call's first delta and the arguments
    in later fragments, all with the same int `index`. Adapters differ, so:
    a delta with an id joins the call with that id (unless that call has a
    different index, as with servers that reuse one id), else the latest
    id-less call with its index, else starts a new call; a delta without an
    id joins the latest call with its index, or the latest call when it has
    no index. Legacy `function_call` deltas (`legacy=True`) only ever join
    each other.

    Name fragments are appended. Some adapters repeat the whole name on every
    delta, so once arguments have started a name equal to the current one is
    a repeat and is not appended again. A different name at that point, or
    the same name with a fragment that opens a new JSON value after the
    current arguments already form complete JSON, is a new call that reuses
    the slot.

    Malformed values are coerced to text rather than raised: this also feeds the
    response log, and a bad delta must never abort the client's stream.
    """
    joined = []
    for d in deltas or []:
        if not isinstance(d, dict):
            continue
        cid = d.get("id") or None
        idx = d.get("index") if isinstance(d.get("index"), int) else None
        fn = d.get("function") if isinstance(d.get("function"), dict) else {}
        name = delta_text(fn.get("name"))
        arguments = delta_text(fn.get("arguments"))
        group = {k: c for k, c in calls.items() if c["_legacy"] == legacy}
        key = None
        if cid:
            key = max((k for k, c in group.items()
                       if c["id"] == cid and (idx is None or c["_index"] in (idx, None))), default=None)
            if key is None and idx is not None:
                key = max((k for k, c in group.items() if c["_index"] == idx and not c["id"]), default=None)
        elif idx is not None:
            key = max((k for k, c in group.items() if c["_index"] == idx), default=None)
        elif group:
            key = max(group)
        if key is not None:
            current = calls[key]["function"]
            if name and current["arguments"] and (
                name != current["name"]
                or (arguments.lstrip()[:1] in ("{", "[") and _is_complete_json(current["arguments"]))
            ):
                key = None
        if key is None:
            key = max(calls) + 1 if calls else 0
            calls[key] = {"id": None, "type": "function", "function": {"name": "", "arguments": ""},
                          "_index": idx, "_legacy": legacy}
        call = calls[key]
        if cid:
            call["id"] = cid
        if call["_index"] is None and idx is not None:
            call["_index"] = idx
        current = call["function"]
        if name and not (name == current["name"] and (current["arguments"] or arguments)):
            current["name"] += name
        current["arguments"] += arguments
        joined.append(key)
    return joined


def first_message(response: dict) -> Optional[dict]:
    """The first choice's message, None when there is none."""
    try:
        return response["choices"][0]["message"]
    except (KeyError, IndexError, TypeError):
        return None


def delta_text(value) -> str:
    """A streamed name or arguments fragment as text ("" when absent)."""
    if value is None:
        return ""
    return value if isinstance(value, str) else json.dumps(value, default=str)


def _is_complete_json(text: str) -> bool:
    try:
        json.loads(text)
        return True
    except (ValueError, RecursionError):
        return False


def finished_tool_calls(calls: dict[int, dict]) -> list[dict]:
    """Tool calls in arrival order, without the merge bookkeeping. Legacy
    function calls have no id, as in the non-streamed log."""
    finished = []
    for key in sorted(calls):
        call = calls[key]
        entry = {k: v for k, v in call.items() if not k.startswith("_")}
        if call["_legacy"] and entry["id"] is None:
            del entry["id"]
        finished.append(entry)
    return finished
