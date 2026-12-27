"""agent_routines: kinds, triggers and approval policy

Revision ID: 183
Revises: 182
"""

import sqlalchemy as sa

from alembic import op

revision = "183"
down_revision = "182"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column(
        "agent_routines",
        sa.Column("kind", sa.String(length=30), nullable=False, server_default="agent"),
    )
    op.add_column(
        "agent_routines",
        sa.Column("trigger_kind", sa.String(length=16), nullable=False, server_default="schedule"),
    )
    op.add_column(
        "agent_routines",
        sa.Column("trigger_config", sa.JSON(), nullable=True),
    )
    op.add_column(
        "agent_routines",
        sa.Column("approval", sa.String(length=24), nullable=False, server_default="ask"),
    )
    op.alter_column("agent_routines", "schedule", existing_type=sa.JSON(), nullable=True)


def downgrade() -> None:
    op.execute("UPDATE agent_routines SET schedule = '{}' WHERE schedule IS NULL")
    op.alter_column("agent_routines", "schedule", existing_type=sa.JSON(), nullable=False)
    op.drop_column("agent_routines", "approval")
    op.drop_column("agent_routines", "trigger_config")
    op.drop_column("agent_routines", "trigger_kind")
    op.drop_column("agent_routines", "kind")
