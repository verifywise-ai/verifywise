"""per-organization AI spend quota tiers

A quota is a monthly AI spend ceiling the deployment sets for an organization,
on top of the budget the organization's Admin sets (ai_gateway_budgets), which
cannot raise it. Tier names and their ceilings live in configuration
(AI_GATEWAY_QUOTA_TIERS); this table holds each organization's assigned tier,
an optional ceiling of its own, and its spend in the current month. A row is
created on the organization's first priced request once quotas are on.

period_start is the month the spend belongs to: the reservation starts a new
month itself, so no reset job is needed.

Revision ID: a0020
Revises: a0019
Create Date: 2026-12-08
"""

from typing import Sequence, Union

from alembic import op

revision: str = "a0020"
down_revision: Union[str, None] = "a0019"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.execute("SET search_path TO verifywise")
    op.execute(
        """
        CREATE TABLE IF NOT EXISTS ai_gateway_org_quotas (
            id SERIAL PRIMARY KEY,
            organization_id INTEGER NOT NULL UNIQUE
                REFERENCES organizations(id) ON DELETE CASCADE,
            -- A name from AI_GATEWAY_QUOTA_TIERS; NULL means the default tier.
            tier VARCHAR(64) NULL,
            -- This organization's own ceiling, in place of its tier's.
            monthly_ceiling_usd DECIMAL(12,2) NULL
                CHECK (monthly_ceiling_usd IS NULL OR monthly_ceiling_usd > 0),
            -- 12 digits before the point: a ceiling may be far above $9,999.99, and an
            -- organization without one is counted with no limit.
            current_spend_usd DECIMAL(20,8) NOT NULL DEFAULT 0,
            period_start TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT DATE_TRUNC('month', NOW()),
            created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW(),
            updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW()
        )
        """
    )


def downgrade() -> None:
    op.execute("SET search_path TO verifywise")
    op.execute("DROP TABLE IF EXISTS ai_gateway_org_quotas")
