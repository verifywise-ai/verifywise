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


def test_uncompilable_pattern_not_checked(caplog):
    schema = {"type": "string", "pattern": "(unclosed"}
    with caplog.at_level(logging.WARNING):
        assert argument_problem(13, {"properties": {"s": schema}}, {"s": "x"}) is None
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


def test_additional_properties_false_failure_gives_problem():
    schema = {"type": "object", "properties": {"a": {}}, "additionalProperties": False}
    problem = argument_problem(24, schema, {"a": 1, "zz": 2})
    assert problem == "$: additionalProperties False"
    assert argument_problem(24, schema, {"a": 1}) is None


def test_additional_properties_respects_pattern_properties():
    schema = {"patternProperties": {"^x_": {}}, "additionalProperties": False}
    assert argument_problem(25, schema, {"x_a": 1}) is None
    assert argument_problem(25, schema, {"y": 1}) == "$: additionalProperties False"


def test_unevaluated_properties_false_failure_gives_problem():
    schema = {"properties": {"a": {}}, "unevaluatedProperties": False}
    assert argument_problem(26, schema, {"a": 1, "b": 2}) == "$: unevaluatedProperties False"
    assert argument_problem(26, schema, {"a": 1}) is None
    draft2019 = dict(schema, **{"$schema": "https://json-schema.org/draft/2019-09/schema"})
    assert argument_problem(27, draft2019, {"a": 1, "b": 2}) == "$: unevaluatedProperties False"
    assert argument_problem(27, draft2019, {"a": 1}) is None


def test_catastrophic_pattern_is_refused_quickly():
    import time

    schema = {"type": "object", "properties": {"s": {"type": "string", "pattern": "^(a|aa)+$"}}}
    start = time.monotonic()
    assert argument_problem(11, schema, {"s": "a" * 5000 + "b"}) == "$.s: pattern check timed out"
    assert time.monotonic() - start < 1


def test_catastrophic_pattern_property_names_refused():
    schema = {"patternProperties": {"^(a|aa)+$": {"type": "integer"}}}
    assert argument_problem(12, schema, {"a" * 5000 + "b": "x"}) == "$: pattern check timed out"


def test_oversized_arguments_refused():
    schema = {"type": "object"}
    problem = argument_problem(14, schema, {"pad": "p" * 1048577})
    assert problem == "$: arguments larger than 1048576 bytes"
    assert argument_problem(14, schema, {"pad": "p" * 1000000}) is None


def test_cumulative_pattern_budget_refuses_many_medium_slow_matches():
    import time

    schema = {"type": "array", "items": {"type": "string", "pattern": "^(a|aa)+$"}}
    args = ["a" * 24 + "b"] * 100  # about 20 ms each, well under the 50 ms cap
    start = time.monotonic()
    problem = argument_problem(19, schema, args)
    assert time.monotonic() - start < 0.5
    assert problem.endswith(": pattern check timed out")
    assert problem.startswith("$[")


def test_timeout_inside_any_of_is_not_absorbed():
    schema = {"anyOf": [{"type": "string", "pattern": "^(a|aa)+$"}, {"type": "string"}]}
    assert argument_problem(20, schema, "a" * 5000 + "b").endswith("pattern check timed out")


def test_catastrophic_pattern_with_additional_properties_false():
    schema = {"patternProperties": {"^(a|aa)+$": {}}, "additionalProperties": False}
    assert argument_problem(21, schema, {"a" * 5000 + "b": 1}) == "$: pattern check timed out"


def test_catastrophic_pattern_with_unevaluated_properties_false():
    schema = {"patternProperties": {"^(a|aa)+$": {}}, "unevaluatedProperties": False}
    assert argument_problem(22, schema, {"a" * 5000 + "b": 1}) == "$: pattern check timed out"


def test_catastrophic_pattern_with_unevaluated_properties_draft2019():
    schema = {
        "$schema": "https://json-schema.org/draft/2019-09/schema",
        "patternProperties": {"^(a|aa)+$": {}},
        "unevaluatedProperties": False,
    }
    assert argument_problem(23, schema, {"a" * 5000 + "b": 1}) == "$: pattern check timed out"


def test_nested_schema_keyword_keeps_timeout():
    inner = {"$schema": "https://json-schema.org/draft/2020-12/schema", "pattern": "^(a|aa)+$"}
    schema = {"properties": {"s": inner}}
    assert argument_problem(30, schema, {"s": "a" * 40 + "b"}) == "$.s: pattern check timed out"


def test_ref_to_defs_entry_with_own_schema_keeps_timeout():
    schema = {
        "$defs": {
            "x": {"$schema": "http://json-schema.org/draft-07/schema#", "pattern": "^(a|aa)+$"}
        },
        "properties": {"s": {"$ref": "#/$defs/x"}},
    }
    assert argument_problem(31, schema, {"s": "a" * 40 + "b"}) == "$.s: pattern check timed out"


def _nest(levels, leaf):
    value = leaf
    for _ in range(levels):
        value = {"children": [value]} if isinstance(value, dict) else [value]
    return value


def test_arguments_nested_too_deep_refused():
    deep = [1]
    for _ in range(64):
        deep = [deep]
    assert argument_problem(32, {"type": "array"}, deep) == "$: arguments nested deeper than 64 levels"
    assert argument_problem(32, {"type": "array"}, [[[1]]]) is None
    very_deep = 1
    for _ in range(400):
        very_deep = [very_deep]
    assert argument_problem(32, {"type": "array"}, very_deep).startswith("$: arguments nested")


def _tree_schema():
    return {
        "$defs": {
            "node": {
                "type": "object",
                "properties": {
                    "id": {"type": "integer"},
                    "kids": {"type": "array", "items": {"$ref": "#/$defs/node"}},
                },
            }
        },
        "$ref": "#/$defs/node",
    }


def test_recursive_tree_at_depth_limit_validates(monkeypatch):
    monkeypatch.setattr(mcp_argument_schema, "MAX_PROBLEM_LENGTH", 5000)
    # Each tree level is a dict plus a list: 31 levels = 62 containers.
    node = {"id": "bad"}
    for _ in range(31):
        node = {"id": 1, "kids": [node]}
    problem = argument_problem(33, _tree_schema(), node)
    assert problem is not None and problem.endswith(".id: type 'integer'")
    good = {"id": 1}
    for _ in range(31):
        good = {"id": 1, "kids": [good]}
    assert argument_problem(33, _tree_schema(), good) is None


def test_large_valid_arguments_with_trivial_pattern_pass(monkeypatch):
    monkeypatch.setattr(mcp_argument_schema, "PATTERN_BUDGET_SECONDS", 0.05)
    schema = {
        "type": "array",
        "items": {"type": "object", "properties": {"code": {"type": "string", "pattern": "^[A-Z]+$"}}},
    }
    rows = [{"code": "ABC", "pad": "x" * 10} for _ in range(8000)]
    assert argument_problem(34, schema, rows) is None


def test_unique_items_semantics():
    schema = {"uniqueItems": True}
    assert argument_problem(35, schema, [1, 1.0]) is not None
    assert argument_problem(35, schema, [True, 1]) is None
    assert argument_problem(35, schema, [False, 0]) is None
    assert argument_problem(35, schema, [{"a": 1, "b": 2}, {"b": 2, "a": 1}]) is not None
    assert argument_problem(35, schema, [[1, [True]], [1, [1]]]) is None
    assert argument_problem(35, schema, [[1, [2]], [1, [2]]]) is not None
    assert argument_problem(35, schema, [{"a": True}, {"a": 1}]) is None
    assert argument_problem(35, schema, ["1", 1]) is None
    assert argument_problem(35, schema, [1, 2, 3, "a", None, {}]) is None
    assert argument_problem(35, schema, [None, None]) is not None


def test_unique_items_matches_jsonschema_uniq():
    from jsonschema._utils import uniq

    cases = [[1, 1.0], [True, 1], [False, 0], [{"a": 1, "b": 2}, {"b": 2, "a": 1}],
             [[1, [True]], [1, [1]]], [[1], [1]], [{"a": True}, {"a": 1}], ["a", "a"], [0, False, 0.0]]
    for case in cases:
        got = argument_problem(36, {"uniqueItems": True}, case) is None
        assert got == uniq(case), case


def test_unique_items_is_linear_enough():
    import time

    items = [{"k": i, "v": [i, {"x": i}]} for i in range(20000)]
    start = time.monotonic()
    assert argument_problem(37, {"uniqueItems": True}, items) is None
    assert time.monotonic() - start < 1


def test_many_errors_still_give_a_problem():
    schema = {"type": "array", "items": {"type": "integer"}}
    problem = argument_problem(38, schema, ["x"] * 500)
    assert problem.endswith("type 'integer'")


def test_whole_validation_deadline_refuses(monkeypatch):
    monkeypatch.setattr(mcp_argument_schema, "ARGUMENT_CHECK_SECONDS", -1.0)
    schema = {"type": "object", "properties": {"a": {"type": "integer"}}}
    assert argument_problem(39, schema, {"a": 1}) == "$: argument check timed out"
