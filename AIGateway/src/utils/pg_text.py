"""Values that PostgreSQL accepts. It refuses NUL and half of a surrogate pair in
text and jsonb, NaN and Infinity in jsonb, and long text in an index, and with
them the whole row."""

import json
import math
import re
from typing import Any, Optional

# Classes of SQLSTATE that blame the row and not the database: its data does not
# fit, a constraint, a limit of PostgreSQL.
_DATA_SQLSTATES = ("22", "23", "54")

_PAIR = re.compile("[\ud800-\udbff][\udc00-\udfff]")
# In the output of json.dumps: an escaped backslash or a whole pair, NUL, or half a pair.
_ESCAPE = re.compile(
    r"(\\\\|\\ud[89ab][0-9a-f]{2}\\ud[c-f][0-9a-f]{2})|(\\u0000)|\\ud[89a-f][0-9a-f]{2}"
)


def storable_text(value: Any) -> Any:
    """A string without NUL and with "?" for half a pair. Two halves that belong
    together become their character. Anything but a string is returned as it is."""
    if not isinstance(value, str) or value.isascii() and "\x00" not in value:
        return value
    value = _PAIR.sub(lambda pair: pair[0].encode("utf-16", "surrogatepass").decode("utf-16"), value.replace("\x00", ""))
    return value.encode("utf-8", "replace").decode("utf-8")


def storable_json(value: Any) -> str:
    """json.dumps(value) for a jsonb column, its strings and keys as in
    storable_text and null for NaN and Infinity."""
    try:
        encoded = json.dumps(value, allow_nan=False)
    except ValueError:
        encoded = json.dumps(_finite(value), allow_nan=False)
    if "\\u0000" not in encoded and "\\ud" not in encoded:
        return encoded
    return _ESCAPE.sub(lambda m: m[1] or ("" if m[2] else "?"), encoded)


def _finite(value: Any) -> Any:
    if isinstance(value, float):
        return value if math.isfinite(value) else None
    if isinstance(value, dict):
        return {_finite(key) if isinstance(key, float) else key: _finite(item) for key, item in value.items()}
    if isinstance(value, (list, tuple)):
        return [_finite(item) for item in value]
    return value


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
