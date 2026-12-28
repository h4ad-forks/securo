"""Persisted organization of assistant conversations (ADR 0108)."""

from __future__ import annotations

import logging
import uuid
from datetime import datetime, timedelta, timezone
from typing import Sequence

from redis.exceptions import RedisError
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm.attributes import flag_modified

from app.agents.models.conversation import Conversation, Message
from app.agents.models.proposal import AgentProposal
from app.agents.schemas.conversation import ConversationOrganizeRequest, ConversationRead
from app.core.config import get_settings

ARCHIVED_THREAD = "Unarchive this thread before making changes"
WORKING_THREAD = "Wait for this thread to finish working"
INVALID_WAKE_TIME = "Snooze wake time must be in the future"
NO_ASSISTANT_ANSWER = "This thread has no assistant answer to mark unread"
logger = logging.getLogger(__name__)


def auto_settle_after() -> timedelta:
    return timedelta(days=max(1, int(get_settings().agents_auto_settle_after_days)))


class LifecycleConflictError(ValueError):
    pass


class ArchivedThreadError(LifecycleConflictError):
    pass


def _utc(value: datetime) -> datetime:
    # SQLite drops the offset from stored UTC timestamps.
    return value.replace(tzinfo=timezone.utc) if value.tzinfo is None else value.astimezone(timezone.utc)


def _preserve_activity(conversation: Conversation) -> None:
    # Organizing or reading a thread must not trigger the model's onupdate.
    flag_modified(conversation, "updated_at")


def require_unarchived(conversation: Conversation) -> None:
    if conversation.archived_at is not None:
        raise ArchivedThreadError(ARCHIVED_THREAD)


def _clear_snooze(conversation: Conversation) -> None:
    conversation.snoozed_at = None
    conversation.snoozed_until = None


def _wake(conversation: Conversation, at: datetime) -> None:
    _clear_snooze(conversation)
    conversation.last_snooze_wake_at = at


def prepare_for_chat(conversation: Conversation, now: datetime, *, new_message: bool) -> None:
    require_unarchived(conversation)
    if new_message:
        if conversation.snoozed_until is not None:
            _wake(conversation, now)
        if conversation.settled_at is not None or conversation.settled_override == "settled":
            conversation.settled_at = None
            conversation.settled_override = None
            conversation.unsettled_at = now
    conversation.updated_at = now


def wake_for_proposal(conversation: Conversation, created_at: datetime) -> None:
    """Leave a durable wake even if Inbox resolves the proposal before a read."""
    if (
        conversation.archived_at is None
        and conversation.snoozed_until is not None
        and conversation.snoozed_at is not None
        and _utc(created_at) > _utc(conversation.snoozed_at)
    ):
        _wake(conversation, min(_utc(conversation.snoozed_until), _utc(created_at)))
        _preserve_activity(conversation)


async def _facts(
    session: AsyncSession, workspace_id: uuid.UUID, conversation_ids: Sequence[uuid.UUID],
) -> dict[uuid.UUID, tuple[datetime | None, datetime | None]]:
    if not conversation_ids:
        return {}
    last_message = select(func.max(Message.created_at)).where(
        Message.conversation_id == Conversation.id, Message.role.in_(("user", "assistant")),
    ).scalar_subquery()
    last_proposal = select(func.max(AgentProposal.created_at)).where(
        AgentProposal.workspace_id == workspace_id,
        AgentProposal.conversation_id == Conversation.id,
        AgentProposal.status == "pending",
    ).scalar_subquery()
    rows = await session.execute(
        select(Conversation.id, last_message, last_proposal).where(
            Conversation.workspace_id == workspace_id, Conversation.id.in_(conversation_ids),
        )
    )
    return {conversation_id: (message, proposal) for conversation_id, message, proposal in rows}


def _snooze_wake_at(
    conversation: Conversation, pending_at: datetime | None, now: datetime,
) -> datetime | None:
    if conversation.archived_at is not None or conversation.snoozed_until is None:
        return None
    until = _utc(conversation.snoozed_until)
    if (
        pending_at is not None
        and conversation.snoozed_at is not None
        and _utc(pending_at) > _utc(conversation.snoozed_at)
    ):
        return min(until, _utc(pending_at))
    return until if until <= now else None


def _settlement_due(
    conversation: Conversation,
    last_message_at: datetime | None,
    pending_at: datetime | None,
    wake_at: datetime | None,
    now: datetime,
    settle_after: timedelta | None = None,
) -> bool:
    if (
        conversation.archived_at is not None
        or conversation.channel == "routine"
        or conversation.settled_at is not None
        or conversation.settled_override is not None
        or conversation.auto_settle_disabled_at is not None
        or conversation.pinned_at is not None
        or (conversation.snoozed_until is not None and wake_at is None)
        or pending_at is not None
    ):
        return False
    last_activity = max(_utc(value) for value in (
        conversation.updated_at, conversation.created_at, conversation.unsettled_at,
        conversation.last_snooze_wake_at, wake_at, last_message_at,
    ) if value is not None)
    return last_activity <= now - (settle_after if settle_after is not None else auto_settle_after())


def conversation_read(conversation: Conversation, pending_at: datetime | None) -> ConversationRead:
    return ConversationRead.model_validate(conversation).model_copy(
        update={"latest_pending_proposal_at": _utc(pending_at) if pending_at is not None else None},
    )


async def describe_conversations(
    session: AsyncSession, workspace_id: uuid.UUID, conversations: Sequence[Conversation], *, persist: bool = True,
) -> list[ConversationRead]:
    """Load activity and pending proposals in bulk, persisting due transitions under row locks."""
    from app.agents.runtime import runs

    now = datetime.now(timezone.utc)
    settle_after = auto_settle_after()
    facts = await _facts(session, workspace_id, [conv.id for conv in conversations])
    if not persist:
        return [conversation_read(conv, facts.get(conv.id, (None, None))[1]) for conv in conversations]
    candidates = []
    for conversation in conversations:
        last_message, pending_at = facts.get(conversation.id, (None, None))
        wake_at = _snooze_wake_at(conversation, pending_at, now)
        if wake_at is not None or _settlement_due(
            conversation, last_message, pending_at, wake_at, now, settle_after,
        ):
            candidates.append(conversation.id)

    if candidates:
        locked = (await session.scalars(
            select(Conversation).where(Conversation.workspace_id == workspace_id, Conversation.id.in_(candidates))
            .order_by(Conversation.id)
            .with_for_update(key_share=True)
            .execution_options(populate_existing=True)
        )).all()
        # A send, Inbox decision or another read may have landed while the
        # locks were being acquired. Use current facts for any writes.
        facts.update(await _facts(session, workspace_id, [conv.id for conv in locked]))
        due = []
        for conversation in locked:
            last_message, pending_at = facts[conversation.id]
            wake_at = _snooze_wake_at(conversation, pending_at, now)
            if _settlement_due(conversation, last_message, pending_at, wake_at, now, settle_after):
                due.append(conversation)
            if wake_at is not None:
                _wake(conversation, wake_at)
                _preserve_activity(conversation)
        if due:
            try:
                active = await runs.active_conversations([conv.id for conv in due])
            except RedisError:
                # Keep a thread open when we cannot tell whether a run is alive.
                logger.warning("could not check active runs for thread settlement", exc_info=True)
            else:
                for conversation in due:
                    if conversation.id not in active:
                        conversation.settled_at = now
                        _preserve_activity(conversation)
        await session.commit()

    return [conversation_read(conv, facts.get(conv.id, (None, None))[1]) for conv in conversations]


async def settle_workspace(
    session: AsyncSession,
    workspace_id: uuid.UUID,
    *,
    now: datetime | None = None,
) -> int:
    """Settle this workspace's idle threads, without a read from a person.

    Mirrors the lazy transition on conversation reads: wakes expired snoozes,
    then settles a thread only after its full inactivity window and only when
    no run is alive. Does nothing for a held workspace.
    """
    from app.agents.runtime import runs
    from app.models.user import User
    from app.services.workspace_status_service import hold_active

    now = now or datetime.now(timezone.utc)
    if now.tzinfo is None:
        now = now.replace(tzinfo=timezone.utc)
    if workspace_id not in await hold_active(session, [workspace_id]):
        return 0
    settle_after = auto_settle_after()
    conversations = (await session.scalars(
        select(Conversation)
        .where(
            Conversation.workspace_id == workspace_id,
            Conversation.archived_at.is_(None),
            Conversation.channel != "routine",
            Conversation.settled_at.is_(None),
            Conversation.settled_override.is_(None),
            Conversation.auto_settle_disabled_at.is_(None),
            Conversation.pinned_at.is_(None),
        )
        .order_by(Conversation.id)
    )).all()
    facts = await _facts(session, workspace_id, [conv.id for conv in conversations])
    candidate_ids = []
    for conversation in conversations:
        last_message, pending_at = facts.get(conversation.id, (None, None))
        wake_at = _snooze_wake_at(conversation, pending_at, now)
        if wake_at is not None or _settlement_due(
            conversation, last_message, pending_at, wake_at, now, settle_after,
        ):
            candidate_ids.append(conversation.id)
    if not candidate_ids:
        await session.commit()
        return 0

    locked = (await session.scalars(
        select(Conversation)
        .where(Conversation.workspace_id == workspace_id, Conversation.id.in_(candidate_ids))
        .order_by(Conversation.id)
        .with_for_update(key_share=True)
        .execution_options(populate_existing=True)
    )).all()
    facts.update(await _facts(session, workspace_id, [conv.id for conv in locked]))
    closing_users = set(await session.scalars(
        select(User.id).where(
            User.id.in_({conv.user_id for conv in locked}),
            User.closing_on.is_not(None),
        )
    ))
    due = []
    for conversation in locked:
        if conversation.user_id in closing_users:
            continue
        last_message, pending_at = facts[conversation.id]
        wake_at = _snooze_wake_at(conversation, pending_at, now)
        if _settlement_due(conversation, last_message, pending_at, wake_at, now, settle_after):
            due.append(conversation)
        if wake_at is not None:
            _wake(conversation, wake_at)
            _preserve_activity(conversation)
    settled = 0
    if due:
        try:
            active = await runs.active_conversations([conv.id for conv in due])
        except RedisError:
            logger.warning("could not check active runs for thread settlement", exc_info=True)
        else:
            for conversation in due:
                if conversation.id not in active:
                    conversation.settled_at = now
                    _preserve_activity(conversation)
                    settled += 1
    await session.commit()
    return settled


async def organize_conversation(
    session: AsyncSession,
    conversation: Conversation,
    body: ConversationOrganizeRequest,
) -> ConversationRead:
    """Apply a manual action to the conversation locked by the caller."""
    from app.agents.runtime import runs

    now = datetime.now(timezone.utc)
    action = body.action
    if action == "unarchive":
        if conversation.archived_at is not None:
            conversation.archived_at = None
            if conversation.settled_at is None:
                conversation.unsettled_at = now
    else:
        require_unarchived(conversation)
        if action in ("settle", "archive") and await runs.active_run(conversation.id):
            raise LifecycleConflictError(WORKING_THREAD)

        if action == "archive":
            conversation.archived_at = now
            _clear_snooze(conversation)
        elif action == "settle" and conversation.settled_override != "settled":
            conversation.settled_override = "settled"
            conversation.settled_at = now
        elif action == "unsettle" and conversation.settled_override != "active":
            conversation.settled_override = "active"
            conversation.settled_at = None
            conversation.unsettled_at = now
        elif action == "snooze" and body.snoozed_until is not None:
            until = _utc(body.snoozed_until)
            if until <= now:
                raise LifecycleConflictError(INVALID_WAKE_TIME)
            if conversation.snoozed_until is None or until != _utc(conversation.snoozed_until):
                conversation.snoozed_until = until
                conversation.snoozed_at = now
        elif action == "unsnooze" and conversation.snoozed_until is not None:
            _wake(conversation, min(now, _utc(conversation.snoozed_until)))
        elif action == "auto_settle" and body.auto_settle is not None:
            conversation.auto_settle_disabled_at = None if body.auto_settle else now
        elif action == "pin":
            if conversation.pinned_at is None:
                conversation.pinned_at = now
            _clear_snooze(conversation)
            if conversation.settled_override == "settled" or conversation.settled_at is not None:
                conversation.settled_override = "active"
                conversation.settled_at = None
                conversation.unsettled_at = now
        elif action == "unpin":
            conversation.pinned_at = None
        elif action == "mark_unread":
            ordinal = await session.scalar(
                select(func.max(Message.ordinal)).where(
                    Message.conversation_id == conversation.id,
                    Message.role == "assistant",
                    Message.content.is_not(None),
                    Message.content != "",
                )
            )
            if ordinal is None:
                raise LifecycleConflictError(NO_ASSISTANT_ANSWER)
            conversation.last_read_ordinal = min(conversation.last_read_ordinal, ordinal - 1)
        if action == "settle":
            _clear_snooze(conversation)

    if session.is_modified(conversation):
        _preserve_activity(conversation)
    await session.commit()
    return (await describe_conversations(session, conversation.workspace_id, [conversation]))[0]
