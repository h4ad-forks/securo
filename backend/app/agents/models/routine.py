import uuid
from datetime import datetime
from typing import Optional

from sqlalchemy import JSON, Boolean, DateTime, ForeignKey, Index, Integer, String, Text, UniqueConstraint
from sqlalchemy.dialects.postgresql import UUID
from sqlalchemy.orm import Mapped, mapped_column
from sqlalchemy.sql import func

from app.core.database import Base


class AgentRoutine(Base):
    """Work an agent does on its own, on a schedule (ADR 0070).

    Each time it is due, the agent runs `instructions` with no one watching
    and writes a report when there is something to tell (`notify="new"`) or
    every time (`notify="always"`). The person who set it up gets the
    report as a notification; the run acts with their access.
    """

    __tablename__ = "agent_routines"

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    workspace_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("workspaces.id", ondelete="CASCADE"), index=True
    )
    agent_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("agents.id", ondelete="CASCADE"), index=True
    )
    user_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), ForeignKey("users.id", ondelete="CASCADE"))
    name: Mapped[str] = mapped_column(String(120))
    instructions: Mapped[str] = mapped_column(Text)
    # What it does: "agent" (the instructions run in a hidden conversation) or
    # "categorize_transactions" (the built-in category fallback for new rows).
    kind: Mapped[str] = mapped_column(String(30), default="agent", server_default="agent")
    # Why it runs: "schedule", "event" or "manual" (ADR 0070).
    trigger_kind: Mapped[str] = mapped_column(String(16), default="schedule", server_default="schedule")
    # Event details: {"event": "transactions_arrived"|"budget_80"|"month_closed"}.
    trigger_config: Mapped[Optional[dict]] = mapped_column(JSON, nullable=True)
    # For the built-in categorize routine: "ask" | "repeat_merchants" | "apply_all".
    approval: Mapped[str] = mapped_column(String(24), default="ask", server_default="ask")
    # When: {"frequency": "hourly"|"daily"|"weekly"|"monthly"|"once", ...}
    # (see app.agents.services.routine_schedule), read in the workspace's timezone.
    # None for event and manual triggers.
    schedule: Mapped[Optional[dict]] = mapped_column(JSON, nullable=True)
    # "new": report only when there is something new; "always": every run.
    notify: Mapped[str] = mapped_column(String(10), default="new", server_default="new")
    active: Mapped[bool] = mapped_column(Boolean, default=True, server_default="true")
    # Why it stopped on its own (e.g. "failing"), cleared when switched back on.
    paused_reason: Mapped[Optional[str]] = mapped_column(String(40), nullable=True)
    failures_in_row: Mapped[int] = mapped_column(Integer, default=0, server_default="0")
    next_run_at: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True), nullable=True, index=True)
    last_run_at: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), onupdate=func.now()
    )


class AgentRoutineRun(Base):
    """One time a routine ran, and what came of it."""

    __tablename__ = "agent_routine_runs"
    __table_args__ = (
        # A slot runs once, however many schedulers look at it.
        UniqueConstraint("routine_id", "scheduled_for", name="uq_agent_routine_runs_slot"),
        Index("ix_agent_routine_runs_routine_created", "routine_id", "created_at"),
    )

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    workspace_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("workspaces.id", ondelete="CASCADE"), index=True
    )
    routine_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("agent_routines.id", ondelete="CASCADE")
    )
    scheduled_for: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    # "schedule", "manual" (Run now) or "event".
    trigger: Mapped[str] = mapped_column(String(10), default="schedule")
    # queued, running, reported, silent, failed.
    status: Mapped[str] = mapped_column(String(10), default="queued")
    # The conversation the run wrote in: hidden until someone asks about it.
    conversation_id: Mapped[Optional[uuid.UUID]] = mapped_column(
        UUID(as_uuid=True), ForeignKey("agent_conversations.id", ondelete="SET NULL"), nullable=True
    )
    report_title: Mapped[Optional[str]] = mapped_column(String(200), nullable=True)
    report: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    error: Mapped[Optional[str]] = mapped_column(String(300), nullable=True)
    data: Mapped[dict] = mapped_column(JSON, default=dict)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    started_at: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True), nullable=True)
    finished_at: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True), nullable=True)
