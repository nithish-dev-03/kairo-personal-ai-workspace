"""Add MCP integrations, credentials, discovered tools, and activity log tables.

Revision ID: 0008_github_mcp_integration
Revises: 0007_workflows_and_runs
Create Date: 2026-12-03 15:40:00.000000
"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

revision: str = "0008_github_mcp_integration"
down_revision: str | Sequence[str] | None = "0007_workflows_and_runs"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.create_table(
        "mcp_integrations",
        sa.Column("id", sa.String(length=36), primary_key=True),
        sa.Column("workspace_id", sa.String(length=36), nullable=False, index=True),
        sa.Column("user_id", sa.String(length=36), nullable=False, index=True),
        sa.Column("provider", sa.String(length=40), nullable=False, index=True),
        sa.Column("server_name", sa.String(length=120), nullable=False),
        sa.Column("server_endpoint", sa.String(length=255), nullable=False),
        sa.Column("transport", sa.String(length=40), nullable=False, server_default="streamable_http"),
        sa.Column("connection_status", sa.String(length=40), nullable=False, server_default="not_connected"),
        sa.Column("authentication_type", sa.String(length=40), nullable=False, server_default="pat"),
        sa.Column("account_identifier", sa.String(length=120), nullable=False, server_default=""),
        sa.Column("account_display_name", sa.String(length=200), nullable=False, server_default=""),
        sa.Column("account_avatar_url", sa.String(length=500), nullable=True),
        sa.Column("readonly_mode", sa.Boolean(), nullable=False, server_default=sa.true()),
        sa.Column("last_error", sa.Text(), nullable=True),
        sa.Column("last_connected_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("last_verified_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.UniqueConstraint(
            "workspace_id",
            "user_id",
            "provider",
            name="uq_mcp_integration_workspace_user_provider",
        ),
    )

    op.create_table(
        "mcp_credentials",
        sa.Column("id", sa.String(length=36), primary_key=True),
        sa.Column("workspace_id", sa.String(length=36), nullable=False, index=True),
        sa.Column("user_id", sa.String(length=36), nullable=False, index=True),
        sa.Column(
            "integration_id",
            sa.String(length=36),
            sa.ForeignKey("mcp_integrations.id", ondelete="CASCADE"),
            nullable=False,
            unique=True,
            index=True,
        ),
        sa.Column("encrypted_access_token", sa.Text(), nullable=False),
        sa.Column("encrypted_refresh_token", sa.Text(), nullable=True),
        sa.Column("token_type", sa.String(length=40), nullable=False, server_default="bearer"),
        sa.Column("scopes", sa.JSON(), nullable=False, server_default="[]"),
        sa.Column("expires_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("refresh_expires_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("last_refreshed_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
    )

    op.create_table(
        "mcp_discovered_tools",
        sa.Column("id", sa.String(length=36), primary_key=True),
        sa.Column("workspace_id", sa.String(length=36), nullable=False, index=True),
        sa.Column("user_id", sa.String(length=36), nullable=False, index=True),
        sa.Column(
            "integration_id",
            sa.String(length=36),
            sa.ForeignKey("mcp_integrations.id", ondelete="CASCADE"),
            nullable=False,
            index=True,
        ),
        sa.Column("tool_name", sa.String(length=120), nullable=False),
        sa.Column("description", sa.Text(), nullable=False, server_default=""),
        sa.Column("input_schema", sa.JSON(), nullable=False, server_default="{}"),
        sa.Column("category", sa.String(length=60), nullable=False, server_default="Other"),
        sa.Column("enabled", sa.Boolean(), nullable=False, server_default=sa.false()),
        sa.Column("permission", sa.String(length=20), nullable=False, server_default="read"),
        sa.Column("annotations", sa.JSON(), nullable=False, server_default="{}"),
        sa.Column("discovered_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.UniqueConstraint(
            "integration_id",
            "tool_name",
            name="uq_mcp_tool_integration_name",
        ),
    )

    op.create_table(
        "mcp_activity_logs",
        sa.Column("id", sa.String(length=36), primary_key=True),
        sa.Column("workspace_id", sa.String(length=36), nullable=False, index=True),
        sa.Column("user_id", sa.String(length=36), nullable=False, index=True),
        sa.Column(
            "integration_id",
            sa.String(length=36),
            sa.ForeignKey("mcp_integrations.id", ondelete="CASCADE"),
            nullable=False,
            index=True,
        ),
        sa.Column("tool_name", sa.String(length=120), nullable=False),
        sa.Column("permission", sa.String(length=20), nullable=False, server_default="read"),
        sa.Column("status", sa.String(length=30), nullable=False, server_default="success"),
        sa.Column("summary", sa.String(length=300), nullable=False, server_default=""),
        sa.Column("duration_ms", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
    )


def downgrade() -> None:
    op.drop_table("mcp_activity_logs")
    op.drop_table("mcp_discovered_tools")
    op.drop_table("mcp_credentials")
    op.drop_table("mcp_integrations")
