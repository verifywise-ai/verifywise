"""
Server-prefixed MCP tool names.

The MCP proxy exposes each upstream tool as ``<server slug>-<tool name>`` so two
servers can carry the same bare tool name. Names over MAX_TOOL_NAME characters
are shortened to ``<first 55 chars>_<first 8 hex of sha256(full name)>``.
Allow/block list entries may be bare (every server) or prefixed (one server).
"""

import hashlib
import logging

from utils.acl import matches_acl

logger = logging.getLogger("uvicorn")

SEPARATOR = "-"
MAX_TOOL_NAME = 64
_HASH_LEN = 8
_KEEP = MAX_TOOL_NAME - 1 - _HASH_LEN  # 55


def exposed_name(slug: str, tool_name: str) -> str:
    full = f"{slug}{SEPARATOR}{tool_name}"
    if len(full) <= MAX_TOOL_NAME:
        return full
    digest = hashlib.sha256(full.encode()).hexdigest()[:_HASH_LEN]
    return f"{full[:_KEEP]}_{digest}"


def entry_matches(entry: str, slug: str, tool_name: str) -> bool:
    """True when an allow/block entry names this tool, bare or server-prefixed."""
    if matches_acl(tool_name, [entry]):
        return True
    prefix = slug + SEPARATOR
    if entry.startswith(prefix):
        return matches_acl(tool_name, [entry[len(prefix):]])
    return False


def matches_any(entries: list[str], slug: str, tool_name: str) -> bool:
    return any(entry_matches(e, slug, tool_name) for e in entries)


def name_map(tools: list[dict]) -> dict[str, dict]:
    """Exposed name -> tool row. On a duplicate, the longer server_slug wins."""
    result: dict[str, dict] = {}
    for row in tools:
        name = exposed_name(row["server_slug"], row["tool_name"])
        existing = result.get(name)
        if existing is None:
            result[name] = row
            continue
        if len(row["server_slug"]) > len(existing["server_slug"]):
            winner, loser = row, existing
        else:
            winner, loser = existing, row
        logger.warning(
            "MCP tool name collision on '%s': servers %s and %s; using server %s",
            name,
            existing.get("server_id"),
            row.get("server_id"),
            winner.get("server_id"),
        )
        result[name] = winner
    return result
