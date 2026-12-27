"""Thread search over conversation titles and message content (ADR 0103)."""
from __future__ import annotations

import uuid

import pytest
from httpx import AsyncClient
from sqlalchemy.ext.asyncio import AsyncSession

from app.agents.models.agent import Agent
from app.agents.models.conversation import Conversation
from app.agents.services import conversation_service
from app.models.user import User
from app.models.workspace import Workspace, WorkspaceMember

pytestmark = pytest.mark.asyncio


async def _second_workspace(session: AsyncSession, user: User) -> Workspace:
    workspace = Workspace(
        id=uuid.uuid4(),
        name="Second",
        kind="personal",
        created_by_user_id=user.id,
        default_currency="BRL",
        locale="pt-BR",
    )
    session.add(workspace)
    await session.flush()
    session.add(
        WorkspaceMember(
            id=uuid.uuid4(),
            workspace_id=workspace.id,
            user_id=user.id,
            role="owner",
        )
    )
    await session.commit()
    await session.refresh(workspace)
    return workspace


async def _conversation(
    session: AsyncSession,
    *,
    workspace: Workspace,
    user: User,
    agent: Agent,
    title: str | None = None,
    channel: str = "web",
    message: str | None = None,
) -> Conversation:
    conv = Conversation(
        id=uuid.uuid4(),
        workspace_id=workspace.id,
        user_id=user.id,
        agent_id=agent.id,
        channel=channel,
        title=title,
    )
    session.add(conv)
    await session.commit()
    await session.refresh(conv)
    if message is not None:
        await conversation_service.append_message(
            session, conversation_id=conv.id, role="assistant", content=message
        )
    return conv


async def test_query_absent_returns_all_conversations(
    client: AsyncClient,
    auth_headers: dict,
    session: AsyncSession,
    test_user: User,
    test_workspace: Workspace,
    test_agent: Agent,
):
    one = await _conversation(
        session, workspace=test_workspace, user=test_user, agent=test_agent, title="Dining"
    )
    two = await _conversation(
        session, workspace=test_workspace, user=test_user, agent=test_agent, title="Travel"
    )
    r = await client.get("/api/agents/conversations", headers=auth_headers)
    assert r.status_code == 200
    assert {item["id"] for item in r.json()} == {str(one.id), str(two.id)}

    # An empty query keeps the unchanged list too.
    r = await client.get("/api/agents/conversations?query=", headers=auth_headers)
    assert r.status_code == 200
    assert {item["id"] for item in r.json()} == {str(one.id), str(two.id)}


async def test_search_matches_title_case_insensitively(
    client: AsyncClient,
    auth_headers: dict,
    session: AsyncSession,
    test_user: User,
    test_workspace: Workspace,
    test_agent: Agent,
):
    match = await _conversation(
        session,
        workspace=test_workspace,
        user=test_user,
        agent=test_agent,
        title="December dining budget",
    )
    other = await _conversation(
        session,
        workspace=test_workspace,
        user=test_user,
        agent=test_agent,
        title="Travel plans",
    )
    r = await client.get(
        "/api/agents/conversations", params={"query": "DINING"}, headers=auth_headers
    )
    assert r.status_code == 200
    assert [item["id"] for item in r.json()] == [str(match.id)]
    assert str(other.id) not in {item["id"] for item in r.json()}


async def test_search_matches_message_content_case_insensitively(
    client: AsyncClient,
    auth_headers: dict,
    session: AsyncSession,
    test_user: User,
    test_workspace: Workspace,
    test_agent: Agent,
):
    match = await _conversation(
        session,
        workspace=test_workspace,
        user=test_user,
        agent=test_agent,
        title="Groceries",
        message="You spent most on DINING out this month.",
    )
    other = await _conversation(
        session,
        workspace=test_workspace,
        user=test_user,
        agent=test_agent,
        title="Fuel",
        message="Spent on gas.",
    )
    r = await client.get(
        "/api/agents/conversations", params={"query": "dining"}, headers=auth_headers
    )
    assert r.status_code == 200
    assert [item["id"] for item in r.json()] == [str(match.id)]
    assert str(other.id) not in {item["id"] for item in r.json()}


async def test_search_treats_like_wildcards_literally(
    client: AsyncClient,
    auth_headers: dict,
    session: AsyncSession,
    test_user: User,
    test_workspace: Workspace,
    test_agent: Agent,
):
    percent = await _conversation(
        session,
        workspace=test_workspace,
        user=test_user,
        agent=test_agent,
        title="100% coffee",
    )
    plain = await _conversation(
        session,
        workspace=test_workspace,
        user=test_user,
        agent=test_agent,
        title="100 coffee",
    )
    underscore = await _conversation(
        session,
        workspace=test_workspace,
        user=test_user,
        agent=test_agent,
        title="a_b",
    )
    other = await _conversation(
        session,
        workspace=test_workspace,
        user=test_user,
        agent=test_agent,
        title="axb",
    )

    r = await client.get(
        "/api/agents/conversations", params={"query": "%"}, headers=auth_headers
    )
    assert r.status_code == 200
    assert [item["id"] for item in r.json()] == [str(percent.id)]

    r = await client.get(
        "/api/agents/conversations", params={"query": "_"}, headers=auth_headers
    )
    assert r.status_code == 200
    assert [item["id"] for item in r.json()] == [str(underscore.id)]
    assert {str(plain.id), str(other.id)}.isdisjoint(item["id"] for item in r.json())


async def test_search_respects_workspace_agent_filter_and_routine_channel(
    client: AsyncClient,
    auth_headers: dict,
    session: AsyncSession,
    test_user: User,
    test_workspace: Workspace,
    test_agent: Agent,
):
    match = await _conversation(
        session,
        workspace=test_workspace,
        user=test_user,
        agent=test_agent,
        title="Dining budget",
    )
    routine = await _conversation(
        session,
        workspace=test_workspace,
        user=test_user,
        agent=test_agent,
        title="Dining routine",
        channel="routine",
    )
    other_agent = Agent(id=uuid.uuid4(), user_id=test_user.id, name="Other")
    session.add(other_agent)
    await session.commit()
    other_agent_conv = await _conversation(
        session,
        workspace=test_workspace,
        user=test_user,
        agent=other_agent,
        title="Dining with another agent",
    )
    other_workspace = await _second_workspace(session, test_user)
    other_workspace_conv = await _conversation(
        session,
        workspace=other_workspace,
        user=test_user,
        agent=test_agent,
        title="Dining elsewhere",
    )

    headers = {**auth_headers, "X-Workspace-Id": str(test_workspace.id)}
    r = await client.get(
        "/api/agents/conversations",
        params={"query": "dining"},
        headers=headers,
    )
    assert r.status_code == 200
    assert {item["id"] for item in r.json()} == {str(match.id), str(other_agent_conv.id)}
    excluded = {str(routine.id), str(other_workspace_conv.id)}
    assert excluded.isdisjoint(item["id"] for item in r.json())

    r = await client.get(
        "/api/agents/conversations",
        params={"query": "dining", "agent_id": str(other_agent.id)},
        headers=headers,
    )
    assert r.status_code == 200
    assert [item["id"] for item in r.json()] == [str(other_agent_conv.id)]
