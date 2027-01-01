"""
Puts the values together that a field has in the events of a stream.

joined_dicts() is for fields the gateway knows, where one value continues or replaces
the one before. readings() is for all others. Nobody knows whether those come whole or
in pieces, so a rule has to see both: each string as it came, and all of one path as
one text. Nothing about the strings decides between the two.
"""

from itertools import chain
from typing import Any, Iterable, Iterator, NamedTuple, Optional

from utils.provider_labels import RATING_FIELDS, is_provider_label

# Lists a provider sends whole every time, with what came since the last one.
SNAPSHOTS = frozenset({
    "annotations", "citations", "code_interpreter_results", "compaction_blocks", "images",
    "server_tool_calls", "tool_results", "web_search_calls", "web_search_results",
})
# The one of them in which a text grows: Anthropic's summary of a conversation
_GROWING = "compaction_blocks"
# Strings that come whole, and are no part of a text.
WHOLE = frozenset({
    "role", "type", "id", "signature", "thought_signature", "format", "status", "stop_reason", "native_finish_reason",
})
# Random characters that OpenAI adds to the chunks of a stream.
PADDING = "obfuscation"
# Fields that repeat in every chunk: OpenRouter's name of the company that answered, the
# ratings of Azure and Google, and Perplexity's sources.
_REPEATED = frozenset({"provider", "content_filter_results", "search_results", *RATING_FIELDS, PADDING})
# Blocks that come in fragments, also without an index.
_FRAGMENTS = frozenset({"thinking", "text"})
_GONE = object()


class Part(NamedTuple):
    """Fields of one event. kind: its type, or that of its delta. known: text of the
    answer, which is checked elsewhere too."""

    fields: dict
    kind: Any = None
    known: bool = False


class Mixed(NamedTuple):
    """A joined text that is known in part."""

    text: dict
    begins_known: bool
    borders: tuple[int, ...]  # where known text becomes unknown, or the other way


class Readings(NamedTuple):
    """Each text in the objects around it, such as {"tag": {"note": "text"}}."""

    came: list[dict]
    joined: list[dict]  # of unknown texts only
    mixed: list[Mixed]


class _Piece(NamedTuple):
    text: str
    place: tuple  # what a client can tell apart: the kind, and each index around it
    known: bool


def readings(unknown: list[Part], among: Optional[list[Part]] = None, labels: bool = True) -> Readings:
    """The strings of these parts as they came, without repeats, and the text of each
    path joined in the order it came. A path is the names of the keys: a place in a
    list does not count. A path with more than one kind or `index` is joined once more
    for each of these, since a client can read them as texts of their own. Nothing else is
    joined: a text spread over places that differ in path, kind and index together, or
    over entries of a list without an index by turns with others, is not put together.
    That risk is accepted. among: all parts in order, when a known text can go on in the unknown
    ones. labels: the parts are fields of the answer itself, where a provider puts its
    labels."""
    came = _by_path(unknown, labels)
    whole = came if among is None else _by_path(among, labels)
    found = Readings([], [], [])
    for path, pieces in came.items():
        found.came.extend(_at(path, text) for text in dict.fromkeys(piece.text for piece in pieces))
        if path[-1] in WHOLE or path[0] in _REPEATED:
            continue
        places: dict[tuple, list[_Piece]] = {}
        for piece in whole[path]:
            places.setdefault(piece.place, []).append(piece)
        for group in (whole[path], *(places.values() if len(places) > 1 else ())):
            if len(group) < 2 or all(piece.known for piece in group):
                continue
            text, borders = _at(path, "".join(piece.text for piece in group)), _borders(group)
            if borders:
                found.mixed.append(Mixed(text, group[0].known, borders))
            else:
                found.joined.append(text)
    return found


def _borders(pieces: list[_Piece]) -> tuple[int, ...]:
    found, end = [], 0
    for piece, after in zip(pieces, pieces[1:]):
        end += len(piece.text)
        if piece.known != after.known:
            found.append(end)
    return tuple(found)


def _by_path(parts: list[Part], labels: bool) -> dict[tuple, list[_Piece]]:
    found: dict[tuple, list[_Piece]] = {}
    for part in parts:
        for path, place, text in _strings(part.fields, (), (str(part.kind),)):
            if not (labels and is_provider_label(path, text)):
                found.setdefault(path, []).append(_Piece(text, place, part.known))
    return found


def _strings(value: Any, path: tuple, place: tuple) -> Iterator[tuple[tuple, tuple, str]]:
    if isinstance(value, str) and value:
        yield path, place, value
    elif isinstance(value, dict):
        if isinstance(value.get("index"), (int, str)):
            place = (*place, value["index"])
        for key, item in value.items():
            yield from _strings(item, (*path, key), place)
    elif isinstance(value, list):
        for item in value:
            yield from _strings(item, path, place)


def _at(path: tuple, text: str) -> dict:
    value: Any = text
    for key in reversed(path):
        value = {key: value}
    return value


def without(value: Any, reading: Any, instead: Any = _GONE, holding: bool = False) -> Any:
    """The value without the strings on the path of a reading, or with something else
    instead of each. holding: only those that hold the text of the reading."""
    if isinstance(value, list):
        return [new for item in value if (new := without(item, reading, instead, holding)) is not _GONE]
    if isinstance(reading, str):
        return instead if isinstance(value, str) and (not holding or reading in value) else value
    if not isinstance(value, dict):
        return value
    new = {key: without(item, reading[key], instead, holding) if key in reading else item for key, item in value.items()}
    return {key: item for key, item in new.items() if item is not _GONE}


def joined_dicts(parts: list[dict]) -> dict:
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
        repeated = key in WHOLE or key == "name" and len(set(parts)) == 1
        return parts[-1] if repeated else "".join(parts)
    if all(isinstance(part, dict) for part in parts):
        return joined_dicts(parts)
    if all(isinstance(part, list) for part in parts):
        return _last_snapshot(parts, key == _GROWING) if key in SNAPSHOTS else _joined_entries(chain.from_iterable(parts))
    if all(isinstance(part, (bool, int, float)) for part in parts):
        return parts[-1]
    raise TypeError("deltas of different types")


def _last_snapshot(snapshots: list[list], grows: bool) -> list:
    """The entries of the last one, after those of earlier ones that it does not
    hold: the caller would have seen them, so they are checked too."""
    dropped: list = []
    for before, after in zip(snapshots, snapshots[1:]):
        for at, entry in enumerate(before):
            if not (at < len(after) and _continues(entry, after[at], grows)) and entry not in after and entry not in dropped:
                dropped.append(entry)
    return [*(entry for entry in dropped if entry not in snapshots[-1]), *snapshots[-1]]


def _continues(before: Any, after: Any, grows: bool, key: Any = None) -> bool:
    """Whether all text of a value is still in the one that replaced it. grows: a text
    can go on there. In any other place a longer one is another text."""
    if isinstance(before, str):
        return isinstance(after, str) and (key in WHOLE or before in ("", after) or grows and after.startswith(before))
    if isinstance(before, dict):
        return isinstance(after, dict) and all(
            k in after and _continues(value, after[k], grows, k) for k, value in before.items()
        )
    if isinstance(before, list):
        return isinstance(after, list) and len(before) <= len(after) and all(
            _continues(one, other, grows) for one, other in zip(before, after)
        )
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
    return [joined_dicts(group) if len(group) > 1 else group[0] for group in groups]
