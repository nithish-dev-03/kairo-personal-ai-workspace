"""Add context management settings, conversation versioning, and compaction records.

Revision ID: 0009_context_compaction
Revises: 0008_github_mcp_integration
Create Date: 2026-12-08 14:00:00.000000
"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

revision: str = "0009_context_compaction"
down_revision: str | Sequence[str] | None = "0008_github_mcp_integration"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    with op.batch_alter_table("conversations") as batch_op:
        batch_op.add_column(
            sa.Column("version", sa.Integer(), nullable=False, server_default="1")
        )
        batch_op.add_column(
            sa.Column("active_compaction_id", sa.String(length=36), nullable=True)
        )
        batch_op.add_column(
            sa.Column("recommendation_dismissed_version", sa.Integer(), nullable=True)
        )
        batch_op.add_column(
            sa.Column("recommendation_dismissed_pct", sa.Float(), nullable=True)
        )
        batch_op.add_column(
            sa.Column("last_provider_input_tokens", sa.Integer(), nullable=True)
        )
        batch_op.create_index(
            "ix_conversations_active_compaction_id",
            ["active_compaction_id"],
        )

    op.create_table(
        "context_management_settings",
        sa.Column("id", sa.String(length=36), primary_key=True),
        sa.Column(
            "workspace_id",
            sa.String(length=36),
            sa.ForeignKey("workspaces.id", ondelete="CASCADE"),
            nullable=False,
            index=True,
        ),
        sa.Column(
            "user_id",
            sa.String(length=36),
            sa.ForeignKey("users.id", ondelete="CASCADE"),
            nullable=False,
            index=True,
        ),
        sa.Column("manual_min_pct", sa.Integer(), nullable=False, server_default="5"),
        sa.Column("smart_threshold_pct", sa.Integer(), nullable=False, server_default="85"),
        sa.Column("target_usage_pct", sa.Integer(), nullable=False, server_default="65"),
        sa.Column(
            "smart_recommendations_enabled",
            sa.Boolean(),
            nullable=False,
            server_default=sa.true(),
        ),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.UniqueConstraint("user_id", name="uq_context_management_settings_user"),
    )

    op.create_table(
        "conversation_compactions",
        sa.Column("id", sa.String(length=36), primary_key=True),
        sa.Column(
            "workspace_id",
            sa.String(length=36),
            sa.ForeignKey("workspaces.id", ondelete="CASCADE"),
            nullable=False,
            index=True,
        ),
        sa.Column(
            "user_id",
            sa.String(length=36),
            sa.ForeignKey("users.id", ondelete="CASCADE"),
            nullable=False,
            index=True,
        ),
        sa.Column(
            "conversation_id",
            sa.String(length=36),
            sa.ForeignKey("conversations.id", ondelete="CASCADE"),
            nullable=False,
            index=True,
        ),
        sa.Column("compaction_type", sa.String(length=32), nullable=False, server_default="MANUAL"),
        sa.Column("status", sa.String(length=32), nullable=False, server_default="PREVIEWING"),
        sa.Column("summary_text", sa.Text(), nullable=False, server_default=""),
        sa.Column("edited_summary_text", sa.Text(), nullable=True),
        sa.Column("is_user_edited", sa.Boolean(), nullable=False, server_default=sa.false()),
        sa.Column("is_active", sa.Boolean(), nullable=False, server_default=sa.false()),
        sa.Column("source_start_message_id", sa.String(length=36), nullable=True),
        sa.Column("source_end_message_id", sa.String(length=36), nullable=True),
        sa.Column("source_message_ids", sa.JSON(), nullable=False, server_default="[]"),
        sa.Column("compacted_turn_count", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("compacted_message_count", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("retained_message_count", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("before_tokens", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("after_tokens", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("saved_tokens", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("before_usage_pct", sa.Float(), nullable=False, server_default="0"),
        sa.Column("after_usage_pct", sa.Float(), nullable=False, server_default="0"),
        sa.Column("effective_input_budget", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("model_used", sa.String(length=120), nullable=False, server_default=""),
        sa.Column("provider_used", sa.String(length=40), nullable=False, server_default="gemini"),
        sa.Column("target_usage_pct", sa.Integer(), nullable=False, server_default="65"),
        sa.Column("trigger_threshold_pct", sa.Integer(), nullable=True),
        sa.Column("conversation_version_before", sa.Integer(), nullable=False, server_default="1"),
        sa.Column("conversation_version_after", sa.Integer(), nullable=True),
        sa.Column("failure_reason_code", sa.String(length=80), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("completed_at", sa.DateTime(timezone=True), nullable=True),
    )
    op.create_index("ix_conversation_compactions_status", "conversation_compactions", ["status"])
    op.create_index(
        "ix_compactions_conv_created",
        "conversation_compactions",
        ["conversation_id", "created_at"],
    )
    op.create_index(
        "ix_compactions_conv_active",
        "conversation_compactions",
        ["conversation_id", "is_active"],
    )


def downgrade() -> None:
    op.drop_index("ix_compactions_conv_active", table_name="conversation_compactions")
    op.drop_index("ix_compactions_conv_created", table_name="conversation_compactions")
    op.drop_index("ix_conversation_compactions_status", table_name="conversation_compactions")
    op.drop_table("conversation_compactions")
    op.drop_table("context_management_settings")

    with op.batch_alter_table("conversations") as batch_op:
        batch_op.drop_index("ix_conversations_active_compaction_id")
        batch_op.drop_column("last_provider_input_tokens")
        batch_op.drop_column("recommendation_dismissed_pct")
        batch_op.drop_column("recommendation_dismissed_version")
        batch_op.drop_column("active_compaction_id")
        batch_op.drop_column("version")
