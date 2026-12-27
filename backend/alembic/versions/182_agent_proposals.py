"""agent_proposals: previews waiting in the Inbox for a decision

Revision ID: 182
Revises: 181
"""

import sqlalchemy as sa
from sqlalchemy.dialects.postgresql import UUID

from alembic import op

revision = "182"
down_revision = "181"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "agent_proposals",
        sa.Column("id", UUID(as_uuid=True), primary_key=True),
        sa.Column("workspace_id", UUID(as_uuid=True), sa.ForeignKey("workspaces.id", ondelete="CASCADE"), nullable=False),
        sa.Column("user_id", UUID(as_uuid=True), sa.ForeignKey("users.id", ondelete="CASCADE"), nullable=False),
        sa.Column("agent_id", UUID(as_uuid=True), sa.ForeignKey("agents.id", ondelete="SET NULL"), nullable=True),
        sa.Column(
            "conversation_id", UUID(as_uuid=True),
            sa.ForeignKey("agent_conversations.id", ondelete="SET NULL"), nullable=True,
        ),
        sa.Column("routine_id", UUID(as_uuid=True), sa.ForeignKey("agent_routines.id", ondelete="SET NULL"), nullable=True),
        sa.Column("run_id", UUID(as_uuid=True), sa.ForeignKey("agent_routine_runs.id", ondelete="SET NULL"), nullable=True),
        sa.Column("source", sa.String(20), nullable=False),
        sa.Column("kind", sa.String(40), nullable=False),
        sa.Column("title", sa.String(200), nullable=False),
        sa.Column("summary", sa.String(500), nullable=True),
        sa.Column("payload", sa.JSON(), nullable=False),
        sa.Column("tool_name", sa.String(80), nullable=False),
        sa.Column("arguments", sa.JSON(), nullable=False),
        sa.Column("tool_call_id", sa.String(120), nullable=True),
        sa.Column("status", sa.String(16), nullable=False, server_default="pending"),
        sa.Column("dedupe_key", sa.String(64), nullable=True),
        sa.Column("decided_by_user_id", UUID(as_uuid=True), sa.ForeignKey("users.id", ondelete="SET NULL"), nullable=True),
        sa.Column("decided_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("applied_ref", sa.String(255), nullable=True),
        sa.Column("applied_kind", sa.String(40), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
    )
    op.create_index("ix_agent_proposals_workspace_id", "agent_proposals", ["workspace_id"])
    op.create_index("ix_agent_proposals_user_id", "agent_proposals", ["user_id"])
    op.create_index("ix_agent_proposals_conversation_id", "agent_proposals", ["conversation_id"])
    op.create_index("ix_agent_proposals_routine_id", "agent_proposals", ["routine_id"])
    op.create_index("ix_agent_proposals_run_id", "agent_proposals", ["run_id"])
    op.create_index("ix_agent_proposals_status", "agent_proposals", ["status"])
    op.create_index("ix_agent_proposals_dedupe_key", "agent_proposals", ["dedupe_key"])


def downgrade() -> None:
    op.drop_index("ix_agent_proposals_dedupe_key", table_name="agent_proposals")
    op.drop_index("ix_agent_proposals_status", table_name="agent_proposals")
    op.drop_index("ix_agent_proposals_run_id", table_name="agent_proposals")
    op.drop_index("ix_agent_proposals_routine_id", table_name="agent_proposals")
    op.drop_index("ix_agent_proposals_conversation_id", table_name="agent_proposals")
    op.drop_index("ix_agent_proposals_user_id", table_name="agent_proposals")
    op.drop_index("ix_agent_proposals_workspace_id", table_name="agent_proposals")
    op.drop_table("agent_proposals")
