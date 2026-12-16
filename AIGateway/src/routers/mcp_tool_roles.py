"""Tool roles for agent keys: named sets of MCP tools an agent may call, with
a risk ceiling. Admins manage them; any member can list them."""

from typing import Any

from fastapi import APIRouter, HTTPException, Request, status
from sqlalchemy.exc import IntegrityError

from crud.mcp_tool_roles import (
    create_tool_role,
    delete_tool_role,
    get_tool_role,
    list_tool_roles,
    update_tool_role,
)
from services.mcp_tool_access import RISK_LEVELS
from utils.auth import get_org_id, get_user_id, require_admin
from utils.mcp_validation import validated_server_ids
from utils.notifications import config_event, notify_config_change

router = APIRouter(prefix="/mcp/tool-roles", tags=["mcp-tool-roles"])

MAX_NAME_LENGTH = 255
MAX_DESCRIPTION_LENGTH = 1000
MAX_TOOL_NAME_LENGTH = 255
MAX_ALLOWED_TOOLS = 500


def _bad_request(detail: str) -> HTTPException:
    return HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=detail)


def _validated_name(value: Any) -> str:
    if not isinstance(value, str) or not value.strip():
        raise _bad_request("name is required")
    name = value.strip()
    if len(name) > MAX_NAME_LENGTH:
        raise _bad_request(f"name must be {MAX_NAME_LENGTH} characters or fewer")
    return name


def _validated_description(value: Any) -> Any:
    if value is None:
        return None
    if not isinstance(value, str):
        raise _bad_request("description must be a string")
    if len(value) > MAX_DESCRIPTION_LENGTH:
        raise _bad_request(f"description must be {MAX_DESCRIPTION_LENGTH} characters or fewer")
    return value


def _validated_risk_level(value: Any) -> str:
    if not isinstance(value, str) or value not in RISK_LEVELS:
        raise _bad_request("max_risk_level must be one of: " + ", ".join(RISK_LEVELS))
    return value


def _validated_tools(value: Any) -> list[str]:
    if not isinstance(value, list):
        raise _bad_request("allowed_tools must be an array")
    if not all(isinstance(t, str) and 1 <= len(t) <= MAX_TOOL_NAME_LENGTH for t in value):
        raise _bad_request(
            f"allowed_tools must be an array of strings of 1 to {MAX_TOOL_NAME_LENGTH} characters"
        )
    tools = list(dict.fromkeys(value))
    if len(tools) > MAX_ALLOWED_TOOLS:
        raise _bad_request(f"allowed_tools can hold at most {MAX_ALLOWED_TOOLS} entries")
    return tools


async def _validated_body(
    request: Request, org_id: int, stored_server_ids: frozenset[int] | None = None
) -> dict[str, Any]:
    """The role fields from a POST (stored_server_ids None: max_risk_level
    required) or a PATCH (only the fields sent)."""
    body = await request.json()
    if not isinstance(body, dict):
        raise _bad_request("Request body must be an object")
    creating = stored_server_ids is None
    data: dict[str, Any] = {}
    if creating or "name" in body:
        data["name"] = _validated_name(body.get("name"))
    if "description" in body:
        data["description"] = _validated_description(body["description"])
    if creating or "max_risk_level" in body:
        data["max_risk_level"] = _validated_risk_level(body.get("max_risk_level"))
    if "allowed_server_ids" in body:
        ids = body["allowed_server_ids"]
        data["allowed_server_ids"] = (
            [] if ids is None
            else await validated_server_ids(org_id, ids, stored_server_ids or frozenset())
        )
    if "allowed_tools" in body:
        tools = body["allowed_tools"]
        data["allowed_tools"] = [] if tools is None else _validated_tools(tools)
    return data


def _duplicate_name(name: str) -> HTTPException:
    return HTTPException(
        status_code=status.HTTP_409_CONFLICT,
        detail=f"A tool role named '{name}' already exists",
    )


@router.get("", status_code=status.HTTP_200_OK)
async def list_roles(request: Request):
    return {"status": "success", "data": await list_tool_roles(get_org_id(request))}


@router.get("/{role_id}", status_code=status.HTTP_200_OK)
async def get_role(role_id: int, request: Request):
    require_admin(request)
    role = await get_tool_role(get_org_id(request), role_id)
    if role is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Tool role not found")
    return {"status": "success", "data": role}


@router.post("", status_code=status.HTTP_201_CREATED)
async def create_role(request: Request):
    require_admin(request)
    org_id = get_org_id(request)
    user_id = get_user_id(request)

    data = await _validated_body(request, org_id)
    data["created_by"] = user_id
    try:
        role = await create_tool_role(org_id, data)
    except IntegrityError:
        raise _duplicate_name(data["name"])

    await notify_config_change(
        organization_id=org_id,
        changed_by_user_id=user_id,
        event=config_event("mcp_tool_role", "created", role["name"], role["id"]),
    )
    return {"status": "success", "data": role}


@router.patch("/{role_id}", status_code=status.HTTP_200_OK)
async def update_role(role_id: int, request: Request):
    require_admin(request)
    org_id = get_org_id(request)
    user_id = get_user_id(request)

    current = await get_tool_role(org_id, role_id)
    if current is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Tool role not found")
    data = await _validated_body(
        request, org_id, frozenset(current.get("allowed_server_ids") or [])
    )
    if not data:
        raise _bad_request("No fields to update")
    try:
        role = await update_tool_role(org_id, role_id, data)
    except IntegrityError:
        raise _duplicate_name(data["name"])
    if role is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Tool role not found")

    await notify_config_change(
        organization_id=org_id,
        changed_by_user_id=user_id,
        event=config_event("mcp_tool_role", "updated", role["name"], role_id),
    )
    return {"status": "success", "data": role}


@router.delete("/{role_id}", status_code=status.HTTP_200_OK)
async def delete_role(role_id: int, request: Request):
    require_admin(request)
    org_id = get_org_id(request)
    user_id = get_user_id(request)

    deleted = await delete_tool_role(org_id, role_id)
    if deleted is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Tool role not found")

    await notify_config_change(
        organization_id=org_id,
        changed_by_user_id=user_id,
        event=config_event("mcp_tool_role", "deleted", deleted["name"], role_id),
    )
    # The keys that lost the role: one left with none has no ceiling again.
    return {"deleted": True, "agent_keys": deleted["agent_keys"]}
