"""Tool roles for MCP agent keys and the keys that hold them.

A role caps the risk level of the tools an agent may call and can narrow them
to chosen servers and tool names. Every query is scoped to one organization.
ai_gateway_mcp_agent_key_roles.organization_id is not tied by foreign key to
the key's or the role's organization, so set_key_roles checks both belong to
the organization before it writes, and every read of that table filters on
organization_id too.
"""

from typing import Any, Optional

from sqlalchemy import bindparam, text

from database.db import get_db

async def _keys_by_role(db, org_id: int, role_ids: list[int]) -> dict[int, list[dict]]:
    """{role_id: [{id, name}, ...]} for the agent keys holding each role."""
    if not role_ids:
        return {}
    result = await db.execute(
        text(
            "SELECT akr.role_id, k.id, k.name "
            "FROM ai_gateway_mcp_agent_key_roles akr "
            "JOIN ai_gateway_mcp_agent_keys k "
            "  ON k.id = akr.agent_key_id AND k.organization_id = :org_id "
            "WHERE akr.organization_id = :org_id AND akr.role_id IN :role_ids "
            "ORDER BY k.name, k.id"
        ).bindparams(bindparam("role_ids", expanding=True)),
        {"org_id": org_id, "role_ids": list(role_ids)},
    )
    keys: dict[int, list[dict]] = {}
    for role_id, key_id, key_name in result.fetchall():
        keys.setdefault(role_id, []).append({"id": key_id, "name": key_name})
    return keys


async def _with_keys(db, org_id: int, rows: list[dict]) -> list[dict]:
    keys = await _keys_by_role(db, org_id, [r["id"] for r in rows])
    return [{**r, "agent_keys": keys.get(r["id"], [])} for r in rows]


async def list_tool_roles(org_id: int) -> list[dict]:
    async with get_db() as db:
        result = await db.execute(
            text(
                "SELECT id, name, description, max_risk_level, allowed_server_ids, allowed_tools, created_by, created_at, updated_at "
                "FROM ai_gateway_mcp_tool_roles "
                "WHERE organization_id = :org_id ORDER BY name, id"
            ),
            {"org_id": org_id},
        )
        rows = [dict(r) for r in result.mappings().all()]
        return await _with_keys(db, org_id, rows)


async def get_tool_role(org_id: int, role_id: int) -> Optional[dict]:
    async with get_db() as db:
        result = await db.execute(
            text(
                "SELECT id, name, description, max_risk_level, allowed_server_ids, allowed_tools, created_by, created_at, updated_at "
                "FROM ai_gateway_mcp_tool_roles "
                "WHERE organization_id = :org_id AND id = :role_id"
            ),
            {"org_id": org_id, "role_id": role_id},
        )
        row = result.mappings().first()
        if row is None:
            return None
        return (await _with_keys(db, org_id, [dict(row)]))[0]


async def create_tool_role(org_id: int, data: dict) -> dict:
    """Insert a role. Raises sqlalchemy's IntegrityError when the organization
    already has a role with that name."""
    async with get_db() as db:
        result = await db.execute(
            text(
                "INSERT INTO ai_gateway_mcp_tool_roles ("
                "  organization_id, name, description, max_risk_level,"
                "  allowed_server_ids, allowed_tools, created_by"
                ") VALUES ("
                "  :org_id, :name, :description, :max_risk_level,"
                "  :allowed_server_ids, :allowed_tools, :created_by"
                ") RETURNING id, name, description, max_risk_level, allowed_server_ids, allowed_tools, created_by, created_at, updated_at"
            ),
            {
                "org_id": org_id,
                "name": data["name"],
                "description": data.get("description"),
                "max_risk_level": data["max_risk_level"],
                "allowed_server_ids": data.get("allowed_server_ids") or [],
                "allowed_tools": data.get("allowed_tools") or [],
                "created_by": data.get("created_by"),
            },
        )
        row = dict(result.mappings().first())
        await db.commit()
        return {**row, "agent_keys": []}


_UPDATABLE = ("name", "description", "max_risk_level", "allowed_server_ids", "allowed_tools")


async def update_tool_role(org_id: int, role_id: int, data: dict) -> Optional[dict]:
    """Update the given fields. None when the role does not exist in this
    organization or no field was given. Raises IntegrityError on a duplicate
    name. One fixed statement: a set_<field> flag says which fields change."""
    if not any(f in data for f in _UPDATABLE):
        return None
    params: dict[str, Any] = {"org_id": org_id, "role_id": role_id}
    for f in _UPDATABLE:
        params[f"set_{f}"] = f in data
        params[f] = data.get(f)
    params["allowed_server_ids"] = params["allowed_server_ids"] or []
    params["allowed_tools"] = params["allowed_tools"] or []
    async with get_db() as db:
        result = await db.execute(
            text(
                "UPDATE ai_gateway_mcp_tool_roles SET "
                "name = CASE WHEN :set_name THEN CAST(:name AS VARCHAR) ELSE name END, "
                "description = CASE WHEN :set_description "
                "  THEN CAST(:description AS TEXT) ELSE description END, "
                "max_risk_level = CASE WHEN :set_max_risk_level "
                "  THEN CAST(:max_risk_level AS VARCHAR) ELSE max_risk_level END, "
                "allowed_server_ids = CASE WHEN :set_allowed_server_ids "
                "  THEN CAST(:allowed_server_ids AS INTEGER[]) ELSE allowed_server_ids END, "
                "allowed_tools = CASE WHEN :set_allowed_tools "
                "  THEN CAST(:allowed_tools AS TEXT[]) ELSE allowed_tools END, "
                "updated_at = NOW() "
                "WHERE organization_id = :org_id AND id = :role_id "
                "RETURNING id, name, description, max_risk_level, allowed_server_ids, allowed_tools, created_by, created_at, updated_at"
            ),
            params,
        )
        row = result.mappings().first()
        if row is None:
            await db.rollback()
            return None
        record = (await _with_keys(db, org_id, [dict(row)]))[0]
        await db.commit()
        return record


async def delete_tool_role(org_id: int, role_id: int) -> Optional[dict]:
    """Delete a role. Returns the deleted row with the agent keys that held
    it (read in the same transaction, before the cascade), or None."""
    async with get_db() as db:
        keys = await _keys_by_role(db, org_id, [role_id])
        result = await db.execute(
            text(
                "DELETE FROM ai_gateway_mcp_tool_roles "
                "WHERE organization_id = :org_id AND id = :role_id "
                "RETURNING id, name, description, max_risk_level, allowed_server_ids, allowed_tools, created_by, created_at, updated_at"
            ),
            {"org_id": org_id, "role_id": role_id},
        )
        row = result.mappings().first()
        if row is None:
            await db.rollback()
            return None
        record = {**dict(row), "agent_keys": keys.get(role_id, [])}
        await db.commit()
        return record


async def get_roles_by_ids(org_id: int, role_ids: list[int]) -> list[dict]:
    """The organization's roles among role_ids, by id (unknown ids are left out)."""
    if not role_ids:
        return []
    async with get_db() as db:
        result = await db.execute(
            text(
                "SELECT id, name, description, max_risk_level, allowed_server_ids, allowed_tools, created_by, created_at, updated_at "
                "FROM ai_gateway_mcp_tool_roles "
                "WHERE organization_id = :org_id AND id IN :role_ids ORDER BY id"
            ).bindparams(bindparam("role_ids", expanding=True)),
            {"org_id": org_id, "role_ids": list(role_ids)},
        )
        return [dict(r) for r in result.mappings().all()]


async def existing_role_ids(org_id: int, ids: list[int]) -> set[int]:
    """The subset of ids that are roles of this organization."""
    if not ids:
        return set()
    async with get_db() as db:
        result = await db.execute(
            text(
                "SELECT id FROM ai_gateway_mcp_tool_roles "
                "WHERE organization_id = :org_id AND id IN :ids"
            ).bindparams(bindparam("ids", expanding=True)),
            {"org_id": org_id, "ids": list(ids)},
        )
        return {row[0] for row in result.fetchall()}


async def get_key_roles(org_id: int, key_id: int) -> list[dict]:
    """[{id, name}] of the roles one agent key of this organization holds."""
    async with get_db() as db:
        result = await db.execute(
            text(
                "SELECT r.id, r.name "
                "FROM ai_gateway_mcp_agent_key_roles akr "
                "JOIN ai_gateway_mcp_tool_roles r "
                "  ON r.id = akr.role_id AND r.organization_id = :org_id "
                "WHERE akr.organization_id = :org_id AND akr.agent_key_id = :key_id "
                "ORDER BY r.name, r.id"
            ),
            {"org_id": org_id, "key_id": key_id},
        )
        return [dict(r) for r in result.mappings().all()]


async def set_key_roles(org_id: int, key_id: int, role_ids: list[int], db=None) -> None:
    """Replace the roles of one agent key, in one transaction.

    db: an open session to work in (crud/mcp_agent_keys.py passes the one that
    inserts or updates the key, so the key and its roles commit together).
    The caller then commits, and rolls back if this raises. Without db this
    opens and commits its own session.

    Raises LookupError when the key is not one of this organization's, and
    ValueError when any role id is not one of its roles; nothing is written
    then. The link table's organization_id has no foreign key tying it to the
    key's or the role's organization, so this check is what keeps a key from
    holding another organization's role."""
    if db is not None:
        await _replace_key_roles(db, org_id, key_id, role_ids)
        return
    async with get_db() as session:
        try:
            await _replace_key_roles(session, org_id, key_id, role_ids)
        except (LookupError, ValueError):
            await session.rollback()
            raise
        await session.commit()


async def _replace_key_roles(db, org_id: int, key_id: int, role_ids: list[int]) -> None:
    wanted = list(dict.fromkeys(role_ids))
    key = await db.execute(
        text(
            "SELECT id FROM ai_gateway_mcp_agent_keys "
            "WHERE organization_id = :org_id AND id = :key_id FOR UPDATE"
        ),
        {"org_id": org_id, "key_id": key_id},
    )
    if key.first() is None:
        raise LookupError(f"agent key {key_id} not found")
    if wanted:
        found = await db.execute(
            text(
                "SELECT id FROM ai_gateway_mcp_tool_roles "
                "WHERE organization_id = :org_id AND id IN :ids FOR SHARE"
            ).bindparams(bindparam("ids", expanding=True)),
            {"org_id": org_id, "ids": wanted},
        )
        unknown = sorted(set(wanted) - {row[0] for row in found.fetchall()})
        if unknown:
            raise ValueError(f"unknown tool roles: {unknown}")
    await db.execute(
        text(
            "DELETE FROM ai_gateway_mcp_agent_key_roles "
            "WHERE organization_id = :org_id AND agent_key_id = :key_id"
        ),
        {"org_id": org_id, "key_id": key_id},
    )
    if wanted:
        await db.execute(
            text(
                "INSERT INTO ai_gateway_mcp_agent_key_roles "
                "(organization_id, agent_key_id, role_id) "
                "SELECT :org_id, :key_id, unnest(CAST(:role_ids AS INTEGER[]))"
            ),
            {"org_id": org_id, "key_id": key_id, "role_ids": wanted},
        )
