"""agent_messages: turn timing and stop marker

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
        "agent_messages",
        sa.Column("turn_duration_ms", sa.Integer(), nullable=True),
    )
    op.add_column(
        "agent_messages",
        sa.Column("turn_stopped", sa.Boolean(), nullable=True),
    )


def downgrade() -> None:
    op.drop_column("agent_messages", "turn_stopped")
    op.drop_column("agent_messages", "turn_duration_ms")
