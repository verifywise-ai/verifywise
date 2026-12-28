"""Tests for the MCP tool access check (tool roles plus key lists)."""

import os
import sys

sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "..", "src"))

from services.mcp_tool_access import (  # noqa: E402
    RISK_LEVELS,
    reachable,
    risk_rank,
    tool_access_denial,
)


def tool(name="search", slug="github", server_id=1, risk="low"):
    return {"tool_name": name, "server_slug": slug, "server_id": server_id, "risk_level": risk}


def role(**kw):
    base = {"allowed_server_ids": [], "allowed_tools": [], "max_risk_level": "critical"}
    base.update(kw)
    return base


def test_risk_scale():
    assert RISK_LEVELS == ("low", "medium", "high", "critical")
    assert risk_rank("weird") == risk_rank("critical")
    assert risk_rank(None) == risk_rank("critical")


def test_no_roles_matches_todays_acls():
    d = tool_access_denial({"blocked_tools": ["search"]}, [], tool())
    assert (d.reason, d.source) == ("Agent key blocks tool: github-search", "tool_acl")
    d = tool_access_denial({"allowed_tools": ["other"]}, [], tool())
    assert (d.reason, d.source) == ("Agent key does not allow tool: github-search", "tool_acl")
    d = tool_access_denial({"allowed_server_ids": [2]}, [], tool())
    assert (d.reason, d.source) == (
        "Agent key does not allow the server hosting tool: github-search",
        "tool_acl",
    )
    assert tool_access_denial({}, [], tool()) is None


def test_blocked_wins_over_role_grant():
    d = tool_access_denial({"blocked_tools": ["search"]}, [role()], tool())
    assert d.source == "tool_acl"


def test_any_role_grants():
    roles = [role(allowed_tools=["other"]), role(allowed_tools=["search"])]
    assert tool_access_denial({}, roles, tool()) is None


def test_role_server_limit():
    r = role(allowed_server_ids=[2])
    d = tool_access_denial({}, [r], tool(server_id=1))
    assert d.source == "tool_role"
    assert d.reason == "No tool role of this key grants tool: github-search"
    assert reachable({}, [r], tool(server_id=2))


def test_role_tool_list_bare_and_prefixed():
    assert reachable({}, [role(allowed_tools=["search"])], tool())
    r = role(allowed_tools=["a-search"])
    assert reachable({}, [r], tool(slug="a"))
    assert not reachable({}, [r], tool(slug="b"))


def test_ceiling():
    d = tool_access_denial({}, [role(max_risk_level="medium")], tool(risk="high"))
    assert d.source == "tool_role"
    assert "high" in d.reason and "medium" in d.reason
    assert reachable({}, [role(max_risk_level="high")], tool(risk="high"))
    assert reachable({}, [role(max_risk_level="critical")], tool(risk="critical"))


def test_ceiling_reports_highest_among_matching_roles():
    roles = [role(max_risk_level="low"), role(max_risk_level="medium")]
    d = tool_access_denial({}, roles, tool(risk="high"))
    assert "up to medium" in d.reason


def test_unknown_tool_risk_is_critical():
    assert not reachable({}, [role(max_risk_level="high")], tool(risk="weird"))


def test_key_lists_narrow_roles():
    d = tool_access_denial({"allowed_tools": ["x"]}, [role()], tool(name="y"))
    assert d.source == "tool_acl"


def test_unknown_role_ceiling_grants_nothing():
    for bad in (None, "weird"):
        d = tool_access_denial({}, [role(max_risk_level=bad)], tool(risk="low"))
        assert d is not None and d.source == "tool_role"
    assert not reachable({}, [{"allowed_server_ids": [], "allowed_tools": []}], tool(risk="low"))
