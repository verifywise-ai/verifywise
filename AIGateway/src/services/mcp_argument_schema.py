"""
Check MCP tool arguments against the tool's stored input schema.

The proxy calls ``check_arguments`` (``mcp_argument_worker``) on every proxied
``tools/call``; it runs ``argument_problem`` in a worker process with a hard time
limit. A returned string refuses the call and goes back to the agent and into
audit rows, so it is built from the schema side only (keyword and keyword value)
or is a constant, and never from the argument values. A schema that is missing,
invalid or cannot be resolved offline is not checked.
"""

import contextvars
import itertools
import json
import logging
import time
from functools import lru_cache
from typing import Any, Optional

import referencing
import referencing.exceptions
import regex
from referencing.jsonschema import lookup_recursive_ref
from jsonschema import Draft201909Validator, Draft202012Validator
from jsonschema.exceptions import SchemaError, ValidationError, best_match
from jsonschema.validators import extend, validator_for

logger = logging.getLogger("uvicorn")

MAX_PROBLEM_LENGTH = 200
MAX_ARGUMENT_BYTES = 1048576
PATTERN_TIMEOUT_SECONDS = 0.05
PATTERN_BUDGET_SECONDS = 0.25
MAX_ARGUMENT_DEPTH = 64
MAX_ERRORS = 50

_warned_tool_ids: set[int] = set()


def _no_remote(uri: str):
    raise referencing.exceptions.NoSuchResource(ref=uri)


_REGISTRY = referencing.Registry(retrieve=_no_remote)


def _warn_once(tool_id: int, reason: str) -> None:
    if tool_id in _warned_tool_ids:
        return
    _warned_tool_ids.add(tool_id)
    logger.warning("MCP tool %s input schema not checked: %s", tool_id, reason)


class _PatternTimeout(Exception):
    """A pattern match used up its own timeout or the call's budget."""


class _TimedOut(ValidationError):
    """Marks the instance whose pattern check timed out (path is set by jsonschema)."""


class _PatternBudget:
    """Pattern time budget of one argument_problem call (never shared between calls)."""

    def __init__(self):
        self.pattern_spent = 0.0  # seconds spent inside regex.search only
        self.timed_out = False


# The budget of the argument_problem call running in this context (thread or task).
_budget: contextvars.ContextVar = contextvars.ContextVar("mcp_pattern_budget")


def _first_timed_out(errors):
    for error in errors:
        if isinstance(error, _TimedOut):
            return error
        found = _first_timed_out(error.context or ())
        if found is not None:
            return found
    return None


def _search(pattern: str, text: str):
    """Pattern match with a timeout; stdlib re has none and holds the GIL."""
    budget = _budget.get()
    remaining = PATTERN_BUDGET_SECONDS - budget.pattern_spent
    if remaining <= 0:
        budget.timed_out = True
        raise _PatternTimeout()
    start = time.perf_counter()
    try:
        return regex.search(pattern, text, timeout=min(PATTERN_TIMEOUT_SECONDS, remaining))
    except TimeoutError:
        budget.timed_out = True
        raise _PatternTimeout() from None
    finally:
        budget.pattern_spent += time.perf_counter() - start


def _number_form(value) -> str:
    """Numbers hash through a string: int hashes are not randomized, so crafted
    ints (i * (2**61 - 1)) collide and turn a set into a list. Integral floats
    map to the int form, so 1 == 1.0 holds as in jsonschema. Hex, not decimal:
    decimal str() of an int over 4300 digits raises ValueError."""
    if isinstance(value, float) and not value.is_integer():
        return repr(value)  # also nan and inf
    return hex(int(value))


def _hashable_form(value):
    """Canonical hashable form with the equality of jsonschema's `equal`."""
    if isinstance(value, bool):
        return ("b", value)
    if isinstance(value, (int, float)):
        return ("n", _number_form(value))
    if isinstance(value, str):
        return ("s", value)
    if value is None:
        return ("z",)
    if isinstance(value, (list, tuple)):
        return ("l", tuple(_hashable_form(item) for item in value))
    if isinstance(value, dict):
        return ("d", frozenset((key, _hashable_form(item)) for key, item in value.items()))
    return ("o", type(value).__name__, repr(value))


def _unique_items(validator, unique, instance, schema):
    """Linear uniqueItems (jsonschema's is O(n^2) on unhashable items)."""
    if unique and validator.is_type(instance, "array"):
        seen = set()
        for item in instance:
            form = _hashable_form(item)
            if form in seen:
                yield ValidationError(f"{instance!r} has non-unique elements")
                return
            seen.add(form)


def _nesting_exceeds(value, limit: int) -> bool:
    """Iterative depth check (no recursion); stops at the limit, so cycles end too."""
    stack = [(value, 0)]
    while stack:
        current, depth = stack.pop()
        if isinstance(current, dict):
            children = current.values()
        elif isinstance(current, (list, tuple)):
            children = current
        else:
            continue
        if depth + 1 > limit:
            return True
        stack.extend((child, depth + 1) for child in children)
    return False


def _bounded(keyword):
    """Turn a pattern timeout inside a keyword into a marker error at its instance."""

    def wrapper(validator, value, instance, schema):
        try:
            yield from keyword(validator, value, instance, schema)
        except _PatternTimeout:
            yield _TimedOut("pattern check timed out")

    return wrapper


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


# The helpers below mirror jsonschema 4.26.0 (_keywords, _utils, _legacy_keywords).
# Changed: the pattern match call (stdlib re -> _search, timeout-bounded), and the
# evaluated keys and item indexes are tested against a set, not a list (a list
# made unevaluatedProperties/unevaluatedItems quadratic in the argument size).


def _extras_msg(extras):
    verb = "was" if len(extras) == 1 else "were"
    return ", ".join(repr(extra) for extra in extras), verb


def _is_valid(errors) -> bool:
    return next(errors, None) is None


def _find_additional_properties(instance, schema):
    properties = schema.get("properties", {})
    patterns = "|".join(schema.get("patternProperties", {}))
    for prop in instance:
        if prop not in properties:
            if patterns and _search(patterns, prop):
                continue
            yield prop


def _additional_properties(validator, additional, instance, schema):
    if not validator.is_type(instance, "object"):
        return
    extras = set(_find_additional_properties(instance, schema))
    if validator.is_type(additional, "object"):
        for extra in extras:
            yield from validator.descend(instance[extra], additional, path=extra)
    elif not additional and extras:
        if "patternProperties" in schema:
            verb = "does" if len(extras) == 1 else "do"
            joined = ", ".join(repr(each) for each in sorted(extras))
            patterns = ", ".join(repr(each) for each in sorted(schema["patternProperties"]))
            yield ValidationError(f"{joined} {verb} not match any of the regexes: {patterns}")
        else:
            error = "Additional properties are not allowed (%s %s unexpected)"
            yield ValidationError(error % _extras_msg(sorted(extras, key=str)))


def _evaluated_keys_2020(validator, instance, schema):
    if validator.is_type(schema, "boolean"):
        return []
    evaluated_keys = []
    for ref_keyword in ("$ref", "$dynamicRef"):
        ref = schema.get(ref_keyword)
        if ref is not None:
            resolved = validator._resolver.lookup(ref)
            evaluated_keys.extend(
                _evaluated_keys_2020(
                    validator.evolve(schema=resolved.contents, _resolver=resolved.resolver),
                    instance,
                    resolved.contents,
                )
            )
    properties = schema.get("properties")
    if validator.is_type(properties, "object"):
        evaluated_keys += properties.keys() & instance.keys()
    for keyword in ["additionalProperties", "unevaluatedProperties"]:
        if (subschema := schema.get(keyword)) is None:
            continue
        evaluated_keys += (
            key for key, value in instance.items() if _is_valid(validator.descend(value, subschema))
        )
    return evaluated_keys + _evaluated_keys_common(validator, instance, schema, _evaluated_keys_2020)


def _evaluated_keys_2019(validator, instance, schema):
    if validator.is_type(schema, "boolean"):
        return []
    evaluated_keys = []
    ref = schema.get("$ref")
    if ref is not None:
        resolved = validator._resolver.lookup(ref)
        evaluated_keys.extend(
            _evaluated_keys_2019(
                validator.evolve(schema=resolved.contents, _resolver=resolved.resolver),
                instance,
                resolved.contents,
            )
        )
    if "$recursiveRef" in schema:
        resolved = lookup_recursive_ref(validator._resolver)
        evaluated_keys.extend(
            _evaluated_keys_2019(
                validator.evolve(schema=resolved.contents, _resolver=resolved.resolver),
                instance,
                resolved.contents,
            )
        )
    for keyword in ["properties", "additionalProperties", "unevaluatedProperties"]:
        if keyword in schema:
            schema_value = schema[keyword]
            if validator.is_type(schema_value, "boolean") and schema_value:
                evaluated_keys += instance.keys()
            elif validator.is_type(schema_value, "object"):
                for prop in schema_value:
                    if prop in instance:
                        evaluated_keys.append(prop)
    return evaluated_keys + _evaluated_keys_common(validator, instance, schema, _evaluated_keys_2019)


def _evaluated_keys_common(validator, instance, schema, recurse):
    """patternProperties, dependentSchemas, allOf/oneOf/anyOf and if/then/else."""
    evaluated_keys = []
    if "patternProperties" in schema:
        for prop in instance:
            for patrn in schema["patternProperties"]:
                if _search(patrn, prop):
                    evaluated_keys.append(prop)
    if "dependentSchemas" in schema:
        for prop, subschema in schema["dependentSchemas"].items():
            if prop in instance:
                evaluated_keys += recurse(validator, instance, subschema)
    for keyword in ["allOf", "oneOf", "anyOf"]:
        for subschema in schema.get(keyword, []):
            if _is_valid(validator.descend(instance, subschema)):
                evaluated_keys += recurse(validator, instance, subschema)
    if "if" in schema:
        if validator.evolve(schema=schema["if"]).is_valid(instance):
            evaluated_keys += recurse(validator, instance, schema["if"])
            if "then" in schema:
                evaluated_keys += recurse(validator, instance, schema["then"])
        elif "else" in schema:
            evaluated_keys += recurse(validator, instance, schema["else"])
    return evaluated_keys


def _unevaluated_properties(find_keys):
    def keyword(validator, unevaluated, instance, schema):
        if not validator.is_type(instance, "object"):
            return
        evaluated_keys = set(find_keys(validator, instance, schema))
        unevaluated_keys = []
        for prop in instance:
            if prop not in evaluated_keys:
                for _ in validator.descend(
                    instance[prop], unevaluated, path=prop, schema_path=prop
                ):
                    unevaluated_keys.append(prop)  # noqa: PERF401
        if unevaluated_keys:
            if unevaluated is False:
                error = "Unevaluated properties are not allowed (%s %s unexpected)"
                yield ValidationError(error % _extras_msg(sorted(unevaluated_keys, key=str)))
            else:
                error = (
                    "Unevaluated properties are not valid under "
                    "the given schema (%s %s unevaluated and invalid)"
                )
                yield ValidationError(error % _extras_msg(unevaluated_keys))

    return keyword


def _evaluated_indexes_2020(validator, instance, schema):
    if validator.is_type(schema, "boolean"):
        return []
    evaluated_indexes = []
    if "items" in schema:
        return list(range(len(instance)))
    for ref_keyword in ("$ref", "$dynamicRef"):
        ref = schema.get(ref_keyword)
        if ref is not None:
            resolved = validator._resolver.lookup(ref)
            evaluated_indexes.extend(
                _evaluated_indexes_2020(
                    validator.evolve(schema=resolved.contents, _resolver=resolved.resolver),
                    instance,
                    resolved.contents,
                )
            )
    if "prefixItems" in schema:
        evaluated_indexes += list(range(len(schema["prefixItems"])))
    return evaluated_indexes + _evaluated_indexes_common(
        validator, instance, schema, _evaluated_indexes_2020
    )


def _evaluated_indexes_2019(validator, instance, schema):
    if validator.is_type(schema, "boolean"):
        return []
    evaluated_indexes = []
    ref = schema.get("$ref")
    if ref is not None:
        resolved = validator._resolver.lookup(ref)
        evaluated_indexes.extend(
            _evaluated_indexes_2019(
                validator.evolve(schema=resolved.contents, _resolver=resolved.resolver),
                instance,
                resolved.contents,
            )
        )
    if "$recursiveRef" in schema:
        resolved = lookup_recursive_ref(validator._resolver)
        evaluated_indexes.extend(
            _evaluated_indexes_2019(
                validator.evolve(schema=resolved.contents, _resolver=resolved.resolver),
                instance,
                resolved.contents,
            )
        )
    if "items" in schema:
        if "additionalItems" in schema:
            return list(range(len(instance)))
        if validator.is_type(schema["items"], "object"):
            return list(range(len(instance)))
        evaluated_indexes += list(range(len(schema["items"])))
    return evaluated_indexes + _evaluated_indexes_common(
        validator, instance, schema, _evaluated_indexes_2019
    )


def _evaluated_indexes_common(validator, instance, schema, recurse):
    """if/then/else, contains, unevaluatedItems and allOf/oneOf/anyOf."""
    evaluated_indexes = []
    if "if" in schema:
        if validator.evolve(schema=schema["if"]).is_valid(instance):
            evaluated_indexes += recurse(validator, instance, schema["if"])
            if "then" in schema:
                evaluated_indexes += recurse(validator, instance, schema["then"])
        elif "else" in schema:
            evaluated_indexes += recurse(validator, instance, schema["else"])
    for keyword in ["contains", "unevaluatedItems"]:
        if keyword in schema:
            for index, item in enumerate(instance):
                if validator.evolve(schema=schema[keyword]).is_valid(item):
                    evaluated_indexes.append(index)
    for keyword in ["allOf", "oneOf", "anyOf"]:
        for subschema in schema.get(keyword, []):
            if _is_valid(validator.descend(instance, subschema)):
                evaluated_indexes += recurse(validator, instance, subschema)
    return evaluated_indexes


def _unevaluated_items(find_indexes):
    def keyword(validator, unevaluated, instance, schema):
        if not validator.is_type(instance, "array"):
            return
        evaluated_indexes = set(find_indexes(validator, instance, schema))
        unevaluated_items = [
            item for index, item in enumerate(instance) if index not in evaluated_indexes
        ]
        if unevaluated_items:
            error = "Unevaluated items are not allowed (%s %s unexpected)"
            yield ValidationError(error % _extras_msg(unevaluated_items))

    return keyword


@lru_cache(maxsize=None)
def _timed_validator(cls):
    overrides = {
        "pattern": _bounded(_pattern),
        "patternProperties": _bounded(_pattern_properties),
        "additionalProperties": _bounded(_additional_properties),
        "uniqueItems": _unique_items,
    }
    if "unevaluatedProperties" in cls.VALIDATORS:
        finder = _evaluated_keys_2019 if cls is Draft201909Validator else _evaluated_keys_2020
        overrides["unevaluatedProperties"] = _bounded(_unevaluated_properties(finder))
    if "unevaluatedItems" in cls.VALIDATORS:
        finder = _evaluated_indexes_2019 if cls is Draft201909Validator else _evaluated_indexes_2020
        overrides["unevaluatedItems"] = _bounded(_unevaluated_items(finder))
    extended = extend(cls, overrides)
    evolve_fields = [(f.name, f.alias) for f in extended.__attrs_attrs__ if f.init]

    # Mirrors jsonschema 4.26.0 evolve(); only the class mapping changed, so a
    # subschema with its own $schema keeps the timed keywords. Set on the class
    # (not a subclass: jsonschema deprecates subclassing validators).
    def evolve(self, **changes):
        schema = changes.setdefault("schema", self.schema)
        new_class = validator_for(schema, default=self.__class__)
        if not getattr(new_class, "_mcp_timed", False):
            new_class = _timed_validator(new_class)
        for attr_name, init_name in evolve_fields:
            if init_name not in changes:
                changes[init_name] = getattr(self, attr_name)
        return new_class(**changes)

    extended.evolve = evolve
    extended._mcp_timed = True
    return extended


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


def cheap_problem(schema: Any, arguments: Any) -> tuple[bool, Optional[str]]:
    """The checks cheap enough to run in the caller's process, before any worker.

    Returns ``(done, problem)``: done is True when the answer is final (no schema
    to check, or arguments too deep or too large), so no worker is needed.
    """
    if not isinstance(schema, dict) or not schema:
        return True, None
    if _nesting_exceeds(arguments, MAX_ARGUMENT_DEPTH):
        return True, f"$: arguments nested deeper than {MAX_ARGUMENT_DEPTH} levels"
    try:
        too_large = len(json.dumps(arguments, default=str)) > MAX_ARGUMENT_BYTES
    except (TypeError, ValueError, RecursionError):
        too_large = True
    if too_large:
        return True, f"$: arguments larger than {MAX_ARGUMENT_BYTES} bytes"
    return False, None


def validate_arguments(schema: dict, arguments: Any) -> tuple[Optional[str], Optional[str]]:
    """Validate after ``cheap_problem`` passed. Returns ``(problem, warning)``:
    warning is the reason a schema is not checked, for the caller to log once."""
    budget = _PatternBudget()
    token = _budget.set(budget)
    try:
        cls = validator_for(schema, default=Draft202012Validator)
        try:
            cls.check_schema(schema)
        except SchemaError:
            return None, "schema is invalid"
        validator = _timed_validator(cls)(schema, registry=_REGISTRY)
        errors = list(itertools.islice(validator.iter_errors(arguments), MAX_ERRORS))
    except regex.error:
        return None, "a schema pattern cannot be compiled"
    except RecursionError:
        # The agent can reach this with arguments under the depth cap when the
        # schema takes several $ref hops per level, so it refuses.
        return "$: argument check too deep", None
    except referencing.exceptions.Unresolvable:
        return None, "schema reference cannot be resolved offline"
    finally:
        _budget.reset(token)
    if budget.timed_out:
        # A timeout the agent can cause refuses the call, even where a keyword
        # (anyOf, not, if) would otherwise absorb the failed branch.
        timed_out = _first_timed_out(errors)
        path = _path(timed_out) if timed_out is not None else "$"
        return f"{path}: pattern check timed out"[:MAX_PROBLEM_LENGTH], None
    error = best_match(errors)
    if error is None:
        return None, None
    return f"{_path(error)}: {_what_failed(error)}"[:MAX_PROBLEM_LENGTH], None


def warn_not_checked(tool_id: int, warning: Optional[str]) -> None:
    if warning is not None:
        _warn_once(tool_id, warning)


def argument_problem(tool_id: int, schema: Any, arguments: Any) -> Optional[str]:
    """Return ``"{path}: {what failed}"`` or None when valid or not checked.

    Pure and synchronous, with no hard time limit: production code calls
    ``mcp_argument_worker.check_arguments``, which runs this in a worker process.
    """
    done, problem = cheap_problem(schema, arguments)
    if done:
        return problem
    problem, warning = validate_arguments(schema, arguments)
    warn_not_checked(tool_id, warning)
    return problem
