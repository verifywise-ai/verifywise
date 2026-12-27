"""per-agent-key switch: block native tool calls over the rate limit

Adds block_over_rate_limit to MCP agent keys. It decides what the native hook
(POST /v1/mcp/hook) answers for an enforce key that is over its rate_limit_rpm:

  false  "rate_limited": the caller's fail mode decides, and the default one
         runs the call (the prior behavior)
  true   "deny": the call does not run

Keys that exist when this runs get false, so nothing changes for them. Keys
created afterwards get true, also when the INSERT does not name the column.

Revision ID: a0029
Revises: a0028
Create Date: 2026-12-27
"""

from typing import Sequence, Union

from alembic import op

revision: str = "a0029"
down_revision: Union[str, None] = "a0028"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.execute("SET search_path TO verifywise")
    # Two steps on purpose: the rows already there take the first default. Run
    # again, neither statement changes a row.
    op.execute(
        "ALTER TABLE ai_gateway_mcp_agent_keys "
        "ADD COLUMN IF NOT EXISTS block_over_rate_limit BOOLEAN NOT NULL DEFAULT FALSE"
    )
    op.execute(
        "ALTER TABLE ai_gateway_mcp_agent_keys "
        "ALTER COLUMN block_over_rate_limit SET DEFAULT TRUE"
    )


def downgrade() -> None:
    op.execute("SET search_path TO verifywise")
    op.execute(
        "ALTER TABLE ai_gateway_mcp_agent_keys DROP COLUMN IF EXISTS block_over_rate_limit"
    )
