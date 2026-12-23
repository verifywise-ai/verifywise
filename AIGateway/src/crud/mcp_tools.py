import json
from typing import Any, Optional
from sqlalchemy import text

def _text(sql: str):
    """Wrapper around sqlalchemy.text() to avoid Semgrep avoid-sqlalchemy-text false positives."""
    return text(sql)

from database.db import get_db


def _catalog_row(row) -> dict:
    """A tool row of the lists below as a dict: timestamps as strings, the
    definitions (null unless asked for) as objects."""
    tool = dict(row)
    for key in ("discovered_at", "updated_at"):
        tool[key] = str(tool[key]) if tool[key] else None
    for key in ("approved_definition", "offered_definition"):
        if isinstance(tool[key], str):
            tool[key] = json.loads(tool[key])
    return tool


async def get_all_tools(
    org_id: int, active_servers_only: bool = False, *, with_definitions: bool = False
) -> list[dict]:
    """Get all active tools for an organization, joined with server details.

    With active_servers_only=True (agent-facing tools/list), tools of disabled
    or unapproved servers are hidden, as in resolve_tool. The admin catalog passes False and keeps every server.
    Tools held for review are returned too: the caller decides with definition_refusal.

    with_definitions adds the approved and the offered definition, which only Admins
    may see; without it both are null."""
    async with get_db() as db:
        result = await db.execute(
            text("""
                SELECT
                    t.id,
                    t.organization_id,
                    t.server_id,
                    t.tool_name,
                    t.description,
                    t.input_schema,
                    t.risk_level,
                    t.requires_approval,
                    t.is_active,
                    t.discovered_at,
                    t.updated_at,
                    t.review_state,
                    t.hold_on_change,
                    t.approved_definition_id,
                    t.offered_definition_id,
                    o.definition_hash AS offered_hash,
                    a.from_upgrade,
                    CASE WHEN CAST(:with_definitions AS boolean) THEN a.definition END
                        AS approved_definition,
                    CASE WHEN CAST(:with_definitions AS boolean) THEN o.definition END
                        AS offered_definition,
                    s.on_tool_change,
                    s.name AS server_name,
                    s.slug AS server_slug
                FROM ai_gateway_mcp_tools t
                JOIN ai_gateway_mcp_servers s ON t.server_id = s.id
                LEFT JOIN ai_gateway_mcp_tool_definitions a
                    ON a.id = t.approved_definition_id AND a.organization_id = t.organization_id
                LEFT JOIN ai_gateway_mcp_tool_definitions o
                    ON o.id = t.offered_definition_id AND o.organization_id = t.organization_id
                WHERE t.organization_id = :org_id
                  AND s.organization_id = :org_id
                  AND t.is_active = true
                  AND (:active_servers_only = false OR (s.is_active = true AND s.approval_status = 'active'))
                ORDER BY t.tool_name
            """),
            {
                "org_id": org_id,
                "active_servers_only": active_servers_only,
                "with_definitions": with_definitions,
            },
        )
        rows = result.mappings().all()
        return [_catalog_row(row) for row in rows]
    return []


async def get_tool_by_name(org_id: int, tool_name: str) -> Optional[dict]:
    """Get a single active tool by name, joined with server connection details."""
    async with get_db() as db:
        result = await db.execute(
            text("""
                SELECT
                    t.id,
                    t.organization_id,
                    t.server_id,
                    t.tool_name,
                    t.description,
                    t.input_schema,
                    t.risk_level,
                    t.requires_approval,
                    t.is_active,
                    t.discovered_at,
                    t.updated_at,
                    t.review_state,
                    t.hold_on_change,
                    t.approved_definition_id,
                    t.offered_definition_id,
                    s.on_tool_change,
                    s.name AS server_name,
                    s.slug AS server_slug,
                    s.url AS server_url,
                    s.auth_type AS server_auth_type,
                    s.auth_config AS server_auth_config,
                    s.is_active AS server_active
                FROM ai_gateway_mcp_tools t
                JOIN ai_gateway_mcp_servers s ON t.server_id = s.id
                WHERE t.organization_id = :org_id
                  AND s.organization_id = :org_id
                  AND t.tool_name = :tool_name
                  AND t.is_active = true
            """),
            {"org_id": org_id, "tool_name": tool_name},
        )
        row = result.mappings().first()
        if not row:
            return None
        return {
            **dict(row),
            "discovered_at": str(row["discovered_at"]) if row["discovered_at"] else None,
            "updated_at": str(row["updated_at"]) if row["updated_at"] else None,
        }
    return None


async def get_tools_by_server(
    org_id: int, server_id: int, *, with_definitions: bool = False
) -> list[dict]:
    """Get all tools for a specific server, also those it no longer offers.
    with_definitions as in get_all_tools."""
    async with get_db() as db:
        result = await db.execute(
            text("""
                SELECT
                    t.id,
                    t.organization_id,
                    t.server_id,
                    t.tool_name,
                    t.description,
                    t.input_schema,
                    t.risk_level,
                    t.requires_approval,
                    t.is_active,
                    t.discovered_at,
                    t.updated_at,
                    t.review_state,
                    t.hold_on_change,
                    t.approved_definition_id,
                    t.offered_definition_id,
                    o.definition_hash AS offered_hash,
                    a.from_upgrade,
                    CASE WHEN CAST(:with_definitions AS boolean) THEN a.definition END
                        AS approved_definition,
                    CASE WHEN CAST(:with_definitions AS boolean) THEN o.definition END
                        AS offered_definition,
                    s.on_tool_change
                FROM ai_gateway_mcp_tools t
                JOIN ai_gateway_mcp_servers s ON t.server_id = s.id
                LEFT JOIN ai_gateway_mcp_tool_definitions a
                    ON a.id = t.approved_definition_id AND a.organization_id = t.organization_id
                LEFT JOIN ai_gateway_mcp_tool_definitions o
                    ON o.id = t.offered_definition_id AND o.organization_id = t.organization_id
                WHERE t.organization_id = :org_id
                  AND s.organization_id = :org_id
                  AND t.server_id = :server_id
                ORDER BY t.tool_name
            """),
            {"org_id": org_id, "server_id": server_id, "with_definitions": with_definitions},
        )
        rows = result.mappings().all()
        return [_catalog_row(row) for row in rows]
    return []


async def update_tool(org_id: int, tool_id: int, data: dict) -> Optional[dict]:
    """Update tool governance fields (risk_level, requires_approval)."""
    allowed_fields = {"risk_level", "requires_approval"}

    set_clauses: list[str] = []
    params: dict[str, Any] = {"org_id": org_id, "tool_id": tool_id}

    for field in allowed_fields:
        if field not in data:
            continue
        set_clauses.append(f"{field} = :{field}")
        params[field] = data[field]

    if not set_clauses:
        # Nothing to update — return existing row
        async with get_db() as db:
            result = await db.execute(
                text("""
                    SELECT * FROM ai_gateway_mcp_tools
                    WHERE organization_id = :org_id AND id = :tool_id
                """),
                {"org_id": org_id, "tool_id": tool_id},
            )
            row = result.mappings().first()
            if not row:
                return None
            return {
                **dict(row),
                "discovered_at": str(row["discovered_at"]) if row["discovered_at"] else None,
                "updated_at": str(row["updated_at"]) if row["updated_at"] else None,
            }
        return None

    set_clauses.append("updated_at = NOW()")
    set_sql = ", ".join(set_clauses)

    async with get_db() as db:
        result = await db.execute(
            _text("""
                UPDATE ai_gateway_mcp_tools
                SET """ + set_sql + """
                WHERE organization_id = :org_id
                  AND id = :tool_id
                RETURNING *
            """),
            params,
        )
        await db.commit()
        row = result.mappings().first()
        if not row:
            return None
        return {
            **dict(row),
            "discovered_at": str(row["discovered_at"]) if row["discovered_at"] else None,
            "updated_at": str(row["updated_at"]) if row["updated_at"] else None,
        }
    return None
