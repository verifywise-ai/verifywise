"""SIEM export: where the stream of audit events starts and how far it has got

A job in the backend's worker (off by default, SIEM_EXPORT_ENABLED) sends audit
events as JSON lines to the deployment's stdout and, when set, an OTLP
endpoint, so a SIEM can ingest them. Two tables hold its progress; only that
job writes them, and only the gateway's status reads them.

ai_gateway_siem_export_start: one row per source, deployment-wide. The first
run with the export on records the newest row id of each source (a seal's
through_id for agent_action_final), or 0 when it starts from the beginning.
An organization or source with no progress row starts from that point, so an
organization created later loses nothing.

ai_gateway_siem_export_progress: one row per organization and source.
exported_through is a row id (a seal seq for agent_action_final); rows_missing
counts Agent Control rows that were gone before their seal was sent.

Revision ID: a0025
Revises: a0024
Create Date: 2026-12-19
"""

from typing import Sequence, Union

from alembic import op

revision: str = "a0025"
down_revision: Union[str, None] = "a0024"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

SOURCES = (
    "audit_ledger",
    "gateway_call",
    "guardrail_decision",
    "agent_action",
    "agent_action_final",
)
_SOURCE_LIST = ", ".join(f"'{s}'" for s in SOURCES)


def upgrade() -> None:
    op.execute("SET search_path TO verifywise")

    op.execute(
        f"""
        CREATE TABLE IF NOT EXISTS ai_gateway_siem_export_start (
            source VARCHAR(32) PRIMARY KEY
                CHECK (source IN ({_SOURCE_LIST})),
            start_id BIGINT NOT NULL,
            created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW()
        )
        """
    )
    op.execute(
        f"""
        CREATE TABLE IF NOT EXISTS ai_gateway_siem_export_progress (
            organization_id INTEGER NOT NULL
                REFERENCES organizations(id) ON DELETE CASCADE,
            source VARCHAR(32) NOT NULL
                CHECK (source IN ({_SOURCE_LIST})),
            exported_through BIGINT NOT NULL DEFAULT 0,
            rows_missing BIGINT NOT NULL DEFAULT 0,
            last_success_at TIMESTAMP WITH TIME ZONE NULL,
            last_attempt_at TIMESTAMP WITH TIME ZONE NULL,
            last_error TEXT NULL,
            PRIMARY KEY (organization_id, source)
        )
        """
    )


def downgrade() -> None:
    op.execute("SET search_path TO verifywise")
    op.execute("DROP TABLE IF EXISTS ai_gateway_siem_export_progress")
    op.execute("DROP TABLE IF EXISTS ai_gateway_siem_export_start")
