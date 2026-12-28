"""Persist pinned assistant threads.

Revision ID: 185
Revises: 184
"""

import sqlalchemy as sa

from alembic import op

revision = "185"
down_revision = "184"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("agent_conversations", sa.Column("pinned_at", sa.DateTime(timezone=True), nullable=True))


def downgrade() -> None:
    op.drop_column("agent_conversations", "pinned_at")
