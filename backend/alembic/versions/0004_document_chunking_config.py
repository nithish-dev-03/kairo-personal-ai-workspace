"""Add source content storage and configurable chunking fields to knowledge_documents.

Revision ID: 0004_document_chunking_config
Revises: 0003_workspace_entities_vectors
Create Date: 2026-12-01 12:00:00.000000
"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

revision: str = "0004_document_chunking_config"
down_revision: str | Sequence[str] | None = "0003_workspace_entities_vectors"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column(
        "knowledge_documents",
        sa.Column("source_content", sa.Text(), nullable=False, server_default=""),
    )
    op.add_column(
        "knowledge_documents",
        sa.Column("chunk_size", sa.Integer(), nullable=False, server_default="600"),
    )
    op.add_column(
        "knowledge_documents",
        sa.Column("chunk_overlap", sa.Integer(), nullable=False, server_default="80"),
    )
    op.add_column(
        "knowledge_documents",
        sa.Column(
            "chunk_strategy",
            sa.String(length=30),
            nullable=False,
            server_default="sliding",
        ),
    )


def downgrade() -> None:
    with op.batch_alter_table("knowledge_documents") as batch_op:
        batch_op.drop_column("chunk_strategy")
        batch_op.drop_column("chunk_overlap")
        batch_op.drop_column("chunk_size")
        batch_op.drop_column("source_content")
