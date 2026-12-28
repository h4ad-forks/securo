"""Persist assistant conversation lifecycle state.

Revision ID: 184
Revises: 183
"""

import sqlalchemy as sa

from alembic import op

revision = "184"
down_revision = "183"
branch_labels = None
depends_on = None

_TIMESTAMPS = (
    "settled_at",
    "unsettled_at",
    "snoozed_until",
    "snoozed_at",
    "last_snooze_wake_at",
    "archived_at",
    "auto_settle_disabled_at",
)


def upgrade() -> None:
    op.add_column("agent_conversations", sa.Column("settled_override", sa.String(length=10), nullable=True))
    for name in _TIMESTAMPS:
        op.add_column("agent_conversations", sa.Column(name, sa.DateTime(timezone=True), nullable=True))


def downgrade() -> None:
    for name in reversed(_TIMESTAMPS):
        op.drop_column("agent_conversations", name)
    op.drop_column("agent_conversations", "settled_override")
