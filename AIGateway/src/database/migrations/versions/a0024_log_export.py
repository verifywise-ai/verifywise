"""locked copy of sealed AI Gateway logs: row text and export progress

A nightly job (off by default, switched on in the Helm values) copies sealed
log rows and the app's audit ledger to a bucket the customer owns and locks.

ai_gateway_log_row_text_<type>(row): the exact text the row hash of a0022
covers, so the copy carries text a reader can hash without the database:

    ai_gateway_log_row_hash_<type>(r)
        = encode(sha256(convert_to(ai_gateway_log_row_text_<type>(r), 'UTF8')), 'hex')

The functions are built from a0022's column lists, so text and hash cannot
drift apart.

ai_gateway_log_exports: how far the copy has got, one row per organization and
log type (spend, guardrail, agent_control, audit_ledger). exported_through is
a seal seq for the gateway types and an audit_ledger id for the ledger. Only
the job's last step writes it, after the upload succeeded.

mcp_audit_retention_days may now be 0: keep Agent Control logs indefinitely.
A rollback turns 0 back into NULL (the default period) before restoring >= 1.

Revision ID: a0024
Revises: a0023
Create Date: 2026-12-19
"""

import importlib.util
from pathlib import Path
from typing import Sequence, Union

from alembic import op

revision: str = "a0024"
down_revision: Union[str, None] = "a0023"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def _load_a0022():
    # Alembic version files are not a package: load the seals migration by path.
    path = Path(__file__).with_name("a0022_log_seals.py")
    spec = importlib.util.spec_from_file_location("_vw_gateway_a0022_log_seals", path)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


_a0022 = _load_a0022()
LOG_TABLES = _a0022.LOG_TABLES


def _row_text_sql(columns: list[str]) -> str:
    # The same expression a0022's row hash hashes.
    pairs = ", ".join(f"'{c}', r.{c}" for c in columns)
    return f"jsonb_build_object({pairs}, 'created_at', extract(epoch FROM r.created_at))::text"


def _row_text_function(log_type: str, table: str, columns: list[str]) -> str:
    return f"""
        CREATE OR REPLACE FUNCTION ai_gateway_log_row_text_{log_type}(r {table}) RETURNS text
        LANGUAGE sql IMMUTABLE AS $$ SELECT {_row_text_sql(columns)} $$
    """


def _drop_retention_checks() -> None:
    # a0012 created the CHECK inline, so its name was generated: drop every
    # CHECK on the column, whatever it is called.
    op.execute(
        """
        DO $$
        DECLARE c record;
        BEGIN
          FOR c IN
            SELECT con.conname
            FROM pg_constraint con
            JOIN pg_attribute a
              ON a.attrelid = con.conrelid AND a.attnum = ANY (con.conkey)
            WHERE con.contype = 'c'
              AND con.conrelid = to_regclass('ai_gateway_guardrail_settings')
              AND a.attname = 'mcp_audit_retention_days'
          LOOP
            EXECUTE format('ALTER TABLE ai_gateway_guardrail_settings DROP CONSTRAINT %I', c.conname);
          END LOOP;
        END $$
        """
    )


def upgrade() -> None:
    op.execute("SET search_path TO verifywise")

    for log_type, (table, _fn, columns) in LOG_TABLES.items():
        op.execute(_row_text_function(log_type, table, columns))

    op.execute(
        """
        CREATE TABLE IF NOT EXISTS ai_gateway_log_exports (
            organization_id INTEGER NOT NULL
                REFERENCES organizations(id) ON DELETE CASCADE,
            log_type VARCHAR(16) NOT NULL
                CHECK (log_type IN ('spend', 'guardrail', 'agent_control', 'audit_ledger')),
            exported_through BIGINT NOT NULL DEFAULT 0,
            rows_pruned_before_copy INTEGER NOT NULL DEFAULT 0,
            last_success_at TIMESTAMP WITH TIME ZONE NULL,
            last_attempt_at TIMESTAMP WITH TIME ZONE NULL,
            last_error VARCHAR(500) NULL,
            PRIMARY KEY (organization_id, log_type)
        )
        """
    )

    _drop_retention_checks()
    op.execute(
        """
        ALTER TABLE ai_gateway_guardrail_settings
        ADD CONSTRAINT ai_gateway_guardrail_settings_mcp_audit_retention_days_check
        CHECK (mcp_audit_retention_days IS NULL OR mcp_audit_retention_days >= 0)
        """
    )


def downgrade() -> None:
    op.execute("SET search_path TO verifywise")

    _drop_retention_checks()
    op.execute(
        "UPDATE ai_gateway_guardrail_settings SET mcp_audit_retention_days = NULL "
        "WHERE mcp_audit_retention_days = 0"
    )
    op.execute(
        """
        ALTER TABLE ai_gateway_guardrail_settings
        ADD CONSTRAINT ai_gateway_guardrail_settings_mcp_audit_retention_days_check
        CHECK (mcp_audit_retention_days IS NULL OR mcp_audit_retention_days >= 1)
        """
    )

    op.execute("DROP TABLE IF EXISTS ai_gateway_log_exports")
    for log_type, (table, _fn, _cols) in LOG_TABLES.items():
        op.execute(f"DROP FUNCTION IF EXISTS ai_gateway_log_row_text_{log_type}({table})")
