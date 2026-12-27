"""agent_llm_connections: remember the last connection test result

Revision ID: 177
Revises: 176
"""

import sqlalchemy as sa

from alembic import op

revision = "177"
down_revision = "176"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column(
        "agent_llm_connections",
        sa.Column("last_test_ok", sa.Boolean(), nullable=True),
    )
    op.add_column(
        "agent_llm_connections",
        sa.Column("last_test_detail", sa.Text(), nullable=True),
    )
    op.add_column(
        "agent_llm_connections",
        sa.Column("last_tested_at", sa.DateTime(timezone=True), nullable=True),
    )


def downgrade() -> None:
    op.drop_column("agent_llm_connections", "last_tested_at")
    op.drop_column("agent_llm_connections", "last_test_detail")
    op.drop_column("agent_llm_connections", "last_test_ok")
