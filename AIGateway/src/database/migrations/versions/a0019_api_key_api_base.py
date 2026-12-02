"""store a base URL on provider keys

A "custom OpenAI-compatible" provider key points at a self-hosted server, so the
row needs the server's base URL. Such a server may run without authentication,
so encrypted_key becomes nullable too.

Both changes are metadata-only in PostgreSQL (a nullable column without a
default, and dropping NOT NULL), so the table is not rewritten.

Downgrade writes an empty string into keyless rows before restoring NOT NULL,
then drops the column.

Revision ID: a0019
Revises: a0018
Create Date: 2026-12-02
"""

from typing import Sequence, Union

from alembic import op

revision: str = "a0019"
down_revision: Union[str, None] = "a0018"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.execute("SET search_path TO verifywise")
    op.execute("ALTER TABLE ai_gateway_api_keys ADD COLUMN IF NOT EXISTS api_base TEXT NULL")
    op.execute("ALTER TABLE ai_gateway_api_keys ALTER COLUMN encrypted_key DROP NOT NULL")


def downgrade() -> None:
    op.execute("SET search_path TO verifywise")
    op.execute("UPDATE ai_gateway_api_keys SET encrypted_key = '' WHERE encrypted_key IS NULL")
    op.execute("ALTER TABLE ai_gateway_api_keys ALTER COLUMN encrypted_key SET NOT NULL")
    op.execute("ALTER TABLE ai_gateway_api_keys DROP COLUMN IF EXISTS api_base")
