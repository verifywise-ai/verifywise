"""
The chunks of a streamed chat completion, in OpenAI's format as LiteLLM gives them.

chat_answer() puts them together into the answer they spell out, and
rewrite_chat_stream() writes a stream for messages that were changed.
merge_tool_call_deltas() joins the tool calls, also for the log of a live stream.
"""

import asyncio
import json
import logging
from itertools import chain
from typing import Any, Callable, Iterable, Optional

from services.answer_scan import CHOICE_LABELS, COMPLETION_LABELS, NOT_CHECKED, AnswerBlocked, AnswerScanner

logger = logging.getLogger(__name__)

_DONE = "data: [DONE]"

# Lists a provider sends whole every time, with what came since the last one.
_SNAPSHOTS = frozenset({
    "annotations", "citations", "code_interpreter_results", "compaction_blocks", "images",
    "server_tool_calls", "tool_results", "web_search_calls", "web_search_results",
})
# Strings that come whole, and are no part of a text.
_WHOLE = frozenset({
    "role", "type", "id", "signature", "thought_signature", "format", "status", "stop_reason", "native_finish_reason",
})
# Random padding that OpenAI adds to the chunks of a stream. A string there is not checked.
_PADDING = "obfuscation"
# Labels that come whole in every chunk: OpenRouter's name of the company that
# answered, and Azure's rating of the content.
_REPEATED = frozenset({"provider", "content_filter_results"})
# Blocks that come in fragments, also without an index.
_FRAGMENTS = frozenset({"thinking", "text"})


async def checked_chat_stream(chunks: list[str], scanner: AnswerScanner) -> tuple[list[str], dict[int, dict]]:
    """The chunks that may be sent, and the message of each choice in them. The
    very list it was given when nothing changed. Raises AnswerBlocked, also when
    the chunks do not add up to an answer."""
    answer = await _off_the_loop(chat_answer, chunks)
    checked = await scanner.chat_completion(answer)
    messages = {choice["index"]: choice["message"] for choice in checked["choices"]}
    if checked is not answer:
        chunks = await _off_the_loop(rewrite_chat_stream, chunks, messages)
    return chunks, messages


async def _off_the_loop(work: Callable, *args: Any) -> Any:
    """work(*args) in a thread, as it reads every chunk. An error refuses the answer."""
    try:
        return await asyncio.to_thread(work, *args)
    except Exception as e:
        failed = type(e).__name__
    # Outside the except: the error can quote the answer.
    logger.error(f"Chunks of a streamed answer could not be read: {failed}")
    raise AnswerBlocked(NOT_CHECKED)


def chat_answer(chunks: list[str]) -> dict:
    """The answer a stream spells out, in the shape of one that is not streamed.
    Nothing that was streamed is left out, but logprobs, which repeat the text, and
    OpenAI's padding.
    Raises for a chunk it cannot read."""
    fields: list[dict] = []
    choices: dict[int, list[dict]] = {}
    for chunk in _parsed(chunks):
        fields.append(_provider_fields({k: v for k, v in chunk.items() if k not in COMPLETION_LABELS and k != "choices"}))
        for choice in _list(chunk.get("choices")):
            choices.setdefault(_dict(choice).get("index") or 0, []).append(choice)
    return {
        **_joined_fields(fields),
        "choices": [{**_joined_choice(parts), "index": index} for index, parts in sorted(choices.items())],
    }


def _joined_choice(parts: list[dict]) -> dict:
    if any(part.get("message") is not None for part in parts):
        raise ValueError("a whole message in a stream")
    deltas = [_dict(part.get("delta") or {}) for part in parts]
    beside = [
        _provider_fields({k: v for k, v in part.items() if k not in CHOICE_LABELS and k != "delta"}) for part in parts
    ]
    message = _joined_fields([
        _provider_fields({k: v for k, v in delta.items() if k != "tool_calls"}) for delta in deltas
    ])
    calls = _joined_calls(chain.from_iterable(_list(delta.get("tool_calls")) for delta in deltas))
    return {
        **_joined_fields(beside),
        "finish_reason": next((p["finish_reason"] for p in reversed(parts) if p.get("finish_reason")), None),
        "message": {**message, "tool_calls": calls} if calls else message,
    }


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


def _joined_fields(parts: list[dict]) -> dict:
    """The fields of the chunks, the choices or the deltas themselves. A label that
    each repeats is not joined, or it would read as one long word. Its different
    values are listed, so each is checked by itself."""
    joined = _joined_dicts([
        {k: v for k, v in part.items() if k not in _REPEATED and not (k == _PADDING and isinstance(v, str))}
        for part in parts
    ])
    for key in _REPEATED:
        values = {json.dumps(part[key]): part[key] for part in parts if part.get(key) is not None}
        if values:
            joined[key] = list(values.values()) if len(values) > 1 else next(iter(values.values()))
    return joined


def _joined_dicts(parts: list[dict]) -> dict:
    values: dict[Any, list] = {}
    for part in parts:
        for key, value in part.items():
            values.setdefault(key, []).append(value)
    return {key: _joined(key, items) for key, items in values.items()}


def _joined(key: Any, values: list) -> Any:
    """One value from those of a field in several deltas."""
    given = [value for value in values if value is not None]
    parts = [value for value in given if value not in ("", [], {})]
    if len(parts) < 2:
        return (parts or given or [None])[-1]
    if all(isinstance(part, str) for part in parts):
        repeated = key in _WHOLE or key == "name" and len(set(parts)) == 1
        return parts[-1] if repeated else "".join(parts)
    if all(isinstance(part, dict) for part in parts):
        return _joined_dicts(parts)
    if all(isinstance(part, list) for part in parts):
        return _last_snapshot(parts) if key in _SNAPSHOTS else _joined_entries(chain.from_iterable(parts))
    if all(isinstance(part, (bool, int, float)) for part in parts):
        return parts[-1]
    raise TypeError("deltas of different types")


def _last_snapshot(snapshots: list[list]) -> list:
    """The entries of the last one, after those of earlier ones that it does not
    hold: the caller would have seen them, so they are checked too."""
    dropped: list = []
    for before, after in zip(snapshots, snapshots[1:]):
        for at, entry in enumerate(before):
            if not (at < len(after) and _continues(entry, after[at])) and entry not in after and entry not in dropped:
                dropped.append(entry)
    return [*(entry for entry in dropped if entry not in snapshots[-1]), *snapshots[-1]]


def _continues(before: Any, after: Any, key: Any = None) -> bool:
    """Whether all text of a value is still in the one that replaced it."""
    if isinstance(before, str):
        return isinstance(after, str) and (key in _WHOLE or after.startswith(before))
    if isinstance(before, dict):
        return isinstance(after, dict) and all(
            k in after and _continues(value, after[k], k) for k, value in before.items()
        )
    if isinstance(before, list):
        return isinstance(after, list) and len(before) <= len(after) and all(map(_continues, before, after))
    return True


def _joined_entries(entries: Iterable) -> list:
    """The entries, those of one block as one."""
    groups: list[list] = []
    by_index: dict[tuple, list] = {}
    for entry in entries:
        kind, index = (entry.get("type"), entry.get("index")) if isinstance(entry, dict) else (None, None)
        group = None
        if isinstance(index, int):
            group = by_index.get((str(kind), index))
        elif groups and isinstance(kind, str) and kind in _FRAGMENTS:
            last = groups[-1]
            # A signature ends the block it is for.
            if isinstance(last[-1], dict) and last[-1].get("type") == kind and not last[-1].get("signature"):
                group = last
        if group is None:
            group = []
            groups.append(group)
            if isinstance(index, int):
                by_index[(str(kind), index)] = group
        group.append(entry)
    return [_joined_dicts(group) if len(group) > 1 else group[0] for group in groups]


def _joined_calls(deltas: Iterable) -> list[dict]:
    """The tool calls with every field their deltas have."""
    calls: dict[int, dict] = {}
    parts: dict[int, list[dict]] = {}
    for delta in deltas:
        _dict(_dict(delta).get("function") or {})
        [key] = merge_tool_call_deltas(calls, [delta])
        parts.setdefault(key, []).append(delta)
    joined = []
    for key in sorted(calls):
        # The merge above has put these together.
        functions = [{k: v for k, v in (part.get("function") or {}).items() if k not in ("name", "arguments")}
                     for part in parts[key]]
        call = _joined_dicts([{k: v for k, v in p.items() if k not in ("index", "function")} for p in parts[key]])
        call = {**call, "id": calls[key]["id"], "type": call.get("type") or "function"}
        if any(part.get("function") for part in parts[key]):
            call["function"] = {**calls[key]["function"], **_joined_dicts(functions)}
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
