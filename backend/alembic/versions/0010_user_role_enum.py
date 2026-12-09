"""Normalize users.role to WorkspaceRole enum values and default to Member.

Revision ID: 0010_user_role_enum
Revises: 0009_context_compaction
Create Date: 2026-12-09 17:05:00.000000
"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

revision: str = "0010_user_role_enum"
down_revision: str | Sequence[str] | None = "0009_context_compaction"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

_VALID_ROLES = ("Owner", "Admin", "Member", "Viewer")


def upgrade() -> None:
    op.execute(
        sa.text(
            "UPDATE users SET role = 'Member' "
            "WHERE role IS NULL OR role NOT IN ('Owner', 'Admin', 'Member', 'Viewer')"
        )
    )
    with op.batch_alter_table("users") as batch_op:
        batch_op.alter_column(
            "role",
            existing_type=sa.String(length=100),
            nullable=False,
            server_default="Member",
        )


def downgrade() -> None:
    with op.batch_alter_table("users") as batch_op:
        batch_op.alter_column(
            "role",
            existing_type=sa.String(length=100),
            nullable=False,
            server_default=None,
        )
