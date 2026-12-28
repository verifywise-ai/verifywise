"""tool definitions of MCP servers and their review state

ai_gateway_mcp_tool_definitions: every distinct definition a tool has offered,
with its hash and the decision an Admin made on it (NULL: nobody has decided).

ai_gateway_mcp_tools gains a review state, the definition that is approved, the
one the server offers now, hold_on_change, which a rejection sets so that the
tool holds on every change until the next approval, and logged_at, when a log
row was last written per state, so that a server that keeps changing a tool does
not fill the log.

ai_gateway_mcp_servers gains what happens when a tool changes (hold or alert),
when its tools were first accepted (baseline_at), and when they were last
checked, tried and announced.

Existing tools are accepted as they are: each gets one approved definition
without a hash, because title, output schema and annotations were never stored.
decided_by stays NULL, as no person approved it, and from_upgrade is set, so the
tools page can say so. Their servers get a baseline.

A rollback (downgrade) first deactivates every tool that is held or blocked at
that moment, so none opens to agents once the review state is gone. The stored
definitions and the decisions on them are lost.

Revision ID: a0027
Revises: a0026
Create Date: 2026-12-22
"""

from typing import Sequence, Union

from alembic import op

revision: str = "a0027"
down_revision: Union[str, None] = "a0026"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.execute("SET search_path TO verifywise")
    op.execute(
        """
        ALTER TABLE ai_gateway_mcp_servers
            ADD COLUMN IF NOT EXISTS on_tool_change VARCHAR(10) NOT NULL DEFAULT 'hold'
                CHECK (on_tool_change IN ('hold', 'alert')),
            ADD COLUMN IF NOT EXISTS baseline_at TIMESTAMP WITH TIME ZONE,
            ADD COLUMN IF NOT EXISTS last_tool_check_at TIMESTAMP WITH TIME ZONE,
            ADD COLUMN IF NOT EXISTS last_tool_check_attempt_at TIMESTAMP WITH TIME ZONE,
            ADD COLUMN IF NOT EXISTS last_tool_notice_at TIMESTAMP WITH TIME ZONE
        """
    )
    op.execute(
        """
        CREATE TABLE IF NOT EXISTS ai_gateway_mcp_tool_definitions (
            id SERIAL PRIMARY KEY,
            organization_id INTEGER NOT NULL
                REFERENCES organizations(id) ON DELETE CASCADE,
            tool_id INTEGER NOT NULL
                REFERENCES ai_gateway_mcp_tools(id) ON DELETE CASCADE,
            definition_hash VARCHAR(64),
            definition JSONB NOT NULL,
            first_offered_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW(),
            announced_at TIMESTAMP WITH TIME ZONE,
            decision VARCHAR(10) CHECK (decision IN ('approved', 'rejected')),
            decided_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
            decided_at TIMESTAMP WITH TIME ZONE,
            from_upgrade BOOLEAN NOT NULL DEFAULT FALSE,
            UNIQUE (tool_id, definition_hash)
        )
        """
    )
    op.execute(
        "CREATE INDEX IF NOT EXISTS idx_gw_mcp_tool_def_org_tool "
        "ON ai_gateway_mcp_tool_definitions(organization_id, tool_id)"
    )
    # The two tables reference each other, so these columns come after the table.
    op.execute(
        """
        ALTER TABLE ai_gateway_mcp_tools
            ADD COLUMN IF NOT EXISTS review_state VARCHAR(10) NOT NULL DEFAULT 'approved'
                CHECK (review_state IN ('approved', 'changed', 'new', 'rejected')),
            ADD COLUMN IF NOT EXISTS approved_definition_id INTEGER
                REFERENCES ai_gateway_mcp_tool_definitions(id) ON DELETE SET NULL,
            ADD COLUMN IF NOT EXISTS offered_definition_id INTEGER
                REFERENCES ai_gateway_mcp_tool_definitions(id) ON DELETE SET NULL,
            ADD COLUMN IF NOT EXISTS hold_on_change BOOLEAN NOT NULL DEFAULT false,
            ADD COLUMN IF NOT EXISTS logged_at JSONB
        """
    )
    # Deleting a definition looks up the tools that reference it.
    op.execute(
        "CREATE INDEX IF NOT EXISTS idx_gw_mcp_tool_approved_def "
        "ON ai_gateway_mcp_tools(approved_definition_id) "
        "WHERE approved_definition_id IS NOT NULL"
    )
    op.execute(
        "CREATE INDEX IF NOT EXISTS idx_gw_mcp_tool_offered_def "
        "ON ai_gateway_mcp_tools(offered_definition_id) "
        "WHERE offered_definition_id IS NOT NULL"
    )
    # Inactive tools too: one that returns is compared with what it was.
    op.execute(
        """
        INSERT INTO ai_gateway_mcp_tool_definitions
            (organization_id, tool_id, definition, decision, decided_at, from_upgrade)
        SELECT
            t.organization_id,
            t.id,
            jsonb_build_object(
                'name', t.tool_name,
                'description', t.description,
                'inputSchema', t.input_schema
            ),
            'approved',
            NOW(),
            TRUE
        FROM ai_gateway_mcp_tools t
        """
    )
    op.execute(
        """
        UPDATE ai_gateway_mcp_tools t
        SET approved_definition_id = d.id,
            offered_definition_id = d.id
        FROM ai_gateway_mcp_tool_definitions d
        WHERE d.tool_id = t.id
          AND d.organization_id = t.organization_id
        """
    )
    op.execute(
        """
        UPDATE ai_gateway_mcp_servers s
        SET baseline_at = NOW()
        WHERE EXISTS (
            SELECT 1
            FROM ai_gateway_mcp_tools t
            WHERE t.server_id = s.id
              AND t.organization_id = s.organization_id
        )
        """
    )


def downgrade() -> None:
    op.execute("SET search_path TO verifywise")
    # Without review_state a held or rejected tool would be open to agents:
    # switch those off before the columns go. A changed tool on an alert server
    # runs on its approved definition, so it stays on.
    op.execute(
        """
        UPDATE ai_gateway_mcp_tools t
        SET is_active = false
        FROM ai_gateway_mcp_servers s
        WHERE s.id = t.server_id
          AND s.organization_id = t.organization_id
          AND (
              t.review_state IN ('new', 'rejected')
              OR (
                  t.review_state = 'changed'
                  AND (t.hold_on_change OR s.on_tool_change <> 'alert')
              )
          )
        """
    )
    op.execute("DROP INDEX IF EXISTS idx_gw_mcp_tool_approved_def")
    op.execute("DROP INDEX IF EXISTS idx_gw_mcp_tool_offered_def")
    op.execute(
        """
        ALTER TABLE ai_gateway_mcp_tools
            DROP COLUMN IF EXISTS review_state,
            DROP COLUMN IF EXISTS approved_definition_id,
            DROP COLUMN IF EXISTS offered_definition_id,
            DROP COLUMN IF EXISTS hold_on_change,
            DROP COLUMN IF EXISTS logged_at
        """
    )
    op.execute("DROP TABLE IF EXISTS ai_gateway_mcp_tool_definitions")
    op.execute(
        """
        ALTER TABLE ai_gateway_mcp_servers
            DROP COLUMN IF EXISTS on_tool_change,
            DROP COLUMN IF EXISTS baseline_at,
            DROP COLUMN IF EXISTS last_tool_check_at,
            DROP COLUMN IF EXISTS last_tool_check_attempt_at,
            DROP COLUMN IF EXISTS last_tool_notice_at
        """
    )
