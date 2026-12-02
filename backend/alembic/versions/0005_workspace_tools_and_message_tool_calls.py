"""Add workspace_tools table and tool_calls column on messages.

Revision ID: 0005_workspace_tools
Revises: 0004_document_chunking_config
Create Date: 2026-12-02 13:30:00.000000
"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

revision: str = "0005_workspace_tools"
down_revision: str | Sequence[str] | None = "0004_document_chunking_config"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column(
        "messages",
        sa.Column(
            "tool_calls",
            sa.JSON(),
            nullable=False,
            server_default="[]",
        ),
    )

    op.create_table(
        "workspace_tools",
        sa.Column("id", sa.String(length=36), nullable=False),
        sa.Column("workspace_id", sa.String(length=36), nullable=False),
        sa.Column("user_id", sa.String(length=36), nullable=False),
        sa.Column("tool_key", sa.String(length=80), nullable=False),
        sa.Column("enabled", sa.Boolean(), nullable=False, server_default=sa.true()),
        sa.Column("config", sa.JSON(), nullable=False, server_default="{}"),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(["user_id"], ["users.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["workspace_id"], ["workspaces.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("user_id", "tool_key", name="uq_workspace_tools_user_key"),
    )
    op.create_index("ix_workspace_tools_workspace_id", "workspace_tools", ["workspace_id"])
    op.create_index("ix_workspace_tools_user_id", "workspace_tools", ["user_id"])
    op.create_index("ix_workspace_tools_tool_key", "workspace_tools", ["tool_key"])


def downgrade() -> None:
    op.drop_index("ix_workspace_tools_tool_key", table_name="workspace_tools")
    op.drop_index("ix_workspace_tools_user_id", table_name="workspace_tools")
    op.drop_index("ix_workspace_tools_workspace_id", table_name="workspace_tools")
    op.drop_table("workspace_tools")

    with op.batch_alter_table("messages") as batch_op:
        batch_op.drop_column("tool_calls")
