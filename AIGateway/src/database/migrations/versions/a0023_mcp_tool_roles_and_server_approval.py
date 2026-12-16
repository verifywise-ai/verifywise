"""tool roles for MCP agent keys and approval of MCP servers

ai_gateway_mcp_tool_roles: a named set of what an agent may call. A role caps
the risk level of the tools (max_risk_level), and can narrow them to chosen
servers (allowed_server_ids) and tool names (allowed_tools); an empty list
means no narrowing on that axis. Roles are for agents, not for users.

ai_gateway_mcp_agent_key_roles: which roles an agent key holds. A key with no
roles keeps working as before.

ai_gateway_mcp_servers gains an approval state: a server an agent or member
adds can wait in pending_review until an Admin approves it. Existing servers
are active, so nothing already connected changes.

A rollback (downgrade) deactivates every server that is not approved
(pending_review or rejected), so none opens to agents once the approval state
is gone, and it removes tool roles: keys go back to their allow and block
lists, with no risk ceiling from a role.

Revision ID: a0023
Revises: a0022
Create Date: 2026-12-16
"""

from typing import Sequence, Union

from alembic import op

revision: str = "a0023"
down_revision: Union[str, None] = "a0022"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

def upgrade() -> None:
    op.execute("SET search_path TO verifywise")
    op.execute(
        """
        CREATE TABLE IF NOT EXISTS ai_gateway_mcp_tool_roles (
            id SERIAL PRIMARY KEY,
            organization_id INTEGER NOT NULL
                REFERENCES organizations(id) ON DELETE CASCADE,
            name VARCHAR(255) NOT NULL,
            description TEXT,
            max_risk_level VARCHAR(20) NOT NULL
                CHECK (max_risk_level IN ('low', 'medium', 'high', 'critical')),
            allowed_server_ids INTEGER[] NOT NULL DEFAULT '{}',
            allowed_tools TEXT[] NOT NULL DEFAULT '{}',
            created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
            created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW(),
            updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW(),
            UNIQUE (organization_id, name)
        )
        """
    )
    op.execute(
        """
        CREATE TABLE IF NOT EXISTS ai_gateway_mcp_agent_key_roles (
            organization_id INTEGER NOT NULL
                REFERENCES organizations(id) ON DELETE CASCADE,
            agent_key_id INTEGER NOT NULL
                REFERENCES ai_gateway_mcp_agent_keys(id) ON DELETE CASCADE,
            role_id INTEGER NOT NULL
                REFERENCES ai_gateway_mcp_tool_roles(id) ON DELETE CASCADE,
            PRIMARY KEY (agent_key_id, role_id)
        )
        """
    )
    op.execute(
        "CREATE INDEX IF NOT EXISTS idx_gw_mcp_akr_role "
        "ON ai_gateway_mcp_agent_key_roles(role_id)"
    )
    op.execute(
        """
        ALTER TABLE ai_gateway_mcp_servers
            ADD COLUMN IF NOT EXISTS approval_status VARCHAR(20) NOT NULL DEFAULT 'active',
            ADD COLUMN IF NOT EXISTS submitted_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
            ADD COLUMN IF NOT EXISTS reviewed_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
            ADD COLUMN IF NOT EXISTS submitted_at TIMESTAMP WITH TIME ZONE,
            ADD COLUMN IF NOT EXISTS reviewed_at TIMESTAMP WITH TIME ZONE,
            ADD COLUMN IF NOT EXISTS review_notes TEXT
        """
    )
    op.execute(
        "ALTER TABLE ai_gateway_mcp_servers "
        "DROP CONSTRAINT IF EXISTS ai_gateway_mcp_servers_approval_status_check"
    )
    op.execute(
        "ALTER TABLE ai_gateway_mcp_servers "
        "ADD CONSTRAINT ai_gateway_mcp_servers_approval_status_check "
        "CHECK (approval_status IN ('active', 'pending_review', 'rejected'))"
    )


def downgrade() -> None:
    op.execute("SET search_path TO verifywise")
    # Without approval_status a pending or rejected server would be open to
    # agents again: switch those off before the column goes.
    op.execute(
        "UPDATE ai_gateway_mcp_servers SET is_active = false "
        "WHERE approval_status <> 'active'"
    )
    op.execute(
        "ALTER TABLE ai_gateway_mcp_servers "
        "DROP CONSTRAINT IF EXISTS ai_gateway_mcp_servers_approval_status_check"
    )
    op.execute(
        """
        ALTER TABLE ai_gateway_mcp_servers
            DROP COLUMN IF EXISTS approval_status,
            DROP COLUMN IF EXISTS submitted_by,
            DROP COLUMN IF EXISTS reviewed_by,
            DROP COLUMN IF EXISTS submitted_at,
            DROP COLUMN IF EXISTS reviewed_at,
            DROP COLUMN IF EXISTS review_notes
        """
    )
    op.execute("DROP TABLE IF EXISTS ai_gateway_mcp_agent_key_roles")
    op.execute("DROP TABLE IF EXISTS ai_gateway_mcp_tool_roles")
