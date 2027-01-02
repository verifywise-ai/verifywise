import re
import logging
from datetime import datetime, timezone
from fastapi import APIRouter, HTTPException, Request
from sqlalchemy.exc import IntegrityError
from typing import Any, Optional

from utils.auth import get_org_id, get_role, get_user_id, require_admin, require_admin_or_editor
from utils.mcp_credentials import (
    TOKEN_AUTH_TYPES,
    CredentialError,
    normalize_auth_config,
    public_auth_fields,
    same_origin,
    supplies_token_secret,
)
from services.mcp_proxy_service import (
    MANUAL_DISCOVERY_SECONDS,
    ON_SAVE_DISCOVERY_SECONDS,
    run_discovery,
)
from services.mcp_oauth_discovery import OAuthDiscoveryError, discover_token_endpoint
from services.mcp_tool_definitions import ALERT, HOLD, ON_TOOL_CHANGE
from utils.notifications import config_event, notify_config_change
from utils.outbound_client import check_outbound_url
from utils.safe_outbound_url import UnsafeOutboundUrlError
from crud.mcp_tool_definitions import StaleOffer, ToolNotFound, decide_definitions
from routers.mcp_tools import MAX_ID, json_object, reviewed_hash, stale_offer_response
import crud.mcp_servers as mcp_servers_crud

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/mcp/servers", tags=["mcp-servers"])

SLUG_PATTERN = re.compile(r"^[a-z0-9][a-z0-9-]*$")


def _validate_slug(slug: str) -> None:
    if not SLUG_PATTERN.match(slug):
        raise HTTPException(
            status_code=400,
            detail=(
                "Invalid slug. Must start with a lowercase letter or digit and "
                "contain only lowercase letters, digits, and hyphens."
            ),
        )


SKIPPED = {"status": "skipped", "tools_discovered": 0, "changes": None, "review": None, "error": None}

# Only an approved server is discovered and serves tools to agents.
APPROVED = "active"
REVIEW_NOTES_MAX = 1000
APPROVAL_FIELDS = (
    "approval_status", "submitted_by", "submitted_at", "reviewed_by", "reviewed_at", "review_notes",
)


def _check_on_tool_change(body: dict) -> None:
    if "on_tool_change" in body and body["on_tool_change"] not in ON_TOOL_CHANGE:
        raise HTTPException(
            status_code=400,
            detail=f"Invalid on_tool_change. Must be one of: {', '.join(ON_TOOL_CHANGE)}",
        )


_ON_TOOL_CHANGE_LABELS = {HOLD: "hold until approved", ALERT: "alert and keep the approved version"}


def _tool_change_mode_event(server_id: int, name: Optional[str], old_mode: str, new_mode: str) -> dict:
    """Config-change event for a switch of on_tool_change. The backend turns
    action 'tool_change_mode_changed' with oldMode and newMode into readable text."""
    labels = _ON_TOOL_CHANGE_LABELS
    return {
        **config_event(
            "mcp_server",
            "tool_change_mode_changed",
            name,
            server_id,
            detail=f"When a tool changes: {labels[old_mode]} to {labels[new_mode]}",
        ),
        "oldMode": old_mode,
        "newMode": new_mode,
    }


def _viewer(request: Request) -> dict:
    """Read scope for GET: Admins see every server; other roles see approved
    servers and their own submissions (spec section 4)."""
    return {"viewer_id": get_user_id(request), "is_admin": get_role(request) == "Admin"}


def _present(server: dict, request: Request) -> dict:
    """Response shape: never auth_config; a masked hint for Admins only."""
    out = {k: v for k, v in server.items() if k != "auth_config"}
    try:
        out.update(
            public_auth_fields(
                server.get("auth_type") or "none",
                server.get("auth_config") or {},
                get_role(request) == "Admin",
            )
        )
    except Exception:
        # e.g. a secret that can no longer be decrypted after a key change.
        logger.warning("Skipped the masked auth hint for MCP server %s: stored value unreadable", server.get("id"))
    return out


def _normalized(auth_type: str, incoming, stored) -> dict:
    try:
        return normalize_auth_config(auth_type, incoming, stored)
    except CredentialError as e:
        raise HTTPException(status_code=400, detail=str(e))


@router.get("")
async def list_mcp_servers(request: Request) -> Any:

    org_id = get_org_id(request)

    servers = await mcp_servers_crud.get_all_mcp_servers(org_id, **_viewer(request))
    return {"servers": [_present(s, request) for s in servers]}


@router.post("/discover-oauth")
async def discover_oauth(request: Request) -> Any:
    """Find the OAuth token URL for a server address (no secret is sent)."""
    require_admin_or_editor(request)
    body = await request.json()
    url = body.get("url") if isinstance(body, dict) else None
    if not isinstance(url, str) or not url.strip():
        raise HTTPException(status_code=400, detail="URL is required")
    try:
        return await discover_token_endpoint(url.strip())
    except OAuthDiscoveryError as e:
        raise HTTPException(status_code=400, detail=str(e))


@router.get("/{server_id}")
async def get_mcp_server(server_id: int, request: Request) -> Any:

    org_id = get_org_id(request)

    server = await mcp_servers_crud.get_mcp_server(org_id, server_id, **_viewer(request))
    if not server:
        raise HTTPException(status_code=404, detail="MCP server not found")

    return {"server": _present(server, request)}


async def _safe_url(raw: Any) -> str:
    try:
        return await check_outbound_url(raw)
    except UnsafeOutboundUrlError as e:
        raise HTTPException(status_code=400, detail=str(e))


async def _validated_new_server(request: Request) -> dict:
    """The body of a new server, checked and with its secret encrypted. The
    approval fields are set by the caller, never taken from the body."""
    body: dict = await request.json()

    name: Optional[str] = body.get("name")
    if not name:
        raise HTTPException(status_code=400, detail="name is required")

    slug: Optional[str] = body.get("slug")
    if not slug:
        raise HTTPException(status_code=400, detail="slug is required")
    _validate_slug(slug)

    if not body.get("url"):
        raise HTTPException(status_code=400, detail="url is required")
    body["url"] = await _safe_url(body["url"])

    auth_type = body.get("auth_type") or "none"
    body["auth_type"] = auth_type
    body["auth_config"] = _normalized(auth_type, body.get("auth_config"), None)
    for field in APPROVAL_FIELDS:
        body.pop(field, None)
    return body


async def _insert_server(org_id: int, body: dict) -> dict:
    try:
        server = await mcp_servers_crud.create_mcp_server(org_id, body)
    except Exception as e:
        if isinstance(e, IntegrityError):
            raise HTTPException(status_code=409, detail=f"Slug '{body.get('slug')}' already exists")
        raise HTTPException(status_code=500, detail="Failed to create MCP server")
    if not server:
        raise HTTPException(status_code=500, detail="Failed to create MCP server")
    return server


@router.post("")
async def create_mcp_server(request: Request) -> Any:
    """An Admin adds a server: approved at once."""
    require_admin(request)

    org_id = get_org_id(request)
    user_id = get_user_id(request)

    body = await _validated_new_server(request)
    _check_on_tool_change(body)
    body["created_by"] = user_id
    body["approval_status"] = APPROVED
    server = await _insert_server(org_id, body)

    await notify_config_change(
        org_id,
        user_id,
        config_event(
            "mcp_server",
            "created",
            server.get("name"),
            server["id"],
            detail=f"When a tool changes: {_ON_TOOL_CHANGE_LABELS[body.get('on_tool_change') or HOLD]}",
        ),
    )

    discovery = SKIPPED
    if server.get("is_active", True):
        discovery = await run_discovery(
            org_id, server, ON_SAVE_DISCOVERY_SECONDS, actor_user_id=user_id
        )
    server = await mcp_servers_crud.get_mcp_server(org_id, server["id"]) or server
    return {"server": _present(server, request), "discovery": discovery}


@router.post("/submissions")
async def submit_mcp_server(request: Request) -> Any:
    """An Editor (or Admin) submits a server for review. It is not discovered,
    listed to agents or callable until an Admin approves it."""
    require_admin_or_editor(request)

    org_id = get_org_id(request)
    user_id = get_user_id(request)

    body = await _validated_new_server(request)
    # Only an Admin may choose the weaker mode, so a submission starts on hold.
    body.pop("on_tool_change", None)
    body["created_by"] = user_id
    body["approval_status"] = "pending_review"
    body["submitted_by"] = user_id
    body["submitted_at"] = datetime.now(timezone.utc)
    server = await _insert_server(org_id, body)

    await notify_config_change(
        org_id,
        user_id,
        config_event("mcp_server", "submitted", server.get("name"), server["id"]),
    )

    server = await mcp_servers_crud.get_mcp_server(org_id, server["id"]) or server
    return {"server": _present(server, request)}


@router.delete("/submissions/{server_id}")
async def withdraw_mcp_server_submission(server_id: int, request: Request) -> Any:
    """The submitter takes back a submission while it waits for review. A
    rejected one stays until an Admin deletes it."""
    require_admin_or_editor(request)

    org_id = get_org_id(request)
    user_id = get_user_id(request)

    withdrawn = await mcp_servers_crud.withdraw_submission(org_id, server_id, user_id)
    if not withdrawn:
        raise HTTPException(status_code=404, detail="Pending submission not found")

    await notify_config_change(
        org_id,
        user_id,
        config_event("mcp_server", "withdrawn", withdrawn.get("name"), server_id),
    )
    return {"deleted": True, "server_id": server_id}


async def _reviewable(org_id: int, server_id: int, refused_from: str, message: str) -> dict:
    existing = await mcp_servers_crud.get_mcp_server(org_id, server_id)
    if not existing:
        raise HTTPException(status_code=404, detail="MCP server not found")
    if existing.get("approval_status") == refused_from:
        raise HTTPException(status_code=409, detail=message)
    return existing


async def _set_approval(
    org_id: int, server_id: int, status: str, reviewer_id: int, notes: Optional[str]
) -> dict:
    updated = await mcp_servers_crud.set_server_approval(org_id, server_id, status, reviewer_id, notes)
    if not updated:
        # Another Admin reviewed it in the meantime, or it was deleted.
        raise HTTPException(status_code=409, detail="This server was changed by someone else. Reload and try again.")
    return updated


@router.post("/{server_id}/approve")
async def approve_mcp_server(server_id: int, request: Request) -> Any:
    """Approve a pending or rejected server; it is then discovered as a new one."""
    require_admin(request)

    org_id = get_org_id(request)
    user_id = get_user_id(request)

    await _reviewable(org_id, server_id, APPROVED, "This server is already approved")
    updated = await _set_approval(org_id, server_id, APPROVED, user_id, None)

    await notify_config_change(
        org_id,
        user_id,
        config_event("mcp_server", "approved", updated.get("name"), server_id),
    )

    discovery = SKIPPED
    if updated.get("is_active", True):
        discovery = await run_discovery(
            org_id, updated, ON_SAVE_DISCOVERY_SECONDS, actor_user_id=user_id
        )
    updated = await mcp_servers_crud.get_mcp_server(org_id, server_id) or updated
    return {"server": _present(updated, request), "discovery": discovery}


async def _review_notes(request: Request) -> Optional[str]:
    try:
        body = await request.json()
    except Exception:
        body = None  # no body: notes are optional
    notes = body.get("notes") if isinstance(body, dict) else None
    if notes is None:
        return None
    if not isinstance(notes, str):
        raise HTTPException(status_code=400, detail="notes must be text")
    notes = notes.strip()
    if len(notes) > REVIEW_NOTES_MAX:
        raise HTTPException(status_code=400, detail=f"notes must be at most {REVIEW_NOTES_MAX} characters")
    return notes or None


@router.post("/{server_id}/reject")
async def reject_mcp_server(server_id: int, request: Request) -> Any:
    """Reject a pending server, or take an approved one out of use at once."""
    require_admin(request)

    org_id = get_org_id(request)
    user_id = get_user_id(request)

    notes = await _review_notes(request)
    await _reviewable(org_id, server_id, "rejected", "This server is already rejected")
    updated = await _set_approval(org_id, server_id, "rejected", user_id, notes)

    await notify_config_change(
        org_id,
        user_id,
        config_event("mcp_server", "rejected", updated.get("name"), server_id),
    )

    updated = await mcp_servers_crud.get_mcp_server(org_id, server_id) or updated
    return {"server": _present(updated, request)}


@router.patch("/{server_id}")
async def update_mcp_server(server_id: int, request: Request) -> Any:
    require_admin(request)

    org_id = get_org_id(request)
    user_id = get_user_id(request)

    body: dict = await request.json()

    slug: Optional[str] = body.get("slug")
    if slug is not None:
        _validate_slug(slug)

    _check_on_tool_change(body)

    if "url" in body:
        body["url"] = await _safe_url(body["url"])

    existing = await mcp_servers_crud.get_mcp_server(org_id, server_id)
    if not existing:
        raise HTTPException(status_code=404, detail="MCP server not found")

    old_slug = existing.get("slug") or ""
    if slug is not None and slug != old_slug:
        # Prefixed list entries would silently stop matching under a new slug.
        names = await mcp_servers_crud.prefixed_references(org_id, old_slug)
        if names:
            raise HTTPException(
                status_code=409,
                detail=f"Tool lists still name tools as '{old_slug}-…': {', '.join(names)}. Update them first.",
            )

    old_type = existing.get("auth_type") or "none"
    new_type = body.get("auth_type") or old_type
    if (
        new_type == old_type
        and new_type in TOKEN_AUTH_TYPES
        and "url" in body
        and not same_origin(body["url"], existing.get("url") or "")
        and not supplies_token_secret(new_type, body.get("auth_config"))
    ):
        # The stored secret would mint a token that is then sent to the new host.
        raise HTTPException(
            status_code=400,
            detail="Enter the secret again: the server address now points to a different host",
        )
    auth_changed = new_type != old_type
    if "auth_config" in body or new_type != old_type:
        stored = existing.get("auth_config") if new_type == old_type else None
        body["auth_type"] = new_type
        body["auth_config"] = _normalized(new_type, body.get("auth_config"), stored)
        # A resubmitted, unchanged config (e.g. a rename) must not re-run discovery.
        auth_changed = auth_changed or body["auth_config"] != (existing.get("auth_config") or {})

    connection_changed = (
        ("url" in body and body["url"] != existing.get("url")) or auth_changed
    )
    enabling = body.get("is_active") is True and not existing.get("is_active")

    try:
        updated = await mcp_servers_crud.update_mcp_server(org_id, server_id, body)
    except IntegrityError:
        # UNIQUE (organization_id, slug): another server already has it.
        raise HTTPException(status_code=409, detail=f"Slug '{slug}' already exists")
    if not updated:
        raise HTTPException(status_code=500, detail="Failed to update MCP server")

    old_mode = existing.get("on_tool_change") or HOLD
    new_mode = body.get("on_tool_change", old_mode)
    mode_changed = new_mode != old_mode
    if not mode_changed or body.keys() - {"on_tool_change"}:
        await notify_config_change(
            org_id,
            user_id,
            config_event("mcp_server", "updated", updated.get("name"), server_id),
        )
    if mode_changed:
        # The mode decides whether a changed tool is held, so Admins get a
        # notice of its own for it.
        await notify_config_change(
            org_id,
            user_id,
            _tool_change_mode_event(server_id, updated.get("name"), old_mode, new_mode),
        )

    discovery = SKIPPED
    if (
        updated.get("is_active")
        and updated.get("approval_status") == APPROVED
        and (connection_changed or enabling)
    ):
        discovery = await run_discovery(
            org_id, updated, ON_SAVE_DISCOVERY_SECONDS, actor_user_id=user_id
        )
    updated = await mcp_servers_crud.get_mcp_server(org_id, server_id) or updated
    return {"server": _present(updated, request), "discovery": discovery}


@router.delete("/{server_id}")
async def delete_mcp_server(server_id: int, request: Request) -> Any:
    require_admin(request)

    org_id = get_org_id(request)
    user_id = get_user_id(request)

    existing = await mcp_servers_crud.get_mcp_server(org_id, server_id)
    if not existing:
        raise HTTPException(status_code=404, detail="MCP server not found")

    deleted = await mcp_servers_crud.delete_mcp_server(org_id, server_id)
    if not deleted:
        raise HTTPException(status_code=500, detail="Failed to delete MCP server")

    await notify_config_change(
        org_id,
        user_id,
        config_event("mcp_server", "deleted", existing.get("name"), server_id),
    )

    return {"deleted": True, "server_id": server_id}


@router.post("/{server_id}/discover")
async def discover_server_tools(server_id: int, request: Request) -> Any:
    """Trigger tool discovery for a registered MCP server."""
    require_admin(request)

    org_id = get_org_id(request)

    server = await mcp_servers_crud.get_mcp_server(org_id, server_id)
    if not server:
        raise HTTPException(status_code=404, detail="MCP server not found")
    if server.get("approval_status") != APPROVED:
        raise HTTPException(status_code=409, detail="This server is not approved")

    result = await run_discovery(
        org_id, server, MANUAL_DISCOVERY_SECONDS, actor_user_id=get_user_id(request)
    )
    if result["status"] != "success":
        raise HTTPException(status_code=502, detail=result["error"])
    return {
        "status": "success",
        "tools_discovered": result["tools_discovered"],
        "changes": result["changes"],
        "review": result["review"],
    }


def _reviewed_tools(body: dict) -> list[dict]:
    """The reviewed tools from the body, each once, or 400."""
    tools = body.get("tools")
    if not isinstance(tools, list) or not tools:
        raise HTTPException(status_code=400, detail="tools must be a list with at least one tool")
    decisions: dict[int, dict] = {}
    for tool in tools:
        if not isinstance(tool, dict):
            raise HTTPException(status_code=400, detail="Each tool needs tool_id and offered_hash")
        tool_id = tool.get("tool_id")
        if type(tool_id) is not int or not 0 < tool_id <= MAX_ID:
            raise HTTPException(status_code=400, detail="tool_id must be a tool's id")
        if tool_id in decisions:
            raise HTTPException(status_code=400, detail=f"Tool {tool_id} is listed twice")
        decisions[tool_id] = {"tool_id": tool_id, "offered_hash": reviewed_hash(tool)}
    return list(decisions.values())


@router.post("/{server_id}/approve-definitions")
async def approve_server_definitions(server_id: int, request: Request) -> Any:
    """Approve the offered definitions of several tools of a server, all or none.
    409 names the tools whose definition is not the reviewed one."""
    require_admin(request)

    org_id = get_org_id(request)
    user_id = get_user_id(request)
    decisions = _reviewed_tools(await json_object(request))

    server = await mcp_servers_crud.get_mcp_server(org_id, server_id)
    if not server:
        raise HTTPException(status_code=404, detail="MCP server not found")

    try:
        tools = await decide_definitions(
            org_id, user_id, decisions, approve=True, server_id=server_id
        )
    except ToolNotFound:
        raise HTTPException(status_code=404, detail="Tool not found")
    except StaleOffer as error:
        return stale_offer_response(error)

    # One notice for the whole review; the Agent Control log names every tool.
    detail = "1 tool definition" if len(tools) == 1 else f"{len(tools)} tool definitions"
    await notify_config_change(
        org_id,
        user_id,
        config_event("mcp_server", "definitions_approved", server["name"], server_id, detail=detail),
    )
    return {"tools": tools}
