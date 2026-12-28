"""SSE chat endpoint.

POST /api/agents/{agent_id}/chat with {content, conversation_id?, channel?}.
Returns Server-Sent Events streaming text + tool-call + result events. The
client UI renders deltas as they arrive and replaces tool-call spinners
with summaries when results land.
"""
from __future__ import annotations

import asyncio
import logging
import uuid
from datetime import datetime, timezone
from typing import AsyncGenerator, AsyncIterator, Optional

import anyio
from fastapi import APIRouter, Depends, HTTPException, Request
from sqlalchemy.ext.asyncio import AsyncSession
from starlette.responses import StreamingResponse

from app.agents.runtime import runs
from app.agents.runtime.executor import uses_instance_connection
from app.agents.schemas.conversation import SendMessageRequest
from app.agents.services import agent_service, chat_attachments, conversation_service, managed_assistant, thread_lifecycle_service
from app.core.database import get_async_session
from app.core.rate_limit import agents_chat_rate_limit
from app.core.workspace_context import WorkspaceContext, current_workspace
from app.services import quota_service

router = APIRouter(prefix="/api/agents", tags=["agents"])

logger = logging.getLogger(__name__)

# The stream goes quiet while the model reasons, writes a tool call or waits
# for a tool. A proxy in between drops a response that is silent for too long
# (nginx: 60s by default), and the browser reports that as a network error.
KEEPALIVE_INTERVAL_SECONDS = 15.0
# A line starting with a colon is a comment in SSE, so clients ignore it.
KEEPALIVE_FRAME = b": keepalive\n\n"


# Sent when the stream breaks on an error the executor did not shape. Its own
# text can carry SQL and its parameters (a failed write mid-stream), so it goes
# to the server log only (task 645).
CHAT_FAILED = runs.CHAT_FAILED
STILL_ANSWERING = "The agent is still answering in this conversation"


async def _with_keepalive(frames: AsyncIterator[bytes]) -> AsyncGenerator[bytes, None]:
    """Relay `frames`, adding a keepalive whenever none arrives in time.

    One task reads `frames` from start to end. Putting a timeout on each read
    instead would cancel the model call the read is waiting for.
    """
    queue: asyncio.Queue[Optional[bytes]] = asyncio.Queue()

    async def produce() -> None:
        try:
            async for frame in frames:
                queue.put_nowait(frame)
        finally:
            queue.put_nowait(None)

    producer = asyncio.create_task(produce())
    try:
        while True:
            try:
                frame = await asyncio.wait_for(queue.get(), KEEPALIVE_INTERVAL_SECONDS)
            except TimeoutError:
                yield KEEPALIVE_FRAME
                continue
            if frame is None:
                await producer  # raises if the stream failed
                return
            yield frame
    finally:
        # The client may have left early. Wait for the producer to stop,
        # because it uses the request's database session, which closes next.
        producer.cancel()
        with anyio.CancelScope(shield=True):
            await asyncio.wait({producer})


def _read_only_chat(ctx: WorkspaceContext) -> bool:
    """Viewers get the read-only tool set; held workspaces still refuse chat.

    A suspended workspace or a closing account writes nothing (ADR 0052,
    ADR 0059), not even a conversation row, so only the viewer role downgrades
    to the read-only tool set.
    """
    if not ctx.can_write:
        ctx.require_not_held()
        return True
    ctx.require_write()
    return False


# The rate limit is a route dependency so it runs before the response starts
# streaming: once bytes are flowing the status code can no longer be refused.
@router.post("/{agent_id}/chat", dependencies=[Depends(agents_chat_rate_limit)])
async def chat(
    agent_id: uuid.UUID,
    body: SendMessageRequest,
    request: Request,
    # A viewer may ask the assistant questions too (ADR 0104). Their session
    # is read-only: tools are filtered to the built-in reading ones, and
    # memory learning is skipped, so the write path stays out of reach.
    ctx: WorkspaceContext = Depends(current_workspace),
    session: AsyncSession = Depends(get_async_session),
):
    # A viewer gets the read-only tool set; writers keep the full set, and a
    # held workspace or closing account is refused entirely before anything else.
    read_only = _read_only_chat(ctx)

    agent = await agent_service.get_agent(session, agent_id, ctx.workspace.id)
    if agent is None:
        raise HTTPException(status_code=404, detail="agent not found")
    managed_assistant.refuse_other_agents_on_managed_instance(agent)

    # Files are checked before anything is written or streamed, so a refused
    # one answers with a status and leaves no half-sent message (ADR 0067).
    # Reading a PDF and rendering scanned pages is CPU work: it runs off the
    # event loop so other requests are not held up behind it.
    try:
        attachments = await asyncio.to_thread(chat_attachments.prepare, body.attachments)
    except chat_attachments.AttachmentRefused as exc:
        raise HTTPException(status_code=413 if exc.too_large else 422, detail=str(exc)) from exc

    # Before anything is written and before the stream opens, so a refusal
    # leaves no empty conversation and can still answer 403 (ADR 0053).
    instance_llm = await uses_instance_connection(session, agent)
    await quota_service.check_assistant_message(session, ctx.workspace.id, instance_llm=instance_llm)

    page_context_label = conversation_service.page_context_label(body.page_context)
    conversation_id = body.conversation_id
    if conversation_id is None:
        created = await conversation_service.create_conversation(
            session,
            workspace_id=ctx.workspace.id,
            user_id=ctx.user_id,
            agent_id=agent_id,
            channel=body.channel,
            page_context_label=page_context_label,
        )
        conversation_id = created.id
    conv = await conversation_service.get_conversation(session, conversation_id, ctx.workspace.id, lock=True)
    if conv is None or conv.agent_id != agent_id:
        raise HTTPException(status_code=404, detail="conversation not found")
    try:
        thread_lifecycle_service.prepare_for_chat(conv, datetime.now(timezone.utc), new_message=True)
    except thread_lifecycle_service.ArchivedThreadError as exc:
        raise HTTPException(status_code=409, detail=str(exc)) from exc
    if conv.channel == "routine":
        # Asking about a routine's report: from now on an ordinary
        # conversation, in the chat list (ADR 0070).
        conv.channel = body.channel or "web"
    if page_context_label:
        conv.page_context_label = page_context_label

    # Read before anything else can expire it.
    conv_id = conv.id

    # The answer runs on its own (ADR 0068): this request only follows it,
    # so a browser that goes away no longer stops the agent.
    try:
        run_id = await runs.start_run(
            conversation_id=conv_id,
            workspace_id=ctx.workspace.id,
            user_id=ctx.user_id,
            trigger="chat",
            agent_id=agent_id,
            label=body.content.strip() or ", ".join(m["name"] for m in attachments.meta),
            before_execute=session.commit,
            execute=runs.chat_executor(
                agent_id=agent_id,
                workspace_id=ctx.workspace.id,
                user_id=ctx.user_id,
                conversation_id=conv_id,
                user_message=body.content,
                channel=body.channel,
                page_context=body.page_context,
                instance_llm=instance_llm,
                attachments=attachments,
                # The request's row-security scope, carried to the run's session.
                bind_user_id=None if getattr(request.state, "access_token", None) else ctx.user_id,
                read_only=read_only,
            ),
        )
    except runs.RunAlreadyGoing as exc:
        raise HTTPException(status_code=409, detail=STILL_ANSWERING) from exc

    async def gen() -> AsyncIterator[bytes]:
        async for entry_id, payload in runs.follow(run_id):
            yield runs.sse(entry_id, payload)

    return StreamingResponse(_with_keepalive(gen()), media_type="text/event-stream", headers={
        "Cache-Control": "no-cache",
        "X-Accel-Buffering": "no",
        "Connection": "keep-alive",
    })


@router.post(
    "/conversations/{conversation_id}/regenerate",
    dependencies=[Depends(agents_chat_rate_limit)],
)
async def regenerate(
    conversation_id: uuid.UUID,
    request: Request,
    # A viewer may regenerate too (ADR 0105): the new run keeps the
    # read-only tool set, so the write path stays out of reach.
    ctx: WorkspaceContext = Depends(current_workspace),
    session: AsyncSession = Depends(get_async_session),
):
    """Replace the last answer in a thread with a fresh run (ADR 0105).

    The last user message is reused, so no duplicate question is written and
    its turn timing is recorded again by the new run. Files attached to that
    question are not stored and cannot be read again, so a message with
    attachments is refused before anything changes.
    """
    read_only = _read_only_chat(ctx)

    conv = await conversation_service.get_conversation(session, conversation_id, ctx.workspace.id, lock=True)
    if conv is None:
        raise HTTPException(status_code=404, detail="conversation not found")
    try:
        thread_lifecycle_service.require_unarchived(conv)
    except thread_lifecycle_service.ArchivedThreadError as exc:
        raise HTTPException(status_code=409, detail=str(exc)) from exc
    agent = await agent_service.get_agent(session, conv.agent_id, ctx.workspace.id)
    if agent is None:
        raise HTTPException(status_code=404, detail="agent not found")
    managed_assistant.refuse_other_agents_on_managed_instance(agent)

    if await runs.active_run(conversation_id):
        raise HTTPException(status_code=409, detail=STILL_ANSWERING)

    last_user = await conversation_service.latest_user_message(session, conversation_id)
    if last_user is None:
        raise HTTPException(status_code=409, detail="This thread has no question to regenerate")
    if last_user.attachments:
        raise HTTPException(
            status_code=422,
            detail=(
                "This question had attached files that are not stored. "
                "Ask again with the files attached to regenerate the answer."
            ),
        )

    instance_llm = await uses_instance_connection(session, agent)
    await quota_service.check_assistant_message(session, ctx.workspace.id, instance_llm=instance_llm)

    last_user_id = last_user.id
    last_user_content = last_user.content or ""
    page_context = {"label": conv.page_context_label} if conv.page_context_label else None
    thread_lifecycle_service.prepare_for_chat(conv, datetime.now(timezone.utc), new_message=False)
    try:
        run_id = await runs.start_run(
            conversation_id=conversation_id,
            workspace_id=ctx.workspace.id,
            user_id=ctx.user_id,
            trigger="regenerate",
            agent_id=agent.id,
            label=last_user_content.strip() or "Regenerate",
            before_execute=session.commit,
            execute=runs.chat_executor(
                agent_id=agent.id,
                workspace_id=ctx.workspace.id,
                user_id=ctx.user_id,
                conversation_id=conversation_id,
                user_message=last_user_content,
                channel=conv.channel,
                page_context=page_context,
                instance_llm=instance_llm,
                attachments=None,
                bind_user_id=None if getattr(request.state, "access_token", None) else ctx.user_id,
                read_only=read_only,
                reuse_user_message_id=last_user_id,
            ),
        )
    except runs.RunAlreadyGoing as exc:
        raise HTTPException(status_code=409, detail=STILL_ANSWERING) from exc

    async def gen() -> AsyncIterator[bytes]:
        async for entry_id, payload in runs.follow(run_id):
            yield runs.sse(entry_id, payload)

    return StreamingResponse(_with_keepalive(gen()), media_type="text/event-stream", headers={
        "Cache-Control": "no-cache",
        "X-Accel-Buffering": "no",
        "Connection": "keep-alive",
    })
