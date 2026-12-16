"""
Check MCP tool arguments against the tool's stored input schema.

The proxy calls ``argument_problem`` on every proxied ``tools/call``. A returned
string refuses the call and goes back to the agent and into audit rows, so it is
built from the schema side only (keyword and keyword value) and never from the
argument values. A schema that is missing, invalid or cannot be resolved offline
is not checked.
"""

import json
import logging
from functools import lru_cache
from typing import Any, Optional

import referencing
import referencing.exceptions
import regex
from jsonschema import Draft202012Validator
from jsonschema.exceptions import SchemaError, ValidationError, best_match
from jsonschema.validators import extend, validator_for

logger = logging.getLogger("uvicorn")

MAX_PROBLEM_LENGTH = 200
MAX_ARGUMENT_BYTES = 64 * 1024
PATTERN_TIMEOUT_SECONDS = 0.05

_warned_tool_ids: set[int] = set()


def _no_remote(uri: str):
    raise referencing.exceptions.NoSuchResource(ref=uri)


_REGISTRY = referencing.Registry(retrieve=_no_remote)


def _warn_once(tool_id: int, reason: str) -> None:
    if tool_id in _warned_tool_ids:
        return
    _warned_tool_ids.add(tool_id)
    logger.warning("MCP tool %s input schema not checked: %s", tool_id, reason)


def _search(pattern: str, text: str):
    """Pattern match with a timeout; stdlib re has none and holds the GIL."""
    return regex.search(pattern, text, timeout=PATTERN_TIMEOUT_SECONDS)


def _pattern(validator, patrn, instance, schema):
    if validator.is_type(instance, "string") and not _search(patrn, instance):
        yield ValidationError(f"{instance!r} does not match {patrn!r}")


def _pattern_properties(validator, pattern_properties, instance, schema):
    if not validator.is_type(instance, "object"):
        return
    for patrn, subschema in pattern_properties.items():
        for key, value in instance.items():
            if _search(patrn, key):
                yield from validator.descend(value, subschema, path=key, schema_path=patrn)


@lru_cache(maxsize=None)
def _timed_validator(cls):
    return extend(cls, {"pattern": _pattern, "patternProperties": _pattern_properties})


def _path(error) -> str:
    out = "$"
    for part in error.absolute_path:
        out += f"[{part}]" if isinstance(part, int) else f".{part}"
    return out


def _what_failed(error) -> str:
    value = error.validator_value
    if error.validator == "required" and isinstance(value, (list, tuple)):
        return "required " + ", ".join(str(v) for v in value)
    return f"{error.validator} {value!r}"


def argument_problem(tool_id: int, schema: Any, arguments: Any) -> Optional[str]:
    """Return ``"{path}: {what failed}"`` or None when valid or not checked."""
    if not isinstance(schema, dict) or not schema:
        return None
    cls = validator_for(schema, default=Draft202012Validator)
    try:
        cls.check_schema(schema)
    except SchemaError:
        _warn_once(tool_id, "schema is invalid")
        return None
    try:
        if len(json.dumps(arguments, default=str)) > MAX_ARGUMENT_BYTES:
            _warn_once(tool_id, "arguments are too large")
            return None
    except (TypeError, ValueError):
        _warn_once(tool_id, "arguments cannot be measured")
        return None
    try:
        validator = _timed_validator(cls)(schema, registry=_REGISTRY)
        error = best_match(validator.iter_errors(arguments))
    except (TimeoutError, regex.error):
        _warn_once(tool_id, "a schema pattern is too slow or cannot be compiled")
        return None
    except RecursionError:
        _warn_once(tool_id, "schema is too deeply nested")
        return None
    except referencing.exceptions.Unresolvable:
        _warn_once(tool_id, "schema reference cannot be resolved offline")
        return None
    if error is None:
        return None
    return f"{_path(error)}: {_what_failed(error)}"[:MAX_PROBLEM_LENGTH]
