"""Values PostgreSQL can store as text or jsonb."""

import math
import re
from typing import Any

# PostgreSQL refuses these in text and jsonb.
_UNSTORABLE = re.compile("[\x00\ud800-\udfff]")


def storable(value: Any) -> Any:
    """A copy PostgreSQL can store as jsonb: NUL and lone surrogates become
    U+FFFD, NaN and infinities become null."""
    if isinstance(value, str):
        return _UNSTORABLE.sub("\ufffd", value)
    if isinstance(value, float):
        return value if math.isfinite(value) else None
    if isinstance(value, dict):
        return {storable(key): storable(item) for key, item in value.items()}
    if isinstance(value, list):
        return [storable(item) for item in value]
    return value
