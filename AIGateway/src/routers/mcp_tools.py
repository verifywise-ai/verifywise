import logging
from typing import Any

from fastapi import APIRouter, HTTPException, Request, status
from fastapi.responses import JSONResponse

from crud.mcp_tool_definitions import StaleOffer, ToolNotFound, decide_definitions
from crud.mcp_tools import get_all_tools, get_tools_by_server, update_tool
from services.mcp_tool_access import RISK_LEVELS
from services.mcp_tool_definitions import APPROVED, CHANGED, NEW, definition_block
from services.mcp_tool_names import exposed_name
from utils.auth import get_org_id, get_role, get_user_id, require_admin
from utils.notifications import config_event, notify_config_change

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/mcp/tools", tags=["mcp-tools"])

VALID_RISK_LEVELS = RISK_LEVELS

MAX_ID = 2**31 - 1  # ids are PostgreSQL integers


def _is_admin(request: Request) -> bool:
    return get_role(request) == "Admin"


def _present(tool: dict, is_admin: bool) -> dict:
    """A listed tool with its review fields. Only Admins get the definitions: the
    offered one is text from the server that nobody has accepted yet.
    accepted_at_upgrade: approved by migration a0027, not by a person."""
    out = dict(tool)
    if not is_admin:
        out.pop("approved_definition", None)
        out.pop("offered_definition", None)
    from_upgrade = bool(out.pop("from_upgrade", False))
    out["accepted_at_upgrade"] = from_upgrade and tool.get("review_state") == APPROVED
    active = bool(tool.get("is_active"))
    out["available"] = active and definition_block(tool) is None
    out["needs_review"] = active and tool.get("review_state") in (NEW, CHANGED)
    return out


async def json_object(request: Request) -> dict:
    """The JSON object in the body, or 400."""
    try:
        body = await request.json()
    except ValueError:
        body = None
    if not isinstance(body, dict):
        raise HTTPException(status.HTTP_400_BAD_REQUEST, detail="The body must be a JSON object")
    return body


def reviewed_hash(body: dict) -> str:
    """The hash of the definition the Admin reviewed, or 400."""
    value = body.get("offered_hash")
    if not isinstance(value, str) or not value:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, detail="offered_hash is required")
    return value


def stale_offer_response(error: StaleOffer) -> JSONResponse:
    return JSONResponse(
        status_code=status.HTTP_409_CONFLICT,
        content={
            "detail": "The definition changed. Reload and review it again",
            "tools": error.tool_names,
        },
    )


def _governance_fields(body: dict) -> dict[str, Any]:
    """risk_level and requires_approval from the body, those that are given."""
    risk_level = body.get("risk_level")
    if risk_level is not None and risk_level not in VALID_RISK_LEVELS:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Invalid risk_level. Must be one of: {', '.join(VALID_RISK_LEVELS)}",
        )

    requires_approval = body.get("requires_approval")
    if requires_approval is not None and not isinstance(requires_approval, bool):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="requires_approval must be a boolean",
        )

    fields = {"risk_level": risk_level, "requires_approval": requires_approval}
    return {field: value for field, value in fields.items() if value is not None}


# ---------------------------------------------------------------------------
# GET /mcp/tools/
# ---------------------------------------------------------------------------

@router.get("", status_code=status.HTTP_200_OK)
async def list_tools(request: Request) -> Any:
    """List all active tools for the organization, also those that wait for review.

    agent_name is the name agents see and call (server-prefixed, shortened
    when long), so the UI never re-implements the naming rule."""
    org_id = get_org_id(request)

    is_admin = _is_admin(request)

    tools = await get_all_tools(org_id, with_definitions=is_admin)
    return {
        "tools": [
            {
                **_present(t, is_admin),
                "agent_name": exposed_name(t["server_slug"], t["tool_name"]),
            }
            for t in tools
        ]
    }


# ---------------------------------------------------------------------------
# GET /mcp/tools/server/{server_id}
# ---------------------------------------------------------------------------

@router.get("/server/{server_id}", status_code=status.HTTP_200_OK)
async def list_tools_by_server(server_id: int, request: Request) -> Any:
    """List all tools for a specific MCP server."""
    org_id = get_org_id(request)

    is_admin = _is_admin(request)

    tools = await get_tools_by_server(org_id, server_id, with_definitions=is_admin)
    return {"tools": [_present(t, is_admin) for t in tools]}


# ---------------------------------------------------------------------------
# PATCH /mcp/tools/{tool_id}
# ---------------------------------------------------------------------------

@router.patch("/{tool_id}", status_code=status.HTTP_200_OK)
async def patch_tool(tool_id: int, request: Request) -> Any:
    """Update governance fields (risk_level, requires_approval) for a tool. Admin only."""
    require_admin(request)

    org_id = get_org_id(request)
    body: dict = await request.json()

    # Only pass allowed fields to the CRUD layer
    data = _governance_fields(body)

    updated = await update_tool(org_id, tool_id, data)
    if not updated:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Tool not found",
        )

    return {"tool": updated}


# ---------------------------------------------------------------------------
# POST /mcp/tools/{tool_id}/approve-definition and /reject-definition
# ---------------------------------------------------------------------------

async def _decide(tool_id: int, request: Request, *, approve: bool) -> Any:
    require_admin(request)
    if not 0 < tool_id <= MAX_ID:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Tool not found")

    org_id = get_org_id(request)
    user_id = get_user_id(request)
    body = await json_object(request)
    decision = {"tool_id": tool_id, "offered_hash": reviewed_hash(body)}

    try:
        [tool] = await decide_definitions(
            org_id,
            user_id,
            [decision],
            approve=approve,
            overrides=_governance_fields(body) if approve else None,
        )
    except ToolNotFound:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Tool not found")
    except StaleOffer as error:
        return stale_offer_response(error)

    action = "definition_approved" if approve else "definition_rejected"
    await notify_config_change(
        org_id,
        user_id,
        config_event("mcp_tool", action, tool["tool_name"], tool_id),
    )
    return {"tool": tool}


@router.post("/{tool_id}/approve-definition", status_code=status.HTTP_200_OK)
async def approve_tool_definition(tool_id: int, request: Request) -> Any:
    """Approve the definition the tool offers now, optionally with its risk_level
    and requires_approval. Admin only. 409 when it is not the reviewed one."""
    return await _decide(tool_id, request, approve=True)


@router.post("/{tool_id}/reject-definition", status_code=status.HTTP_200_OK)
async def reject_tool_definition(tool_id: int, request: Request) -> Any:
    """Refuse the definition the tool offers now, which blocks the tool. Admin only.
    409 when it is not the reviewed one."""
    return await _decide(tool_id, request, approve=False)
