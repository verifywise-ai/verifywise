"""
Puts the values together that a field has in the events of a stream.

With `every`, for a stream that is replayed once it was checked, no value is left
out: where one replaces another they are listed, and where the types differ those of
each type are joined. Equal strings can be a label that each event repeats or a text
in equal pieces, so both are given: the one and the joined. Without it, values of
different types raise, and equal strings are joined like others, but a `name` is given
both ways unless it is a tool's.
"""

import json
from itertools import chain
from typing import Any, Iterable

# Lists a provider sends whole every time, with what came since the last one.
_SNAPSHOTS = frozenset({
    "annotations", "citations", "code_interpreter_results", "compaction_blocks", "images",
    "server_tool_calls", "tool_results", "web_search_calls", "web_search_results",
})
# Strings that come whole, and are no part of a text.
WHOLE = frozenset({
    "role", "type", "id", "signature", "thought_signature", "format", "status", "stop_reason", "native_finish_reason",
})
# Random padding that OpenAI adds to the chunks of a stream. A string there is left
# out, or with `every` listed like a label.
_PADDING = "obfuscation"
# Labels that come whole in every chunk: OpenRouter's name of the company that
# answered, and Azure's rating of the content.
_REPEATED = frozenset({"provider", "content_filter_results"})
_LABELS = _REPEATED | {_PADDING}
# What holds the name of a tool, which some providers repeat in every chunk.
_TOOLS = frozenset({"custom", "function", "function_call"})
# Blocks that come in fragments, also without an index.
_FRAGMENTS = frozenset({"thinking", "text"})


def joined_fields(parts: list[dict], every: bool = False) -> dict:
    """The fields of the chunks, the choices or the deltas themselves. A label that
    each repeats is not joined, or it would read as one long word. Its different
    values are listed, so each is checked by itself."""
    labels = _LABELS if every else _REPEATED
    joined = joined_dicts([
        {k: v for k, v in part.items() if k not in labels and not (k == _PADDING and isinstance(v, str))}
        for part in parts
    ], every)
    for key in labels:
        values = {json.dumps(part[key]): part[key] for part in parts if part.get(key) is not None}
        if values:
            joined[key] = list(values.values()) if len(values) > 1 else next(iter(values.values()))
    return joined


def joined_dicts(parts: list[dict], every: bool = False, of_tool: bool = False) -> dict:
    values: dict[Any, list] = {}
    for part in parts:
        for key, value in part.items():
            values.setdefault(key, []).append(value)
    return {key: _joined(key, items, every, of_tool) for key, items in values.items()}


def _joined(key: Any, values: list, every: bool, of_tool: bool = False) -> Any:
    """One value from those of a field in several deltas."""
    given = [value for value in values if value is not None]
    parts = [value for value in given if value not in ("", [], {})]
    if len(parts) < 2:
        return (parts or given or [None])[-1]
    if all(isinstance(part, str) for part in parts):
        different = list(dict.fromkeys(parts))
        if key in WHOLE and len(different) > 1:
            return different if every else parts[-1]
        if len(different) == 1:
            if key in WHOLE or (key in _LABELS if every else of_tool and key == "name"):
                return parts[0]
            if every or key == "name":
                return [parts[0], "".join(parts)]
        return "".join(parts)
    if all(isinstance(part, dict) for part in parts):
        return joined_dicts(parts, every, of_tool=key in _TOOLS)
    if all(isinstance(part, list) for part in parts):
        if key in _SNAPSHOTS:
            return list(chain.from_iterable(parts)) if every else _last_snapshot(parts)
        return _joined_entries(chain.from_iterable(parts), every)
    if all(isinstance(part, (bool, int, float)) for part in parts):
        return parts[-1]
    if not every:
        raise TypeError("deltas of different types")
    of_type: dict[type, list] = {}
    for part in parts:
        of_type.setdefault(float if isinstance(part, (bool, int)) else type(part), []).append(part)
    return [_joined(key, same, every) for same in of_type.values()]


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
        return isinstance(after, str) and (key in WHOLE or after.startswith(before))
    if isinstance(before, dict):
        return isinstance(after, dict) and all(
            k in after and _continues(value, after[k], k) for k, value in before.items()
        )
    if isinstance(before, list):
        return isinstance(after, list) and len(before) <= len(after) and all(map(_continues, before, after))
    return True


def _joined_entries(entries: Iterable, every: bool) -> list:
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
    return [joined_dicts(group, every) if len(group) > 1 else group[0] for group in groups]
