"""agent_messages: answer feedback rating

Revision ID: 180
Revises: 179
"""

import sqlalchemy as sa

from alembic import op

revision = "180"
down_revision = "179"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column(
        "agent_messages",
        sa.Column("feedback", sa.String(length=10), nullable=True),
    )


def downgrade() -> None:
    op.drop_column("agent_messages", "feedback")
