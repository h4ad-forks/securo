from __future__ import annotations

import json
import uuid
from datetime import datetime, timezone
from typing import Any, Literal, Optional

from pydantic import AwareDatetime, BaseModel, ConfigDict, Field, field_validator, model_validator


class MessageRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    role: str
    ordinal: int
    content: Optional[str]
    tool_calls: Optional[list[Any]]
    tool_result: Optional[dict[str, Any]]
    citations: Optional[list[Any]]
    attachments: Optional[list[Any]] = None
    input_tokens: Optional[int]
    output_tokens: Optional[int]
    turn_duration_ms: Optional[int] = None
    turn_stopped: Optional[bool] = None
    feedback: Optional[str] = None
    created_at: datetime


class MessageFeedbackRequest(BaseModel):
    # "up", "down" or null to clear the rating.
    rating: Optional[Literal["up", "down"]]


class ConversationRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    agent_id: uuid.UUID
    channel: str
    title: Optional[str]
    page_context_label: Optional[str] = None
    created_at: datetime
    updated_at: datetime
    settled_override: Optional[Literal["settled", "active"]] = None
    settled_at: Optional[datetime] = None
    unsettled_at: Optional[datetime] = None
    snoozed_until: Optional[datetime] = None
    snoozed_at: Optional[datetime] = None
    last_snooze_wake_at: Optional[datetime] = None
    archived_at: Optional[datetime] = None
    auto_settle_disabled_at: Optional[datetime] = None
    pinned_at: Optional[datetime] = None
    latest_pending_proposal_at: Optional[datetime] = None

    @field_validator(
        "created_at", "updated_at", "settled_at", "unsettled_at", "snoozed_until", "snoozed_at",
        "last_snooze_wake_at", "archived_at", "auto_settle_disabled_at", "pinned_at",
        "latest_pending_proposal_at",
    )
    @classmethod
    def _absolute_timestamps(cls, value: datetime | None) -> datetime | None:
        if value is not None and value.tzinfo is None:
            return value.replace(tzinfo=timezone.utc)
        return value


ConversationAction = Literal[
    "settle", "unsettle", "snooze", "unsnooze", "archive", "unarchive",
    "pin", "unpin", "mark_unread", "auto_settle",
]


class ConversationOrganizeRequest(BaseModel):
    action: ConversationAction
    snoozed_until: Optional[AwareDatetime] = None
    auto_settle: Optional[bool] = None

    @field_validator("snoozed_until")
    @classmethod
    def _wake_time_in_utc(cls, value: datetime | None) -> datetime | None:
        if value is None:
            return None
        try:
            return value.astimezone(timezone.utc)
        except OverflowError as exc:
            raise ValueError("snoozed_until must be a valid UTC timestamp") from exc

    @model_validator(mode="after")
    def _snooze_requires_a_wake_time(self) -> "ConversationOrganizeRequest":
        if (self.action == "snooze") != (self.snoozed_until is not None):
            raise ValueError("snoozed_until is required only when snoozing")
        if (self.action == "auto_settle") != (self.auto_settle is not None):
            raise ValueError("auto_settle is required only when changing auto-settlement")
        return self


class ProposalResolutionRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    tool_call_id: str
    status: str
    created_ref: Optional[str]
    resolved_at: datetime
    resolved_by: Optional[uuid.UUID]


class ProposalResolutionList(BaseModel):
    items: list[ProposalResolutionRead]


class ProposalAppliedRequest(BaseModel):
    created_ref: Optional[str] = Field(None, max_length=255)


class PendingProposalRead(BaseModel):
    conversation_id: uuid.UUID
    tool_call_id: str
    agent_id: uuid.UUID
    #: The persisted Inbox proposal for this tool call, when one was recorded.
    proposal_id: Optional[uuid.UUID] = None


class PendingProposalList(BaseModel):
    items: list[PendingProposalRead]


PAGE_CONTEXT_MAX_CHARS = 4000


class ChatAttachment(BaseModel):
    """A file sent with a message, base64 encoded. Read for this one request
    and never stored (ADR 0067)."""
    # The browser's own id for the file, kept with the message so the chat
    # can show the preview it made of this file, and not of another one with
    # the same name and size.
    id: Optional[str] = Field(None, max_length=64)
    name: str = Field(..., min_length=1, max_length=200)
    media_type: str = Field(..., max_length=100)
    # ~10 MB of file once decoded; the size is checked again after decoding.
    data: str = Field(..., min_length=1, max_length=14_000_000)


class SendMessageRequest(BaseModel):
    # A message longer than this is a mistake or an attempt to burn provider
    # tokens, and either way it is refused before the stream opens. It may be
    # empty when files are attached: the files are the question.
    content: str = Field("", max_length=4000)
    attachments: list[ChatAttachment] = Field(default_factory=list, max_length=3)
    conversation_id: Optional[uuid.UUID] = None
    # Capped at the width of the column it is stored in: an over-long channel
    # was a database error rather than a refusal.
    channel: str = Field("web", min_length=1, max_length=40)
    # Where the user is in the app when this message was sent. The
    # executor injects a short system message so the agent can answer
    # context-aware questions like "what about THIS row?". Format is
    # free-form — the frontend builds it from the active page — but its size
    # is bounded: the message cap above means nothing if the blob that
    # travels next to it into the same prompt is unbounded.
    page_context: Optional[dict[str, Any]] = None

    @field_validator("page_context")
    @classmethod
    def _page_context_fits_the_prompt(
        cls, value: Optional[dict[str, Any]]
    ) -> Optional[dict[str, Any]]:
        if value is None:
            return value
        size = len(json.dumps(value, default=str, ensure_ascii=False))
        if size > PAGE_CONTEXT_MAX_CHARS:
            raise ValueError(
                f"page_context is {size} characters once serialized, above the "
                f"{PAGE_CONTEXT_MAX_CHARS} allowed"
            )
        return value

    @model_validator(mode="after")
    def _says_something(self) -> "SendMessageRequest":
        if not self.content.strip() and not self.attachments:
            raise ValueError("Write a message or attach a file")
        return self
