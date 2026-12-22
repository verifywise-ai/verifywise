"""
MCP tool definitions: what is compared, how it is hashed, and what state a tool is in.

Pure logic, no database and no network. Definitions come from the MCP server as
sent, so nothing here assumes a field has the right type.
"""

import hashlib
import json
from urllib.parse import urlsplit

COMPARED_FIELDS = ("name", "title", "description", "inputSchema", "outputSchema", "annotations")
APPROVED, CHANGED, NEW, REJECTED = "approved", "changed", "new", "rejected"
HOLD, ALERT = "hold", "alert"

# What one discovery accepts from a server. Above any of these it fails and the
# server's tools stay as they were.
MAX_TOOL_LIST_BYTES = 5 * 1024 * 1024  # the tools/list replies, all pages together
MAX_TOOLS_PER_SERVER = 1000
MAX_DEFINITION_BYTES = 256 * 1024  # the canonical form of one tool's definition
MAX_TOOL_NAME_LENGTH = 255  # the width of the tool_name columns
ON_TOOL_CHANGE = (HOLD, ALERT)

_EXAMPLE_HOSTS = ("example.com", "example.org", "example.net")
_EXAMPLE_SUFFIXES = (".example.com", ".example.org", ".example.net", ".example", ".invalid")


class ToolListError(ValueError):
    """The server's tool list cannot be used. The message is shown to Admins."""


def canonical_definition(tool: dict) -> dict:
    """The compared fields of a tool, absent ones as None."""
    return {field: tool.get(field) for field in COMPARED_FIELDS}


def _sort_required(value, key=None):
    """Sort string lists under a "required" key; their order has no meaning."""
    if isinstance(value, dict):
        return {k: _sort_required(v, k) for k, v in value.items()}
    if isinstance(value, list):
        if key == "required" and all(isinstance(item, str) for item in value):
            return sorted(value)
        return [_sort_required(item) for item in value]
    return value


def _canonical_json(value) -> str:
    return json.dumps(
        _sort_required(value), sort_keys=True, separators=(",", ":"), ensure_ascii=False
    )


def canonical_bytes(definition: dict) -> bytes:
    """What the hash is computed over."""
    # surrogatepass: a server can send a lone surrogate, which plain UTF-8 refuses
    return _canonical_json(definition).encode("utf-8", "surrogatepass")


def definition_hash(definition: dict) -> str:
    return hashlib.sha256(canonical_bytes(definition)).hexdigest()


def changed_fields(old: dict | None, new: dict) -> list[str]:
    """Compared fields that differ, by the same rules as the hash."""
    if old is None:
        return list(COMPARED_FIELDS)
    # Each field is wrapped in its name so a "required" list is sorted as in the hash.
    return [
        field
        for field in COMPARED_FIELDS
        if _canonical_json({field: old.get(field)}) != _canonical_json({field: new.get(field)})
    ]


def matches_legacy(approved: dict, offered: dict) -> bool:
    """Compare with a definition stored before upgrade: description and input schema only.

    Empty string, empty object and missing count as equal here.
    """

    def normalized(definition: dict) -> str:
        return _canonical_json(
            {
                field: None if value in ("", {}) else value
                for field in ("description", "inputSchema")
                for value in (definition.get(field),)
            }
        )

    return normalized(approved) == normalized(offered)


def review_state(approved_hash: str | None, offered_hash: str, offered_decision: str | None) -> str:
    if approved_hash == offered_hash:
        return APPROVED
    if offered_decision == REJECTED:
        return REJECTED
    return NEW if approved_hash is None else CHANGED


def block_reason(state: str, hold_on_change: bool, on_tool_change: str) -> str | None:
    """None when the tool runs, otherwise "new", "changed" or "rejected"."""
    if state == APPROVED:
        return None
    if state == CHANGED and on_tool_change == ALERT and not hold_on_change:
        return None
    return state


def definition_block(tool: dict) -> str | None:
    """block_reason for a tool row joined with its server's on_tool_change.

    Fails closed: a row without its review state counts as new, and a missing
    hold flag or server mode counts as hold. Every query that feeds tools/list
    or tools/call must therefore select the review columns."""
    return block_reason(
        tool.get("review_state") or NEW,
        tool.get("hold_on_change", True),
        tool.get("on_tool_change", HOLD),
    )


def definition_refusal(tool: dict, monitor: bool) -> str | None:
    """Why a key may not run the tool, or None when it may.

    A monitor-only key still runs a blocked tool that has an approved
    definition, on that definition. One that was never approved is refused for
    every key."""
    block = definition_block(tool)
    if block and monitor and tool.get("approved_definition_id") is not None:
        return None
    return block


def owns_name(tool: dict) -> bool:
    """True when the tool runs or was approved before, so its exposed name is
    its own even while it is held. A blocked tool that was never approved owns
    none: it cannot take over a name another tool answers to."""
    return definition_block(tool) is None or tool.get("approved_definition_id") is not None


def short_hash(h: str | None) -> str:
    return "none" if h is None else h[:12]


def is_example_host(url: str) -> bool:
    """True for hosts reserved for documentation and examples."""
    try:
        host = urlsplit(url).hostname
    except ValueError:
        return False
    if not host:
        return False
    return host in _EXAMPLE_HOSTS or host.endswith(_EXAMPLE_SUFFIXES)
