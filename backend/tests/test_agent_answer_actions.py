"""Answer feedback and regenerate (ADR 0105)."""
from __future__ import annotations

import asyncio
import time
import uuid
from contextlib import contextmanager
from unittest.mock import AsyncMock, patch

import pytest
from httpx import AsyncClient
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.agents.models.conversation import AgentProposalResolution, Conversation, Message
from app.agents.providers.base import ChatChunk
from app.agents.runtime import runs
from app.agents.runtime.executor import AgentExecutor, ExecutorEvent
from app.agents.services import conversation_service
from app.models.user import User
from tests.test_agents_executor import _ScriptedProvider

pytestmark = pytest.mark.asyncio


def _answer(text: str) -> list[ChatChunk]:
    return [
        ChatChunk(type="text_delta", text=text),
        ChatChunk(type="finish", finish_reason="stop"),
    ]


@contextmanager
def _fast_executor(text: str = "Answer"):
    captured: dict = {}

    async def fake_run(self, **kwargs):
        captured.update(kwargs)
        yield ExecutorEvent(type="text_delta", text=text)
        yield ExecutorEvent(type="done", finish_reason="stop")

    with patch.object(AgentExecutor, "run", fake_run):
        yield captured


async def _messages(session: AsyncSession, conversation_id: uuid.UUID) -> list[Message]:
    session.expire_all()
    rows = (await session.execute(
        select(Message)
        .where(Message.conversation_id == conversation_id)
        .order_by(Message.ordinal)
    )).scalars().all()
    return list(rows)


async def _seed_turn(
    session: AsyncSession,
    conversation: Conversation,
    *,
    question: str = "hi",
    answer: str = "Old answer",
    attachments: list[dict] | None = None,
) -> tuple[Message, Message, Message]:
    user = await conversation_service.append_message(
        session, conversation_id=conversation.id, role="user", content=question, attachments=attachments,
    )
    tool = await conversation_service.append_message(
        session, conversation_id=conversation.id, role="tool", content="{}",
        tool_result={"tool_call_id": "call-1", "name": "securo__list_accounts", "ok": True, "data": {}},
    )
    assistant = await conversation_service.append_message(
        session, conversation_id=conversation.id, role="assistant", content=answer,
    )
    return user, tool, assistant


async def _wait_for_status(run_id: str, expected: str, timeout: float = 3.0) -> None:
    deadline = time.monotonic() + timeout
    while time.monotonic() < deadline:
        info = await runs.run_info(run_id)
        if info is not None and info.get("status") == expected:
            return
        await asyncio.sleep(0.01)
    raise AssertionError(f"run {run_id} did not reach {expected}")


# --- feedback ---------------------------------------------------------------


async def test_owner_rates_switches_and_clears_an_assistant_answer(
    client: AsyncClient,
    auth_headers: dict,
    session: AsyncSession,
    test_conversation: Conversation,
):
    _, _, assistant = await _seed_turn(session, test_conversation)
    url = f"/api/agents/conversations/{test_conversation.id}/messages/{assistant.id}/feedback"

    up = await client.post(url, json={"rating": "up"}, headers=auth_headers)
    assert up.status_code == 200, up.text
    assert up.json()["feedback"] == "up"
    assert up.json()["id"] == str(assistant.id)

    listed = await client.get(
        f"/api/agents/conversations/{test_conversation.id}/messages", headers=auth_headers,
    )
    assert next(m for m in listed.json() if m["id"] == str(assistant.id))["feedback"] == "up"

    down = await client.post(url, json={"rating": "down"}, headers=auth_headers)
    assert down.status_code == 200
    assert down.json()["feedback"] == "down"

    cleared = await client.post(url, json={"rating": None}, headers=auth_headers)
    assert cleared.status_code == 200
    assert cleared.json()["feedback"] is None


async def test_viewer_can_rate_an_answer(
    client: AsyncClient,
    viewer_auth_headers: dict,
    session: AsyncSession,
    test_conversation: Conversation,
):
    _, _, assistant = await _seed_turn(session, test_conversation)
    response = await client.post(
        f"/api/agents/conversations/{test_conversation.id}/messages/{assistant.id}/feedback",
        json={"rating": "up"},
        headers=viewer_auth_headers,
    )
    assert response.status_code == 200, response.text
    assert response.json()["feedback"] == "up"


async def test_feedback_refuses_non_assistant_missing_message_and_bad_rating(
    client: AsyncClient,
    auth_headers: dict,
    session: AsyncSession,
    test_conversation: Conversation,
):
    user, _, _ = await _seed_turn(session, test_conversation)
    base = f"/api/agents/conversations/{test_conversation.id}/messages"
    wrong_role = await client.post(
        f"{base}/{user.id}/feedback", json={"rating": "up"}, headers=auth_headers,
    )
    assert wrong_role.status_code == 400

    missing = await client.post(
        f"{base}/{uuid.uuid4()}/feedback", json={"rating": "up"}, headers=auth_headers,
    )
    assert missing.status_code == 404

    missing_conv = await client.post(
        f"/api/agents/conversations/{uuid.uuid4()}/messages/{user.id}/feedback",
        json={"rating": "up"}, headers=auth_headers,
    )
    assert missing_conv.status_code == 404

    invalid = await client.post(
        f"{base}/{user.id}/feedback", json={"rating": "sideways"}, headers=auth_headers,
    )
    assert invalid.status_code == 422


# --- regenerate -------------------------------------------------------------


async def test_owner_regenerate_replaces_the_last_answer_without_duplicating_the_question(
    client: AsyncClient,
    auth_headers: dict,
    session: AsyncSession,
    test_conversation: Conversation,
    monkeypatch,
):
    conversation = test_conversation
    conversation.title = "Saved title"
    conversation.page_context_label = "Transactions"
    await session.commit()
    user, _, assistant = await _seed_turn(session, conversation, question="hi", answer="Old answer")
    user_id, assistant_id = user.id, assistant.id
    assistant.feedback = "up"
    user.turn_duration_ms = 900
    user.turn_stopped = True
    await session.commit()

    async def no_discover(self, **kwargs):
        return []

    monkeypatch.setattr("app.agents.mcp.client.MCPRegistry.discover", no_discover)
    provider = _ScriptedProvider([_answer("Fresh answer")])
    with patch("app.agents.runtime.executor._provider_for", return_value=provider):
        response = await client.post(
            f"/api/agents/conversations/{conversation.id}/regenerate", headers=auth_headers,
        )
    assert response.status_code == 200, response.text
    assert response.headers["content-type"].startswith("text/event-stream")
    assert "event: done" in response.text
    assert '"text": "Fresh answer"' in response.text

    messages = await _messages(session, conversation.id)
    assert [m.role for m in messages] == ["user", "assistant"]
    assert messages[0].id == user_id
    assert messages[0].content == "hi"
    assert messages[0].turn_stopped is False
    assert isinstance(messages[0].turn_duration_ms, int) and messages[0].turn_duration_ms >= 0
    assert messages[1].id != assistant_id
    assert messages[1].content == "Fresh answer"
    assert messages[1].feedback is None

    await session.refresh(conversation)
    assert conversation.title == "Saved title"
    assert conversation.page_context_label == "Transactions"

    # The reused question and the new answer are what the model was sent.
    seen = [(m.role, m.content) for m in provider.requests[0] if m.role in ("user", "assistant")]
    assert seen == [("user", "hi")]


async def test_viewer_can_regenerate_with_the_read_only_tool_set(
    client: AsyncClient,
    viewer_auth_headers: dict,
    session: AsyncSession,
    test_conversation: Conversation,
):
    await _seed_turn(session, test_conversation)
    with _fast_executor("Read-only fresh answer") as captured:
        response = await client.post(
            f"/api/agents/conversations/{test_conversation.id}/regenerate",
            headers=viewer_auth_headers,
        )
    assert response.status_code == 200, response.text
    assert "Read-only fresh answer" in response.text
    assert captured["read_only"] is True
    assert captured["reuse_user_message_id"] is not None
    assert captured["attachments"] is None


async def test_regenerate_refuses_while_a_run_is_active_before_mutating(
    client: AsyncClient,
    auth_headers: dict,
    session: AsyncSession,
    test_workspace,
    test_user: User,
    test_conversation: Conversation,
):
    await _seed_turn(session, test_conversation)
    conv_id = test_conversation.id
    workspace_id, user_id = test_workspace.id, test_user.id
    old_messages = await _messages(session, conv_id)
    old_ids = [m.id for m in old_messages]
    gate = asyncio.Event()

    async def waiting():
        await gate.wait()
        yield ExecutorEvent(type="done", finish_reason="stop")

    run_id = await runs.start_run(
        conversation_id=conv_id,
        workspace_id=workspace_id,
        user_id=user_id,
        trigger="chat",
        execute=waiting,
    )
    try:
        response = await client.post(
            f"/api/agents/conversations/{conv_id}/regenerate",
            headers=auth_headers,
        )
        assert response.status_code == 409
        assert response.json()["detail"] == "The agent is still answering in this conversation"
        assert [m.id for m in await _messages(session, conv_id)] == old_ids
    finally:
        gate.set()
        await _wait_for_status(run_id, "done")


async def test_regenerate_refuses_a_question_with_attachments(
    client: AsyncClient,
    auth_headers: dict,
    session: AsyncSession,
    test_conversation: Conversation,
):
    await _seed_turn(
        session, test_conversation,
        attachments=[{"name": "receipt.pdf", "kind": "pdf", "size": 2048}],
    )
    with _fast_executor() as captured:
        response = await client.post(
            f"/api/agents/conversations/{test_conversation.id}/regenerate", headers=auth_headers,
        )
    assert response.status_code == 422
    assert "attached files" in response.json()["detail"]
    assert captured == {}


async def test_regenerate_refuses_a_thread_without_a_question(
    client: AsyncClient,
    auth_headers: dict,
    session: AsyncSession,
    test_conversation: Conversation,
):
    await conversation_service.append_message(
        session, conversation_id=test_conversation.id, role="assistant", content="Welcome",
    )
    response = await client.post(
        f"/api/agents/conversations/{test_conversation.id}/regenerate", headers=auth_headers,
    )
    assert response.status_code == 409
    assert "no question" in response.json()["detail"]


async def test_regenerate_is_workspace_scoped_and_checks_the_quota(
    client: AsyncClient,
    auth_headers: dict,
    session: AsyncSession,
    test_conversation: Conversation,
):
    await _seed_turn(session, test_conversation)
    missing = await client.post(
        f"/api/agents/conversations/{uuid.uuid4()}/regenerate", headers=auth_headers,
    )
    assert missing.status_code == 404

    import bcrypt

    from app.services.workspace_service import create_personal_workspace_for_user

    other = User(
        id=uuid.uuid4(),
        email="answer-actions-other@example.com",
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
        data={"username": "answer-actions-other@example.com", "password": "otherpass123"},
        headers={"Content-Type": "application/x-www-form-urlencoded"},
    )
    other_headers = {
        "Authorization": f"Bearer {login.json()['access_token']}",
        "X-Workspace-Id": str(workspace.id),
    }
    assert (await client.post(
        f"/api/agents/conversations/{test_conversation.id}/regenerate", headers=other_headers,
    )).status_code == 404

    from fastapi import HTTPException

    async def refuse(*args, **kwargs):
        raise HTTPException(status_code=403, detail={"code": "quota_exceeded"})

    with patch(
        "app.agents.api.chat.quota_service.check_assistant_message", AsyncMock(side_effect=refuse),
    ):
        response = await client.post(
            f"/api/agents/conversations/{test_conversation.id}/regenerate", headers=auth_headers,
        )
    assert response.status_code == 403
    assert response.json()["detail"]["code"] == "quota_exceeded"

async def test_regenerate_clears_stale_proposal_resolutions_and_the_read_mark(
    client: AsyncClient,
    auth_headers: dict,
    session: AsyncSession,
    test_conversation: Conversation,
    monkeypatch,
):
    conversation_id = test_conversation.id
    user = await conversation_service.append_message(
        session, conversation_id=conversation_id, role="user", content="Budget dining",
    )
    user_ordinal = user.ordinal
    await conversation_service.append_message(
        session,
        conversation_id=conversation_id,
        role="tool",
        content="{}",
        tool_result={
            "tool_call_id": "call-proposal",
            "name": "propose_create_budget",
            "ok": True,
            "data": {"kind": "create_budget"},
        },
    )
    assistant = await conversation_service.append_message(
        session, conversation_id=conversation_id, role="assistant", content="Old answer",
    )
    applied = await client.post(
        f"/api/agents/conversations/{conversation_id}/proposals/call-proposal/applied",
        json={"created_ref": "budget-1"},
        headers=auth_headers,
    )
    assert applied.status_code == 200, applied.text
    test_conversation.last_read_ordinal = assistant.ordinal
    await session.commit()

    async def no_discover(self, **kwargs):
        return []

    monkeypatch.setattr("app.agents.mcp.client.MCPRegistry.discover", no_discover)
    provider = _ScriptedProvider([_answer("Fresh answer")])
    with patch("app.agents.runtime.executor._provider_for", return_value=provider):
        response = await client.post(
            f"/api/agents/conversations/{conversation_id}/regenerate", headers=auth_headers,
        )
    assert response.status_code == 200, response.text
    assert "Fresh answer" in response.text

    session.expire_all()
    stale = (await session.execute(
        select(AgentProposalResolution).where(
            AgentProposalResolution.conversation_id == conversation_id,
            AgentProposalResolution.tool_call_id == "call-proposal",
        )
    )).scalar_one_or_none()
    assert stale is None
    refreshed = await session.get(Conversation, conversation_id)
    assert refreshed is not None
    assert refreshed.last_read_ordinal == user_ordinal
