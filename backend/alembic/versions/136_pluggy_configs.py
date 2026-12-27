"""workspace Pluggy configurations

A workspace can keep more than one Pluggy application, each with its own
credentials, and a bank connection records which one its item belongs to.
Connections with no configuration keep using the instance-wide Pluggy values.

Revision ID: 136
Revises: 135
"""

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "136"
down_revision: Union[str, None] = "135"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.create_table(
        "pluggy_configs",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column(
            "workspace_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("workspaces.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("name", sa.String(100), nullable=False),
        sa.Column("client_id_encrypted", sa.Text(), nullable=False),
        sa.Column("client_secret_encrypted", sa.Text(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.UniqueConstraint("workspace_id", "name", name="uq_pluggy_config_workspace_name"),
    )
    op.create_index("ix_pluggy_configs_workspace_id", "pluggy_configs", ["workspace_id"])

    op.add_column(
        "bank_connections",
        sa.Column("pluggy_config_id", postgresql.UUID(as_uuid=True), nullable=True),
    )
    op.create_foreign_key(
        "fk_bank_connections_pluggy_config_id",
        "bank_connections",
        "pluggy_configs",
        ["pluggy_config_id"],
        ["id"],
        ondelete="SET NULL",
    )
    op.create_index(
        "ix_bank_connections_pluggy_config_id", "bank_connections", ["pluggy_config_id"]
    )


def downgrade() -> None:
    op.drop_index("ix_bank_connections_pluggy_config_id", table_name="bank_connections")
    op.drop_constraint(
        "fk_bank_connections_pluggy_config_id", "bank_connections", type_="foreignkey"
    )
    op.drop_column("bank_connections", "pluggy_config_id")
    op.drop_index("ix_pluggy_configs_workspace_id", table_name="pluggy_configs")
    op.drop_table("pluggy_configs")
