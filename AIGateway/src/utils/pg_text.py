"""Text that PostgreSQL accepts. It refuses NUL and half of a surrogate pair in
text and jsonb, and with them the whole row."""

import json
import re
from typing import Any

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
    """json.dumps(value) for a jsonb column, its strings and keys as in storable_text."""
    encoded = json.dumps(value)
    if "\\u0000" not in encoded and "\\ud" not in encoded:
        return encoded
    return _ESCAPE.sub(lambda m: m[1] or ("" if m[2] else "?"), encoded)
