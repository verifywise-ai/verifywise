"""Request validation shared by the MCP CRUD routers."""

from typing import Any

from fastapi import HTTPException, status

from crud.mcp_servers import get_existing_server_ids


async def validated_server_ids(
    org_id: int, ids: Any, already_stored: frozenset[int] = frozenset()
) -> list[int]:
    """allowed_server_ids from a request: a list of this organization's MCP
    server ids (empty = every server). The proxy enforces the list, so an id
    that is not one of the organization's servers is refused rather than
    stored, where it would silently lock the agent out of its tools.

    already_stored (PATCH): ids the record already holds are accepted even when
    their server has since been deleted, so a client can send the list it
    read back with a change. Such an id still matches no server."""
    if not isinstance(ids, list):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="allowed_server_ids must be an array",
        )
    # bool is an int subclass: JSON true/false is not a server id.
    if not all(isinstance(i, int) and not isinstance(i, bool) for i in ids):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="allowed_server_ids must be an array of integers",
        )
    unique = list(dict.fromkeys(ids))
    to_check = [i for i in unique if i not in already_stored]
    unknown = sorted(set(to_check) - await get_existing_server_ids(org_id, to_check))
    if unknown:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"allowed_server_ids contains unknown MCP servers: {unknown}",
        )
    return unique
