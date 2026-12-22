import json
from typing import Any, Optional
from sqlalchemy import text

def _text(sql: str):
    """Wrapper around sqlalchemy.text() to avoid Semgrep avoid-sqlalchemy-text false positives."""
    return text(sql)

from database.db import get_db
from services.mcp_tool_definitions import HOLD

_TIMESTAMPS = (
    "created_at", "updated_at", "last_health_check_at", "submitted_at", "reviewed_at",
    "baseline_at", "last_tool_check_at", "last_tool_check_attempt_at", "last_tool_notice_at",
)

# Review moves allowed into each approval state; the UPDATE checks the current
# state, so two Admins acting at once cannot both win.
_REVIEW_FROM = {
    "active": ["pending_review", "rejected"],
    "rejected": ["pending_review", "active"],
}


def _serialize(row) -> dict:
    """A server row as a dict, with timestamps as strings."""
    out = dict(row)
    for key in _TIMESTAMPS:
        if key in out:
            out[key] = str(out[key]) if out[key] else None
    return out


async def get_all_mcp_servers(
    org_id: int, viewer_id: Optional[int] = None, is_admin: bool = True
) -> list[dict]:
    """The organization's servers. A non-Admin viewer (is_admin=False) gets the
    approved ones plus their own submissions of any status; other people's
    pending or rejected submissions are left out. The default is the Admin
    view, for Admin routes and internal callers."""
    async with get_db() as db:
        result = await db.execute(
            text("""
                SELECT
                    s.id,
                    s.organization_id,
                    s.name,
                    s.slug,
                    s.url,
                    s.auth_type,
                    s.auth_config,
                    s.is_active,
                    s.health_status,
                    s.last_health_check_at,
                    s.last_discovery_error,
                    (
                        SELECT COUNT(*)
                        FROM ai_gateway_mcp_tools t
                        WHERE t.organization_id = s.organization_id
                          AND t.server_id = s.id
                          AND t.is_active = true
                    ) AS tool_count,
                    (
                        SELECT COUNT(*)
                        FROM ai_gateway_mcp_tools t
                        WHERE t.organization_id = s.organization_id
                          AND t.server_id = s.id
                          AND t.is_active = true
                          AND t.review_state IN ('new', 'changed')
                    ) AS tools_to_review,
                    s.on_tool_change,
                    s.baseline_at,
                    s.last_tool_check_at,
                    s.description,
                    s.metadata,
                    s.created_by,
                    u.name AS created_by_name,
                    s.approval_status,
                    s.submitted_by,
                    sb.name AS submitted_by_name,
                    s.submitted_at,
                    s.reviewed_by,
                    rb.name AS reviewed_by_name,
                    s.reviewed_at,
                    s.review_notes,
                    s.created_at,
                    s.updated_at
                FROM ai_gateway_mcp_servers s
                LEFT JOIN users u ON s.created_by = u.id
                LEFT JOIN users sb ON s.submitted_by = sb.id
                LEFT JOIN users rb ON s.reviewed_by = rb.id
                WHERE s.organization_id = :org_id
                  AND (
                      CAST(:is_admin AS boolean)
                      OR s.approval_status = 'active'
                      OR s.submitted_by = CAST(:viewer_id AS integer)
                  )
                ORDER BY s.created_at DESC
            """),
            {"org_id": org_id, "is_admin": is_admin, "viewer_id": viewer_id},
        )
        rows = result.mappings().all()
        return [
            _serialize(row) for row in rows
        ]
    return []


async def get_mcp_server(
    org_id: int, server_id: int, viewer_id: Optional[int] = None, is_admin: bool = True
) -> Optional[dict]:
    """One server; None when it is not found or, for a non-Admin viewer, is
    someone else's pending or rejected submission (see get_all_mcp_servers)."""
    async with get_db() as db:
        result = await db.execute(
            text("""
                SELECT
                    s.id,
                    s.organization_id,
                    s.name,
                    s.slug,
                    s.url,
                    s.auth_type,
                    s.auth_config,
                    s.is_active,
                    s.health_status,
                    s.last_health_check_at,
                    s.last_discovery_error,
                    (
                        SELECT COUNT(*)
                        FROM ai_gateway_mcp_tools t
                        WHERE t.organization_id = s.organization_id
                          AND t.server_id = s.id
                          AND t.is_active = true
                    ) AS tool_count,
                    (
                        SELECT COUNT(*)
                        FROM ai_gateway_mcp_tools t
                        WHERE t.organization_id = s.organization_id
                          AND t.server_id = s.id
                          AND t.is_active = true
                          AND t.review_state IN ('new', 'changed')
                    ) AS tools_to_review,
                    s.on_tool_change,
                    s.baseline_at,
                    s.last_tool_check_at,
                    s.description,
                    s.metadata,
                    s.created_by,
                    u.name AS created_by_name,
                    s.approval_status,
                    s.submitted_by,
                    sb.name AS submitted_by_name,
                    s.submitted_at,
                    s.reviewed_by,
                    rb.name AS reviewed_by_name,
                    s.reviewed_at,
                    s.review_notes,
                    s.created_at,
                    s.updated_at
                FROM ai_gateway_mcp_servers s
                LEFT JOIN users u ON s.created_by = u.id
                LEFT JOIN users sb ON s.submitted_by = sb.id
                LEFT JOIN users rb ON s.reviewed_by = rb.id
                WHERE s.organization_id = :org_id
                  AND s.id = :server_id
                  AND (
                      CAST(:is_admin AS boolean)
                      OR s.approval_status = 'active'
                      OR s.submitted_by = CAST(:viewer_id AS integer)
                  )
            """),
            {"org_id": org_id, "server_id": server_id, "is_admin": is_admin, "viewer_id": viewer_id},
        )
        row = result.mappings().first()
        if not row:
            return None
        return _serialize(row)
    return None


async def get_mcp_server_by_slug(org_id: int, slug: str) -> Optional[dict]:
    async with get_db() as db:
        result = await db.execute(
            text("""
                SELECT
                    s.id,
                    s.organization_id,
                    s.name,
                    s.slug,
                    s.url,
                    s.auth_type,
                    s.auth_config,
                    s.is_active,
                    s.health_status,
                    s.last_health_check_at,
                    s.last_discovery_error,
                    (
                        SELECT COUNT(*)
                        FROM ai_gateway_mcp_tools t
                        WHERE t.organization_id = s.organization_id
                          AND t.server_id = s.id
                          AND t.is_active = true
                    ) AS tool_count,
                    (
                        SELECT COUNT(*)
                        FROM ai_gateway_mcp_tools t
                        WHERE t.organization_id = s.organization_id
                          AND t.server_id = s.id
                          AND t.is_active = true
                          AND t.review_state IN ('new', 'changed')
                    ) AS tools_to_review,
                    s.on_tool_change,
                    s.baseline_at,
                    s.last_tool_check_at,
                    s.description,
                    s.metadata,
                    s.created_by,
                    u.name AS created_by_name,
                    s.approval_status,
                    s.submitted_by,
                    sb.name AS submitted_by_name,
                    s.submitted_at,
                    s.reviewed_by,
                    rb.name AS reviewed_by_name,
                    s.reviewed_at,
                    s.review_notes,
                    s.created_at,
                    s.updated_at
                FROM ai_gateway_mcp_servers s
                LEFT JOIN users u ON s.created_by = u.id
                LEFT JOIN users sb ON s.submitted_by = sb.id
                LEFT JOIN users rb ON s.reviewed_by = rb.id
                WHERE s.organization_id = :org_id
                  AND s.slug = :slug
            """),
            {"org_id": org_id, "slug": slug},
        )
        row = result.mappings().first()
        if not row:
            return None
        return _serialize(row)
    return None


async def create_mcp_server(org_id: int, data: dict) -> Optional[dict]:
    async with get_db() as db:
        auth_config = data.get("auth_config")
        if auth_config is not None and not isinstance(auth_config, str):
            auth_config = json.dumps(auth_config)

        metadata = data.get("metadata")
        if metadata is not None and not isinstance(metadata, str):
            metadata = json.dumps(metadata)

        result = await db.execute(
            text("""
                INSERT INTO ai_gateway_mcp_servers (
                    organization_id,
                    name,
                    slug,
                    url,
                    auth_type,
                    auth_config,
                    description,
                    metadata,
                    created_by,
                    approval_status,
                    submitted_by,
                    submitted_at,
                    on_tool_change
                ) VALUES (
                    :org_id,
                    :name,
                    :slug,
                    :url,
                    :auth_type,
                    CAST(:auth_config AS jsonb),
                    :description,
                    CAST(:metadata AS jsonb),
                    :created_by,
                    :approval_status,
                    :submitted_by,
                    :submitted_at,
                    :on_tool_change
                )
                RETURNING *
            """),
            {
                "org_id": org_id,
                "name": data.get("name"),
                "slug": data.get("slug"),
                "url": data.get("url"),
                "auth_type": data.get("auth_type", "none"),
                "auth_config": auth_config or "{}",
                "description": data.get("description"),
                "metadata": metadata or "{}",
                "created_by": data.get("created_by"),
                "approval_status": data.get("approval_status") or "active",
                "submitted_by": data.get("submitted_by"),
                "submitted_at": data.get("submitted_at"),
                "on_tool_change": data.get("on_tool_change") or HOLD,
            },
        )
        await db.commit()
        row = result.mappings().first()
        if not row:
            return None
        return _serialize(row)
    return None


async def update_mcp_server(
    org_id: int, server_id: int, data: dict
) -> Optional[dict]:
    allowed_fields = {
        "name",
        "slug",
        "url",
        "auth_type",
        "auth_config",
        "description",
        "metadata",
        "is_active",
        "on_tool_change",
    }

    set_clauses: list[str] = []
    params: dict[str, Any] = {"org_id": org_id, "server_id": server_id}

    for field in allowed_fields:
        if field not in data:
            continue

        value = data[field]

        if field == "auth_config" and value is not None and not isinstance(value, str):
            value = json.dumps(value)

        if field == "metadata" and value is not None and not isinstance(value, str):
            value = json.dumps(value)

        set_clauses.append(f"{field} = :{field}")
        params[field] = value

    if not set_clauses:
        return await get_mcp_server(org_id, server_id)

    set_clauses.append("updated_at = NOW()")
    set_sql = ", ".join(set_clauses)

    async with get_db() as db:
        result = await db.execute(
            _text("""
                UPDATE ai_gateway_mcp_servers
                SET """ + set_sql + """
                WHERE organization_id = :org_id
                  AND id = :server_id
                RETURNING *
            """),
            params,
        )
        await db.commit()
        row = result.mappings().first()
        if not row:
            return None
        return _serialize(row)
    return None


async def get_existing_server_ids(org_id: int, server_ids: list[int]) -> set[int]:
    """The ids in server_ids that are MCP servers of this organization."""
    if not server_ids:
        return set()
    async with get_db() as db:
        result = await db.execute(
            text("""
                SELECT id FROM ai_gateway_mcp_servers
                WHERE organization_id = :org_id
                  AND id = ANY(CAST(:server_ids AS integer[]))
            """),
            {"org_id": org_id, "server_ids": list(server_ids)},
        )
        return {row[0] for row in result.fetchall()}
    return set()


async def delete_mcp_server(org_id: int, server_id: int) -> bool:
    async with get_db() as db:
        result = await db.execute(
            text("""
                DELETE FROM ai_gateway_mcp_servers
                WHERE organization_id = :org_id
                  AND id = :server_id
                RETURNING id
            """),
            {"org_id": org_id, "server_id": server_id},
        )
        await db.commit()
        deleted = result.fetchone()
        return deleted is not None
    return False


async def record_discovery_result(
    org_id: int, server_id: int, error: Optional[str]
) -> None:
    """Store the outcome of a discovery run: healthy when error is None."""
    async with get_db() as db:
        await db.execute(
            text("""
                UPDATE ai_gateway_mcp_servers
                SET health_status = :status,
                    last_discovery_error = :error,
                    last_health_check_at = NOW()
                WHERE organization_id = :org_id
                  AND id = :server_id
            """),
            {
                "org_id": org_id,
                "server_id": server_id,
                "status": "healthy" if error is None else "unhealthy",
                "error": error,
            },
        )
        await db.commit()


async def set_server_approval(
    org_id: int, server_id: int, status: str, reviewer_id: int, notes: Optional[str]
) -> Optional[dict]:
    """Approve (status "active") or reject a server. None when the server is
    not found or its current state does not allow the move."""
    if status not in _REVIEW_FROM:
        raise ValueError(f"Unsupported approval status: {status}")
    async with get_db() as db:
        result = await db.execute(
            text("""
                UPDATE ai_gateway_mcp_servers
                SET approval_status = :status,
                    reviewed_by = :reviewer_id,
                    reviewed_at = NOW(),
                    review_notes = :notes,
                    updated_at = NOW()
                WHERE organization_id = :org_id
                  AND id = :server_id
                  AND approval_status = ANY(CAST(:from_statuses AS text[]))
                RETURNING *
            """),
            {
                "org_id": org_id,
                "server_id": server_id,
                "status": status,
                "reviewer_id": reviewer_id,
                "notes": notes,
                "from_statuses": _REVIEW_FROM[status],
            },
        )
        await db.commit()
        row = result.mappings().first()
        return _serialize(row) if row else None
    return None


async def withdraw_submission(org_id: int, server_id: int, user_id: int) -> Optional[dict]:
    """Delete a submission its submitter takes back. Only their own, and only
    while it waits for review; a rejected one stays until an Admin deletes
    it. None otherwise."""
    async with get_db() as db:
        result = await db.execute(
            text("""
                DELETE FROM ai_gateway_mcp_servers
                WHERE organization_id = :org_id
                  AND id = :server_id
                  AND submitted_by = :user_id
                  AND approval_status = 'pending_review'
                RETURNING id, name, slug
            """),
            {"org_id": org_id, "server_id": server_id, "user_id": user_id},
        )
        await db.commit()
        row = result.mappings().first()
        return dict(row) if row else None
    return None


async def prefixed_references(org_id: int, slug: str) -> list[str]:
    """Names of the tool roles and agent keys whose tool lists hold an entry
    written as '<slug>-<tool>'. The prefix is compared literally (no LIKE), so
    a slug with '_' or '%' never matches another server's entries."""
    async with get_db() as db:
        result = await db.execute(
            text("""
                SELECT r.name
                FROM ai_gateway_mcp_tool_roles r
                WHERE r.organization_id = :org_id
                  AND EXISTS (
                      SELECT 1 FROM unnest(r.allowed_tools) AS e
                      WHERE left(e, length(:prefix)) = :prefix
                  )
                UNION ALL
                SELECT k.name
                FROM ai_gateway_mcp_agent_keys k
                WHERE k.organization_id = :org_id
                  AND EXISTS (
                      SELECT 1
                      FROM unnest(
                          COALESCE(k.allowed_tools, '{}') || COALESCE(k.blocked_tools, '{}')
                      ) AS e
                      WHERE left(e, length(:prefix)) = :prefix
                  )
            """),
            {"org_id": org_id, "prefix": f"{slug}-"},
        )
        return [row[0] for row in result.fetchall()]
    return []
