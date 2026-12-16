"""
Check MCP tool arguments against the tool's stored input schema.

The proxy calls ``argument_problem`` on every proxied ``tools/call``. A returned
string refuses the call and goes back to the agent and into audit rows, so it is
built from the schema side only (keyword and keyword value) and never from the
argument values. A schema that is missing, invalid or cannot be resolved offline
is not checked.
"""

import logging
from typing import Any, Optional

import referencing
import referencing.exceptions
from jsonschema import Draft202012Validator
from jsonschema.exceptions import SchemaError, best_match
from jsonschema.validators import validator_for

logger = logging.getLogger("uvicorn")

MAX_PROBLEM_LENGTH = 200

_warned_tool_ids: set[int] = set()


def _no_remote(uri: str):
    raise referencing.exceptions.NoSuchResource(ref=uri)


_REGISTRY = referencing.Registry(retrieve=_no_remote)


def _warn_once(tool_id: int, reason: str) -> None:
    if tool_id in _warned_tool_ids:
        return
    _warned_tool_ids.add(tool_id)
    logger.warning("MCP tool %s input schema not checked: %s", tool_id, reason)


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
        validator = cls(schema, registry=_REGISTRY)
        error = best_match(validator.iter_errors(arguments))
    except RecursionError:
        _warn_once(tool_id, "schema is too deeply nested")
        return None
    except referencing.exceptions.Unresolvable:
        _warn_once(tool_id, "schema reference cannot be resolved offline")
        return None
    if error is None:
        return None
    return f"{_path(error)}: {_what_failed(error)}"[:MAX_PROBLEM_LENGTH]
