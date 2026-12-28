"""
Role enforcement helpers for CRUD routers.

Reads tenant context from request.state (set by TenantMiddleware).
"""

from fastapi import HTTPException, Request

# Role name → ID mapping (matches Express backend)
ROLE_NAME_TO_ID = {
    "Admin": 1,
    "Reviewer": 2,
    "Editor": 3,
    "Auditor": 4,
}


def get_org_id(request: Request) -> int:
    """Return the organization ID or raise 400."""
    org_id = getattr(request.state, "organization_id", None)
    if not org_id:
        raise HTTPException(status_code=400, detail="Missing organization id")
    return org_id


def get_user_id(request: Request) -> int:
    """Return the user ID or raise 400."""
    user_id = getattr(request.state, "user_id", None)
    if not user_id:
        raise HTTPException(status_code=400, detail="Missing user id")
    return user_id


def get_role(request: Request) -> str:
    """Return the role name string."""
    return getattr(request.state, "role", None) or ""


def get_role_id(request: Request) -> int:
    """Return the numeric role ID (defaults to 0 if unknown)."""
    return ROLE_NAME_TO_ID.get(get_role(request), 0)


def require_admin(request: Request) -> None:
    """Raise 403 if the user is not an Admin."""
    role = get_role(request)
    if role != "Admin":
        raise HTTPException(status_code=403, detail="Admin access required")


# Roles that may read the organization's audit evidence: log integrity
# (routers/log_integrity.py) and the Agent Control export (routers/mcp_audit.py).
AUDIT_READ_ROLES = ("Admin", "Auditor")


def require_admin_or_auditor(request: Request) -> None:
    """Raise 403 if the user is not an Admin or Auditor."""
    if get_role(request) not in AUDIT_READ_ROLES:
        raise HTTPException(status_code=403, detail="Admin or Auditor access required")


# Set by the backend's /api/ai-gateway proxy on every request it forwards for
# a signed-in user (any client-supplied value is overwritten). The backend's
# scheduled jobs call the gateway directly and never send it.
PROXY_HEADER = "x-verifywise-proxy"


def came_through_proxy(request: Request) -> bool:
    """Whether the backend's general proxy passed this request on for a user."""
    # The header alone counts: .get() would see only the first of several, which
    # can be empty.
    return PROXY_HEADER in request.headers


def require_internal_job(request: Request) -> None:
    """Raise 403 unless the backend calls on its own, as its scheduled jobs do.

    Every /internal route takes the internal key, and the backend proxy adds
    that key to any /api/ai-gateway/* request of a signed-in user. Routes that
    act across organizations (budget resets, purges, sealing), or that rely on
    a check of the backend's own route (original prompts), must therefore
    refuse what came through the proxy.
    """
    if came_through_proxy(request):
        raise HTTPException(status_code=403, detail="Scheduled job route")


def require_admin_or_editor(request: Request) -> None:
    """Raise 403 if the user is not an Admin or Editor."""
    role = get_role(request)
    if role not in ("Admin", "Editor"):
        raise HTTPException(status_code=403, detail="Admin or Editor access required")


# Set only by the Express proxy, which strips any client-supplied value and
# sends "true" when the caller holds the "llmKeys.admin" permission. Trusted
# the same way as x-role (requests reach /internal only with x-internal-key).
LLM_KEYS_ADMIN_HEADER = "x-can-manage-llm-keys"


def has_llm_keys_admin(request: Request) -> bool:
    """True when the proxy marked the caller as holding llmKeys.admin."""
    headers = getattr(request, "headers", None) or {}
    return str(headers.get(LLM_KEYS_ADMIN_HEADER, "")).lower() == "true"


def require_llm_keys_admin(request: Request) -> None:
    """Raise 403 unless the caller is an Admin or holds llmKeys.admin.

    A custom role never matches the "Admin" role name, so the permission
    is what lets it manage provider keys.
    """
    if get_role(request) == "Admin" or has_llm_keys_admin(request):
        return
    raise HTTPException(status_code=403, detail="Admin access required")


def require_llm_keys_writer(request: Request) -> None:
    """Raise 403 unless the caller is an Admin or Editor, or holds llmKeys.admin."""
    if get_role(request) in ("Admin", "Editor") or has_llm_keys_admin(request):
        return
    raise HTTPException(status_code=403, detail="Admin or Editor access required")
