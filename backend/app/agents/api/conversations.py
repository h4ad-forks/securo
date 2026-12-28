from __future__ import annotations

import logging
import uuid
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException, Query, status
from pydantic import BaseModel, Field
from sqlalchemy.ext.asyncio import AsyncSession

from app.agents.schemas.conversation import (
    ConversationOrganizeRequest,
    ConversationRead,
    MessageFeedbackRequest,
    MessageRead,
    PendingProposalList,
    PendingProposalRead,
    ProposalAppliedRequest,
    ProposalResolutionList,
    ProposalResolutionRead,
)
from app.agents.services import (
    agent_service,
    conversation_service,
    managed_assistant,
    proposal_service,
    thread_lifecycle_service,
)
from app.core.database import get_async_session
from app.core.rate_limit import agents_chat_rate_limit
from app.core.workspace_context import (
    WorkspaceContext,
    current_workspace,
    current_writable_workspace,
)
from app.services.workspace_status_service import account_write_refusal, write_hold

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/api/agents", tags=["agents"])


class RenameConversationBody(BaseModel):
    title: str = Field(..., min_length=1, max_length=200)


_TITLE_PROMPT = (
    "Generate a very short title (max 6 words, no punctuation, no quotes) "
    "summarizing the topic of this conversation. Return ONLY the title text "
    "with no preamble, no explanation, no quotes."
)


def _can_persist_lifecycle(ctx: WorkspaceContext) -> bool:
    return (
        ctx.can_write
        and write_hold(ctx.workspace, ctx.user) is None
        and account_write_refusal(ctx.user) is None
    )


@router.get("/conversations", response_model=list[ConversationRead])
async def list_conversations(
    agent_id: Optional[uuid.UUID] = Query(None),
    limit: int = Query(50, ge=1, le=200),
    query: Optional[str] = Query(None, max_length=200),
    include_archived: bool = Query(False),
    archived_only: bool = Query(False),
    ctx: WorkspaceContext = Depends(current_workspace),
    session: AsyncSession = Depends(get_async_session),
):
    conversations = await conversation_service.list_conversations(
        session, ctx.workspace.id, agent_id=agent_id, limit=limit, query=query,
        include_archived=include_archived, archived_only=archived_only,
    )
    return await thread_lifecycle_service.describe_conversations(
        session, ctx.workspace.id, conversations, persist=_can_persist_lifecycle(ctx),
    )


@router.get("/conversations/unread")
async def unread_conversations(
    ctx: WorkspaceContext = Depends(current_workspace),
    session: AsyncSession = Depends(get_async_session),
):
    """The person's conversations with an answer they have not seen yet
    (ADR 0068), for the agent button's count. A conversation whose answer is
    still being written counts as working, not unread."""
    from app.agents.runtime import runs

    working = {item.get("conversation_id") for item in await runs.runs_of(ctx.user_id, ctx.workspace.id)}
    items = [
        {
            "conversation_id": str(conv.id),
            "agent_id": str(conv.agent_id),
            "title": conv.title,
            "answered_at": answered_at,
        }
        for conv, answered_at in await conversation_service.unread_conversations(
            session, ctx.workspace.id, ctx.user_id,
        )
        if str(conv.id) not in working
    ]
    return {"count": len(items), "items": items}


class MarkReadRequest(BaseModel):
    # The last message the chat showed.
    through: Optional[uuid.UUID] = None


@router.post("/conversations/{conversation_id}/read", status_code=status.HTTP_204_NO_CONTENT)
async def mark_conversation_read(
    conversation_id: uuid.UUID,
    body: Optional[MarkReadRequest] = None,
    ctx: WorkspaceContext = Depends(current_workspace),
    session: AsyncSession = Depends(get_async_session),
):
    """The chat showed this conversation to the person, up to the message
    `through`: those answers are read. Only its owner's reading counts."""
    conv = await conversation_service.get_conversation(session, conversation_id, ctx.workspace.id)
    if conv is None:
        raise HTTPException(status_code=404, detail="conversation not found")
    if conv.user_id == ctx.user_id:
        through = body.through if body else None
        if not await conversation_service.mark_read(session, conv, through):
            raise HTTPException(status_code=404, detail="message not found")



@router.get("/conversations/{conversation_id}", response_model=ConversationRead)
async def get_conversation(
    conversation_id: uuid.UUID,
    ctx: WorkspaceContext = Depends(current_workspace),
    session: AsyncSession = Depends(get_async_session),
):
    conv = await conversation_service.get_conversation(session, conversation_id, ctx.workspace.id)
    if conv is None:
        raise HTTPException(status_code=404, detail="conversation not found")
    return (await thread_lifecycle_service.describe_conversations(
        session, ctx.workspace.id, [conv], persist=_can_persist_lifecycle(ctx),
    ))[0]


@router.post("/conversations/{conversation_id}/organize", response_model=ConversationRead)
async def organize_conversation(
    conversation_id: uuid.UUID,
    body: ConversationOrganizeRequest,
    ctx: WorkspaceContext = Depends(current_writable_workspace),
    session: AsyncSession = Depends(get_async_session),
):
    conv = await conversation_service.get_conversation(session, conversation_id, ctx.workspace.id, lock=True)
    if conv is None:
        raise HTTPException(status_code=404, detail="conversation not found")
    try:
        return await thread_lifecycle_service.organize_conversation(session, conv, body)
    except thread_lifecycle_service.LifecycleConflictError as exc:
        raise HTTPException(status_code=409, detail=str(exc)) from exc


@router.get("/conversations/{conversation_id}/messages", response_model=list[MessageRead])
async def list_messages(
    conversation_id: uuid.UUID,
    limit: int = Query(200, ge=1, le=500),
    ctx: WorkspaceContext = Depends(current_workspace),
    session: AsyncSession = Depends(get_async_session),
):
    conv = await conversation_service.get_conversation(session, conversation_id, ctx.workspace.id)
    if conv is None:
        raise HTTPException(status_code=404, detail="conversation not found")
    return await conversation_service.list_messages(session, conversation_id, limit=limit)


@router.post(
    "/conversations/{conversation_id}/messages/{message_id}/feedback",
    response_model=MessageRead,
)
async def set_message_feedback(
    conversation_id: uuid.UUID,
    message_id: uuid.UUID,
    body: MessageFeedbackRequest,
    ctx: WorkspaceContext = Depends(current_workspace),
    session: AsyncSession = Depends(get_async_session),
):
    """Rate an assistant answer, or clear its rating with null (ADR 0105).
    Any workspace member, viewers included, may rate an answer."""
    ctx.require_not_held()
    await _require_unarchived_conversation(session, conversation_id, ctx.workspace.id)
    message = await conversation_service.get_message(session, conversation_id, message_id)
    if message is None:
        raise HTTPException(status_code=404, detail="message not found")
    if message.role != "assistant":
        raise HTTPException(status_code=400, detail="Only assistant messages can be rated")
    updated = await conversation_service.set_message_feedback(session, message, body.rating)
    return MessageRead.model_validate(updated)


async def _require_unarchived_conversation(
    session: AsyncSession, conversation_id: uuid.UUID, workspace_id: uuid.UUID, *, lock: bool = True,
):
    conv = await conversation_service.get_conversation(session, conversation_id, workspace_id, lock=lock)
    if conv is None:
        raise HTTPException(status_code=404, detail="conversation not found")
    try:
        thread_lifecycle_service.require_unarchived(conv)
    except thread_lifecycle_service.ArchivedThreadError as exc:
        raise HTTPException(status_code=409, detail=str(exc)) from exc
    return conv


@router.get(
    "/conversations/{conversation_id}/proposals",
    response_model=ProposalResolutionList,
)
async def list_proposal_resolutions(
    conversation_id: uuid.UUID,
    ctx: WorkspaceContext = Depends(current_workspace),
    session: AsyncSession = Depends(get_async_session),
):
    try:
        rows = await proposal_service.list_resolutions(
            session, workspace_id=ctx.workspace.id, conversation_id=conversation_id
        )
    except proposal_service.ProposalNotFoundError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    return ProposalResolutionList(
        items=[ProposalResolutionRead.model_validate(row) for row in rows]
    )


@router.post(
    "/conversations/{conversation_id}/proposals/{tool_call_id}/dismiss",
    response_model=ProposalResolutionRead,
)
async def dismiss_proposal(
    conversation_id: uuid.UUID,
    tool_call_id: str,
    ctx: WorkspaceContext = Depends(current_writable_workspace),
    session: AsyncSession = Depends(get_async_session),
):
    await _require_unarchived_conversation(session, conversation_id, ctx.workspace.id)
    try:
        row = await proposal_service.resolve_proposal(
            session,
            workspace_id=ctx.workspace.id,
            conversation_id=conversation_id,
            tool_call_id=tool_call_id,
            status="dismissed",
            resolved_by=ctx.user_id,
        )
    except proposal_service.ProposalNotFoundError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    except proposal_service.ProposalConflictError as exc:
        raise HTTPException(status_code=409, detail=str(exc)) from exc
    return ProposalResolutionRead.model_validate(row)


@router.post(
    "/conversations/{conversation_id}/proposals/{tool_call_id}/applied",
    response_model=ProposalResolutionRead,
)
async def mark_proposal_applied(
    conversation_id: uuid.UUID,
    tool_call_id: str,
    body: Optional[ProposalAppliedRequest] = None,
    ctx: WorkspaceContext = Depends(current_writable_workspace),
    session: AsyncSession = Depends(get_async_session),
):
    await _require_unarchived_conversation(session, conversation_id, ctx.workspace.id)
    try:
        row = await proposal_service.resolve_proposal(
            session,
            workspace_id=ctx.workspace.id,
            conversation_id=conversation_id,
            tool_call_id=tool_call_id,
            status="applied",
            resolved_by=ctx.user_id,
            created_ref=body.created_ref if body else None,
        )
    except proposal_service.ProposalNotFoundError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    except proposal_service.ProposalConflictError as exc:
        raise HTTPException(status_code=409, detail=str(exc)) from exc
    return ProposalResolutionRead.model_validate(row)


@router.post(
    "/conversations/{conversation_id}/proposals/{tool_call_id}/undone",
    response_model=ProposalResolutionRead,
)
async def undo_proposal(
    conversation_id: uuid.UUID,
    tool_call_id: str,
    ctx: WorkspaceContext = Depends(current_writable_workspace),
    session: AsyncSession = Depends(get_async_session),
):
    await _require_unarchived_conversation(session, conversation_id, ctx.workspace.id)
    try:
        row = await proposal_service.undo_proposal(
            session,
            workspace_id=ctx.workspace.id,
            conversation_id=conversation_id,
            tool_call_id=tool_call_id,
            resolved_by=ctx.user_id,
        )
    except (proposal_service.ProposalNotFoundError, proposal_service.ProposalNotAppliedError) as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    except proposal_service.ProposalConflictError as exc:
        raise HTTPException(status_code=409, detail=str(exc)) from exc
    return ProposalResolutionRead.model_validate(row)


@router.get("/proposals/pending", response_model=PendingProposalList)
async def list_pending_proposals(
    ctx: WorkspaceContext = Depends(current_workspace),
    session: AsyncSession = Depends(get_async_session),
):
    items = await proposal_service.pending_proposals(
        session, workspace_id=ctx.workspace.id
    )
    return PendingProposalList(items=[PendingProposalRead(**item) for item in items])


@router.patch("/conversations/{conversation_id}", response_model=ConversationRead)
async def rename_conversation(
    conversation_id: uuid.UUID,
    body: RenameConversationBody,
    ctx: WorkspaceContext = Depends(current_writable_workspace),
    session: AsyncSession = Depends(get_async_session),
):
    try:
        conv = await conversation_service.update_title(session, conversation_id, ctx.workspace.id, body.title)
    except thread_lifecycle_service.ArchivedThreadError as exc:
        raise HTTPException(status_code=409, detail=str(exc)) from exc
    if conv is None:
        raise HTTPException(status_code=404, detail="conversation not found")
    return (await thread_lifecycle_service.describe_conversations(session, ctx.workspace.id, [conv]))[0]


@router.post(
    "/conversations/{conversation_id}/generate-title",
    response_model=ConversationRead,
    dependencies=[Depends(agents_chat_rate_limit)],
)
async def generate_title(
    conversation_id: uuid.UUID,
    ctx: WorkspaceContext = Depends(current_writable_workspace),
    session: AsyncSession = Depends(get_async_session),
):
    """Ask the conversation's agent's LLM to summarize the chat into a
    short title. Persists the result and returns the updated row. Best-
    effort: if the LLM call fails, the existing title is left in place
    and a 200 is still returned with whatever was there before."""
    from app.agents.providers.base import ChatMessage
    from app.agents.runtime.executor import _provider_and_model_for

    conv = await _require_unarchived_conversation(session, conversation_id, ctx.workspace.id, lock=False)

    msgs = await conversation_service.list_messages(session, conversation_id, limit=12)
    transcript = []
    for m in msgs:
        if m.role in ("user", "assistant") and m.content:
            transcript.append(f"{m.role.upper()}: {m.content[:600]}")
    if not transcript:
        return conv  # nothing to summarize yet

    agent = await agent_service.get_agent(session, conv.agent_id, ctx.workspace.id)
    if agent is None:
        return conv
    if managed_assistant.managed_assistant_enabled() and not agent.is_managed:
        # Only the assistant runs on a managed instance (ADR 0064); an older
        # agent's own model and connection are not called, not even for a title.
        return conv

    try:
        provider, model = await _provider_and_model_for(session, agent)
        if not model:
            return conv
        # Same per-conversation session id the chat run sends, so backends
        # that require it accept the title request too.
        provider.session_id = str(conversation_id)
        prompt_messages = [
            ChatMessage(role="system", content=_TITLE_PROMPT),
            ChatMessage(role="user", content="\n".join(transcript)),
        ]
        resp = await provider.chat(prompt_messages, model=model, temperature=0.2, max_tokens=40)
        content = (resp.content or "").strip()
        # Some local models emit reasoning tags before the answer; strip
        # those FIRST so the answer line isn't accidentally swallowed.
        for marker in ("</think>", "</reasoning>"):
            if marker in content:
                content = content.split(marker, 1)[1]
        content = content.strip().strip('"').strip("'")
        # First non-empty line wins.
        candidate = next((line.strip().strip('"').strip("'") for line in content.splitlines() if line.strip()), "")
        if candidate:
            conv = await conversation_service.update_title(
                session, conversation_id, ctx.workspace.id, candidate[:80]
            )
    except thread_lifecycle_service.ArchivedThreadError as exc:
        raise HTTPException(status_code=409, detail=str(exc)) from exc
    except Exception:  # noqa: BLE001
        logger.exception("title generation failed for conversation %s", conversation_id)
    if conv is None:
        raise HTTPException(status_code=404, detail="conversation not found")
    return (await thread_lifecycle_service.describe_conversations(session, ctx.workspace.id, [conv]))[0]


@router.delete("/conversations/{conversation_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_conversation(
    conversation_id: uuid.UUID,
    ctx: WorkspaceContext = Depends(current_writable_workspace),
    session: AsyncSession = Depends(get_async_session),
):
    ok = await conversation_service.delete_conversation(session, conversation_id, ctx.workspace.id)
    if not ok:
        raise HTTPException(status_code=404, detail="conversation not found")
