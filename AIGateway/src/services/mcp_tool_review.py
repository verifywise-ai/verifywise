"""
Decide what a tool discovery means for the review state of a server's tools.

Pure logic, no database: which definition each tool offers, which state follows,
which Agent Control log row a change needs, and what the caller is told. The
rows are read and written by ``crud/mcp_tool_definitions.py``; the order of the
steps is in ``mcp_proxy_service.store_discovered_tools``.
"""

import json
import math
import re
from dataclasses import dataclass
from typing import Any, Optional

from services.mcp_tool_definitions import (
    APPROVED,
    CHANGED,
    NEW,
    REJECTED,
    canonical_definition,
    changed_fields,
    definition_hash,
    matches_legacy,
    short_hash,
)

TOOL_NEW = "tool_new"
TOOL_CHANGED = "tool_changed"
TOOL_RESTORED = "tool_restored"
TOOL_APPROVED = "tool_approved"

# The only fields stored for a tool that was accepted at the upgrade.
LEGACY_FIELDS = ("description", "inputSchema")

# Two definitions can have different hashes and still be stored alike, for
# example when only a character PostgreSQL cannot store differs.
NO_VISIBLE_DIFFERENCE = "no visible difference"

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


@dataclass(frozen=True)
class Offered:
    """One tool as the server offers it now."""

    hash: str  # over what the server sent
    definition: dict  # the copy that is stored


def offered_by_name(tools: list[dict]) -> dict[str, Offered]:
    """The advertised tools, one per name. The last entry of a repeated name wins."""
    offered: dict[str, Offered] = {}
    for tool in tools:
        name = tool.get("name", "")
        if not isinstance(name, str):
            # Agents call a tool by its name, so it cannot be stored without one.
            raise ValueError("The server offers a tool whose name is not text")
        sent = canonical_definition(tool)
        offered[storable(name)] = Offered(definition_hash(sent), storable(sent))
    return offered


def same_connection(server: dict, fetched_for: dict) -> bool:
    """Whether the server row still is what the tools were fetched with."""

    def key(source: dict) -> tuple:
        config = source.get("auth_config")
        if isinstance(config, str):
            config = json.loads(config)
        return (
            source.get("url"),
            source.get("auth_type") or "none",
            config or {},
            source.get("approval_status"),
        )

    return key(server) == key(fetched_for)


def tool_columns(definition: dict) -> tuple[str, Any]:
    """Description and input schema for the tool row, from an approved definition.
    The description column is text, so a value of another type is written as JSON."""
    description = definition.get("description")
    if description is None:
        description = ""
    elif not isinstance(description, str):
        description = json.dumps(description)
    schema = definition.get("inputSchema")
    return description, {} if schema is None else schema


def visible_changes(approved: Optional[dict], offered: dict, *, legacy: bool = False) -> list[str]:
    """Compared fields that differ between two stored definitions. For one that
    was accepted at the upgrade, only the fields that were stored then."""
    if legacy and approved is not None:
        return [
            field
            for field in LEGACY_FIELDS
            if not matches_legacy({field: approved.get(field)}, {field: offered.get(field)})
        ]
    return changed_fields(approved, offered)


def transition(
    old_state: Optional[str], old_hash: Optional[str], state: str, offered_hash: str
) -> Optional[str]:
    """The log status for this discovery of a tool, or None when it found nothing
    new. ``old_state`` is None for a tool seen for the first time."""
    if state == APPROVED:
        return None if old_state == APPROVED else TOOL_RESTORED
    if old_state == state and old_hash == offered_hash:
        return None
    return TOOL_NEW if state == NEW else TOOL_CHANGED


def log_entry(
    status: str,
    *,
    tool_id: int,
    tool_name: str,
    state: str,
    approved_hash: Optional[str],
    offered_hash: str,
    fields: list[str],
    held: bool = False,
    actor_name: str = "",
) -> dict:
    """An Agent Control log row. Names fields and hashes, never definition text."""
    offered = short_hash(offered_hash)
    if status == TOOL_APPROVED:
        summary = f"First approval by {actor_name}: {tool_name} ({offered})"
    elif status == TOOL_NEW:
        summary = f"New tool offered: {tool_name} ({offered})"
    elif status == TOOL_RESTORED:
        summary = f"Approved definition is back: {tool_name}"
    else:
        names = ", ".join(fields) or NO_VISIBLE_DIFFERENCE
        summary = f"Definition changed: {tool_name}: {names} ({short_hash(approved_hash)} -> {offered})"
        if state == REJECTED:
            summary += " rejected before"
        else:
            summary += " held" if held else " running on the approved definition"
    return {
        "tool_name": tool_name,
        "status": status,
        "summary": summary,
        "metadata": {
            "tool_id": tool_id,
            "approved_hash": approved_hash,
            "offered_hash": offered_hash,
            "changed_fields": fields,
            "state": state,
        },
    }


def count_changes(active_names: set[str], states: dict[str, str]) -> dict:
    """The counts the servers page shows. ``active_names`` are the tools in use
    before this discovery, ``states`` the state of every offered tool after it.

    A deactivated tool that comes back counts as added. Changed means the offered
    definition is not the approved one."""
    known = [state for name, state in states.items() if name in active_names]
    unchanged = known.count(APPROVED)
    return {
        "added": len(states) - len(known),
        "removed": len(active_names - states.keys()),
        "changed": len(known) - unchanged,
        "unchanged": unchanged,
    }


def new_review(baseline: bool = False) -> dict:
    """What a discovery reports. ``new``, ``changed``, ``rejected`` and
    ``restored`` name the tools for which this discovery found something, so a
    repeat leaves them empty; ``needs_review`` counts every offered tool that
    waits for a decision."""
    return {
        "baseline": baseline,
        "new": [],
        "changed": [],
        "rejected": [],
        "restored": [],
        "needs_review": 0,
        "to_announce": [],
    }


def add_to_review(
    review: dict, *, tool_name: str, state: str, status: Optional[str], held: bool, announce: bool
) -> None:
    """Add one compared tool. ``announce`` says that nobody has decided on the
    offered definition and no notice about it was sent."""
    if status == TOOL_RESTORED:
        review["restored"].append(tool_name)
    elif status is not None:
        review[state].append(tool_name)
    if state in (NEW, CHANGED):
        review["needs_review"] += 1
        if announce:
            review["to_announce"].append({"tool_name": tool_name, "state": state, "held": held})
