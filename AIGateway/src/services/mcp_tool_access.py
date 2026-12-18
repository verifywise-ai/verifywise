"""
One access check for MCP tool roles and an agent key's tool lists.

The MCP proxy calls tool_access_denial / reachable from both tools/list and
tools/call, so what a key sees listed is exactly what it may call.
"""

from dataclasses import dataclass
from typing import Optional

from services.mcp_monitor import SOURCE_TOOL_ACL, SOURCE_TOOL_ROLE
from services.mcp_tool_names import exposed_name, matches_any

# Lowest first. A stored level outside this list counts as the highest (fails closed).
RISK_LEVELS = ("low", "medium", "high", "critical")


def risk_rank(level: Optional[str]) -> int:
    if level in RISK_LEVELS:
        return RISK_LEVELS.index(level)
    return len(RISK_LEVELS) - 1


def ceiling_rank(level: Optional[str]) -> int:
    """A role's risk ceiling. Unknown or missing grants nothing (fails closed)."""
    if level in RISK_LEVELS:
        return RISK_LEVELS.index(level)
    return -1


@dataclass(frozen=True)
class AccessDenial:
    reason: str
    source: str


def _role_matches_tool(role: dict, tool: dict) -> bool:
    servers = role.get("allowed_server_ids") or []
    if servers and tool.get("server_id") not in servers:
        return False
    tools = role.get("allowed_tools") or []
    if tools and not matches_any(tools, tool["server_slug"], tool["tool_name"]):
        return False
    return True


def tool_access_denial(agent_key: dict, roles: list[dict], tool: dict) -> Optional[AccessDenial]:
    slug, bare = tool["server_slug"], tool["tool_name"]
    name = exposed_name(slug, bare)

    blocked = agent_key.get("blocked_tools") or []
    if blocked and matches_any(blocked, slug, bare):
        return AccessDenial(f"Agent key blocks tool: {name}", SOURCE_TOOL_ACL)

    allowed = agent_key.get("allowed_tools") or []
    if allowed and not matches_any(allowed, slug, bare):
        return AccessDenial(f"Agent key does not allow tool: {name}", SOURCE_TOOL_ACL)

    servers = agent_key.get("allowed_server_ids") or []
    if servers and tool.get("server_id") not in servers:
        return AccessDenial(
            f"Agent key does not allow the server hosting tool: {name}", SOURCE_TOOL_ACL
        )

    if not roles:
        return None

    rank = risk_rank(tool.get("risk_level"))
    matched = [r for r in roles if _role_matches_tool(r, tool)]
    if any(rank <= ceiling_rank(r.get("max_risk_level")) for r in matched):
        return None
    if matched:
        best = max((r.get("max_risk_level") for r in matched), key=ceiling_rank)
        ceiling = best if ceiling_rank(best) >= 0 else "no risk level"
        return AccessDenial(
            f"Tool {name} is {tool.get('risk_level')} risk; "
            f"this key's tool roles allow up to {ceiling}",
            SOURCE_TOOL_ROLE,
        )
    return AccessDenial(f"No tool role of this key grants tool: {name}", SOURCE_TOOL_ROLE)


def reachable(agent_key: dict, roles: list[dict], tool: dict) -> bool:
    return tool_access_denial(agent_key, roles, tool) is None
