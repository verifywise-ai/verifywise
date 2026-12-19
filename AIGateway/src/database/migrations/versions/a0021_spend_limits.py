"""spend limits per virtual key, key tag and end user

A spend limit caps the /v1 calls of one scope for a calendar period (day, week
starting Monday, or month, on the database clock):

    key       one virtual key
    tag       every key whose metadata, set by an Admin, has tag_name = tag_value
    end_user  the end user an app names in a request's `user` field: one user
              (end_user set) or each user on their own (end_user NULL)

A limit has any of: a USD cap, a token cap, a tokens-per-minute and a
requests-per-minute cap. Usage per period lives in ai_gateway_spend_limit_usage,
one row per limit, subject and period. The subject of an end_user limit is
'<virtual key id>:<sha256 of the user>' (usage counts per app and user, and the
raw user is not stored); '' for the other scopes. A new period starts a new row, so no reset job is needed; old rows
are pruned by the monthly virtual key reset.

Revision ID: a0021
Revises: a0020
Create Date: 2026-12-15
"""

from typing import Sequence, Union

from alembic import op

revision: str = "a0021"
down_revision: Union[str, None] = "a0020"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.execute("SET search_path TO verifywise")
    op.execute(
        """
        CREATE TABLE IF NOT EXISTS ai_gateway_spend_limits (
            id SERIAL PRIMARY KEY,
            organization_id INTEGER NOT NULL
                REFERENCES organizations(id) ON DELETE CASCADE,
            name VARCHAR(100) NOT NULL,
            scope VARCHAR(16) NOT NULL CHECK (scope IN ('key', 'tag', 'end_user')),
            virtual_key_id INTEGER NULL
                REFERENCES ai_gateway_virtual_keys(id) ON DELETE CASCADE,
            tag_name VARCHAR(64) NULL,
            tag_value VARCHAR(512) NULL,
            -- NULL on an end_user limit: each end user has the cap on their own.
            end_user VARCHAR(256) NULL,
            period VARCHAR(8) NOT NULL CHECK (period IN ('day', 'week', 'month')),
            max_budget_usd DECIMAL(12,2) NULL CHECK (max_budget_usd IS NULL OR max_budget_usd > 0),
            max_tokens BIGINT NULL CHECK (max_tokens IS NULL OR max_tokens > 0),
            tpm_limit INTEGER NULL CHECK (tpm_limit IS NULL OR tpm_limit > 0),
            rpm_limit INTEGER NULL CHECK (rpm_limit IS NULL OR rpm_limit > 0),
            is_active BOOLEAN NOT NULL DEFAULT TRUE,
            created_by INTEGER NULL,
            created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW(),
            updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW(),
            CONSTRAINT spend_limit_has_cap CHECK (
                max_budget_usd IS NOT NULL OR max_tokens IS NOT NULL
                OR tpm_limit IS NOT NULL OR rpm_limit IS NOT NULL
            ),
            CONSTRAINT spend_limit_scope_fields CHECK (
                (scope = 'key' AND virtual_key_id IS NOT NULL
                    AND tag_name IS NULL AND tag_value IS NULL AND end_user IS NULL)
                OR (scope = 'tag' AND tag_name IS NOT NULL AND tag_value IS NOT NULL
                    AND virtual_key_id IS NULL AND end_user IS NULL)
                OR (scope = 'end_user' AND virtual_key_id IS NULL
                    AND tag_name IS NULL AND tag_value IS NULL)
            )
        )
        """
    )
    op.execute(
        "CREATE INDEX IF NOT EXISTS idx_ai_gateway_spend_limits_org "
        "ON ai_gateway_spend_limits (organization_id) WHERE is_active"
    )
    op.execute(
        """
        CREATE TABLE IF NOT EXISTS ai_gateway_spend_limit_usage (
            limit_id INTEGER NOT NULL
                REFERENCES ai_gateway_spend_limits(id) ON DELETE CASCADE,
            subject VARCHAR(256) NOT NULL DEFAULT '',
            period_start TIMESTAMP WITH TIME ZONE NOT NULL,
            -- Includes the estimates of calls still running, swapped for their
            -- actual cost and tokens when they finish.
            spend_usd DECIMAL(20,8) NOT NULL DEFAULT 0,
            tokens BIGINT NOT NULL DEFAULT 0,
            updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW(),
            PRIMARY KEY (limit_id, subject, period_start)
        )
        """
    )
    op.execute(
        "CREATE INDEX IF NOT EXISTS idx_ai_gateway_spend_limit_usage_period "
        "ON ai_gateway_spend_limit_usage (period_start)"
    )


def downgrade() -> None:
    op.execute("SET search_path TO verifywise")
    op.execute("DROP TABLE IF EXISTS ai_gateway_spend_limit_usage")
    op.execute("DROP TABLE IF EXISTS ai_gateway_spend_limits")
