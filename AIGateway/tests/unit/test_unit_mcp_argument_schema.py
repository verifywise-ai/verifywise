"""Tests for checking MCP tool arguments against the tool's stored input schema."""

import copy
import logging
import os
import sys
from unittest import mock

sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "..", "src"))

from services import mcp_argument_schema  # noqa: E402
from services.mcp_argument_schema import argument_problem  # noqa: E402


def setup_function(_):
    mcp_argument_schema._warned_tool_ids.clear()


def test_valid_arguments_pass():
    schema = {"type": "object", "properties": {"limit": {"type": "integer"}}}
    assert argument_problem(1, schema, {"limit": 3}) is None


def test_missing_required_names_field():
    schema = {"type": "object", "required": ["query"]}
    problem = argument_problem(1, schema, {})
    assert problem.startswith("$: required")
    assert "query" in problem


def test_wrong_type_path():
    schema = {"type": "object", "properties": {"limit": {"type": "integer"}}}
    problem = argument_problem(1, schema, {"limit": "x"})
    assert problem.startswith("$.limit")
    assert problem == "$.limit: type 'integer'"


def test_nested_path():
    schema = {
        "type": "object",
        "properties": {
            "items": {
                "type": "array",
                "items": {"type": "object", "properties": {"id": {"type": "integer"}}},
            }
        },
    }
    problem = argument_problem(1, schema, {"items": [{"id": 1}, {"id": "secret-value"}]})
    assert problem.startswith("$.items[1].id")
    assert "secret-value" not in problem


def test_problem_is_cut_to_200_chars():
    schema = {"enum": ["v" * 500]}
    assert len(argument_problem(1, schema, "other")) <= 200


def test_empty_or_missing_schema_not_checked():
    assert argument_problem(1, None, {"a": 1}) is None
    assert argument_problem(1, {}, {"a": 1}) is None
    assert argument_problem(1, "str", {"a": 1}) is None


def test_invalid_schema_not_checked_and_logged_once(caplog):
    with caplog.at_level(logging.WARNING):
        assert argument_problem(7, {"type": 5}, {}) is None
        assert argument_problem(7, {"type": 5}, {}) is None
    assert len([r for r in caplog.records if r.levelno == logging.WARNING]) == 1


def test_remote_ref_never_fetched():
    schema = {"$ref": "https://example.com/s.json"}
    with mock.patch("httpx.get", side_effect=AssertionError("fetched")), mock.patch(
        "urllib.request.urlopen", side_effect=AssertionError("fetched")
    ):
        assert argument_problem(2, schema, {"a": 1}) is None


def test_draft_from_schema_keyword():
    schema = {
        "$schema": "http://json-schema.org/draft-07/schema#",
        "dependencies": {"a": ["b"]},
    }
    assert argument_problem(3, schema, {"a": 1}) is not None
    assert argument_problem(3, {"dependencies": {"a": ["b"]}}, {"a": 1}) is None


def test_arguments_not_mutated():
    schema = {"type": "object", "properties": {"n": {"type": "integer", "default": 5}}}
    args = {"n": "x", "extra": [1, {"k": "v"}]}
    before = copy.deepcopy(args)
    argument_problem(1, schema, args)
    assert args == before


def _warnings(caplog):
    return [r for r in caplog.records if r.levelno == logging.WARNING]


def test_catastrophic_pattern_times_out_and_is_not_checked(caplog):
    import time

    schema = {"type": "object", "properties": {"s": {"type": "string", "pattern": "^(a|aa)+$"}}}
    start = time.monotonic()
    with caplog.at_level(logging.WARNING):
        assert argument_problem(11, schema, {"s": "a" * 5000 + "b"}) is None
    assert time.monotonic() - start < 1
    assert len(_warnings(caplog)) == 1


def test_catastrophic_pattern_property_names_not_checked():
    schema = {"patternProperties": {"^(a|aa)+$": {"type": "integer"}}}
    assert argument_problem(12, schema, {"a" * 5000 + "b": "x"}) is None


def test_uncompilable_pattern_not_checked(caplog):
    schema = {"type": "string", "pattern": "(unclosed"}
    with caplog.at_level(logging.WARNING):
        assert argument_problem(13, {"properties": {"s": schema}}, {"s": "x"}) is None
    assert len(_warnings(caplog)) == 1


def test_oversized_arguments_not_checked(caplog):
    schema = {"type": "object", "properties": {"s": {"type": "integer"}}}
    with caplog.at_level(logging.WARNING):
        assert argument_problem(14, schema, {"s": "x", "pad": "p" * 70000}) is None
    assert len(_warnings(caplog)) == 1


def test_unresolvable_local_ref_not_checked(caplog):
    schema = {"$ref": "#/$defs/missing"}
    with caplog.at_level(logging.WARNING):
        assert argument_problem(15, schema, {"a": 1}) is None
        assert argument_problem(15, schema, {"a": 1}) is None
    assert len(_warnings(caplog)) == 1


def test_recursive_ref_not_checked(caplog):
    schema = {"$defs": {"a": {"$ref": "#/$defs/a"}}, "$ref": "#/$defs/a"}
    with caplog.at_level(logging.WARNING):
        assert argument_problem(16, schema, {"a": 1}) is None
    assert len(_warnings(caplog)) == 1


def test_normal_pattern_failure_gives_problem():
    schema = {"type": "object", "properties": {"code": {"type": "string", "pattern": "^[A-Z]+$"}}}
    assert argument_problem(17, schema, {"code": "abc"}) == "$.code: pattern '^[A-Z]+$'"
    assert argument_problem(17, schema, {"code": "ABC"}) is None


def test_normal_pattern_properties_failure_gives_problem():
    schema = {"patternProperties": {"^x_": {"type": "integer"}}}
    assert argument_problem(18, schema, {"x_a": "s"}) == "$.x_a: type 'integer'"
    assert argument_problem(18, schema, {"x_a": 1, "y": "s"}) is None
