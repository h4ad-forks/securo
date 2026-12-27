"""agent_messages: answer feedback rating

Revision ID: 181
Revises: 180
"""

import sqlalchemy as sa

from alembic import op

revision = "181"
down_revision = "180"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column(
        "agent_messages",
        sa.Column("feedback", sa.String(length=10), nullable=True),
    )


def downgrade() -> None:
    op.drop_column("agent_messages", "feedback")
