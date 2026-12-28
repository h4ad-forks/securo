"""Persisted proposal decisions and pending proposals (ADR 0103)."""
from __future__ import annotations

import uuid
from datetime import datetime, timezone
from typing import Any, Optional

from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.agents.models.conversation import AgentProposalResolution, Conversation, Message
from app.agents.services import conversation_service

VALID_STATUSES = ("applied", "dismissed", "undone")
DECISION_STATUSES = ("applied", "dismissed")


class ProposalNotFoundError(LookupError):
    """The conversation or the proposal tool call does not exist."""


class ProposalNotAppliedError(LookupError):
    """The proposal exists but has no applied resolution to undo."""


class ProposalConflictError(RuntimeError):
    """The proposal already has a resolution with a different status."""


def _is_proposal_tool_name(name: str) -> bool:
    bare = name.rsplit("__", 1)[-1]
    return bare.startswith("propose_")


def _proposal_ids_from_message(message: Message) -> list[str]:
    """The proposal tool call ids a message carries, in order.

    Only tool calls and results whose tool is a `propose_*` tool count.
    Other tools such as `show_page` and memory learning carry data with a
    `kind` of their own and must not show up as pending proposals."""
    found: list[str] = []
    result = message.tool_result if isinstance(message.tool_result, dict) else None
    if message.role == "tool" and result:
        tool_call_id = result.get("tool_call_id")
        name = str(result.get("name") or "")
        data = result.get("data")
        if (
            isinstance(tool_call_id, str)
            and tool_call_id
            and _is_proposal_tool_name(name)
            and (not isinstance(data, dict) or "kind" in data)
        ):
            found.append(tool_call_id)
    for call in message.tool_calls or []:
        if not isinstance(call, dict):
            continue
        tool_call_id = call.get("id")
        name = str(call.get("name") or "")
        if isinstance(tool_call_id, str) and tool_call_id and _is_proposal_tool_name(name):
            found.append(tool_call_id)
    return found


async def _messages_of(session: AsyncSession, conversation_id: uuid.UUID) -> list[Message]:
    q = (
        select(Message)
        .where(Message.conversation_id == conversation_id)
        .order_by(Message.ordinal)
    )
    return list((await session.execute(q)).scalars().all())


async def list_resolutions(
    session: AsyncSession,
    *,
    workspace_id: uuid.UUID,
    conversation_id: uuid.UUID,
) -> list[AgentProposalResolution]:
    conv = await conversation_service.get_conversation(session, conversation_id, workspace_id)
    if conv is None:
        raise ProposalNotFoundError("conversation not found")
    q = (
        select(AgentProposalResolution)
        .where(
            AgentProposalResolution.workspace_id == workspace_id,
            AgentProposalResolution.conversation_id == conversation_id,
        )
        .order_by(AgentProposalResolution.resolved_at, AgentProposalResolution.created_at)
    )
    return list((await session.execute(q)).scalars().all())


async def resolve_proposal(
    session: AsyncSession,
    *,
    workspace_id: uuid.UUID,
    conversation_id: uuid.UUID,
    tool_call_id: str,
    status: str,
    resolved_by: uuid.UUID,
    created_ref: Optional[str] = None,
) -> AgentProposalResolution:
    if status not in DECISION_STATUSES:
        raise ValueError(f"unknown proposal status: {status}")
    conv = await conversation_service.get_conversation(session, conversation_id, workspace_id)
    if conv is None:
        raise ProposalNotFoundError("conversation not found")
    existing = (await session.execute(
        select(AgentProposalResolution).where(
            AgentProposalResolution.conversation_id == conversation_id,
            AgentProposalResolution.tool_call_id == tool_call_id,
        )
    )).scalar_one_or_none()
    if existing is not None:
        if existing.status == status:
            return existing
        raise ProposalConflictError("proposal already resolved")

    proposal_ids: set[str] = set()
    for message in await _messages_of(session, conversation_id):
        proposal_ids.update(_proposal_ids_from_message(message))
    if tool_call_id not in proposal_ids:
        raise ProposalNotFoundError("proposal not found")

    ref: Optional[str] = None
    if status == "applied":
        cleaned = (created_ref or "").strip()
        ref = cleaned[:255] or None

    row = AgentProposalResolution(
        workspace_id=workspace_id,
        conversation_id=conversation_id,
        tool_call_id=tool_call_id,
        status=status,
        created_ref=ref,
        resolved_by=resolved_by,
        resolved_at=datetime.now(timezone.utc),
    )
    session.add(row)
    try:
        await session.commit()
    except IntegrityError:
        # Two requests raced past the lookup; the unique constraint picks one.
        await session.rollback()
        winner = (await session.execute(
            select(AgentProposalResolution).where(
                AgentProposalResolution.conversation_id == conversation_id,
                AgentProposalResolution.tool_call_id == tool_call_id,
            )
        )).scalar_one_or_none()
        if winner is None:
            raise
        if winner.status == status:
            return winner
        raise ProposalConflictError("proposal already resolved")
    await session.refresh(row)
    return row


async def undo_proposal(
    session: AsyncSession,
    *,
    workspace_id: uuid.UUID,
    conversation_id: uuid.UUID,
    tool_call_id: str,
    resolved_by: uuid.UUID,
) -> AgentProposalResolution:
    """Mark an applied proposal undone, keeping what it created.

    Undoing is idempotent once the row is undone. Only an applied proposal
    can be undone; a dismissal or a proposal still pending is refused.
    """
    conv = await conversation_service.get_conversation(session, conversation_id, workspace_id)
    if conv is None:
        raise ProposalNotFoundError("conversation not found")
    existing = (await session.execute(
        select(AgentProposalResolution).where(
            AgentProposalResolution.conversation_id == conversation_id,
            AgentProposalResolution.tool_call_id == tool_call_id,
        )
    )).scalar_one_or_none()
    if existing is not None:
        if existing.status == "undone":
            return existing
        if existing.status != "applied":
            raise ProposalConflictError("proposal is not applied")
        existing.status = "undone"
        existing.resolved_by = resolved_by
        existing.resolved_at = datetime.now(timezone.utc)
        await session.commit()
        await session.refresh(existing)
        return existing

    proposal_ids: set[str] = set()
    for message in await _messages_of(session, conversation_id):
        proposal_ids.update(_proposal_ids_from_message(message))
    if tool_call_id not in proposal_ids:
        raise ProposalNotFoundError("proposal not found")
    raise ProposalNotAppliedError("proposal not applied")


async def pending_proposals(
    session: AsyncSession,
    *,
    workspace_id: uuid.UUID,
) -> list[dict[str, Any]]:
    """Every unresolved proposal tool call in the workspace's visible threads."""
    conversations = list((await session.execute(
        select(Conversation)
        .where(Conversation.workspace_id == workspace_id, Conversation.channel != "routine")
        .order_by(Conversation.updated_at.desc())
    )).scalars().all())
    if not conversations:
        return []
    conversation_ids = [conv.id for conv in conversations]
    resolved = {
        (conversation_id, tool_call_id)
        for conversation_id, tool_call_id in (await session.execute(
            select(
                AgentProposalResolution.conversation_id,
                AgentProposalResolution.tool_call_id,
            ).where(
                AgentProposalResolution.workspace_id == workspace_id,
                AgentProposalResolution.conversation_id.in_(conversation_ids),
            )
        )).all()
    }
    messages = list((await session.execute(
        select(Message)
        .where(Message.conversation_id.in_(conversation_ids))
        .order_by(Message.conversation_id, Message.ordinal)
    )).scalars().all())
    by_conversation: dict[uuid.UUID, list[Message]] = {}
    for message in messages:
        by_conversation.setdefault(message.conversation_id, []).append(message)

    items: list[dict[str, Any]] = []
    for conv in conversations:
        seen: set[str] = set()
        for message in by_conversation.get(conv.id, []):
            for tool_call_id in _proposal_ids_from_message(message):
                if tool_call_id in seen:
                    continue
                seen.add(tool_call_id)
                if (conv.id, tool_call_id) in resolved:
                    continue
                items.append({
                    "conversation_id": conv.id,
                    "tool_call_id": tool_call_id,
                    "agent_id": conv.agent_id,
                })
    return items
