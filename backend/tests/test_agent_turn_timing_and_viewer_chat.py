"""Turn timing, page context label and read-only viewer chat (ADR 0104)."""
from __future__ import annotations

import asyncio
import re
import time
import uuid
from contextlib import contextmanager
from unittest.mock import AsyncMock, patch

import pytest
from httpx import AsyncClient
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.agents.mcp.client import ToolHandle
from app.agents.models.conversation import Conversation, Message
from app.agents.providers.base import ChatChunk, LLMProvider
from app.agents.runtime import runs
from app.agents.runtime.executor import AgentExecutor, ExecutorEvent
from app.agents.services import agent_service, conversation_service, memory_service
from app.models.user import User
from tests.test_agents_executor import _FakeMCP, _ScriptedProvider

pytestmark = pytest.mark.asyncio


def _answer(text: str = "Hello") -> list[ChatChunk]:
    return [
        ChatChunk(type="text_delta", text=text),
        ChatChunk(type="finish", finish_reason="stop"),
    ]


def _conversation_id_from_stream(text: str) -> str:
    match = re.search(r'"conversation_id": "([0-9a-f-]+)"', text)
    assert match is not None, text
    return match.group(1)


@contextmanager
def _fast_executor(text: str = "Answer"):
    """Replace the executor loop for HTTP tests that do not need model calls."""
    captured: dict = {}

    async def fake_run(self, **kwargs):
        captured.update(kwargs)
        yield ExecutorEvent(type="text_delta", text=text)
        yield ExecutorEvent(type="done", finish_reason="stop")

    with patch.object(AgentExecutor, "run", fake_run):
        yield captured


class _HangingProvider(LLMProvider):
    name = "openai"

    def __init__(self, started: asyncio.Event):
        super().__init__(api_key="x")
        self.started = started

    async def chat_stream(self, messages, *, model, tools=None, temperature=0.4, max_tokens=None):  # type: ignore[override]
        self.started.set()
        await asyncio.Event().wait()
        yield ChatChunk(type="finish", finish_reason="stop")

    async def embed(self, texts, *, model):
        return [[0.0] * 4 for _ in texts]


class _FailingProvider(LLMProvider):
    name = "openai"

    async def chat_stream(self, messages, *, model, tools=None, temperature=0.4, max_tokens=None):  # type: ignore[override]
        raise RuntimeError("provider exploded before answering")
        yield  # pragma: no cover

    async def embed(self, texts, *, model):
        return [[0.0] * 4 for _ in texts]


async def _user_messages(session: AsyncSession, conversation_id: uuid.UUID) -> list[Message]:
    session.expire_all()
    rows = (await session.execute(
        select(Message)
        .where(Message.conversation_id == conversation_id, Message.role == "user")
        .order_by(Message.ordinal)
    )).scalars().all()
    return list(rows)


async def _wait_for_status(run_id: str, expected: str, timeout: float = 3.0) -> None:
    deadline = time.monotonic() + timeout
    while time.monotonic() < deadline:
        info = await runs.run_info(run_id)
        if info is not None and info.get("status") == expected:
            return
        await asyncio.sleep(0.01)
    raise AssertionError(f"run {run_id} did not reach {expected}")


# --- turn timing and stop marker -------------------------------------------


async def test_normal_chat_persists_duration_and_not_stopped_on_user_message(
    client: AsyncClient,
    auth_headers: dict,
    session: AsyncSession,
    test_user: User,
    test_agent,
    test_conversation: Conversation,
):
    provider = _ScriptedProvider([_answer("Hello")])
    executor = AgentExecutor(mcp=_FakeMCP(tools=[]))
    with patch("app.agents.runtime.executor._provider_for", return_value=provider):
        events = [ev async for ev in executor.run(
            session=session, agent=test_agent, user_id=test_user.id,
            conversation_id=test_conversation.id, user_message="hi",
        )]
    assert events[-1].type == "done" and events[-1].finish_reason == "stop"

    conversation_id = test_conversation.id
    user_message = (await _user_messages(session, conversation_id))[-1]
    assert isinstance(user_message.turn_duration_ms, int)
    assert user_message.turn_duration_ms >= 0
    assert user_message.turn_stopped is False

    history = await client.get(
        f"/api/agents/conversations/{conversation_id}/messages", headers=auth_headers,
    )
    assert history.status_code == 200, history.text
    item = next(m for m in history.json() if m["id"] == str(user_message.id))
    assert item["turn_duration_ms"] == user_message.turn_duration_ms
    assert item["turn_stopped"] is False


async def test_a_stopped_chat_run_persists_stopped_marker_even_when_cancelled(
    monkeypatch,
    session: AsyncSession,
    test_user: User,
    test_workspace,
    test_agent,
    test_conversation: Conversation,
):
    monkeypatch.setattr(runs, "HEARTBEAT_SECONDS", 0.01)

    async def no_discover(self, **kwargs):
        return []

    monkeypatch.setattr("app.agents.mcp.client.MCPRegistry.discover", no_discover)
    started = asyncio.Event()
    provider = _HangingProvider(started)
    with patch("app.agents.runtime.executor._provider_for", return_value=provider):
        run_id = await runs.start_run(
            conversation_id=test_conversation.id,
            workspace_id=test_workspace.id,
            user_id=test_user.id,
            trigger="chat",
            agent_id=test_agent.id,
            execute=runs.chat_executor(
                agent_id=test_agent.id,
                workspace_id=test_workspace.id,
                user_id=test_user.id,
                conversation_id=test_conversation.id,
                user_message="hi",
                channel="web",
                page_context=None,
                instance_llm=False,
                attachments=None,
                bind_user_id=test_user.id,
                read_only=False,
            ),
        )
        await asyncio.wait_for(started.wait(), timeout=2)
        await runs.request_cancel(run_id)
        await _wait_for_status(run_id, "cancelled")

    user_message = (await _user_messages(session, test_conversation.id))[-1]
    assert user_message.turn_stopped is True
    assert isinstance(user_message.turn_duration_ms, int)
    assert user_message.turn_duration_ms >= 0


async def test_a_failed_provider_turn_persists_stopped_true(
    session: AsyncSession,
    test_user: User,
    test_agent,
    test_conversation: Conversation,
):
    executor = AgentExecutor(mcp=_FakeMCP(tools=[]))
    with patch("app.agents.runtime.executor._provider_for", return_value=_FailingProvider()):
        events = [ev async for ev in executor.run(
            session=session, agent=test_agent, user_id=test_user.id,
            conversation_id=test_conversation.id, user_message="hi",
        )]
    assert events[-1].type == "done" and events[-1].finish_reason == "error"
    user_message = (await _user_messages(session, test_conversation.id))[-1]
    assert user_message.turn_stopped is True
    assert isinstance(user_message.turn_duration_ms, int) and user_message.turn_duration_ms >= 0


# --- persisted page context label ------------------------------------------


async def test_page_context_label_uses_first_usable_field_and_truncates():
    assert conversation_service.page_context_label({"label": "  Transactions   page ", "title": "Other"}) == "Transactions page"
    assert conversation_service.page_context_label({"label": "  ", "title": "Budget", "page": "ignored"}) == "Budget"
    assert conversation_service.page_context_label({"title": 3, "page": " Assets ", "path": "/assets"}) == "Assets"
    assert conversation_service.page_context_label({"path": "/reports?tab=cash_flow"}) == "/reports?tab=cash_flow"
    assert conversation_service.page_context_label({"label": "", "title": None, "page": "  "}) is None
    assert conversation_service.page_context_label(None) is None
    long_label = conversation_service.page_context_label({"label": "word " * 80})
    assert long_label is not None and len(long_label) == 120


async def test_chat_persists_page_context_label_and_updates_only_on_new_context(
    client: AsyncClient,
    auth_headers: dict,
    test_agent,
):
    url = f"/api/agents/{test_agent.id}/chat"

    with _fast_executor("First"):
        first = await client.post(
            url,
            json={"content": "hi", "page_context": {"label": "  Transactions   list ", "path": "/transactions"}},
            headers=auth_headers,
        )
    assert first.status_code == 200, first.text
    conversation_id = _conversation_id_from_stream(first.text)

    got = await client.get(f"/api/agents/conversations/{conversation_id}", headers=auth_headers)
    assert got.status_code == 200
    assert got.json()["page_context_label"] == "Transactions list"
    listed = (await client.get("/api/agents/conversations", headers=auth_headers)).json()
    assert next(c for c in listed if c["id"] == conversation_id)["page_context_label"] == "Transactions list"

    # A later send without context keeps the stored label.
    with _fast_executor("Second"):
        second = await client.post(
            url,
            json={"content": "again", "conversation_id": conversation_id},
            headers=auth_headers,
        )
    assert second.status_code == 200, second.text
    got = await client.get(f"/api/agents/conversations/{conversation_id}", headers=auth_headers)
    assert got.json()["page_context_label"] == "Transactions list"

    # A new context with no usable label also keeps it.
    with _fast_executor("Third"):
        third = await client.post(
            url,
            json={"content": "still here", "conversation_id": conversation_id, "page_context": {"summary": "no label"}},
            headers=auth_headers,
        )
    assert third.status_code == 200, third.text
    got = await client.get(f"/api/agents/conversations/{conversation_id}", headers=auth_headers)
    assert got.json()["page_context_label"] == "Transactions list"

    # A new usable context replaces it, and a long one is truncated.
    long_title = "x" * 200
    with _fast_executor("Fourth"):
        fourth = await client.post(
            url,
            json={"content": "new page", "conversation_id": conversation_id, "page_context": {"title": long_title}},
            headers=auth_headers,
        )
    assert fourth.status_code == 200, fourth.text
    got = await client.get(f"/api/agents/conversations/{conversation_id}", headers=auth_headers)
    assert got.json()["page_context_label"] == "x" * 120

    # PATCH returns the label as part of ConversationRead too.
    renamed = await client.patch(
        f"/api/agents/conversations/{conversation_id}", json={"title": "Named"}, headers=auth_headers,
    )
    assert renamed.status_code == 200
    assert renamed.json()["page_context_label"] == "x" * 120


async def test_page_context_label_is_workspace_scoped(
    client: AsyncClient,
    auth_headers: dict,
    session: AsyncSession,
    test_agent,
):
    import bcrypt

    from app.services.workspace_service import create_personal_workspace_for_user

    with _fast_executor("answer"):
        sent = await client.post(
            f"/api/agents/{test_agent.id}/chat",
            json={"content": "hi", "page_context": {"label": "Private page"}},
            headers=auth_headers,
        )
    conversation_id = _conversation_id_from_stream(sent.text)

    other = User(
        id=uuid.uuid4(),
        email="other-viewer@example.com",
        hashed_password=bcrypt.hashpw(b"otherpass123", bcrypt.gensalt()).decode(),
        is_active=True,
        is_superuser=False,
        is_verified=True,
    )
    session.add(other)
    await session.flush()
    workspace = await create_personal_workspace_for_user(session, other)
    assert workspace is not None
    await session.commit()
    login = await client.post(
        "/api/auth/login",
        data={"username": "other-viewer@example.com", "password": "otherpass123"},
        headers={"Content-Type": "application/x-www-form-urlencoded"},
    )
    other_headers = {
        "Authorization": f"Bearer {login.json()['access_token']}",
        "X-Workspace-Id": str(workspace.id),
    }
    assert (await client.get(
        f"/api/agents/conversations/{conversation_id}", headers=other_headers,
    )).status_code == 404
    assert (await client.post(
        f"/api/agents/{test_agent.id}/chat",
        json={"content": "hi", "conversation_id": conversation_id},
        headers=other_headers,
    )).status_code == 404


# --- viewer read-only chat --------------------------------------------------


async def test_viewer_can_chat_and_gets_a_streamed_answer_with_read_only_flag(
    client: AsyncClient,
    viewer_auth_headers: dict,
    test_agent,
):
    with _fast_executor("Hello viewer") as captured:
        resp = await client.post(
            f"/api/agents/{test_agent.id}/chat",
            json={"content": "what is my balance?", "page_context": {"label": "Dashboard"}},
            headers=viewer_auth_headers,
        )
    assert resp.status_code == 200, resp.text
    assert "Hello viewer" in resp.text
    assert "event: done" in resp.text
    assert captured["read_only"] is True
    conversation_id = _conversation_id_from_stream(resp.text)
    got = await client.get(f"/api/agents/conversations/{conversation_id}", headers=viewer_auth_headers)
    assert got.status_code == 200
    assert got.json()["page_context_label"] == "Dashboard"


async def test_viewer_tools_exclude_proposals_memory_and_external_servers(
    session: AsyncSession,
    test_user: User,
    test_workspace,
    test_agent,
    test_conversation: Conversation,
):
    tools = [
        ToolHandle(server="securo", name="list_accounts", description="read", parameters={"type": "object"}, tags=("read", "accounts")),
        ToolHandle(server="securo", name="propose_create_budget", description="proposal", parameters={"type": "object"}, is_proposal=True, tags=("propose", "budgets")),
        ToolHandle(server="securo", name="propose_by_name", description="proposal by name", parameters={"type": "object"}),
        ToolHandle(server="securo", name="remember", description="memory", parameters={"type": "object"}),
        ToolHandle(server="securo", name="save_memory", description="memory", parameters={"type": "object"}, tags=("memory",)),
        ToolHandle(server="securo", name="write_note", description="write tool", parameters={"type": "object"}, tags=("write",)),
        ToolHandle(server="other", name="search", description="external tool", parameters={"type": "object"}, tags=("read",)),
    ]

    async def offered_for(read_only: bool) -> tuple[list[str], _ScriptedProvider]:
        provider = _ScriptedProvider([_answer("ok")])
        seen: list[str] = []
        original = provider.chat_stream

        async def spy(messages, *, model, tools=None, **kw):
            seen.extend(t.name for t in tools or [])
            async for chunk in original(messages, model=model, tools=tools, **kw):
                yield chunk

        provider.chat_stream = spy  # type: ignore[method-assign]
        executor = AgentExecutor(mcp=_FakeMCP(tools=tools))
        with patch("app.agents.runtime.executor._provider_for", return_value=provider):
            [ev async for ev in executor.run(
                session=session,
                agent=test_agent,
                user_id=test_user.id,
                workspace_id=test_workspace.id,
                conversation_id=test_conversation.id,
                user_message="hi",
                read_only=read_only,
            )]
        return seen, provider

    viewer_tools, viewer_provider = await offered_for(True)
    assert viewer_tools == ["securo__list_accounts", "show_page"]
    system = "\n".join(m.content or "" for m in viewer_provider.requests[0] if m.role == "system")
    assert "Read-only session" in system
    assert "no propose_* tools" in system
    await session.refresh(test_agent)
    assert test_agent.tools_initialized is False
    assert await agent_service.list_tools(session, test_agent.id) == []

    owner_tools, _ = await offered_for(False)
    assert "securo__list_accounts" in owner_tools
    assert "securo__propose_create_budget" in owner_tools
    assert "other__search" in owner_tools
    assert "show_page" in owner_tools


async def test_viewer_cannot_trigger_proposal_or_memory_write_while_owner_can_propose(
    session: AsyncSession,
    test_user: User,
    test_workspace,
    test_agent,
    test_conversation: Conversation,
):
    tools = [
        ToolHandle(server="securo", name="propose_create_budget", description="proposal", parameters={"type": "object"}, is_proposal=True, tags=("propose",)),
    ]
    turns = [
        [
            ChatChunk(type="tool_call_start", tool_call_id="p1", tool_name="securo__propose_create_budget"),
            ChatChunk(type="tool_call_args_delta", tool_call_id="p1", args_delta="{}"),
            ChatChunk(type="tool_call_end", tool_call_id="p1"),
            ChatChunk(type="finish", finish_reason="tool_calls"),
        ],
        [
            ChatChunk(type="tool_call_start", tool_call_id="r1", tool_name="remember"),
            ChatChunk(type="tool_call_args_delta", tool_call_id="r1", args_delta='{"operations": []}'),
            ChatChunk(type="tool_call_end", tool_call_id="r1"),
            ChatChunk(type="finish", finish_reason="tool_calls"),
        ],
        _answer("I can't change anything here."),
    ]
    fake_mcp = _FakeMCP(tools=tools)
    provider = _ScriptedProvider(turns)
    executor = AgentExecutor(mcp=fake_mcp)
    with patch("app.agents.runtime.executor._provider_for", return_value=provider):
        events = [ev async for ev in executor.run(
            session=session,
            agent=test_agent,
            user_id=test_user.id,
            workspace_id=test_workspace.id,
            conversation_id=test_conversation.id,
            user_message="create a budget",
            read_only=True,
        )]
    assert fake_mcp.calls == []
    results = [e.tool_result for e in events if e.type == "tool_result"]
    assert results and all(r is not None and r["ok"] is False for r in results)
    assert await memory_service.entries(session, test_workspace.id, test_agent.id, test_user.id) == []

    # The same call from a writer still reaches the MCP tool.
    owner_provider = _ScriptedProvider([
        [
            ChatChunk(type="tool_call_start", tool_call_id="p2", tool_name="securo__propose_create_budget"),
            ChatChunk(type="tool_call_args_delta", tool_call_id="p2", args_delta="{}"),
            ChatChunk(type="tool_call_end", tool_call_id="p2"),
            ChatChunk(type="finish", finish_reason="tool_calls"),
        ],
        _answer("Prepared."),
    ])
    owner_mcp = _FakeMCP(tools=tools)
    with patch("app.agents.runtime.executor._provider_for", return_value=owner_provider):
        [ev async for ev in AgentExecutor(mcp=owner_mcp).run(
            session=session,
            agent=test_agent,
            user_id=test_user.id,
            workspace_id=test_workspace.id,
            conversation_id=test_conversation.id,
            user_message="create a budget",
            read_only=False,
        )]
    assert owner_mcp.calls == [("securo__propose_create_budget", {})]


async def _run_with_gate(user_id: uuid.UUID, workspace_id: uuid.UUID, gate: asyncio.Event) -> str:
    async def execute():
        await gate.wait()
        yield ExecutorEvent(type="text_delta", text="done")
        yield ExecutorEvent(type="done", finish_reason="stop")

    return await runs.start_run(
        conversation_id=uuid.uuid4(),
        workspace_id=workspace_id,
        user_id=user_id,
        trigger="chat",
        execute=execute,
    )


async def test_viewer_can_cancel_own_run_not_another_users_and_writer_can_cancel(
    client: AsyncClient,
    viewer_auth_headers: dict,
    auth_headers: dict,
    session: AsyncSession,
    test_user: User,
    test_workspace,
    monkeypatch,
):
    monkeypatch.setattr(runs, "HEARTBEAT_SECONDS", 0.01)
    await client.get("/api/agents/conversations", headers=viewer_auth_headers)
    viewer = (await session.execute(
        select(User).where(User.email == "viewer-role@example.com")
    )).scalar_one()

    own_gate = asyncio.Event()
    own_run = await _run_with_gate(viewer.id, test_workspace.id, own_gate)
    response = await client.post(f"/api/agents/runs/{own_run}/cancel", headers=viewer_auth_headers)
    assert response.status_code == 202, response.text
    await _wait_for_status(own_run, "cancelled")

    owner_gate = asyncio.Event()
    owner_run = await _run_with_gate(test_user.id, test_workspace.id, owner_gate)
    refused = await client.post(f"/api/agents/runs/{owner_run}/cancel", headers=viewer_auth_headers)
    assert refused.status_code == 403
    owner_cancel = await client.post(f"/api/agents/runs/{owner_run}/cancel", headers=auth_headers)
    assert owner_cancel.status_code == 202
    await _wait_for_status(owner_run, "cancelled")

    # A writer may also stop another member's run.
    viewer_gate = asyncio.Event()
    viewer_run = await _run_with_gate(viewer.id, test_workspace.id, viewer_gate)
    writer_cancel = await client.post(f"/api/agents/runs/{viewer_run}/cancel", headers=auth_headers)
    assert writer_cancel.status_code == 202
    await _wait_for_status(viewer_run, "cancelled")


async def test_viewer_chat_still_checks_the_assistant_quota(
    client: AsyncClient,
    viewer_auth_headers: dict,
    test_agent,
):
    from fastapi import HTTPException

    async def refuse(*args, **kwargs):
        raise HTTPException(status_code=403, detail={"code": "quota_exceeded"})

    with patch(
        "app.agents.api.chat.quota_service.check_assistant_message", AsyncMock(side_effect=refuse),
    ):
        response = await client.post(
            f"/api/agents/{test_agent.id}/chat", json={"content": "hi"}, headers=viewer_auth_headers,
        )
    assert response.status_code == 403
    assert response.json()["detail"]["code"] == "quota_exceeded"

async def test_suspended_workspace_refuses_chat_regenerate_feedback_and_cancelling_another_run(
    client: AsyncClient,
    auth_headers: dict,
    session: AsyncSession,
    test_workspace,
    test_agent,
    test_conversation: Conversation,
):
    await conversation_service.append_message(
        session, conversation_id=test_conversation.id, role="user", content="hi",
    )
    assistant_message = await conversation_service.append_message(
        session, conversation_id=test_conversation.id, role="assistant", content="hello",
    )
    test_workspace.status = "suspended"
    await session.commit()

    chat = await client.post(
        f"/api/agents/{test_agent.id}/chat", json={"content": "hi"}, headers=auth_headers,
    )
    assert chat.status_code == 403

    regenerate = await client.post(
        f"/api/agents/conversations/{test_conversation.id}/regenerate", headers=auth_headers,
    )
    assert regenerate.status_code == 403

    feedback = await client.post(
        f"/api/agents/conversations/{test_conversation.id}/messages/{assistant_message.id}/feedback",
        json={"rating": "up"},
        headers=auth_headers,
    )
    assert feedback.status_code == 403

    # A writer cannot stop another member's run while the workspace is held.
    other_gate = asyncio.Event()
    other_run = await _run_with_gate(uuid.uuid4(), test_workspace.id, other_gate)
    try:
        cancel = await client.post(
            f"/api/agents/runs/{other_run}/cancel", headers=auth_headers,
        )
        assert cancel.status_code == 403
    finally:
        other_gate.set()
        await _wait_for_status(other_run, "done")
