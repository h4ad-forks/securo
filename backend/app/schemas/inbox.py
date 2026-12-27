"""The unified Inbox: proposals, category suggestions and matching questions."""
from __future__ import annotations

import uuid
from datetime import datetime
from typing import Any, Literal, Optional

from pydantic import BaseModel, Field

InboxItemType = Literal["proposal", "category_suggestion", "reconciliation"]
InboxSourceKind = Literal["routine", "thread", "external", "rules", "reconciliation"]


class InboxItem(BaseModel):
    id: str
    type: InboxItemType
    kind: str
    title: str
    summary: str = ""
    source: str
    source_kind: InboxSourceKind
    agent_id: Optional[uuid.UUID] = None
    routine_id: Optional[uuid.UUID] = None
    run_id: Optional[uuid.UUID] = None
    conversation_id: Optional[uuid.UUID] = None
    created_at: Optional[datetime] = None
    status: str
    payload: dict[str, Any] = Field(default_factory=dict)


class InboxList(BaseModel):
    waiting: int
    counts: dict[str, int]
    items: list[InboxItem]


class ProposalDecision(BaseModel):
    id: uuid.UUID
    status: str
    applied_ref: Optional[str] = None
    applied_kind: Optional[str] = None
    payload: dict[str, Any] = Field(default_factory=dict)
