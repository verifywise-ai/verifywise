"""Server-prefixed MCP tool names: exposure, shortening, ACL entries, collisions."""

import hashlib
import os
import sys

sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "..", "src"))

from services.mcp_tool_names import (  # noqa: E402
    MAX_TOOL_NAME,
    entry_matches,
    exposed_name,
    matches_any,
    name_map,
)


def test_prefixes_with_slug():
    assert exposed_name("github", "search") == "github-search"


def test_long_name_shortened():
    full = "s" * 40 + "-" + "t" * 40
    out = exposed_name("s" * 40, "t" * 40)
    assert len(out) == MAX_TOOL_NAME
    assert out.startswith(full[:55])
    assert out.endswith("_" + hashlib.sha256(full.encode()).hexdigest()[:8])
    assert out == exposed_name("s" * 40, "t" * 40)


def test_exactly_64_not_shortened():
    out = exposed_name("a" * 30, "b" * 33)
    assert len(out) == 64
    assert out == "a" * 30 + "-" + "b" * 33


def test_bare_entry_matches_every_server():
    assert entry_matches("search", "a", "search")
    assert entry_matches("search", "b", "search")


def test_prefixed_entry_targets_one_server():
    assert entry_matches("a-search", "a", "search")
    assert not entry_matches("a-search", "b", "search")


def test_wildcards():
    assert entry_matches("a-se*", "a", "search")
    assert entry_matches("se*", "b", "search")


def test_matches_any():
    assert matches_any(["x", "a-search"], "a", "search")
    assert not matches_any(["x"], "a", "search")
    assert not matches_any([], "a", "search")


def test_collision_longer_slug_wins():
    rows = [
        {"server_slug": "a", "tool_name": "b-c", "server_id": 1},
        {"server_slug": "a-b", "tool_name": "c", "server_id": 2},
    ]
    assert name_map(rows)["a-b-c"]["server_id"] == 2
    assert name_map(list(reversed(rows)))["a-b-c"]["server_id"] == 2
