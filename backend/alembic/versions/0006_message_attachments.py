"""Add attachments column on messages for multimodal chat images.

Revision ID: 0006_message_attachments
Revises: 0005_workspace_tools
Create Date: 2026-12-03 13:10:00.000000
"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

revision: str = "0006_message_attachments"
down_revision: str | Sequence[str] | None = "0005_workspace_tools"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column(
        "messages",
        sa.Column(
            "attachments",
            sa.JSON(),
            nullable=False,
            server_default="[]",
        ),
    )


def downgrade() -> None:
    op.drop_column("messages", "attachments")
