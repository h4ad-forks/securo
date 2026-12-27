"""agent_conversations: page context label

Revision ID: 179
Revises: 178
"""

import sqlalchemy as sa

from alembic import op

revision = "179"
down_revision = "178"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column(
        "agent_conversations",
        sa.Column("page_context_label", sa.String(length=120), nullable=True),
    )


def downgrade() -> None:
    op.drop_column("agent_conversations", "page_context_label")
