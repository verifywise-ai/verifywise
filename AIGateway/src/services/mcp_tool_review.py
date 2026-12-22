"""
Decide what a tool discovery means for the review state of a server's tools.

Pure logic, no database: which definition each tool offers, which state follows,
which Agent Control log row a change needs, and what the caller is told. The
rows are read and written by ``crud/mcp_tool_definitions.py``; the order of the
steps is in ``mcp_proxy_service.store_discovered_tools``.
"""

import hashlib
import json
import math
import re
from dataclasses import dataclass
from typing import Any, Optional

from services.mcp_tool_definitions import (
    APPROVED,
    CHANGED,
    MAX_DEFINITION_BYTES,
    MAX_TOOL_NAME_LENGTH,
    NEW,
    REJECTED,
    ToolListError,
    canonical_bytes,
    canonical_definition,
    changed_fields,
    matches_legacy,
    short_hash,
)

TOOL_NEW = "tool_new"
TOOL_CHANGED = "tool_changed"
TOOL_RESTORED = "tool_restored"
TOOL_APPROVED = "tool_approved"
TOOL_REJECTED = "tool_rejected"
TOOL_REMOVED = "tool_removed"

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
    """The advertised tools, one per name. The last entry of a repeated name wins.
    Different names that would be stored as the same one are refused, and so is
    a list with a tool that has no name, a name too long or a definition too large."""
    offered: dict[str, Offered] = {}
    sent_names: dict[str, str] = {}
    for tool in tools:
        name = tool.get("name") if isinstance(tool, dict) else None
        if not isinstance(name, str) or not name:
            # Agents call a tool by its name, so it cannot be stored without one.
            raise ToolListError("The server lists a tool without a name")
        if len(name) > MAX_TOOL_NAME_LENGTH:
            raise ToolListError(
                f"The server lists a tool whose name is longer than {MAX_TOOL_NAME_LENGTH} characters"
            )
        stored_name = storable(name)
        if sent_names.setdefault(stored_name, name) != name:
            raise ValueError("The server offers two tools whose names cannot be told apart once stored")
        sent = canonical_definition(tool)
        encoded = canonical_bytes(sent)
        if len(encoded) > MAX_DEFINITION_BYTES:
            raise ToolListError(
                f"The definition of tool {stored_name[:200]} is larger than {MAX_DEFINITION_BYTES // 1024} KB"
            )
        # The same as definition_hash(sent), without encoding it twice.
        offered[stored_name] = Offered(hashlib.sha256(encoded).hexdigest(), storable(sent))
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


def tool_columns(definition: dict) -> tuple[str, dict]:
    """Description and input schema for the tool row, from the definition being
    approved. A description that is not text or a schema that is not an object is
    left empty there; the definition itself keeps what the server sent."""
    description = definition.get("description")
    schema = definition.get("inputSchema")
    return (
        description if isinstance(description, str) else "",
        schema if isinstance(schema, dict) else {},
    )


def is_unrecorded(row: dict) -> bool:
    """A tool row in use whose text was written without a definition (seeded data)."""
    return (
        row["review_state"] == APPROVED
        and row["approved_definition_id"] is None
        and row["offered_definition_id"] is None
        and row["has_text"]
    )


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


def removal_log_entry(tool: dict, server_name: str) -> dict:
    """The Agent Control log row for a tool the server stopped listing. ``tool``
    is a row of ``deactivate_missing_tools``."""
    return {
        "tool_name": tool["tool_name"],
        "status": TOOL_REMOVED,
        "summary": f"Tool no longer offered by {server_name}: {tool['tool_name']}",
        "metadata": {"tool_id": tool["id"], "state": tool["review_state"]},
    }


def decision_log_entry(
    *,
    approve: bool,
    tool_id: int,
    tool_name: str,
    offered_hash: str,
    approved_hash: Optional[str],
    actor_id: int,
    actor_name: str,
) -> dict:
    """The Agent Control log row for an Admin's decision on an offered definition.
    ``approved_hash`` is the one approved until now, None when there is none or it
    was accepted at the upgrade without a hash."""
    verb = "approved" if approve else "rejected"
    return {
        "tool_name": tool_name,
        "status": TOOL_APPROVED if approve else TOOL_REJECTED,
        "summary": f"Definition {verb} by {actor_name}: {tool_name} ({short_hash(offered_hash)})",
        "metadata": {
            "tool_id": tool_id,
            f"{verb}_hash": offered_hash,
            "previous_hash": approved_hash,
            "decided_by": actor_id,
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
