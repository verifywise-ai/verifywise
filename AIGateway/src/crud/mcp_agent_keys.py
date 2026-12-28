import json
import secrets
import hashlib
from typing import Any, Optional
from sqlalchemy import bindparam, text
from crud.mcp_tool_roles import set_key_roles
from database.db import get_db


def generate_agent_key() -> dict:
    plain_key = "sk-mcp-" + secrets.token_hex(16)
    key_hash = hashlib.sha256(plain_key.encode()).hexdigest()
    prefix = plain_key[:13] + "..."
    return {
        "plain_key": plain_key,
        "key_hash": key_hash,
        "prefix": prefix,
    }


async def get_active_org_agent_key_ids(org_id: int, key_ids: list[int]) -> set[int]:
    """The subset of key_ids that are active (not revoked) agent keys of this
    organization."""
    if not key_ids:
        return set()
    async with get_db() as db:
        result = await db.execute(
            text(
                "SELECT id FROM ai_gateway_mcp_agent_keys "
                "WHERE organization_id = :org_id AND is_active = true AND id IN :ids"
            ).bindparams(bindparam("ids", expanding=True)),
            {"org_id": org_id, "ids": list(key_ids)},
        )
        return {row[0] for row in result.fetchall()}


async def get_agent_key_server_ids(org_id: int, key_id: int) -> list[int]:
    """The allowed_server_ids stored on one agent key of this organization
    ([] when the key has none or does not exist)."""
    async with get_db() as db:
        result = await db.execute(
            text(
                "SELECT allowed_server_ids FROM ai_gateway_mcp_agent_keys "
                "WHERE organization_id = :org_id AND id = :key_id"
            ),
            {"org_id": org_id, "key_id": key_id},
        )
        row = result.fetchone()
        return list(row[0] or []) if row else []


async def get_all_agent_keys(org_id: int) -> list[dict]:
    async with get_db() as db:
        result = await db.execute(
            text("""
                SELECT
                    ak.id,
                    ak.key_prefix,
                    ak.name,
                    ak.description,
                    ak.allowed_tools,
                    ak.blocked_tools,
                    ak.allowed_server_ids,
                    ak.rate_limit_rpm,
                    ak.metadata,
                    ak.expires_at,
                    ak.is_active,
                    ak.revoked_at,
                    ak.enforcement_mode,
                    ak.enforcement_mode_changed_at,
                    ak.enforcement_mode_changed_by,
                    ak.apply_tool_lists_to_hook,
                    ak.block_over_rate_limit,
                    ARRAY(
                        SELECT akr.role_id FROM ai_gateway_mcp_agent_key_roles akr
                        WHERE akr.agent_key_id = ak.id
                          AND akr.organization_id = ak.organization_id
                        ORDER BY akr.role_id
                    ) AS role_ids,
                    ak.created_by,
                    ak.created_at,
                    ak.updated_at,
                    u.name AS created_by_name,
                    mu.name AS enforcement_mode_changed_by_name
                FROM ai_gateway_mcp_agent_keys ak
                LEFT JOIN users u ON u.id = ak.created_by
                LEFT JOIN users mu ON mu.id = ak.enforcement_mode_changed_by
                WHERE ak.organization_id = :org_id
                ORDER BY ak.created_at DESC
            """),
            {"org_id": org_id},
        )
        rows = result.mappings().all()
        return [dict(row) for row in rows]
    return []


async def create_agent_key(
    org_id: int, data: dict, role_ids: Optional[list[int]] = None
) -> Optional[dict]:
    """Insert a key, and give it role_ids in the same transaction. Raises
    ValueError (from set_key_roles) when a role is not the organization's;
    nothing is saved then."""
    key_data = generate_agent_key()

    allowed_server_ids = data.get("allowed_server_ids") or []
    metadata_value = data.get("metadata")
    metadata_json = json.dumps(metadata_value) if metadata_value is not None else "{}"
    expires_at = data.get("expires_at")
    created_by = data.get("created_by")
    rate_limit_rpm = data.get("rate_limit_rpm")
    name = data.get("name")
    description = data.get("description")
    allowed_tools = data.get("allowed_tools") or []
    blocked_tools = data.get("blocked_tools") or []
    enforcement_mode = data.get("enforcement_mode") or "enforce"
    apply_tool_lists_to_hook = bool(data.get("apply_tool_lists_to_hook", False))
    block_over_rate_limit = bool(data.get("block_over_rate_limit", True))
    # A key created in a non-default mode records who chose it and when; a
    # default key has no mode change to record.
    mode_changed = enforcement_mode != "enforce"

    async with get_db() as db:
        result = await db.execute(
            text("""
                INSERT INTO ai_gateway_mcp_agent_keys (
                    organization_id,
                    key_hash,
                    key_prefix,
                    name,
                    description,
                    allowed_tools,
                    blocked_tools,
                    allowed_server_ids,
                    rate_limit_rpm,
                    metadata,
                    expires_at,
                    enforcement_mode,
                    enforcement_mode_changed_at,
                    enforcement_mode_changed_by,
                    apply_tool_lists_to_hook,
                    block_over_rate_limit,
                    created_by
                ) VALUES (
                    :org_id,
                    :key_hash,
                    :key_prefix,
                    :name,
                    :description,
                    :allowed_tools,
                    :blocked_tools,
                    :allowed_server_ids,
                    :rate_limit_rpm,
                    CAST(:metadata AS jsonb),
                    :expires_at,
                    :enforcement_mode,
                    CASE WHEN :mode_changed THEN NOW() ELSE NULL END,
                    :enforcement_mode_changed_by,
                    :apply_tool_lists_to_hook,
                    :block_over_rate_limit,
                    :created_by
                )
                RETURNING
                    id,
                    key_prefix,
                    name,
                    description,
                    allowed_tools,
                    blocked_tools,
                    allowed_server_ids,
                    rate_limit_rpm,
                    metadata,
                    expires_at,
                    is_active,
                    revoked_at,
                    enforcement_mode,
                    enforcement_mode_changed_at,
                    enforcement_mode_changed_by,
                    apply_tool_lists_to_hook,
                    block_over_rate_limit,
                    created_by,
                    created_at,
                    updated_at
            """),
            {
                "org_id": org_id,
                "key_hash": key_data["key_hash"],
                "key_prefix": key_data["prefix"],
                "name": name,
                "description": description,
                "allowed_tools": allowed_tools,
                "blocked_tools": blocked_tools,
                "allowed_server_ids": allowed_server_ids,
                "rate_limit_rpm": rate_limit_rpm,
                "metadata": metadata_json,
                "expires_at": expires_at,
                "enforcement_mode": enforcement_mode,
                "mode_changed": mode_changed,
                "enforcement_mode_changed_by": (
                    data.get("enforcement_mode_changed_by") if mode_changed else None
                ),
                "apply_tool_lists_to_hook": apply_tool_lists_to_hook,
                "block_over_rate_limit": block_over_rate_limit,
                "created_by": created_by,
            },
        )
        row = result.mappings().first()
        if row is None:
            await db.rollback()
            return None
        record = dict(row)
        if role_ids:
            try:
                await set_key_roles(org_id, record["id"], role_ids, db=db)
            except (LookupError, ValueError):
                await db.rollback()
                raise
        await db.commit()
        record["plain_key"] = key_data["plain_key"]
        return record
    return None


async def update_agent_key(
    org_id: int, key_id: int, data: dict, role_ids: Optional[list[int]] = None
) -> Optional[dict]:
    """Update the given fields and, when role_ids is given, replace the key's
    tool roles in the same transaction (a role change alone still bumps
    updated_at). None when the key does not exist or there is nothing to
    update. Raises ValueError (from set_key_roles) when a role is not the
    organization's; nothing is saved then."""
    set_clauses = []
    params: dict[str, Any] = {"org_id": org_id, "key_id": key_id}

    if "name" in data:
        set_clauses.append("name = :name")
        params["name"] = data["name"]

    if "description" in data:
        set_clauses.append("description = :description")
        params["description"] = data["description"]

    for field in ("allowed_tools", "blocked_tools"):
        if field in data:
            set_clauses.append(f"{field} = :{field}")
            params[field] = data[field] if data[field] else []

    if "allowed_server_ids" in data:
        set_clauses.append("allowed_server_ids = :allowed_server_ids")
        params["allowed_server_ids"] = data["allowed_server_ids"] or []

    if "rate_limit_rpm" in data:
        set_clauses.append("rate_limit_rpm = :rate_limit_rpm")
        params["rate_limit_rpm"] = data["rate_limit_rpm"]

    if "metadata" in data:
        set_clauses.append("metadata = CAST(:metadata AS jsonb)")
        metadata_value = data["metadata"]
        params["metadata"] = json.dumps(metadata_value) if metadata_value is not None else "{}"

    if "expires_at" in data:
        set_clauses.append("expires_at = :expires_at")
        params["expires_at"] = data["expires_at"]

    if "enforcement_mode" in data:
        # Compared with the stored value in the same statement (the right-hand
        # side of SET sees the pre-update row), so the change is stamped only
        # when the mode actually changes; a same-value PATCH keeps the stamps.
        set_clauses.append("enforcement_mode = :enforcement_mode")
        set_clauses.append(
            "enforcement_mode_changed_at = CASE WHEN enforcement_mode IS DISTINCT FROM "
            ":enforcement_mode THEN NOW() ELSE enforcement_mode_changed_at END"
        )
        set_clauses.append(
            "enforcement_mode_changed_by = CASE WHEN enforcement_mode IS DISTINCT FROM "
            ":enforcement_mode THEN :enforcement_mode_changed_by ELSE enforcement_mode_changed_by END"
        )
        params["enforcement_mode"] = data["enforcement_mode"]
        params["enforcement_mode_changed_by"] = data.get("enforcement_mode_changed_by")

    for field in ("apply_tool_lists_to_hook", "block_over_rate_limit"):
        if field in data:
            set_clauses.append(f"{field} = :{field}")
            params[field] = bool(data[field])

    if not set_clauses and role_ids is None:
        return None

    set_clauses.append("updated_at = NOW()")

    sql = """
        UPDATE ai_gateway_mcp_agent_keys
        SET """ + ", ".join(set_clauses) + """
        WHERE organization_id = :org_id
          AND id = :key_id
        RETURNING
            id,
            key_prefix,
            name,
            description,
            allowed_tools,
            blocked_tools,
            allowed_server_ids,
            rate_limit_rpm,
            metadata,
            expires_at,
            is_active,
            revoked_at,
            enforcement_mode,
            enforcement_mode_changed_at,
            enforcement_mode_changed_by,
            -- NOW() is the transaction start time, so this is true only when
            -- this UPDATE stamped enforcement_mode_changed_at (the mode changed).
            enforcement_mode_changed_at IS NOT DISTINCT FROM NOW() AS enforcement_mode_changed,
            apply_tool_lists_to_hook,
            block_over_rate_limit,
            created_by,
            created_at,
            updated_at
    """

    async with get_db() as db:
        # Column list is static; all user values are bound via params.
        # nosemgrep: python.sqlalchemy.security.audit.avoid-sqlalchemy-text.avoid-sqlalchemy-text
        result = await db.execute(text(sql), params)
        row = result.mappings().first()
        if row is None:
            await db.rollback()
            return None
        if role_ids is not None:
            try:
                await set_key_roles(org_id, key_id, role_ids, db=db)
            except ValueError:  # the UPDATE above locked the key, so it exists
                await db.rollback()
                raise
        await db.commit()
        return dict(row)
    return None


async def revoke_agent_key(org_id: int, key_id: int) -> Optional[dict]:
    async with get_db() as db:
        result = await db.execute(
            text("""
                UPDATE ai_gateway_mcp_agent_keys
                SET is_active = false, revoked_at = NOW(), updated_at = NOW()
                WHERE organization_id = :org_id
                  AND id = :key_id
                  AND is_active = true
                RETURNING id, name
            """),
            {"org_id": org_id, "key_id": key_id},
        )
        row = result.first()
        if row is not None:
            # A revoked key can never call again, so rules stop listing it. A
            # rule left with no agents applies to none (agent_scope 'selected'
            # matches only listed keys); it never widens to every agent.
            await db.execute(
                text("""
                    UPDATE ai_gateway_mcp_guardrail_rules
                    SET applies_to_agent_keys = array_remove(applies_to_agent_keys, :key_id),
                        updated_at = NOW()
                    WHERE organization_id = :org_id
                      AND :key_id = ANY(applies_to_agent_keys)
                """),
                {"org_id": org_id, "key_id": key_id},
            )
        await db.commit()
        return dict(row._mapping) if row is not None else None
    return None


async def delete_agent_key(org_id: int, key_id: int) -> Optional[dict]:
    async with get_db() as db:
        result = await db.execute(
            text("""
                DELETE FROM ai_gateway_mcp_agent_keys
                WHERE organization_id = :org_id
                  AND id = :key_id
                  AND is_active = false
                RETURNING id, name
            """),
            {"org_id": org_id, "key_id": key_id},
        )
        await db.commit()
        row = result.first()
        return dict(row._mapping) if row is not None else None
    return False
