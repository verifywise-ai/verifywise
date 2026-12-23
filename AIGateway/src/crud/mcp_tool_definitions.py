"""Tool definitions of MCP servers and the review state of their tools.

Every function but decide_definitions takes the open session, so the caller owns
the transaction: the state of a tool and the log row about it are committed
together or not at all. decide_definitions is one whole transaction itself.
"""

import json
from typing import Any, Optional

from sqlalchemy import text

import crud.mcp_approvals as mcp_approvals
from database.db import get_db
from services.mcp_tool_definitions import CHANGED, NEW, REJECTED
from services.mcp_tool_review import decision_log_entry, tool_columns

# Per tool, besides the approved, the offered and every rejected definition.
KEPT_OTHER_DEFINITIONS = 20

# A log row about a tool is written at most this often per kind (claim_log_row).
LOG_INTERVAL_HOURS = 24

# The states in which a tool offers something an Admin can approve or reject.
APPROVABLE_STATES = (NEW, CHANGED, REJECTED)
REJECTABLE_STATES = (NEW, CHANGED)


class ToolNotFound(Exception):
    """A tool to decide on is not in this organization (or not on this server)."""


class StaleOffer(Exception):
    """These tools offer another definition than the one reviewed, or have
    nothing to decide."""

    def __init__(self, tool_names: list[str]):
        super().__init__(f"Nothing to decide for: {', '.join(tool_names)}")
        self.tool_names = tool_names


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
            SELECT id, name, url, auth_type, auth_config, approval_status,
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
                   COALESCE(t.logged_at, CAST('{}' AS jsonb)) ? 'skipped' AS log_row_skipped,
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
    """Make a definition the approved and offered one of its tool. An older
    approval no longer counts, and what was announced before may be announced
    again. Rejections stay. The definition no longer counts as accepted at the
    upgrade, as a person has approved it now."""
    await db.execute(
        text("""
            UPDATE ai_gateway_mcp_tool_definitions
            SET decision = NULL, decided_by = NULL, decided_at = NULL, announced_at = NULL
            WHERE organization_id = :org_id
              AND tool_id = :tool_id
              AND id <> :definition_id
              AND decision IS DISTINCT FROM 'rejected'
        """),
        {"org_id": org_id, "tool_id": tool_id, "definition_id": definition_id},
    )
    await db.execute(
        text("""
            UPDATE ai_gateway_mcp_tool_definitions
            SET decision = 'approved', decided_by = :user_id, decided_at = NOW(), from_upgrade = FALSE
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
                logged_at = NULL,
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


async def claim_log_row(db, org_id: int, tool_id: int, kind: str) -> bool:
    """Whether a discovery may write a log row of this kind about the tool now:
    the state the tool comes into, or "removed". Once per kind in 24 hours, so a
    server that changes a tool at every check does not fill the log, while the
    first time in each state is always logged. An Admin's decision starts anew.
    A row about the tool's state settles the ones left out before it
    (note_skipped_log_row); "removed" says nothing about the state."""
    result = await db.execute(
        text("""
            UPDATE ai_gateway_mcp_tools
            SET logged_at = (
                    CASE WHEN CAST(:kind AS text) = 'removed'
                         THEN COALESCE(logged_at, CAST('{}' AS jsonb))
                         ELSE COALESCE(logged_at, CAST('{}' AS jsonb)) - 'skipped' END
                ) || jsonb_build_object(CAST(:kind AS text), NOW())
            WHERE organization_id = :org_id
              AND id = :tool_id
              AND COALESCE(
                  CAST(logged_at ->> CAST(:kind AS text) AS timestamptz)
                      <= NOW() - make_interval(hours => :hours),
                  true)
            RETURNING id
        """),
        {"org_id": org_id, "tool_id": tool_id, "kind": kind, "hours": LOG_INTERVAL_HOURS},
    )
    return result.mappings().first() is not None


async def note_skipped_log_row(db, org_id: int, tool_id: int) -> None:
    """Remember that claim_log_row left out a row about the tool's state. A later
    check writes one for the state it is in then, so the log does not end on an
    older state."""
    await db.execute(
        text("""
            UPDATE ai_gateway_mcp_tools
            SET logged_at = COALESCE(logged_at, CAST('{}' AS jsonb))
                || jsonb_build_object('skipped', NOW())
            WHERE organization_id = :org_id AND id = :tool_id
        """),
        {"org_id": org_id, "tool_id": tool_id},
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
) -> list[dict]:
    """Switch off the tools the server no longer offers and return them, by name;
    their state stays."""
    result = await db.execute(
        text("""
            UPDATE ai_gateway_mcp_tools
            SET is_active = false, updated_at = NOW()
            WHERE organization_id = :org_id
              AND server_id = :server_id
              AND is_active = true
              AND tool_name <> ALL(CAST(:offered_names AS text[]))
            RETURNING id, tool_name, review_state
        """),
        {"org_id": org_id, "server_id": server_id, "offered_names": offered_names},
    )
    return sorted((dict(row) for row in result.mappings().all()), key=lambda row: row["tool_name"])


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


async def mark_tools_checked(db, org_id: int, server_id: int, *, set_baseline: bool) -> None:
    """Record a successful check. ``set_baseline``: it is also the server's
    baseline, unless there is one."""
    await db.execute(
        text("""
            UPDATE ai_gateway_mcp_servers
            SET last_tool_check_at = NOW(),
                baseline_at = CASE WHEN CAST(:set_baseline AS boolean)
                                   THEN COALESCE(baseline_at, NOW()) ELSE baseline_at END
            WHERE organization_id = :org_id AND id = :server_id
        """),
        {"org_id": org_id, "server_id": server_id, "set_baseline": set_baseline},
    )


async def start_tool_check(db, org_id: int, server_id: int) -> Optional[dict]:
    """Record that the regular check tries the server now and return what a
    discovery needs from it; None when it is no longer to be checked."""
    result = await db.execute(
        text("""
            UPDATE ai_gateway_mcp_servers
            SET last_tool_check_attempt_at = NOW()
            WHERE organization_id = :org_id
              AND id = :server_id
              AND is_active
              AND approval_status = 'active'
              AND baseline_at IS NOT NULL
            RETURNING id, name, url, auth_type, auth_config, approval_status
        """),
        {"org_id": org_id, "server_id": server_id},
    )
    row = result.mappings().first()
    return dict(row) if row else None


async def notice_is_recent(db, org_id: int, server_id: int, quiet_seconds: int) -> bool:
    """Whether the server's last notice is younger than ``quiet_seconds``. What it
    offers now does not matter: a server that changes on every read would
    otherwise be announced every time. end_quiet_period ends the wait early."""
    result = await db.execute(
        text("""
            SELECT last_tool_notice_at > NOW() - make_interval(secs => :quiet_seconds)
            FROM ai_gateway_mcp_servers
            WHERE organization_id = :org_id AND id = :server_id
        """),
        {"org_id": org_id, "server_id": server_id, "quiet_seconds": quiet_seconds},
    )
    return bool(result.scalar())


async def end_quiet_period(db, org_id: int, server_id: int) -> None:
    """After an Admin's decision: forget the server's last notice when none of its
    tools waits for review, so that the next change is announced at once. Not for
    a discovery: a server that keeps taking changes back would reset the wait."""
    await db.execute(
        text("""
            UPDATE ai_gateway_mcp_servers s
            SET last_tool_notice_at = NULL
            WHERE s.organization_id = :org_id
              AND s.id = :server_id
              AND s.last_tool_notice_at IS NOT NULL
              AND NOT EXISTS (
                  SELECT 1 FROM ai_gateway_mcp_tools t
                  WHERE t.organization_id = s.organization_id
                    AND t.server_id = s.id
                    AND t.is_active
                    AND t.review_state IN ('new', 'changed')
              )
        """),
        {"org_id": org_id, "server_id": server_id},
    )


async def mark_announced(
    db, org_id: int, server_id: int, tool_names: list[str], *, start_quiet_period: bool
) -> list[dict]:
    """Mark the offered definitions of these tools as announced and, with
    ``start_quiet_period``, the time of the server's notice. Leaves out what was
    announced or decided before; returns the tools that were marked."""
    result = await db.execute(
        text("""
            UPDATE ai_gateway_mcp_tool_definitions d
            SET announced_at = NOW()
            FROM ai_gateway_mcp_tools t
            WHERE d.organization_id = :org_id
              AND t.organization_id = :org_id
              AND t.server_id = :server_id
              AND t.offered_definition_id = d.id
              AND t.tool_name = ANY(CAST(:tool_names AS text[]))
              AND t.is_active
              AND t.review_state IN ('new', 'changed')
              AND d.decision IS NULL
              AND d.announced_at IS NULL
            RETURNING t.tool_name, t.review_state, t.hold_on_change
        """),
        {"org_id": org_id, "server_id": server_id, "tool_names": tool_names},
    )
    marked = [dict(row) for row in result.mappings().all()]
    if marked and start_quiet_period:
        await db.execute(
            text("""
                UPDATE ai_gateway_mcp_servers SET last_tool_notice_at = NOW()
                WHERE organization_id = :org_id AND id = :server_id
            """),
            {"org_id": org_id, "server_id": server_id},
        )
    return marked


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


async def get_tool_servers(db, org_id: int, tool_ids: list[int]) -> dict[int, int]:
    """{tool id: server id} for the ids that are tools of this organization."""
    result = await db.execute(
        text("""
            SELECT id, server_id FROM ai_gateway_mcp_tools
            WHERE organization_id = :org_id
              AND id = ANY(CAST(:tool_ids AS integer[]))
        """),
        {"org_id": org_id, "tool_ids": tool_ids},
    )
    return {row["id"]: row["server_id"] for row in result.mappings().all()}


async def lock_tools(db, org_id: int, tool_ids: list[int]) -> list[dict]:
    """Lock tools and return their state with the definition they offer now. Take
    lock_server first: a discovery changes tools under that lock only."""
    result = await db.execute(
        text("""
            SELECT t.id, t.server_id, t.tool_name, t.is_active, t.review_state,
                   t.offered_definition_id,
                   a.definition_hash AS approved_hash,
                   o.definition_hash AS offered_hash,
                   o.definition
            FROM ai_gateway_mcp_tools t
            LEFT JOIN ai_gateway_mcp_tool_definitions a
                ON a.id = t.approved_definition_id AND a.organization_id = t.organization_id
            LEFT JOIN ai_gateway_mcp_tool_definitions o
                ON o.id = t.offered_definition_id AND o.organization_id = t.organization_id
            WHERE t.organization_id = :org_id
              AND t.id = ANY(CAST(:tool_ids AS integer[]))
            ORDER BY t.id
            FOR UPDATE OF t
        """),
        {"org_id": org_id, "tool_ids": tool_ids},
    )
    return [
        {**row, "definition": _decoded(row["definition"])} for row in result.mappings().all()
    ]


async def reject_definition(
    db, org_id: int, tool_id: int, definition_id: int, user_id: int
) -> None:
    """Refuse the offered definition. The tool is blocked, and holds on every
    later change until an approval, also on a server set to alert."""
    await db.execute(
        text("""
            UPDATE ai_gateway_mcp_tool_definitions
            SET decision = 'rejected', decided_by = :user_id, decided_at = NOW()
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
            SET review_state = 'rejected', hold_on_change = true, logged_at = NULL,
                updated_at = NOW()
            WHERE organization_id = :org_id AND id = :tool_id
        """),
        {"org_id": org_id, "tool_id": tool_id},
    )


async def set_governance(
    db,
    org_id: int,
    tool_id: int,
    risk_level: Optional[str],
    requires_approval: Optional[bool],
) -> None:
    """Set the risk level and the approval flag of a tool; None keeps the value."""
    await db.execute(
        text("""
            UPDATE ai_gateway_mcp_tools
            SET risk_level = COALESCE(CAST(:risk_level AS text), risk_level),
                requires_approval = COALESCE(
                    CAST(:requires_approval AS boolean), requires_approval)
            WHERE organization_id = :org_id AND id = :tool_id
        """),
        {
            "org_id": org_id,
            "tool_id": tool_id,
            "risk_level": risk_level,
            "requires_approval": requires_approval,
        },
    )


async def get_decided_tools(db, org_id: int, tool_ids: list[int]) -> list[dict]:
    """The tool rows after a decision."""
    result = await db.execute(
        text("""
            SELECT id, server_id, tool_name, description, input_schema, risk_level,
                   requires_approval, is_active, review_state, hold_on_change,
                   approved_definition_id, offered_definition_id
            FROM ai_gateway_mcp_tools
            WHERE organization_id = :org_id
              AND id = ANY(CAST(:tool_ids AS integer[]))
            ORDER BY id
        """),
        {"org_id": org_id, "tool_ids": tool_ids},
    )
    return [dict(row) for row in result.mappings().all()]


async def decide_definitions(
    org_id: int,
    user_id: int,
    decisions: list[dict],
    *,
    approve: bool,
    overrides: Optional[dict] = None,
    server_id: Optional[int] = None,
) -> list[dict]:
    """Approve or reject the offered definition of tools, all or none.

    ``decisions`` holds {"tool_id", "offered_hash"}, the hash being the one the
    Admin reviewed. ``overrides`` may set risk_level and requires_approval with an
    approval. With ``server_id``, tools of another server are not found.

    Returns the updated tools. Raises ToolNotFound, or StaleOffer when a tool
    offers something else now or has nothing to decide; nothing is written then."""
    reviewed = {decision["tool_id"]: decision["offered_hash"] for decision in decisions}
    tool_ids = sorted(reviewed)
    overrides = overrides or {}

    async with get_db() as db:
        servers = await get_tool_servers(db, org_id, tool_ids)
        if len(servers) != len(tool_ids):
            raise ToolNotFound()
        if server_id is not None and any(found != server_id for found in servers.values()):
            raise ToolNotFound()

        # The server rows first, in id order. A discovery holds that lock while it
        # reads and writes tools, so what is compared below is what it left.
        for locked_id in sorted(set(servers.values())):
            if await lock_server(db, org_id, locked_id) is None:
                raise ToolNotFound()
        tools = await lock_tools(db, org_id, tool_ids)
        if len(tools) != len(tool_ids):
            raise ToolNotFound()

        # A tool the server stopped offering has nothing to decide: approving it
        # would switch it on again.
        states = APPROVABLE_STATES if approve else REJECTABLE_STATES
        stale = [
            tool["tool_name"]
            for tool in tools
            if not tool["is_active"]
            or tool["review_state"] not in states
            or tool["offered_hash"] is None
            or tool["offered_hash"] != reviewed[tool["id"]]
        ]
        if stale:
            raise StaleOffer(stale)

        actor_name = await get_display_name(db, user_id)
        for tool in tools:
            tool_id, definition_id = tool["id"], tool["offered_definition_id"]
            if approve:
                description, input_schema = tool_columns(tool["definition"])
                await approve_definition(
                    db, org_id, tool_id, definition_id, user_id, description, input_schema
                )
                if overrides:
                    await set_governance(
                        db,
                        org_id,
                        tool_id,
                        overrides.get("risk_level"),
                        overrides.get("requires_approval"),
                    )
                await mcp_approvals.end_open_requests(db, org_id, tool_id)
            else:
                await reject_definition(db, org_id, tool_id, definition_id, user_id)
            entry = decision_log_entry(
                approve=approve,
                tool_id=tool_id,
                tool_name=tool["tool_name"],
                offered_hash=tool["offered_hash"],
                approved_hash=tool["approved_hash"],
                actor_id=user_id,
                actor_name=actor_name,
            )
            await insert_tool_log(db, org_id, tool["server_id"], entry)
        for decided_id in sorted(set(servers.values())):
            await end_quiet_period(db, org_id, decided_id)

        updated = await get_decided_tools(db, org_id, tool_ids)
        await db.commit()
    return updated
