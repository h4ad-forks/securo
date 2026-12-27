"""agent_proposal_resolutions: store applied and dismissed proposal decisions

Revision ID: 177
Revises: 176
"""

import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

from alembic import op

revision = "177"
down_revision = "176"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "agent_proposal_resolutions",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column(
            "workspace_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("workspaces.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column(
            "conversation_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("agent_conversations.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("tool_call_id", sa.String(255), nullable=False),
        sa.Column("status", sa.String(20), nullable=False),
        sa.Column("created_ref", sa.String(255), nullable=True),
        sa.Column(
            "resolved_by",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("users.id", ondelete="SET NULL"),
            nullable=True,
        ),
        sa.Column(
            "resolved_at",
            sa.DateTime(timezone=True),
            server_default=sa.func.now(),
            nullable=False,
        ),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.func.now(),
            nullable=False,
        ),
        sa.UniqueConstraint(
            "conversation_id",
            "tool_call_id",
            name="uq_agent_proposal_resolutions_conv_tool",
        ),
    )
    op.create_index(
        "ix_agent_proposal_resolutions_workspace_id",
        "agent_proposal_resolutions",
        ["workspace_id"],
    )
    op.create_index(
        "ix_agent_proposal_resolutions_conversation_id",
        "agent_proposal_resolutions",
        ["conversation_id"],
    )


def downgrade() -> None:
    op.drop_index(
        "ix_agent_proposal_resolutions_conversation_id",
        table_name="agent_proposal_resolutions",
    )
    op.drop_index(
        "ix_agent_proposal_resolutions_workspace_id",
        table_name="agent_proposal_resolutions",
    )
    op.drop_table("agent_proposal_resolutions")
