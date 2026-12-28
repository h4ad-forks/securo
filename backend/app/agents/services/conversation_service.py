from __future__ import annotations

import time
import uuid
from datetime import datetime, timezone
from typing import Any, Optional

from sqlalchemy import and_, case, delete, func, or_, select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.agents.models.conversation import AgentProposalResolution, Conversation, Message
from app.agents.models.proposal import AgentProposal
from app.agents.services import thread_lifecycle_service

PAGE_CONTEXT_LABEL_MAX_CHARS = 120


def _like_pattern(term: str) -> str:
    escaped = term.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")
    return f"%{escaped}%"


async def list_conversations(
    session: AsyncSession,
    workspace_id: uuid.UUID,
    agent_id: Optional[uuid.UUID] = None,
    limit: int = 50,
    query: Optional[str] = None,
    include_archived: bool = False,
    archived_only: bool = False,
) -> list[Conversation]:
    # A routine's run writes in a conversation of its own, out of the list
    # until someone asks about it (ADR 0070).
    q = select(Conversation).where(Conversation.workspace_id == workspace_id, Conversation.channel != "routine")
    if archived_only:
        q = q.where(Conversation.archived_at.is_not(None))
    elif not include_archived:
        q = q.where(Conversation.archived_at.is_(None))
    if agent_id:
        q = q.where(Conversation.agent_id == agent_id)
    term = (query or "").strip()
    if term:
        pattern = _like_pattern(term)
        message_match = (
            select(Message.id)
            .where(
                Message.conversation_id == Conversation.id,
                Message.content.is_not(None),
                Message.content.ilike(pattern, escape="\\"),
            )
            .exists()
        )
        q = q.where(or_(Conversation.title.ilike(pattern, escape="\\"), message_match))
    if archived_only:
        q = q.order_by(Conversation.archived_at.desc())
    q = q.order_by(Conversation.updated_at.desc(), Conversation.id.desc()).limit(limit)
    return list((await session.execute(q)).scalars().all())


async def get_conversation(
    session: AsyncSession, conversation_id: uuid.UUID, workspace_id: uuid.UUID, *, lock: bool = False,
) -> Optional[Conversation]:
    query = select(Conversation).where(Conversation.id == conversation_id, Conversation.workspace_id == workspace_id)
    if lock:
        query = query.with_for_update(key_share=True).execution_options(populate_existing=True)
    return await session.scalar(query)


def page_context_label(page_context: Optional[dict[str, Any]]) -> Optional[str]:
    """A short human label from a chat's page context blob (ADR 0104).

    Reads `label`, `title`, `page` and then `path`, taking the first
    non-empty string, collapsing its whitespace and capping it at the
    column's width. Anything else (a missing key, a number, blank text)
    is skipped so a new context can replace the stored label.
    """
    if not isinstance(page_context, dict):
        return None
    for key in ("label", "title", "page", "path"):
        value = page_context.get(key)
        if not isinstance(value, str):
            continue
        label = " ".join(value.split())
        if label:
            return label[:PAGE_CONTEXT_LABEL_MAX_CHARS]
    return None


async def create_conversation(
    session: AsyncSession,
    *,
    workspace_id: uuid.UUID,
    user_id: uuid.UUID,
    agent_id: uuid.UUID,
    channel: str = "web",
    title: Optional[str] = None,
    page_context_label: Optional[str] = None,
) -> Conversation:
    conv = Conversation(
        workspace_id=workspace_id,
        user_id=user_id,
        agent_id=agent_id,
        channel=channel,
        title=title,
        page_context_label=page_context_label,
    )
    session.add(conv)
    await session.commit()
    await session.refresh(conv)
    return conv


async def delete_conversation(
    session: AsyncSession, conversation_id: uuid.UUID, workspace_id: uuid.UUID
) -> bool:
    conv = await get_conversation(session, conversation_id, workspace_id)
    if conv is None:
        return False
    await session.delete(conv)
    await session.commit()
    return True


async def list_messages(
    session: AsyncSession, conversation_id: uuid.UUID, limit: int = 200
) -> list[Message]:
    # Newest `limit` messages, returned in ascending ordinal order. Ordering
    # ascending BEFORE applying the limit pinned the window to the start of
    # the conversation: once a thread outgrew the executor's replay budget,
    # the model never received the newest user turn and kept re-answering
    # the last question inside the stale window.
    q = (
        select(Message)
        .where(Message.conversation_id == conversation_id)
        .order_by(Message.ordinal.desc())
        .limit(limit)
    )
    rows = list((await session.execute(q)).scalars().all())
    rows.reverse()
    return rows


async def get_message(
    session: AsyncSession, conversation_id: uuid.UUID, message_id: uuid.UUID
) -> Optional[Message]:
    return (await session.execute(
        select(Message).where(
            Message.id == message_id,
            Message.conversation_id == conversation_id,
        )
    )).scalar_one_or_none()


async def latest_user_message(
    session: AsyncSession, conversation_id: uuid.UUID
) -> Optional[Message]:
    return (await session.execute(
        select(Message)
        .where(Message.conversation_id == conversation_id, Message.role == "user")
        .order_by(Message.ordinal.desc())
        .limit(1)
    )).scalar_one_or_none()


async def set_message_feedback(
    session: AsyncSession, message: Message, rating: Optional[str]
) -> Message:
    """Store or clear an answer's rating (ADR 0105)."""
    message.feedback = rating
    await session.commit()
    await session.refresh(message)
    return message


async def prepare_regenerate_turn(
    session: AsyncSession, *, conversation_id: uuid.UUID, message_id: uuid.UUID
) -> Optional[Message]:
    """Reset the last question for a fresh answer (ADR 0105).

    Removes the previous turn's assistant and tool messages after the reused
    user message and clears its turn timing, stop marker and feedback. The
    conversation and its title stay as they are.
    """
    conv = await session.get(
        Conversation, conversation_id, with_for_update={"key_share": True}, populate_existing=True,
    )
    if conv is None:
        return None
    thread_lifecycle_service.require_unarchived(conv)
    message = await get_message(session, conversation_id, message_id)
    if message is None:
        return None
    stale_messages = list((await session.execute(
        select(Message).where(
            Message.conversation_id == conversation_id,
            Message.ordinal > message.ordinal,
            Message.role.in_(("assistant", "tool")),
        )
    )).scalars().all())
    stale_tool_ids: set[str] = set()
    for stale in stale_messages:
        for call in stale.tool_calls or []:
            if isinstance(call, dict) and isinstance(call.get("id"), str):
                stale_tool_ids.add(call["id"])
        result = stale.tool_result if isinstance(stale.tool_result, dict) else None
        if result and isinstance(result.get("tool_call_id"), str):
            stale_tool_ids.add(result["tool_call_id"])
    if stale_tool_ids:
        await session.execute(
            delete(AgentProposalResolution).where(
                AgentProposalResolution.conversation_id == conversation_id,
                AgentProposalResolution.tool_call_id.in_(stale_tool_ids),
            )
        )
    await session.execute(
        delete(Message).where(
            Message.conversation_id == conversation_id,
            Message.ordinal > message.ordinal,
            Message.role.in_(("assistant", "tool")),
        )
    )
    # The new answer will reuse the ordinals after the question, so the old
    # read mark would sit past it and make the regenerated answer look read.
    if conv.last_read_ordinal > message.ordinal:
        conv.last_read_ordinal = message.ordinal
    message.turn_duration_ms = None
    message.turn_stopped = None
    message.feedback = None
    await session.commit()
    await session.refresh(message)
    return message


async def append_message(
    session: AsyncSession,
    *,
    conversation_id: uuid.UUID,
    role: str,
    content: Optional[str] = None,
    tool_calls: Optional[list[Any]] = None,
    tool_result: Optional[dict[str, Any]] = None,
    citations: Optional[list[Any]] = None,
    attachments: Optional[list[Any]] = None,
    input_tokens: Optional[int] = None,
    output_tokens: Optional[int] = None,
    instance_llm: bool = False,
    commit: bool = True,
) -> Message:
    """Append a message. With `commit=False` it is only flushed, so a caller
    writing several messages and its own state can commit them together."""
    conversation = await session.get(
        Conversation, conversation_id, with_for_update={"key_share": True}, populate_existing=True,
    )
    if conversation is not None:
        thread_lifecycle_service.require_unarchived(conversation)
        if role in ("user", "assistant"):
            conversation.updated_at = datetime.now(timezone.utc)
    next_ord = (await session.execute(
        select(func.coalesce(func.max(Message.ordinal), 0) + 1).where(
            Message.conversation_id == conversation_id
        )
    )).scalar_one()
    msg = Message(
        conversation_id=conversation_id,
        ordinal=int(next_ord),
        role=role,
        content=content,
        tool_calls=tool_calls,
        tool_result=tool_result,
        citations=citations,
        attachments=attachments,
        input_tokens=input_tokens,
        output_tokens=output_tokens,
        instance_llm=instance_llm,
    )
    session.add(msg)
    if not commit:
        await session.flush()
        return msg
    await session.commit()
    await session.refresh(msg)
    return msg


async def record_turn_timing(
    session: AsyncSession,
    message_id: uuid.UUID,
    *,
    duration_ms: int,
    stopped: bool,
) -> None:
    """Record a chat turn's duration and stop marker on its user message.

    Uses the caller's session and commits, so closing a stopped run still
    leaves the marker behind for the next history read (ADR 0104). A failed
    or interrupted transaction is rolled back once and the update retried.
    """
    values = {
        "turn_duration_ms": max(0, int(duration_ms)),
        "turn_stopped": bool(stopped),
    }
    statement = update(Message).where(Message.id == message_id).values(**values)
    now = datetime.now(timezone.utc)
    activity = update(Conversation).where(
        Conversation.id == select(Message.conversation_id).where(Message.id == message_id).scalar_subquery(),
        Conversation.archived_at.is_(None),
    ).values(updated_at=case(
        (Conversation.updated_at < now, now),
        else_=Conversation.updated_at,
    )).returning(Conversation.id)

    async def write() -> None:
        # Hold the conversation lock before changing its message. If a stale
        # run finishes after archive, both writes are skipped.
        if await session.scalar(activity) is not None:
            await session.execute(statement)
        await session.commit()

    try:
        await write()
    except Exception:
        await session.rollback()
        await write()


def elapsed_ms(started_monotonic: float, now_monotonic: Optional[float] = None) -> int:
    elapsed = (time.monotonic() if now_monotonic is None else now_monotonic) - started_monotonic
    return max(0, int(elapsed * 1000))


async def update_title_if_empty(
    session: AsyncSession, conversation_id: uuid.UUID, candidate: str
) -> None:
    title = (candidate or "").strip()[:200]
    if not title:
        return
    await session.execute(
        update(Conversation).where(
            Conversation.id == conversation_id,
            or_(Conversation.title.is_(None), Conversation.title == ""),
            Conversation.archived_at.is_(None),
        ).values(title=title)
    )
    await session.commit()


async def update_title(
    session: AsyncSession, conversation_id: uuid.UUID, workspace_id: uuid.UUID, title: str
) -> Optional[Conversation]:
    """Always overwrites the title (used by the rename UI and by the
    LLM-generated title endpoint). Returns the updated row, or None if
    not found / not in this workspace."""
    conv = await get_conversation(session, conversation_id, workspace_id, lock=True)
    if conv is None:
        return None
    thread_lifecycle_service.require_unarchived(conv)
    conv.title = (title or "").strip()[:200] or None
    await session.commit()
    await session.refresh(conv)
    return conv


async def unread_conversations(
    session: AsyncSession, workspace_id: uuid.UUID, user_id: uuid.UUID,
) -> list[tuple[Conversation, datetime]]:
    """The person's conversations with an answer they have not seen: an
    assistant message with text, written after they last read it. Newest
    answer first."""
    now = datetime.now(timezone.utc)
    early_wake = (
        select(AgentProposal.id)
        .where(
            AgentProposal.workspace_id == Conversation.workspace_id,
            AgentProposal.conversation_id == Conversation.id,
            AgentProposal.status == "pending",
            Conversation.snoozed_at.is_not(None),
            AgentProposal.created_at > Conversation.snoozed_at,
        )
        .exists()
    )
    effectively_snoozed = and_(
        Conversation.snoozed_until.is_not(None),
        Conversation.snoozed_until > now,
        ~early_wake,
    )
    last_answer = func.max(Message.created_at).label("last_answer")
    q = (
        select(Conversation, last_answer)
        .join(Message, Message.conversation_id == Conversation.id)
        .where(
            Conversation.workspace_id == workspace_id,
            Conversation.user_id == user_id,
            # A routine's report is told by its notification, not here.
            Conversation.channel != "routine",
            Conversation.archived_at.is_(None),
            Conversation.settled_at.is_(None),
            or_(Conversation.settled_override.is_(None), Conversation.settled_override != "settled"),
            ~effectively_snoozed,
            Message.role == "assistant",
            Message.content.is_not(None),
            Message.content != "",
            Message.ordinal > Conversation.last_read_ordinal,
        )
        .group_by(Conversation.id)
        .order_by(last_answer.desc())
    )
    return [(conv, at) for conv, at in (await session.execute(q)).all()]


async def mark_read(
    session: AsyncSession, conversation: Conversation, through: Optional[uuid.UUID] = None
) -> bool:
    """Mark the conversation read up to the message `through` (the last one
    the chat showed), so an answer finished since, elsewhere, stays unread.
    Without it, everything so far is read. Never moves the mark back.
    False when `through` is not a message of this conversation."""
    where = [Message.conversation_id == conversation.id]
    if through is not None:
        where.append(Message.id == through)
    mark = (await session.execute(select(func.max(Message.ordinal)).where(*where))).scalar_one_or_none()
    if mark is None:
        return through is None
    # One conditional UPDATE: overlapping receipts can only move it forward.
    await session.execute(
        update(Conversation)
        .where(Conversation.id == conversation.id, Conversation.last_read_ordinal < mark)
        .values(last_read_ordinal=mark, updated_at=Conversation.updated_at)
        .execution_options(synchronize_session=False)
    )
    await session.commit()
    return True
