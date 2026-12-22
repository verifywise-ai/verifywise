"""Tool definitions of MCP servers and the review state of their tools.

Every function takes the open session, so the caller owns the transaction: the
state of a tool and the log row about it are committed together or not at all.
"""

import json
from typing import Any, Optional

from sqlalchemy import text

# Per tool, besides the approved, the offered and every rejected definition.
KEPT_OTHER_DEFINITIONS = 20


def _decoded(value: Any) -> dict:
    """A jsonb object; the driver may return it as text."""
    return json.loads(value) if isinstance(value, str) else value


async def lock_server(db, org_id: int, server_id: int) -> Optional[dict]:
    """Lock the server row and return what a discovery needs from it.

    The lock makes two discoveries of one server run one after the other;
    otherwise both would compare with the same old rows and report the same
    changes. NO KEY UPDATE, not UPDATE: inserts into tables with a foreign key
    to this row take KEY SHARE and must not wait."""
    result = await db.execute(
        text("""
            SELECT id, url, auth_type, auth_config, approval_status,
                   baseline_at, on_tool_change
            FROM ai_gateway_mcp_servers
            WHERE organization_id = :org_id AND id = :server_id
            FOR NO KEY UPDATE
        """),
        {"org_id": org_id, "server_id": server_id},
    )
    row = result.mappings().first()
    return dict(row) if row else None


async def get_server_tools(db, org_id: int, server_id: int) -> list[dict]:
    """The server's tools with the hashes of their approved and offered definitions.
    ``has_text`` says whether the row holds a description or an input schema."""
    result = await db.execute(
        text("""
            SELECT t.id, t.tool_name, t.is_active, t.review_state, t.hold_on_change,
                   t.approved_definition_id, t.offered_definition_id,
                   a.definition_hash AS approved_hash,
                   o.definition_hash AS offered_hash,
                   (COALESCE(t.description, '') <> ''
                    OR COALESCE(t.input_schema, CAST('{}' AS jsonb))
                       NOT IN (CAST('{}' AS jsonb), CAST('null' AS jsonb))) AS has_text
            FROM ai_gateway_mcp_tools t
            LEFT JOIN ai_gateway_mcp_tool_definitions a
                ON a.id = t.approved_definition_id AND a.organization_id = t.organization_id
            LEFT JOIN ai_gateway_mcp_tool_definitions o
                ON o.id = t.offered_definition_id AND o.organization_id = t.organization_id
            WHERE t.organization_id = :org_id AND t.server_id = :server_id
        """),
        {"org_id": org_id, "server_id": server_id},
    )
    return [dict(row) for row in result.mappings().all()]


async def get_server_definitions(db, org_id: int, server_id: int) -> list[dict]:
    """Every hashed definition of the server's tools, without the definition itself."""
    result = await db.execute(
        text("""
            SELECT d.id, d.tool_id, d.definition_hash, d.decision, d.announced_at
            FROM ai_gateway_mcp_tool_definitions d
            JOIN ai_gateway_mcp_tools t
                ON t.id = d.tool_id AND t.organization_id = d.organization_id
            WHERE d.organization_id = :org_id
              AND t.server_id = :server_id
              AND d.definition_hash IS NOT NULL
        """),
        {"org_id": org_id, "server_id": server_id},
    )
    return [dict(row) for row in result.mappings().all()]


async def get_definition(db, org_id: int, definition_id: int) -> dict:
    result = await db.execute(
        text("""
            SELECT definition FROM ai_gateway_mcp_tool_definitions
            WHERE organization_id = :org_id AND id = :definition_id
        """),
        {"org_id": org_id, "definition_id": definition_id},
    )
    return _decoded(result.mappings().first()["definition"])


async def as_stored(db, definition: dict) -> dict:
    """The definition as it reads back from jsonb, which rewrites numbers
    (1.8e308 becomes an integer), to compare with one that was stored."""
    result = await db.execute(
        text("SELECT CAST(:definition AS jsonb) AS definition"),
        {"definition": json.dumps(definition)},
    )
    return _decoded(result.mappings().first()["definition"])


async def insert_tool(db, org_id: int, server_id: int, tool_name: str) -> int:
    """A tool seen for the first time: nothing approved, so no description yet."""
    result = await db.execute(
        text("""
            INSERT INTO ai_gateway_mcp_tools
                (organization_id, server_id, tool_name, description, input_schema,
                 is_active, review_state)
            VALUES
                (:org_id, :server_id, :tool_name, NULL, CAST('{}' AS jsonb), true, 'new')
            RETURNING id
        """),
        {"org_id": org_id, "server_id": server_id, "tool_name": tool_name},
    )
    return result.mappings().first()["id"]


async def add_definition(
    db, org_id: int, tool_id: int, definition_hash: str, definition: dict
) -> dict:
    """Store a definition the tool offers for the first time. If it is there
    already, the stored row is returned with its decision."""
    params = {"org_id": org_id, "tool_id": tool_id, "definition_hash": definition_hash}
    result = await db.execute(
        text("""
            INSERT INTO ai_gateway_mcp_tool_definitions
                (organization_id, tool_id, definition_hash, definition)
            VALUES
                (:org_id, :tool_id, :definition_hash, CAST(:definition AS jsonb))
            ON CONFLICT (tool_id, definition_hash) DO NOTHING
            RETURNING id, tool_id, definition_hash, decision, announced_at
        """),
        {**params, "definition": json.dumps(definition)},
    )
    row = result.mappings().first()
    if row is None:
        result = await db.execute(
            text("""
                SELECT id, tool_id, definition_hash, decision, announced_at
                FROM ai_gateway_mcp_tool_definitions
                WHERE organization_id = :org_id
                  AND tool_id = :tool_id
                  AND definition_hash = :definition_hash
            """),
            params,
        )
        row = result.mappings().first()
    return dict(row)


async def adopt_stored_definition(db, org_id: int, tool_id: int) -> int:
    """For a tool row written without a definition (seeded data): store its text as
    the approved definition, without a hash, as the upgrade did (migration a0027).
    Returns the definition's id."""
    params = {"org_id": org_id, "tool_id": tool_id}
    result = await db.execute(
        text("""
            INSERT INTO ai_gateway_mcp_tool_definitions
                (organization_id, tool_id, definition, decision, decided_at)
            SELECT organization_id, id,
                   jsonb_build_object(
                       'name', tool_name,
                       'description', description,
                       'inputSchema', input_schema
                   ),
                   'approved', NOW()
            FROM ai_gateway_mcp_tools
            WHERE organization_id = :org_id AND id = :tool_id
            RETURNING id
        """),
        params,
    )
    definition_id = result.mappings().first()["id"]
    await db.execute(
        text("""
            UPDATE ai_gateway_mcp_tools
            SET approved_definition_id = :definition_id,
                offered_definition_id = :definition_id
            WHERE organization_id = :org_id AND id = :tool_id
        """),
        {**params, "definition_id": definition_id},
    )
    return definition_id


async def complete_upgraded_definition(
    db, org_id: int, definition_id: int, definition_hash: str, definition: dict
) -> None:
    """Fill in the hash and the fields that were not stored before the upgrade."""
    await db.execute(
        text("""
            UPDATE ai_gateway_mcp_tool_definitions
            SET definition_hash = :definition_hash,
                definition = CAST(:definition AS jsonb)
            WHERE organization_id = :org_id
              AND id = :definition_id
              AND definition_hash IS NULL
        """),
        {
            "org_id": org_id,
            "definition_id": definition_id,
            "definition_hash": definition_hash,
            "definition": json.dumps(definition),
        },
    )


async def approve_definition(
    db,
    org_id: int,
    tool_id: int,
    definition_id: int,
    user_id: int,
    description: str,
    input_schema: Any,
) -> None:
    """Make a definition the approved and offered one of its tool."""
    await db.execute(
        text("""
            UPDATE ai_gateway_mcp_tool_definitions
            SET decision = 'approved', decided_by = :user_id, decided_at = NOW()
            WHERE organization_id = :org_id AND id = :definition_id AND tool_id = :tool_id
        """),
        {
            "org_id": org_id,
            "tool_id": tool_id,
            "definition_id": definition_id,
            "user_id": user_id,
        },
    )
    await db.execute(
        text("""
            UPDATE ai_gateway_mcp_tools
            SET description = :description,
                input_schema = CAST(:input_schema AS jsonb),
                review_state = 'approved',
                approved_definition_id = :definition_id,
                offered_definition_id = :definition_id,
                hold_on_change = false,
                is_active = true,
                updated_at = NOW()
            WHERE organization_id = :org_id AND id = :tool_id
        """),
        {
            "org_id": org_id,
            "tool_id": tool_id,
            "definition_id": definition_id,
            "description": description,
            "input_schema": json.dumps(input_schema),
        },
    )


async def set_offered(db, org_id: int, tool_id: int, definition_id: int, state: str) -> None:
    """Record what the tool offers now and the state that follows. The description
    and input schema stay the approved ones; without any they are empty."""
    await db.execute(
        text("""
            UPDATE ai_gateway_mcp_tools
            SET review_state = :state,
                offered_definition_id = :definition_id,
                description = CASE WHEN approved_definition_id IS NULL
                                   THEN NULL ELSE description END,
                input_schema = CASE WHEN approved_definition_id IS NULL
                                    THEN CAST('{}' AS jsonb) ELSE input_schema END,
                is_active = true,
                updated_at = NOW()
            WHERE organization_id = :org_id AND id = :tool_id
        """),
        {"org_id": org_id, "tool_id": tool_id, "definition_id": definition_id, "state": state},
    )


async def deactivate_missing_tools(
    db, org_id: int, server_id: int, offered_names: list[str]
) -> None:
    """Switch off the tools the server no longer offers; their state stays."""
    await db.execute(
        text("""
            UPDATE ai_gateway_mcp_tools
            SET is_active = false, updated_at = NOW()
            WHERE organization_id = :org_id
              AND server_id = :server_id
              AND is_active = true
              AND tool_name <> ALL(CAST(:offered_names AS text[]))
        """),
        {"org_id": org_id, "server_id": server_id, "offered_names": offered_names},
    )


async def prune_definitions(db, org_id: int, server_id: int) -> None:
    """Keep each tool's approved and offered definition, every rejected one and the
    newest others. Without its row a rejected definition would come back as merely
    changed once a later approval has cleared hold_on_change."""
    await db.execute(
        text("""
            DELETE FROM ai_gateway_mcp_tool_definitions d
            USING (
                SELECT o.id,
                       ROW_NUMBER() OVER (
                           PARTITION BY o.tool_id
                           ORDER BY o.first_offered_at DESC, o.id DESC
                       ) AS position
                FROM ai_gateway_mcp_tool_definitions o
                JOIN ai_gateway_mcp_tools t
                    ON t.id = o.tool_id AND t.organization_id = o.organization_id
                WHERE o.organization_id = :org_id
                  AND t.server_id = :server_id
                  AND o.id IS DISTINCT FROM t.approved_definition_id
                  AND o.id IS DISTINCT FROM t.offered_definition_id
                  AND o.decision IS DISTINCT FROM 'rejected'
            ) others
            WHERE d.id = others.id
              AND d.organization_id = :org_id
              AND others.position > :kept
        """),
        {"org_id": org_id, "server_id": server_id, "kept": KEPT_OTHER_DEFINITIONS},
    )


async def mark_tools_checked(db, org_id: int, server_id: int) -> None:
    """Record a successful check; the first one is also the server's baseline."""
    await db.execute(
        text("""
            UPDATE ai_gateway_mcp_servers
            SET last_tool_check_at = NOW(),
                baseline_at = COALESCE(baseline_at, NOW())
            WHERE organization_id = :org_id AND id = :server_id
        """),
        {"org_id": org_id, "server_id": server_id},
    )


async def get_display_name(db, user_id: int) -> str:
    """Name for a log summary, built as for approval decisions
    (crud/mcp_approvals.decide_approval)."""
    result = await db.execute(
        text("""
            SELECT NULLIF(TRIM(COALESCE(name, '') || ' ' || COALESCE(surname, '')), '') AS name
            FROM users WHERE id = :user_id
        """),
        {"user_id": user_id},
    )
    row = result.mappings().first()
    return (row["name"] if row else None) or f"user {user_id}"


async def insert_tool_log(db, org_id: int, server_id: int, entry: dict) -> None:
    """An Agent Control log row about a tool definition (``mcp_tool_review.log_entry``).
    It is not a tool call, so it has no agent key and no arguments."""
    await db.execute(
        text("""
            INSERT INTO ai_gateway_mcp_audit_logs
                (organization_id, agent_key_id, server_id, tool_name,
                 arguments, result_status, result_summary, is_error, metadata)
            VALUES
                (:org_id, NULL, :server_id, :tool_name,
                 NULL, :status, :summary, false, CAST(:metadata AS jsonb))
        """),
        {
            "org_id": org_id,
            "server_id": server_id,
            "tool_name": entry["tool_name"],
            "status": entry["status"],
            "summary": entry["summary"],
            "metadata": json.dumps(entry["metadata"]),
        },
    )
