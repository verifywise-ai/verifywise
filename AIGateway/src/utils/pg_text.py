"""Values that PostgreSQL accepts. It refuses NUL and half of a surrogate pair in
text and jsonb, NaN and Infinity in jsonb, and long text in an index, and with
them the whole row."""

import json
import math
import re
from collections import Counter
from typing import Any, Callable, Iterator, Optional

# Classes of SQLSTATE that blame the row and not the database: its data does not
# fit, a constraint, a limit of PostgreSQL.
_DATA_SQLSTATES = ("22", "23", "54")

_PAIR = re.compile("[\ud800-\udbff][\udc00-\udfff]")
# In the output of json.dumps: an escaped backslash or a whole pair, NUL, or half a pair.
_ESCAPE = re.compile(
    r"(\\\\|\\ud[89ab][0-9a-f]{2}\\ud[c-f][0-9a-f]{2})|(\\u0000)|\\ud[89a-f][0-9a-f]{2}"
)

# NUL or half a pair in a text that may be JSON, or hold JSON in a string: behind
# any number of backslashes.
_ESCAPE_AT_ANY_DEPTH = re.compile(r"(?<!\\)(\\++)u(0000|[dD][89a-fA-F][0-9a-fA-F]{2})")
_HALF = re.compile("[\ud800-\udfff]")


def storable_text(value: Any) -> Any:
    """A string without NUL and with "?" for half a pair. Two halves that belong
    together become their character. Anything but a string is returned as it is."""
    if not isinstance(value, str) or value.isascii() and "\x00" not in value:
        return value
    value = _PAIR.sub(lambda pair: pair[0].encode("utf-16", "surrogatepass").decode("utf-16"), value.replace("\x00", ""))
    return value.encode("utf-8", "replace").decode("utf-8")


def positions_when_stored(value: str) -> list[int]:
    """Where each character of a string, and its end, is in storable_text(value)."""
    positions, pos, high = [], 0, False
    for char in value:
        if char == "\x00":
            positions.append(pos)
        elif high and "\udc00" <= char <= "\udfff":
            positions.append(pos - 1)
            high = False
        else:
            positions.append(pos)
            pos += 1
            high = "\ud800" <= char <= "\udbff"
    return [*positions, pos]


def without_halves(value: str) -> str:
    """With the unknown character for each half of a pair, which the PII engine
    cannot read. Every position stays the same."""
    return value if value.isascii() else _HALF.sub("\ufffd", value)


def _encoded(value: Any) -> str:
    try:
        return json.dumps(value, allow_nan=False)
    except ValueError:
        json.dumps(value)  # raises for a value that holds itself, which _finite would not finish
        return json.dumps(_finite(value), allow_nan=False)


def _replace_escapes(encoded: str, new: Callable[[str], str]) -> str:
    if "\\u0000" not in encoded and "\\ud" not in encoded:
        return encoded
    return _ESCAPE.sub(lambda m: m[1] or new(m[0]), encoded)


def storable_json(value: Any) -> str:
    """json.dumps(value) for a jsonb column, its strings and keys as in
    storable_text and null for NaN and Infinity."""
    return _replace_escapes(_encoded(value), lambda escape: "" if escape == "\\u0000" else "?")


def marked_json(value: Any) -> str:
    """storable_json for a person who decides about the value: NUL and half a
    pair stay visible, as <U+0000> or <U+D83D>, unlike a typed \\u0000."""
    return _replace_escapes(_encoded(value), lambda escape: f"<U+{escape[2:].upper()}>")


def json_as_sent(value: Any) -> str:
    """json.dumps(value) with every NUL and half a pair as the character it is."""
    return _replace_escapes(json.dumps(value), lambda escape: chr(int(escape[2:], 16)))


def storable_value(value: Any) -> Any:
    """A JSON value as it comes back from a jsonb column, except that names that
    become the same one are all kept; the value itself when there is nothing to
    replace."""
    encoded = json.dumps(value)
    cleaned = storable_json(value)
    return value if cleaned == encoded else json.loads(cleaned, object_pairs_hook=distinct_names)


def distinct_names(fields: list[tuple[str, Any]]) -> dict[str, Any]:
    """An object of these fields, numbered where a name is there already: for
    json.loads, which keeps only the last of them."""
    names = {name for name, _ in fields}
    last: Counter = Counter()
    result: dict[str, Any] = {}
    for name, value in fields:
        new = name
        while new in result or (new != name and new in names):
            last[name] = max(last[name], 1) + 1
            new = f"{name} ({last[name]})"
        result[new] = value
    return result


def every_value(value: Any) -> Iterator[Any]:
    """The value and every one in it. Without recursion, like all that walks what
    a caller sent: nesting it deeply must not make a check fail."""
    left = [value]
    while left:
        item = left.pop()
        yield item
        if isinstance(item, dict):
            left.extend(item.values())
        elif isinstance(item, (list, tuple)):
            left.extend(item)


def malformed_names(value: Any) -> int:
    """How many names in a JSON value, at any depth, a row cannot hold as they are."""
    return sum(
        storable_text(name) != name for item in every_value(value) if isinstance(item, dict) for name in item
    )


def _too_large(value: Any) -> bool:
    """NaN, Infinity, or an integer that a reader with 64 bit numbers, such as a
    browser, takes for Infinity."""
    try:
        return isinstance(value, (int, float)) and not math.isfinite(value)
    except OverflowError:
        return True


def malformed_numbers(value: Any) -> int:
    """How many numbers in a JSON value, at any depth, are shown as null."""
    return sum(_too_large(item) for item in every_value(value))


def text_as_sent(value: str) -> str:
    """A text that may be JSON, with every NUL and half a pair that is written as
    an escape as the character it is. storable_text of it is valid JSON when the
    text was."""
    if "\\u" not in value:
        return value
    spans: list[tuple[int, int, str]] = []
    high = None  # where the other half has to begin, and how deep it is written
    for match in _ESCAPE_AT_ANY_DEPTH.finditer(value):
        # The escape itself takes 1, 2, 4... of the backslashes, by its depth;
        # the ones before are backslashes of the text.
        depth = len(match[1]) & -len(match[1])
        char = chr(int(match[2], 16))
        if "\udc00" <= char <= "\udfff" and high == (match.start(), len(match[1])):
            spans.pop()  # a whole pair stays
            high = None
            continue
        spans.append((match.end(1) - depth, match.end(), char))
        high = (match.end(), depth) if "\ud800" <= char <= "\udbff" else None
    parts, pos = [], 0
    for start, end, char in spans:
        parts += value[pos:start], char
        pos = end
    return "".join([*parts, value[pos:]])


def _finite(value: Any) -> Any:
    """A copy with None for every NaN and Infinity."""
    def number(item):
        return None if isinstance(item, float) and not math.isfinite(item) else item

    result = [value]
    left: list[Any] = [result]
    while left:
        copy = left.pop()
        for at, item in copy.items() if isinstance(copy, dict) else enumerate(copy):
            if isinstance(item, dict):
                copy[at] = {number(key): field for key, field in item.items()}
                left.append(copy[at])
            elif isinstance(item, (list, tuple)):
                copy[at] = list(item)
                left.append(copy[at])
            else:
                copy[at] = number(item)
    return result[0]


def _causes(error: BaseException) -> list[Optional[BaseException]]:
    """The error, the driver's error SQLAlchemy wrapped, and what that one came from."""
    driver = getattr(error, "orig", None) or error
    return [error, driver, driver.__cause__]


def _sqlstate(error: BaseException) -> Optional[str]:
    return next((state for e in _causes(error) if (state := getattr(e, "sqlstate", None))), None)


def refused_for_its_data(error: BaseException) -> bool:
    """Whether a write failed because of the values in it: the same write fails
    again, and one with other values may not."""
    state = _sqlstate(error)
    if state:
        return state.startswith(_DATA_SQLSTATES)
    causes = _causes(error)
    if any(isinstance(e, OSError) for e in causes):
        return False
    # Not sent at all: there is no JSON for it, or the driver refused a value.
    return any(isinstance(e, (TypeError, ValueError, RecursionError)) for e in causes)


def error_name(error: BaseException) -> str:
    """The error for the log. Its message may quote the row: only its type and SQLSTATE."""
    state = _sqlstate(error)
    return f"{type(error).__name__} {state}" if state else type(error).__name__
