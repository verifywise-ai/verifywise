"""store a Google Cloud project and region on provider keys

A Google Vertex AI key needs a project and a region next to its credentials.
The service account key goes in encrypted_key; NULL there on a vertex_ai row
means the gateway's own Google Cloud identity (a0019 made it nullable).

Metadata-only in PostgreSQL (nullable columns without a default), so the table
is not rewritten.

Downgrade first deletes Vertex keys and the endpoints that use them: without
these columns the old code would send those calls somewhere else.

Revision ID: a0026
Revises: a0025
Create Date: 2026-12-21
"""

from typing import Sequence, Union

from alembic import op

revision: str = "a0026"
down_revision: Union[str, None] = "a0025"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.execute("SET search_path TO verifywise")
    op.execute("ALTER TABLE ai_gateway_api_keys ADD COLUMN IF NOT EXISTS vertex_project TEXT NULL")
    op.execute("ALTER TABLE ai_gateway_api_keys ADD COLUMN IF NOT EXISTS vertex_location TEXT NULL")


def downgrade() -> None:
    op.execute("SET search_path TO verifywise")
    op.execute(
        """
        DELETE FROM ai_gateway_endpoints
        WHERE provider = 'vertex_ai'
           OR api_key_id IN (SELECT id FROM ai_gateway_api_keys WHERE provider = 'vertex_ai')
        """
    )
    op.execute("DELETE FROM ai_gateway_api_keys WHERE provider = 'vertex_ai'")
    op.execute("ALTER TABLE ai_gateway_api_keys DROP COLUMN IF EXISTS vertex_location")
    op.execute("ALTER TABLE ai_gateway_api_keys DROP COLUMN IF EXISTS vertex_project")
