"""Persisted proposal decisions, the Inbox record and server-side apply (ADR 0103)."""
from __future__ import annotations

import hashlib
import json
import uuid
from datetime import datetime, timezone
from typing import Any, Optional, Sequence

from sqlalchemy import and_, or_, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.agents.models.agent import Agent
from app.agents.models.conversation import AgentProposalResolution, Conversation, Message
from app.agents.models.proposal import AgentProposal
from app.agents.models.routine import AgentRoutine, AgentRoutineRun
from app.agents.services import conversation_service, thread_lifecycle_service

VALID_STATUSES = ("applied", "dismissed", "undone")
DECISION_STATUSES = ("applied", "dismissed")
PROPOSAL_STATUSES = ("pending", "applied", "dismissed", "stale")


class ProposalNotFoundError(LookupError):
    """The conversation or the proposal tool call does not exist."""


class ProposalNotAppliedError(LookupError):
    """The proposal exists but has no applied resolution to undo."""


class ProposalConflictError(RuntimeError):
    """The proposal already has a resolution with a different status."""


class ProposalStaleError(RuntimeError):
    """The preview changed after the proposal was recorded; it was refreshed."""


class ProposalDeniedError(PermissionError):
    """The approver may not write in the proposal's workspace."""


def _now() -> datetime:
    return datetime.now(timezone.utc)


def _stable_json(value: Any) -> str:
    return json.dumps(value, sort_keys=True, separators=(",", ":"), default=str)


def _without_apply_endpoint(payload: Any) -> Any:
    if not isinstance(payload, dict):
        return payload
    return {key: value for key, value in payload.items() if key != "apply_endpoint"}


def _preview_signature(payload: Any) -> str:
    return _stable_json(_without_apply_endpoint(payload))


def _dedupe_key(kind: str, payload: Any) -> str:
    return hashlib.sha256(f"{kind}\n{_preview_signature(payload)}".encode("utf-8")).hexdigest()


def _truncate(value: Optional[str], limit: int) -> Optional[str]:
    if value is None:
        return None
    text = str(value).strip()
    if not text:
        return None
    return text[:limit]


def _money_text(amount: Any, currency: Any) -> str:
    text = str(amount) if amount is not None else ""
    return f"{currency} {text}".strip() if currency else text


def _humanize_kind(kind: str) -> str:
    return (kind or "").replace("_", " ").strip().capitalize()


def _as_dict(value: Any) -> dict[str, Any]:
    return value if isinstance(value, dict) else {}


def _as_list(value: Any) -> list[Any]:
    return value if isinstance(value, list) else []


def _describe_proposal(
    kind: str,
    payload: Any,
    arguments: Any,
    tool_name: str = "",
) -> tuple[str, Optional[str]]:
    """A short human title and summary for a preview, from the server."""
    data = payload if isinstance(payload, dict) else {}
    args = arguments if isinstance(arguments, dict) else {}
    title = ""
    summary: Optional[str] = None

    if kind == "categorize":
        target = _as_dict(data.get("target_category"))
        affected = _as_list(data.get("affected"))
        count = data.get("affected_count")
        if not isinstance(count, int):
            count = len(affected) if affected else len(_as_list(args.get("transaction_ids")))
        title = f"Categorize {count} transaction" + ("" if count == 1 else "s")
        parts: list[str] = []
        name = target.get("name")
        if name:
            parts.append(f"Into {name}")
        descriptions = [
            str(item.get("description"))
            for item in affected
            if isinstance(item, dict) and item.get("description")
        ]
        if descriptions:
            shown = ", ".join(descriptions[:3])
            if len(descriptions) > 3:
                shown += f" and {len(descriptions) - 3} more"
            parts.append(shown)
        summary = ". ".join(parts) or None
    elif kind == "create_budget":
        proposed = _as_dict(data.get("proposed"))
        category = proposed.get("category_name") or proposed.get("category_id")
        title = f"Create {category} budget" if category else "Create a budget"
        pieces = []
        if proposed.get("amount") is not None:
            pieces.append(_money_text(proposed.get("amount"), proposed.get("currency")))
        if proposed.get("month"):
            pieces.append(str(proposed.get("month")))
        summary = " · ".join(piece for piece in pieces if piece) or None
    elif kind == "update_budget":
        target = _as_dict(data.get("target"))
        category = target.get("category_name") or target.get("category_id")
        title = f"Update {category} budget" if category else "Update a budget"
        changes = _as_dict(data.get("changes"))
        currency = changes.get("currency") or target.get("currency")
        pieces = []
        if changes.get("amount") is not None:
            pieces.append(f"New amount {_money_text(changes.get('amount'), currency)}")
        if target.get("month"):
            pieces.append(str(target.get("month")))
        summary = " · ".join(pieces) or None
    elif kind == "delete_budget":
        target = _as_dict(data.get("target"))
        category = target.get("category_name") or target.get("category_id")
        title = f"Delete {category} budget" if category else "Delete a budget"
        if target.get("month"):
            summary = str(target.get("month"))
        elif target.get("amount") is not None:
            summary = _money_text(target.get("amount"), target.get("currency"))
    elif kind in ("create_routine", "update_routine", "delete_routine", "run_routine"):
        target = _as_dict(data.get("target"))
        proposed = _as_dict(data.get("proposed"))
        name = proposed.get("name") or target.get("name")
        verb = {
            "create_routine": "Create routine",
            "update_routine": "Update routine",
            "delete_routine": "Delete routine",
            "run_routine": "Run routine",
        }[kind]
        title = f"{verb}: {name}" if name else verb
        if kind == "update_routine":
            changes = _as_dict(data.get("changes"))
            summary = ", ".join(sorted(changes)) or None
        elif kind == "create_routine":
            summary = proposed.get("instructions")
    elif kind in ("create_rule", "update_rule", "delete_rule", "create_payee_rule"):
        if kind == "create_rule":
            title = "Create a rule"
            proposed = _as_dict(data.get("proposed"))
            summary = proposed.get("name") or args.get("name")
        elif kind == "create_payee_rule":
            title = "Create a rule"
            proposed = _as_dict(data.get("proposed"))
            pattern = proposed.get("match_pattern") or args.get("match_pattern")
            category = proposed.get("category_name")
            bits = []
            if pattern:
                bits.append(f"When description contains {pattern}")
            if category:
                bits.append(f"into {category}")
            summary = " ".join(bits) or None
        else:
            title = "Update a rule" if kind == "update_rule" else "Delete a rule"
            target = _as_dict(data.get("target"))
            summary = target.get("name") or args.get("name")
    else:
        title = _humanize_kind(kind) or (tool_name or "Proposal").replace("propose_", "").replace("_", " ").capitalize()
        label = None
        for key in ("proposed", "target"):
            item = data.get(key)
            if isinstance(item, dict):
                label = item.get("name") or item.get("description") or item.get("label")
                if label:
                    break
        if not label:
            for key in ("name", "description", "match_pattern"):
                if args.get(key):
                    label = args.get(key)
                    break
        summary = str(label) if label else None

    return (_truncate(title, 200) or "Proposal"), _truncate(summary, 500)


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


def _tool_result_dedupe_key(message: Message) -> tuple[str, str] | None:
    """The proposal dedupe key carried by a tool result message, if any."""
    if message.role != "tool":
        return None
    result = message.tool_result if isinstance(message.tool_result, dict) else None
    if not result:
        return None
    tool_call_id = result.get("tool_call_id")
    data = result.get("data")
    if not isinstance(tool_call_id, str) or not tool_call_id or not isinstance(data, dict):
        return None
    kind = str(data.get("kind") or "").strip()
    if not kind:
        return None
    return tool_call_id, _dedupe_key(kind, data)


def _dedupe_keys_by_call(messages: Sequence[Message]) -> dict[str, str]:
    keys: dict[str, str] = {}
    for message in messages:
        derived = _tool_result_dedupe_key(message)
        if derived is not None:
            keys[derived[0]] = derived[1]
    return keys


async def _derive_dedupe_key(
    session: AsyncSession, conversation_id: uuid.UUID, tool_call_id: str,
) -> Optional[str]:
    return _dedupe_keys_by_call(await _messages_of(session, conversation_id)).get(tool_call_id)


def _proposal_match(tool_call_id: str, dedupe_key: Optional[str]) -> Any:
    clauses = [AgentProposal.tool_call_id == tool_call_id]
    if dedupe_key is not None:
        clauses.append(and_(
            AgentProposal.tool_call_id.is_(None),
            AgentProposal.dedupe_key == dedupe_key,
        ))
    return or_(*clauses)


async def _attach_tool_call_id(session: AsyncSession, proposal: AgentProposal) -> Optional[str]:
    """Fill a legacy proposal's missing tool_call_id from its conversation.

    Matches the tool result message whose preview data has the proposal's
    dedupe key. A missing or unmatched call leaves the proposal as it was.
    """
    if proposal.tool_call_id:
        return proposal.tool_call_id
    if proposal.conversation_id is None or not proposal.dedupe_key:
        return None
    for message in await _messages_of(session, proposal.conversation_id):
        derived = _tool_result_dedupe_key(message)
        if derived is not None and derived[1] == proposal.dedupe_key:
            proposal.tool_call_id = derived[0][:120]
            return proposal.tool_call_id
    return None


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


async def _sync_pending_conversation_proposals(
    session: AsyncSession,
    *,
    workspace_id: uuid.UUID,
    conversation_id: uuid.UUID,
    tool_call_id: str,
    status: str,
    resolved_by: uuid.UUID,
    resolved_at: datetime,
    applied_ref: Optional[str] = None,
) -> bool:
    dedupe_key = await _derive_dedupe_key(session, conversation_id, tool_call_id)
    rows = list((await session.execute(
        select(AgentProposal).where(
            AgentProposal.workspace_id == workspace_id,
            AgentProposal.conversation_id == conversation_id,
            _proposal_match(tool_call_id, dedupe_key),
            AgentProposal.status == "pending",
        )
    )).scalars().all())
    if not rows:
        return False
    for row in rows:
        row.status = status
        row.decided_by_user_id = resolved_by
        row.decided_at = resolved_at
        row.applied_ref = applied_ref if status == "applied" else None
        row.applied_kind = row.kind if status == "applied" else None
        row.updated_at = _now()
    return True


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
            changed = await _sync_pending_conversation_proposals(
                session,
                workspace_id=workspace_id,
                conversation_id=conversation_id,
                tool_call_id=tool_call_id,
                status=status,
                resolved_by=existing.resolved_by or resolved_by,
                resolved_at=existing.resolved_at,
                applied_ref=existing.created_ref,
            )
            if changed:
                await session.commit()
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

    resolved_at = _now()
    row = AgentProposalResolution(
        workspace_id=workspace_id,
        conversation_id=conversation_id,
        tool_call_id=tool_call_id,
        status=status,
        created_ref=ref,
        resolved_by=resolved_by,
        resolved_at=resolved_at,
    )
    session.add(row)
    try:
        await _sync_pending_conversation_proposals(
            session,
            workspace_id=workspace_id,
            conversation_id=conversation_id,
            tool_call_id=tool_call_id,
            status=status,
            resolved_by=resolved_by,
            resolved_at=resolved_at,
            applied_ref=ref,
        )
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
        now = _now()
        existing.status = "undone"
        existing.resolved_by = resolved_by
        existing.resolved_at = now
        dedupe_key = await _derive_dedupe_key(session, conversation_id, tool_call_id)
        applied = list((await session.execute(
            select(AgentProposal).where(
                AgentProposal.workspace_id == workspace_id,
                AgentProposal.conversation_id == conversation_id,
                _proposal_match(tool_call_id, dedupe_key),
                AgentProposal.status == "applied",
            )
        )).scalars().all())
        for proposal in applied:
            proposal.status = "dismissed"
            proposal.decided_by_user_id = resolved_by
            proposal.decided_at = now
            proposal.applied_ref = None
            proposal.applied_kind = None
            proposal.updated_at = now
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
    # The Inbox record gives the thread card a direct link to its item.
    stored_by_call: dict[tuple[uuid.UUID, str], uuid.UUID] = {}
    stored_by_dedupe: dict[tuple[uuid.UUID, str], uuid.UUID] = {}
    for row in (await session.execute(
        select(AgentProposal).where(
            AgentProposal.workspace_id == workspace_id,
            AgentProposal.conversation_id.in_(conversation_ids),
            AgentProposal.status == "pending",
        )
    )).scalars().all():
        if row.conversation_id is None:
            continue
        if row.tool_call_id is not None:
            stored_by_call[(row.conversation_id, row.tool_call_id)] = row.id
        elif row.dedupe_key is not None:
            stored_by_dedupe[(row.conversation_id, row.dedupe_key)] = row.id

    items: list[dict[str, Any]] = []
    for conv in conversations:
        seen: set[str] = set()
        conversation_messages = by_conversation.get(conv.id, [])
        derived_keys = _dedupe_keys_by_call(conversation_messages)
        for message in conversation_messages:
            for tool_call_id in _proposal_ids_from_message(message):
                if tool_call_id in seen:
                    continue
                seen.add(tool_call_id)
                if (conv.id, tool_call_id) in resolved:
                    continue
                proposal_id = stored_by_call.get((conv.id, tool_call_id))
                if proposal_id is None:
                    derived = derived_keys.get(tool_call_id)
                    if derived is not None:
                        proposal_id = stored_by_dedupe.get((conv.id, derived))
                items.append({
                    "conversation_id": conv.id,
                    "tool_call_id": tool_call_id,
                    "agent_id": conv.agent_id,
                    "proposal_id": proposal_id,
                })
    return items


# --- Persistent proposals (Inbox) -------------------------------------------


async def _infer_tool_call_id(
    session: AsyncSession,
    *,
    workspace_id: uuid.UUID,
    conversation_id: uuid.UUID,
    tool_name: str,
    arguments: dict[str, Any],
) -> Optional[str]:
    """Match the current tool call in the last assistant turn when the MCP
    wire carries no call id."""
    message = (await session.execute(
        select(Message)
        .where(
            Message.conversation_id == conversation_id,
            Message.role == "assistant",
            Message.tool_calls.is_not(None),
        )
        .order_by(Message.ordinal.desc())
        .limit(1)
    )).scalar_one_or_none()
    if message is None:
        return None
    target = _stable_json(arguments)
    for call in message.tool_calls or []:
        if not isinstance(call, dict) or call.get("name") != tool_name:
            continue
        call_id = call.get("id")
        if not isinstance(call_id, str) or not call_id:
            continue
        raw_args = call.get("arguments")
        if isinstance(raw_args, dict):
            cleaned = dict(raw_args)
            cleaned.pop("apply", None)
            if _stable_json(cleaned) != target:
                continue
        elif raw_args is not None:
            continue
        already = await session.scalar(
            select(AgentProposal.id)
            .where(
                AgentProposal.workspace_id == workspace_id,
                AgentProposal.conversation_id == conversation_id,
                AgentProposal.tool_call_id == call_id,
            )
            .limit(1)
        )
        if already is None:
            return call_id[:120]
    return None


async def record_tool_proposal(
    session: AsyncSession,
    *,
    workspace_id: uuid.UUID,
    user_id: uuid.UUID,
    agent_id: Optional[uuid.UUID],
    conversation_id: Optional[uuid.UUID],
    tool_name: str,
    arguments: Optional[dict[str, Any]],
    tool_call_id: Optional[str],
    result: Any,
) -> Optional[AgentProposal]:
    """Keep a preview tool result as a proposal waiting in the Inbox.

    Returns None for anything that is not a preview: an error or an already
    applied external call. An identical pending preview is updated, not
    duplicated.
    """
    if not isinstance(result, dict) or "kind" not in result:
        return None
    if result.get("applied") is True or result.get("error"):
        return None
    kind = str(result.get("kind") or "").strip()
    if not kind:
        return None
    payload = result
    cleaned_args = dict(arguments or {}) if isinstance(arguments, dict) else {}
    cleaned_args.pop("apply", None)

    source = "external"
    routine_id: Optional[uuid.UUID] = None
    run_id: Optional[uuid.UUID] = None
    conversation_uuid = conversation_id
    conv = None
    if conversation_uuid is not None:
        conv = await conversation_service.get_conversation(session, conversation_uuid, workspace_id, lock=True)
        if conv is None or conv.archived_at is not None:
            conversation_uuid = None
        elif conv.channel == "routine":
            source = "routine"
            run = (await session.execute(
                select(AgentRoutineRun)
                .where(
                    AgentRoutineRun.workspace_id == workspace_id,
                    AgentRoutineRun.conversation_id == conversation_uuid,
                )
                .order_by(AgentRoutineRun.created_at.desc())
                .limit(1)
            )).scalar_one_or_none()
            if run is not None:
                routine_id = run.routine_id
                run_id = run.id
        else:
            source = "thread"

    if tool_call_id is None and conversation_uuid is not None:
        tool_call_id = await _infer_tool_call_id(
            session,
            workspace_id=workspace_id,
            conversation_id=conversation_uuid,
            tool_name=tool_name,
            arguments=cleaned_args,
        )
    if tool_call_id is not None:
        tool_call_id = str(tool_call_id)[:120]

    title, summary = _describe_proposal(kind, payload, cleaned_args, tool_name)
    dedupe_key = _dedupe_key(kind, payload)
    now = _now()

    existing = (await session.execute(
        select(AgentProposal)
        .where(
            AgentProposal.workspace_id == workspace_id,
            AgentProposal.dedupe_key == dedupe_key,
            AgentProposal.status == "pending",
        )
        .order_by(AgentProposal.created_at.desc())
        .limit(1)
    )).scalar_one_or_none()
    if existing is not None:
        existing.payload = payload
        existing.title = title
        existing.summary = summary
        existing.updated_at = now
        if existing.tool_call_id is None and tool_call_id is not None:
            existing.tool_call_id = tool_call_id
        if existing.agent_id is None and agent_id is not None:
            existing.agent_id = agent_id
        if existing.conversation_id is None and conversation_uuid is not None:
            existing.conversation_id = conversation_uuid
        if existing.run_id is None and run_id is not None:
            existing.run_id = run_id
            if existing.routine_id is None:
                existing.routine_id = routine_id
        if existing.source == "external" and source != "external":
            existing.source = source
        await session.commit()
        await session.refresh(existing)
        return existing

    row = AgentProposal(
        workspace_id=workspace_id,
        user_id=user_id,
        agent_id=agent_id,
        conversation_id=conversation_uuid,
        routine_id=routine_id,
        run_id=run_id,
        source=source,
        kind=kind,
        title=title,
        summary=summary,
        payload=payload,
        tool_name=tool_name,
        arguments=cleaned_args,
        tool_call_id=tool_call_id,
        status="pending",
        dedupe_key=dedupe_key,
        created_at=now,
        updated_at=now,
    )
    if conv is not None and conversation_uuid is not None:
        thread_lifecycle_service.wake_for_proposal(conv, now)
    session.add(row)
    await session.commit()
    await session.refresh(row)
    return row


async def get_proposal(
    session: AsyncSession,
    *,
    workspace_id: uuid.UUID,
    proposal_id: uuid.UUID,
) -> Optional[AgentProposal]:
    return (await session.execute(
        select(AgentProposal).where(
            AgentProposal.id == proposal_id,
            AgentProposal.workspace_id == workspace_id,
        )
    )).scalar_one_or_none()


async def _lock_proposal(session: AsyncSession, proposal: AgentProposal) -> AgentProposal:
    row = (await session.execute(
        select(AgentProposal)
        .where(
            AgentProposal.id == proposal.id,
            AgentProposal.workspace_id == proposal.workspace_id,
        )
        .execution_options(populate_existing=True)
        .with_for_update()
    )).scalar_one_or_none()
    if row is None:
        raise ProposalNotFoundError("proposal not found")
    return row


async def _existing_resolution(
    session: AsyncSession, proposal: AgentProposal
) -> Optional[AgentProposalResolution]:
    if proposal.conversation_id is None or not proposal.tool_call_id:
        return None
    return (await session.execute(
        select(AgentProposalResolution).where(
            AgentProposalResolution.conversation_id == proposal.conversation_id,
            AgentProposalResolution.tool_call_id == proposal.tool_call_id,
        )
    )).scalar_one_or_none()


async def _upsert_resolution(
    session: AsyncSession,
    proposal: AgentProposal,
    *,
    status: str,
    resolved_by: uuid.UUID,
    resolved_at: datetime,
    created_ref: Optional[str] = None,
) -> Optional[AgentProposalResolution]:
    if proposal.conversation_id is None or not proposal.tool_call_id:
        return None
    existing = await _existing_resolution(session, proposal)
    if existing is not None:
        if existing.status != status:
            raise ProposalConflictError("proposal already resolved")
        if status == "applied":
            existing.created_ref = created_ref
        existing.resolved_by = resolved_by
        existing.resolved_at = resolved_at
        return existing
    row = AgentProposalResolution(
        workspace_id=proposal.workspace_id,
        conversation_id=proposal.conversation_id,
        tool_call_id=proposal.tool_call_id,
        status=status,
        created_ref=created_ref if status == "applied" else None,
        resolved_by=resolved_by,
        resolved_at=resolved_at,
    )
    session.add(row)
    return row


async def _invoke_tool(session: AsyncSession, spec: Any, ctx: Any, arguments: dict[str, Any], *, apply: bool) -> Any:
    from app.core.app_clock import use_timezone

    async with use_timezone(session, ctx.workspace_id):
        return await spec.handler(session=session, ctx=ctx, **{**arguments, "apply": apply})


async def apply_proposal(
    session: AsyncSession,
    proposal: AgentProposal,
    approver_id: uuid.UUID,
) -> AgentProposal:
    """Re-check a preview as the approver, then run the tool with apply=True.

    Applying twice is idempotent once the proposal is marked applied; a
    preview that drifted refreshes the stored payload and refuses with
    ``ProposalStaleError``. Nothing is written when the approver may not.
    """
    import mcp_server.tools  # noqa: F401  registers the built-in proposal tools in this process
    from mcp_server.auth import CallContext, ToolAccessDenied, authorize_call
    from mcp_server.registry import REGISTRY

    proposal = await _lock_proposal(session, proposal)
    if proposal.status == "applied":
        return proposal
    if proposal.status != "pending":
        raise ProposalConflictError("proposal is not pending")
    await _attach_tool_call_id(session, proposal)

    existing = await _existing_resolution(session, proposal)
    if existing is not None:
        if existing.status == "applied":
            proposal.status = "applied"
            proposal.decided_by_user_id = existing.resolved_by or approver_id
            proposal.decided_at = existing.resolved_at
            proposal.applied_ref = existing.created_ref
            proposal.applied_kind = proposal.kind
            proposal.updated_at = _now()
            await session.commit()
            await session.refresh(proposal)
            return proposal
        raise ProposalConflictError("proposal already resolved")

    spec = REGISTRY.get(proposal.tool_name)
    if spec is None or not spec.is_proposal:
        raise ProposalConflictError("the proposal tool is no longer available")

    ctx = CallContext(
        user_id=approver_id,
        workspace_id=proposal.workspace_id,
        conversation_id=proposal.conversation_id,
        agent_id=proposal.agent_id,
        external=True,
    )
    try:
        await authorize_call(session, ctx)
    except ToolAccessDenied as exc:
        raise ProposalDeniedError(str(exc)) from exc
    if not ctx.can_write:
        raise ProposalDeniedError("You cannot write in this workspace")

    arguments = dict(proposal.arguments or {})
    arguments.pop("apply", None)
    try:
        fresh = await _invoke_tool(session, spec, ctx, arguments, apply=False)
    except Exception as exc:  # noqa: BLE001 -- an unavailable preview is a conflict
        raise ProposalConflictError(f"Could not check the proposal: {exc}") from exc
    if not isinstance(fresh, dict):
        proposal.status = "stale"
        proposal.decided_by_user_id = approver_id
        proposal.decided_at = _now()
        proposal.updated_at = _now()
        await session.commit()
        raise ProposalStaleError("The proposal could not be checked again")
    if fresh.get("error"):
        proposal.status = "stale"
        proposal.decided_by_user_id = approver_id
        proposal.decided_at = _now()
        proposal.updated_at = _now()
        await session.commit()
        raise ProposalStaleError(str(fresh.get("error")))
    if _preview_signature(fresh) != _preview_signature(proposal.payload or {}):
        title, summary = _describe_proposal(proposal.kind, fresh, arguments, proposal.tool_name)
        now = _now()
        proposal.payload = fresh
        proposal.title = title
        proposal.summary = summary
        proposal.updated_at = now
        await session.commit()
        raise ProposalStaleError("The proposal changed; review it again")

    try:
        result = await _invoke_tool(session, spec, ctx, arguments, apply=True)
    except Exception as exc:  # noqa: BLE001 -- the tool refused the change
        raise ProposalConflictError(str(exc)) from exc
    if not isinstance(result, dict) or result.get("error"):
        detail = result.get("error") if isinstance(result, dict) else "The change could not be applied"
        raise ProposalConflictError(str(detail))

    ref: Optional[str] = None
    for key in ("id", "run_id", "created_ref"):
        if result.get(key) is not None:
            ref = str(result[key])[:255] or None
            break
    now = _now()
    try:
        await _upsert_resolution(
            session,
            proposal,
            status="applied",
            resolved_by=approver_id,
            resolved_at=now,
            created_ref=ref,
        )
    except ProposalConflictError:
        await session.rollback()
        raise
    proposal.status = "applied"
    proposal.decided_by_user_id = approver_id
    proposal.decided_at = now
    proposal.applied_ref = ref
    proposal.applied_kind = proposal.kind
    proposal.updated_at = now
    await session.commit()
    await session.refresh(proposal)
    return proposal


async def dismiss_proposal(
    session: AsyncSession,
    proposal: AgentProposal,
    approver_id: uuid.UUID,
) -> AgentProposal:
    proposal = await _lock_proposal(session, proposal)
    if proposal.status == "dismissed":
        return proposal
    if proposal.status != "pending":
        raise ProposalConflictError("proposal is not pending")
    await _attach_tool_call_id(session, proposal)
    now = _now()
    try:
        await _upsert_resolution(
            session,
            proposal,
            status="dismissed",
            resolved_by=approver_id,
            resolved_at=now,
        )
    except ProposalConflictError:
        await session.rollback()
        raise
    proposal.status = "dismissed"
    proposal.decided_by_user_id = approver_id
    proposal.decided_at = now
    proposal.applied_ref = None
    proposal.applied_kind = None
    proposal.updated_at = now
    await session.commit()
    await session.refresh(proposal)
    return proposal


async def pending_proposals_for_inbox(
    session: AsyncSession,
    *,
    workspace_id: uuid.UUID,
    run_id: Optional[uuid.UUID] = None,
) -> list[AgentProposal]:
    query = select(AgentProposal).where(
        AgentProposal.workspace_id == workspace_id,
        AgentProposal.status == "pending",
    )
    if run_id is not None:
        query = query.where(AgentProposal.run_id == run_id)
    query = query.order_by(AgentProposal.created_at.desc(), AgentProposal.id)
    return list((await session.execute(query)).scalars().all())


async def proposals_for_run(
    session: AsyncSession,
    *,
    workspace_id: uuid.UUID,
    run_id: uuid.UUID,
) -> list[AgentProposal]:
    query = (
        select(AgentProposal)
        .where(
            AgentProposal.workspace_id == workspace_id,
            AgentProposal.run_id == run_id,
        )
        .order_by(AgentProposal.created_at.asc(), AgentProposal.id)
    )
    return list((await session.execute(query)).scalars().all())


def proposal_to_inbox_item(
    row: AgentProposal,
    routine_name: Optional[str] = None,
    agent_name: Optional[str] = None,
) -> dict[str, Any]:
    if row.source == "routine":
        source = routine_name or "Routine"
        source_kind = "routine"
    elif row.source == "thread":
        source = f"Thread with {agent_name}" if agent_name else "Thread"
        source_kind = "thread"
    else:
        source = "External MCP"
        source_kind = "external"
    return {
        "id": f"proposal:{row.id}",
        "type": "proposal",
        "kind": row.kind,
        "title": row.title,
        "summary": row.summary or "",
        "source": source,
        "source_kind": source_kind,
        "agent_id": row.agent_id,
        "routine_id": row.routine_id,
        "run_id": row.run_id,
        "conversation_id": row.conversation_id,
        "created_at": row.created_at,
        "status": row.status,
        "payload": row.payload or {},
    }


async def inbox_items_for_rows(
    session: AsyncSession, rows: list[AgentProposal]
) -> list[dict[str, Any]]:
    routine_ids = {row.routine_id for row in rows if row.routine_id is not None}
    agent_ids = {row.agent_id for row in rows if row.agent_id is not None}
    routine_names: dict[uuid.UUID, str] = {}
    agent_names: dict[uuid.UUID, str] = {}
    if routine_ids:
        routine_rows = await session.execute(
            select(AgentRoutine.id, AgentRoutine.name).where(AgentRoutine.id.in_(routine_ids))
        )
        routine_names = {row[0]: row[1] for row in routine_rows.all()}
    if agent_ids:
        agent_rows = await session.execute(
            select(Agent.id, Agent.name).where(Agent.id.in_(agent_ids))
        )
        agent_names = {row[0]: row[1] for row in agent_rows.all()}
    return [
        proposal_to_inbox_item(
            row,
            routine_name=routine_names.get(row.routine_id) if row.routine_id else None,
            agent_name=agent_names.get(row.agent_id) if row.agent_id else None,
        )
        for row in rows
    ]


async def inbox_items_for_run(
    session: AsyncSession,
    workspace_id: uuid.UUID,
    run_id: uuid.UUID,
) -> list[dict[str, Any]]:
    rows = await proposals_for_run(session, workspace_id=workspace_id, run_id=run_id)
    return await inbox_items_for_rows(session, rows)
