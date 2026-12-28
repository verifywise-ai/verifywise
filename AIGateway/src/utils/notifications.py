"""
Notification callbacks — fires HTTP requests to the Express backend's
internal notification endpoint. Fire-and-forget via httpx.
"""

import asyncio
import logging
from typing import Any, Optional

import httpx

from config import settings

logger = logging.getLogger("uvicorn")

_NOTIFY_URL = f"{settings.express_backend_url}/api/internal/ai-gateway/notify"
_TIMEOUT = 5.0  # seconds

# Notifications sent in the background; kept here so they are not garbage
# collected before they finish.
_background: set[asyncio.Task] = set()


# Errors raised once the whole request may have reached the backend, while
# waiting for or reading its answer. An error while writing the request
# means the backend never got all of it, so nothing was sent.
_NO_ANSWER = (httpx.ReadTimeout, httpx.ReadError, httpx.RemoteProtocolError)


async def _send_notification(payload: dict[str, Any]) -> Optional[bool]:
    """POST a notification payload to Express. Never raises (failures are
    logged). True: the backend took it. False: it was not delivered (the
    backend could not be reached, or refused it with a 4xx). None: unknown,
    the request was sent but no answer came in time, or a 5xx came back,
    possibly from a proxy after the backend sent it; the backend sends the
    emails before it answers."""
    try:
        async with httpx.AsyncClient(timeout=_TIMEOUT) as client:
            resp = await client.post(
                _NOTIFY_URL,
                json=payload,
                headers={
                    "x-internal-key": settings.ai_gateway_internal_key,
                    "Content-Type": "application/json",
                },
            )
            if resp.status_code >= 400:
                logger.warning(
                    f"Notification callback returned {resp.status_code}: {resp.text[:200]}"
                )
                # A 4xx is a refusal before any work. A 5xx can come from a
                # proxy after the backend already sent it, so it is unknown.
                return False if resp.status_code < 500 else None
            return True
    except _NO_ANSWER as e:
        logger.warning(f"Notification callback got no answer (fire-and-forget): {e}")
        return None
    except Exception as e:
        # Everything else fails before the backend has the request: it can't
        # be reached, the URL or proxy is wrong, the payload can't be encoded.
        logger.warning(f"Notification callback failed (fire-and-forget): {e}")
        return False


def _send_in_background(payload: dict[str, Any]) -> None:
    task = asyncio.create_task(_send_notification(payload))
    _background.add(task)
    task.add_done_callback(_background.discard)


# Entity key -> (label shown to admins, frontend path, button label). The
# backend's notifyConfigChange turns a path into a full link with FRONTEND_URL.
_CONFIG_ENTITIES: dict[str, tuple[str, str, str]] = {
    "api_key": ("API key", "/ai-gateway/settings", "View settings"),
    "endpoint": ("Endpoint", "/ai-gateway/endpoints", "View endpoints"),
    "virtual_key": ("Virtual key", "/ai-gateway/virtual-keys", "View virtual keys"),
    "guardrail": ("Guardrail rule", "/ai-gateway/guardrails", "View guardrails"),
    "guardrail_settings": ("Guardrail settings", "/ai-gateway/guardrails", "View guardrails"),
    "guardrail_logs": ("Guardrail logs", "/ai-gateway/logs?tab=guardrails", "View logs"),
    "prompt": ("Prompt", "/ai-gateway/prompts", "View prompts"),
    "mcp_server": ("MCP server", "/ai-gateway/mcp/servers", "View MCP servers"),
    "mcp_tool": ("MCP tool", "/ai-gateway/mcp/tools", "View MCP tools"),
    "mcp_agent_key": ("Agent key", "/ai-gateway/mcp/agent-keys", "View agent keys"),
    "mcp_guardrail": ("Agent Control guardrail", "/ai-gateway/mcp/guardrails", "View guardrails"),
    "mcp_approval": ("Approval request", "/ai-gateway/mcp/approvals", "View approvals"),
    "mcp_tool_role": ("Tool role", "/ai-gateway/mcp/tool-roles", "View tool roles"),
}


# Changes that also email admins. Every config change gets an in-app notice;
# email is kept for changes that weaken or remove a control or change what the
# gateway can reach, and for MCP server submissions an Admin must review (and
# rejections), so routine edits and tool-call approval decisions do not flood
# admin inboxes.
_EMAIL_EVENTS: frozenset[tuple[str, str]] = frozenset({
    ("mcp_agent_key", "revoked"),
    ("mcp_agent_key", "deleted"),
    ("mcp_agent_key", "enforcement_mode_changed"),
    ("virtual_key", "revoked"),
    ("virtual_key", "deleted"),
    ("api_key", "created"),
    ("api_key", "deleted"),
    ("mcp_server", "created"),
    ("mcp_server", "deleted"),
    ("mcp_server", "submitted"),
    ("mcp_server", "rejected"),
    ("mcp_server", "tool_change_mode_changed"),
    ("guardrail", "deleted"),
    ("guardrail", "disabled"),
    ("mcp_guardrail", "deleted"),
    ("mcp_tool_role", "deleted"),
})


def config_event(
    entity: str,
    action: str,
    name: Optional[str] = None,
    entity_id: Any = None,
    detail: Optional[str] = None,
) -> dict[str, Any]:
    """Build a config-change event in the shape the backend's
    notifyConfigChange reads (entityType, entityName, action, actionUrl,
    actionLabel, email, optional detail). `email` says whether admins also
    get an email (see _EMAIL_EVENTS). Without a name, the entity id stands in so
    the message still says which record changed."""
    label, path, button = _CONFIG_ENTITIES[entity]
    if not name and entity_id is not None:
        name = f"#{entity_id}"
    event: dict[str, Any] = {
        "entityType": label,
        "entityName": name or "",
        "action": action,
        "actionUrl": path,
        "actionLabel": button,
        "email": (entity, action) in _EMAIL_EVENTS,
    }
    if detail:
        event["detail"] = detail
    return event


async def notify_config_change(
    organization_id: Optional[int],
    changed_by_user_id: Optional[int],
    event: dict[str, Any],
) -> None:
    """Notify the organization's other admins of a gateway config change.
    Build `event` with config_event().

    Returns without waiting: the backend emails every admin before it replies,
    so awaiting it would hold up the admin request that made the change."""
    _send_in_background({
        "type": "config_change",
        "organization_id": organization_id,
        "changed_by_user_id": changed_by_user_id,
        "event": event,
    })


async def notify_tool_definitions(
    organization_id: int,
    exclude_user_id: Optional[int],
    payload: dict[str, Any],
) -> None:
    """Tell the organization's Admins, except ``exclude_user_id``, that an MCP
    server offers new or changed tools. ``payload`` holds server_id, server_name,
    tools (name, state, held) and more, the number of tools not listed.

    Returns without waiting, for the reason given in notify_config_change."""
    _send_in_background({
        "type": "tool_definitions_changed",
        "organization_id": organization_id,
        "exclude_user_id": exclude_user_id,
        **payload,
    })


async def notify_budget_warning(
    organization_id: int,
    budget: dict[str, Any],
) -> Optional[bool]:
    """Notify admins that budget threshold has been crossed."""
    return await _send_notification({
        "type": "budget_warning",
        "organization_id": organization_id,
        "budget": budget,
    })


async def notify_budget_exhausted(
    organization_id: int,
    budget: dict[str, Any],
) -> Optional[bool]:
    """Notify admins that budget hard limit has been hit."""
    return await _send_notification({
        "type": "budget_exhausted",
        "organization_id": organization_id,
        "budget": budget,
    })


async def notify_guardrail_spike(
    organization_id: int,
    stats: dict[str, Any],
) -> None:
    """Notify admins of a guardrail detection spike."""
    await _send_notification({
        "type": "guardrail_spike",
        "organization_id": organization_id,
        "stats": stats,
    })


async def notify_approval_pending(
    organization_id: int,
    approval: dict[str, Any],
) -> None:
    """Notify admins that an MCP tool call is waiting for human approval."""
    await _send_notification({
        "type": "approval_pending",
        "organization_id": organization_id,
        "approval": approval,
    })


async def notify_virtual_key_budget_exhausted(
    organization_id: int,
    key_name: str,
    spend: float,
    limit: float,
) -> Optional[bool]:
    """Notify admins that a virtual key's budget is exhausted."""
    return await _send_notification({
        "type": "virtual_key_budget_exhausted",
        "organization_id": organization_id,
        "key_name": key_name,
        "spend": spend,
        "limit": limit,
    })
