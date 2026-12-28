"""MCP tool definition hashing and review state rules."""

import os
import sys

import pytest

sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "..", "src"))

import services.mcp_tool_definitions as d  # noqa: E402

A = {
    "name": "read",
    "description": "Reads",
    "inputSchema": {"type": "object", "required": ["b", "a"], "properties": {"a": {}, "b": {}}},
}


def test_hash_is_fixed():  # a change to the rules must fail here
    assert (
        d.definition_hash(d.canonical_definition(A))
        == "4b6b268f2eab39b258ca0b3ff391e6f2418b9485208a1ba688a728f0290fa515"
    )


def test_hash_of_text_outside_ascii_is_fixed():
    tool = {"name": "übersetzen", "description": "日本語 → é\u2028\U0001f600", "inputSchema": {"title": "ß"}}
    assert d.definition_hash(d.canonical_definition(tool)) == "6570ae09375f4270e1e753c36ef2439eabe55d9e0eeac2d2f7ad30e060493e2a"


def test_missing_and_null_are_equal_empty_values_are_not():
    def hashed(**fields):
        return d.definition_hash(d.canonical_definition({"name": "x", **fields}))

    for field in ("description", "inputSchema"):
        assert hashed(**{field: None}) == hashed()
        # Three different hashes: missing, "" and {}.
        assert len({hashed(), hashed(**{field: ""}), hashed(**{field: {}})}) == 3


def test_name_is_part_of_the_hash():
    assert d.definition_hash(d.canonical_definition({**A, "name": "other"})) != d.definition_hash(
        d.canonical_definition(A)
    )


def test_key_order_and_required_order_do_not_matter():
    b = {
        "inputSchema": {"properties": {"b": {}, "a": {}}, "required": ["a", "b"], "type": "object"},
        "description": "Reads",
        "name": "read",
    }
    assert d.definition_hash(d.canonical_definition(A)) == d.definition_hash(d.canonical_definition(b))


def test_missing_equals_null():
    assert d.definition_hash(d.canonical_definition({**A, "title": None})) == d.definition_hash(
        d.canonical_definition(A)
    )


def test_ignored_fields():
    assert d.canonical_definition({**A, "_meta": {"x": 1}, "icons": [1]}) == d.canonical_definition(A)


def test_each_compared_field_changes_the_hash():
    base = d.definition_hash(d.canonical_definition(A))
    for field, value in [
        ("title", "T"),
        ("description", "Reads."),
        ("inputSchema", {}),
        ("outputSchema", {"type": "string"}),
        ("annotations", {"destructiveHint": True}),
    ]:
        assert d.definition_hash(d.canonical_definition({**A, field: value})) != base


def test_enum_order_matters():  # only "required" lists are sorted
    def s(e):
        return d.definition_hash(d.canonical_definition({"name": "x", "inputSchema": {"enum": e}}))

    assert s(["a", "b"]) != s(["b", "a"])


def test_wrong_types_are_hashed_not_rejected():
    d.definition_hash(
        d.canonical_definition({"name": "x", "description": 5, "inputSchema": "x", "annotations": []})
    )


def test_changed_fields():
    assert d.changed_fields(
        d.canonical_definition(A),
        d.canonical_definition({**A, "description": "x", "annotations": {}}),
    ) == ["description", "annotations"]
    assert d.changed_fields(None, d.canonical_definition(A)) == list(d.COMPARED_FIELDS)


def test_matches_legacy():
    legacy = {"name": "read", "description": "Reads", "inputSchema": A["inputSchema"]}
    assert d.matches_legacy(legacy, d.canonical_definition({**A, "title": "T"}))
    assert not d.matches_legacy(legacy, d.canonical_definition({**A, "description": "Other"}))
    assert d.matches_legacy(
        {"name": "x", "description": "", "inputSchema": {}}, d.canonical_definition({"name": "x"})
    )


@pytest.mark.parametrize(
    "approved,offered,decision,want",
    [
        ("h1", "h1", None, "approved"),
        ("h1", "h1", "rejected", "approved"),
        ("h1", "h2", None, "changed"),
        ("h1", "h2", "approved", "changed"),
        ("h1", "h2", "rejected", "rejected"),
        (None, "h2", None, "new"),
        (None, "h2", "rejected", "rejected"),
    ],
)
def test_review_state(approved, offered, decision, want):
    assert d.review_state(approved, offered, decision) == want


@pytest.mark.parametrize(
    "state,hold,mode,want",
    [
        ("approved", True, "hold", None),
        ("changed", False, "hold", "changed"),
        ("changed", False, "alert", None),
        ("changed", True, "alert", "changed"),
        ("new", False, "alert", "new"),
        ("rejected", False, "alert", "rejected"),
    ],
)
def test_block_reason(state, hold, mode, want):
    assert d.block_reason(state, hold, mode) == want


def test_short_hash():
    assert d.short_hash("0123456789abcdef") == "0123456789ab"
    assert d.short_hash(None) == "none"


def test_example_hosts():
    for u in [
        "https://internal.example.com/mcp",
        "https://example.org",
        "http://a.b.example",
        "https://x.invalid/",
    ]:
        assert d.is_example_host(u)
    for u in ["https://examplexcom.io", "https://notexample.com", "not a url", "http://[bad"]:
        assert not d.is_example_host(u)
