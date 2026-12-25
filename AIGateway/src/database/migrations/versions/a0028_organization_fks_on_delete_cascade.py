"""organization references ON DELETE CASCADE

The tables of a0001 and a0004 referenced organizations(id) with no ON DELETE
action, so an organization that had any row in them could not be deleted.
Each constraint is recreated with ON DELETE CASCADE, as the later gateway
tables already declare it. The log tables' delete guards and the append-only
seal tables let a delete through once the organization row is gone.

Same approach as a0016: constraints are found by table and column, absent
tables are skipped, and each one is added NOT VALID and then validated in its
own transaction.

Revision ID: a0028
Revises: a0027
Create Date: 2026-12-25
"""

from typing import Sequence, Union

from alembic import op

revision: str = "a0028"
down_revision: Union[str, None] = "a0027"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

TABLES: tuple[str, ...] = (
    "ai_gateway_api_keys",
    "ai_gateway_budgets",
    "ai_gateway_endpoint_change_history",
    "ai_gateway_endpoints",
    "ai_gateway_guardrail_change_history",
    "ai_gateway_guardrail_logs",
    "ai_gateway_guardrail_settings",
    "ai_gateway_guardrails",
    "ai_gateway_mcp_agent_keys",
    "ai_gateway_mcp_approval_requests",
    "ai_gateway_mcp_audit_logs",
    "ai_gateway_mcp_guardrail_rules",
    "ai_gateway_mcp_servers",
    "ai_gateway_mcp_tools",
    "ai_gateway_spend_logs",
    "ai_gateway_virtual_keys",
)


def _recreate_fk(table: str, on_delete: str) -> str:
    """SQL that drops the FK from table.organization_id and adds it back NOT
    VALID, with the given ON DELETE clause ('' for NO ACTION)."""
    return f"""
DO $$
DECLARE
    fk_name text;
BEGIN
    IF to_regclass('verifywise.{table}') IS NULL THEN
        RETURN;
    END IF;
    FOR fk_name IN
        SELECT c.conname
          FROM pg_constraint c
          JOIN pg_attribute a
            ON a.attrelid = c.conrelid AND a.attnum = ANY (c.conkey)
         WHERE c.contype = 'f'
           AND c.conrelid = 'verifywise.{table}'::regclass
           AND c.confrelid = 'verifywise.organizations'::regclass
           AND a.attname = 'organization_id'
    LOOP
        EXECUTE format('ALTER TABLE verifywise.{table} DROP CONSTRAINT %I', fk_name);
    END LOOP;
    ALTER TABLE verifywise.{table}
        ADD CONSTRAINT {table}_organization_id_fkey
        FOREIGN KEY (organization_id) REFERENCES verifywise.organizations(id) {on_delete} NOT VALID;
END $$;
"""


def _validate_fk(table: str) -> str:
    return f"""
DO $$
BEGIN
    IF to_regclass('verifywise.{table}') IS NOT NULL THEN
        ALTER TABLE verifywise.{table} VALIDATE CONSTRAINT {table}_organization_id_fkey;
    END IF;
END $$;
"""


def _apply(on_delete: str) -> None:
    with op.get_context().autocommit_block():
        for table in TABLES:
            op.execute(_recreate_fk(table, on_delete))
            op.execute(_validate_fk(table))


def upgrade() -> None:
    _apply("ON DELETE CASCADE")


def downgrade() -> None:
    _apply("")
