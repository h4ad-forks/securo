"""Persisted proposal decisions and pending proposals (ADR 0103)."""
from __future__ import annotations

import uuid
from datetime import datetime, timezone
from typing import cast
from unittest.mock import AsyncMock, patch

import pytest
from httpx import AsyncClient
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.agents.models.conversation import AgentProposalResolution, Conversation, Message
from app.agents.services import conversation_service, proposal_service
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
    agent,
    title: str = "Thread",
    channel: str = "web",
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
    return conv


async def _add_proposal(
    session: AsyncSession,
    conv: Conversation,
    *,
    tool_call_id: str = "tc-1",
    name: str = "propose_create_budget",
    kind: str = "create_budget",
    with_result: bool = True,
) -> None:
    await conversation_service.append_message(
        session,
        conversation_id=conv.id,
        role="assistant",
        content="Here is a proposal.",
        tool_calls=[{"id": tool_call_id, "name": name, "arguments": {}}],
    )
    if with_result:
        await conversation_service.append_message(
            session,
            conversation_id=conv.id,
            role="tool",
            content="{}",
            tool_result={
                "tool_call_id": tool_call_id,
                "name": name,
                "data": {"kind": kind},
                "ok": True,
            },
        )


async def test_list_proposals_empty(
    client: AsyncClient,
    auth_headers: dict,
    session: AsyncSession,
    test_user: User,
    test_workspace: Workspace,
    test_agent,
):
    conv = await _conversation(
        session, workspace=test_workspace, user=test_user, agent=test_agent
    )
    r = await client.get(
        f"/api/agents/conversations/{conv.id}/proposals", headers=auth_headers
    )
    assert r.status_code == 200
    assert r.json() == {"items": []}


async def test_applied_proposal_records_actor_ref_and_timestamp(
    client: AsyncClient,
    auth_headers: dict,
    session: AsyncSession,
    test_user: User,
    test_workspace: Workspace,
    test_agent,
):
    conv = await _conversation(
        session, workspace=test_workspace, user=test_user, agent=test_agent
    )
    await _add_proposal(session, conv)

    r = await client.post(
        f"/api/agents/conversations/{conv.id}/proposals/tc-1/applied",
        json={"created_ref": "budget:123"},
        headers=auth_headers,
    )
    assert r.status_code == 200, r.text
    body = r.json()
    assert body["tool_call_id"] == "tc-1"
    assert body["status"] == "applied"
    assert body["created_ref"] == "budget:123"
    assert body["resolved_by"] == str(test_user.id)
    assert body["resolved_at"] is not None

    r = await client.get(
        f"/api/agents/conversations/{conv.id}/proposals", headers=auth_headers
    )
    assert r.status_code == 200
    items = r.json()["items"]
    assert len(items) == 1
    assert items[0]["tool_call_id"] == "tc-1"
    assert items[0]["status"] == "applied"
    assert items[0]["created_ref"] == "budget:123"
    assert items[0]["resolved_by"] == str(test_user.id)


async def test_applied_proposal_is_idempotent(
    client: AsyncClient,
    auth_headers: dict,
    session: AsyncSession,
    test_user: User,
    test_workspace: Workspace,
    test_agent,
):
    conv = await _conversation(
        session, workspace=test_workspace, user=test_user, agent=test_agent
    )
    await _add_proposal(session, conv)

    first = await client.post(
        f"/api/agents/conversations/{conv.id}/proposals/tc-1/applied",
        json={"created_ref": "budget:first"},
        headers=auth_headers,
    )
    assert first.status_code == 200
    first_body = first.json()

    second = await client.post(
        f"/api/agents/conversations/{conv.id}/proposals/tc-1/applied",
        json={"created_ref": "budget:second"},
        headers=auth_headers,
    )
    assert second.status_code == 200
    second_body = second.json()
    assert second_body["status"] == "applied"
    assert second_body["created_ref"] == "budget:first"
    assert second_body["resolved_at"] == first_body["resolved_at"]
    assert second_body["resolved_by"] == first_body["resolved_by"]


async def test_dismiss_proposal(
    client: AsyncClient,
    auth_headers: dict,
    session: AsyncSession,
    test_user: User,
    test_workspace: Workspace,
    test_agent,
):
    conv = await _conversation(
        session, workspace=test_workspace, user=test_user, agent=test_agent
    )
    await _add_proposal(session, conv)

    r = await client.post(
        f"/api/agents/conversations/{conv.id}/proposals/tc-1/dismiss",
        headers=auth_headers,
    )
    assert r.status_code == 200, r.text
    body = r.json()
    assert body["status"] == "dismissed"
    assert body["created_ref"] is None
    assert body["resolved_by"] == str(test_user.id)
    assert body["resolved_at"] is not None


async def test_conflicting_resolution_returns_409(
    client: AsyncClient,
    auth_headers: dict,
    session: AsyncSession,
    test_user: User,
    test_workspace: Workspace,
    test_agent,
):
    conv = await _conversation(
        session, workspace=test_workspace, user=test_user, agent=test_agent
    )
    await _add_proposal(session, conv)

    r = await client.post(
        f"/api/agents/conversations/{conv.id}/proposals/tc-1/applied",
        json={"created_ref": None},
        headers=auth_headers,
    )
    assert r.status_code == 200

    r = await client.post(
        f"/api/agents/conversations/{conv.id}/proposals/tc-1/dismiss",
        headers=auth_headers,
    )
    assert r.status_code == 409
    assert r.json()["detail"] == "proposal already resolved"

    # And the other way round.
    conv2 = await _conversation(
        session, workspace=test_workspace, user=test_user, agent=test_agent, title="Two"
    )
    await _add_proposal(session, conv2, tool_call_id="tc-2")
    r = await client.post(
        f"/api/agents/conversations/{conv2.id}/proposals/tc-2/dismiss",
        headers=auth_headers,
    )
    assert r.status_code == 200
    r = await client.post(
        f"/api/agents/conversations/{conv2.id}/proposals/tc-2/applied",
        json={"created_ref": "x"},
        headers=auth_headers,
    )
    assert r.status_code == 409
    assert r.json()["detail"] == "proposal already resolved"


async def test_proposal_not_found_404(
    client: AsyncClient,
    auth_headers: dict,
    session: AsyncSession,
    test_user: User,
    test_workspace: Workspace,
    test_agent,
):
    conv = await _conversation(
        session, workspace=test_workspace, user=test_user, agent=test_agent
    )
    await _add_proposal(session, conv)

    r = await client.get(
        f"/api/agents/conversations/{uuid.uuid4()}/proposals", headers=auth_headers
    )
    assert r.status_code == 404

    r = await client.post(
        f"/api/agents/conversations/{uuid.uuid4()}/proposals/tc-1/applied",
        json={"created_ref": None},
        headers=auth_headers,
    )
    assert r.status_code == 404

    r = await client.post(
        f"/api/agents/conversations/{conv.id}/proposals/missing/dismiss",
        headers=auth_headers,
    )
    assert r.status_code == 404


async def test_proposal_in_other_workspace_is_404(
    client: AsyncClient,
    auth_headers: dict,
    session: AsyncSession,
    test_user: User,
    test_workspace: Workspace,
    test_agent,
):
    other_workspace = await _second_workspace(session, test_user)
    conv = await _conversation(
        session, workspace=other_workspace, user=test_user, agent=test_agent
    )
    await _add_proposal(session, conv)
    headers = {**auth_headers, "X-Workspace-Id": str(test_workspace.id)}

    r = await client.get(
        f"/api/agents/conversations/{conv.id}/proposals", headers=headers
    )
    assert r.status_code == 404
    r = await client.post(
        f"/api/agents/conversations/{conv.id}/proposals/tc-1/applied",
        json={"created_ref": None},
        headers=headers,
    )
    assert r.status_code == 404


async def test_viewer_cannot_resolve_proposals_but_can_read(
    client: AsyncClient,
    auth_headers: dict,
    viewer_auth_headers: dict,
    session: AsyncSession,
    test_user: User,
    test_workspace: Workspace,
    test_agent,
):
    conv = await _conversation(
        session, workspace=test_workspace, user=test_user, agent=test_agent
    )
    await _add_proposal(session, conv)

    r = await client.get(
        f"/api/agents/conversations/{conv.id}/proposals",
        headers=viewer_auth_headers,
    )
    assert r.status_code == 200

    r = await client.post(
        f"/api/agents/conversations/{conv.id}/proposals/tc-1/dismiss",
        headers=viewer_auth_headers,
    )
    assert r.status_code == 403
    r = await client.post(
        f"/api/agents/conversations/{conv.id}/proposals/tc-1/applied",
        json={"created_ref": "budget:1"},
        headers=viewer_auth_headers,
    )
    assert r.status_code == 403
    r = await client.post(
        f"/api/agents/conversations/{conv.id}/proposals/tc-1/undone",
        headers=viewer_auth_headers,
    )
    assert r.status_code == 403


async def test_pending_proposals_scope_and_resolution_filter(
    client: AsyncClient,
    auth_headers: dict,
    session: AsyncSession,
    test_user: User,
    test_workspace: Workspace,
    test_agent,
):
    conv = await _conversation(
        session,
        workspace=test_workspace,
        user=test_user,
        agent=test_agent,
        title="Visible web",
    )
    await _add_proposal(session, conv, tool_call_id="resolved")
    await _add_proposal(session, conv, tool_call_id="still-pending")

    routine = await _conversation(
        session,
        workspace=test_workspace,
        user=test_user,
        agent=test_agent,
        title="Routine report",
        channel="routine",
    )
    await _add_proposal(session, routine, tool_call_id="routine-pending")

    other_workspace = await _second_workspace(session, test_user)
    other = await _conversation(
        session, workspace=other_workspace, user=test_user, agent=test_agent
    )
    await _add_proposal(session, other, tool_call_id="other-workspace-pending")

    r = await client.post(
        f"/api/agents/conversations/{conv.id}/proposals/resolved/dismiss",
        headers=auth_headers,
    )
    assert r.status_code == 200

    headers = {**auth_headers, "X-Workspace-Id": str(test_workspace.id)}
    r = await client.get("/api/agents/proposals/pending", headers=headers)
    assert r.status_code == 200, r.text
    assert r.json()["items"] == [
        {
            "conversation_id": str(conv.id),
            "tool_call_id": "still-pending",
            "agent_id": str(test_agent.id),
            "proposal_id": None,
        }
    ]


async def test_assistant_propose_call_without_result_is_recognised(
    client: AsyncClient,
    auth_headers: dict,
    session: AsyncSession,
    test_user: User,
    test_workspace: Workspace,
    test_agent,
):
    conv = await _conversation(
        session, workspace=test_workspace, user=test_user, agent=test_agent
    )
    await _add_proposal(
        session,
        conv,
        tool_call_id="onboarding_call_0",
        name="propose_create_budget",
        with_result=False,
    )

    pending = await client.get("/api/agents/proposals/pending", headers=auth_headers)
    assert pending.status_code == 200
    assert [item["tool_call_id"] for item in pending.json()["items"]] == [
        "onboarding_call_0"
    ]

    r = await client.post(
        f"/api/agents/conversations/{conv.id}/proposals/onboarding_call_0/applied",
        json={"created_ref": "budget:onboarding"},
        headers=auth_headers,
    )
    assert r.status_code == 200
    assert r.json()["status"] == "applied"


async def test_undo_applied_proposal_keeps_ref_and_updates_actor_and_time(
    client: AsyncClient,
    auth_headers: dict,
    session: AsyncSession,
    test_user: User,
    test_workspace: Workspace,
    test_agent,
):
    conv = await _conversation(
        session, workspace=test_workspace, user=test_user, agent=test_agent
    )
    await _add_proposal(session, conv)
    applied = await client.post(
        f"/api/agents/conversations/{conv.id}/proposals/tc-1/applied",
        json={"created_ref": "budget:123"},
        headers=auth_headers,
    )
    assert applied.status_code == 200

    row = (await session.execute(
        select(AgentProposalResolution).where(
            AgentProposalResolution.conversation_id == conv.id,
            AgentProposalResolution.tool_call_id == "tc-1",
        )
    )).scalar_one()
    row.resolved_by = None
    row.resolved_at = datetime(2020, 1, 1, tzinfo=timezone.utc)
    await session.commit()

    r = await client.post(
        f"/api/agents/conversations/{conv.id}/proposals/tc-1/undone",
        headers=auth_headers,
    )
    assert r.status_code == 200, r.text
    body = r.json()
    assert body["tool_call_id"] == "tc-1"
    assert body["status"] == "undone"
    assert body["created_ref"] == "budget:123"
    assert body["resolved_by"] == str(test_user.id)
    assert body["resolved_at"] != "2020-01-01T00:00:00"

    listed = await client.get(
        f"/api/agents/conversations/{conv.id}/proposals", headers=auth_headers
    )
    assert listed.status_code == 200
    items = listed.json()["items"]
    assert len(items) == 1
    assert items[0]["status"] == "undone"
    assert items[0]["created_ref"] == "budget:123"


async def test_undo_is_idempotent(
    client: AsyncClient,
    auth_headers: dict,
    session: AsyncSession,
    test_user: User,
    test_workspace: Workspace,
    test_agent,
):
    conv = await _conversation(
        session, workspace=test_workspace, user=test_user, agent=test_agent
    )
    await _add_proposal(session, conv)
    r = await client.post(
        f"/api/agents/conversations/{conv.id}/proposals/tc-1/applied",
        json={"created_ref": "budget:1"},
        headers=auth_headers,
    )
    assert r.status_code == 200

    first = await client.post(
        f"/api/agents/conversations/{conv.id}/proposals/tc-1/undone",
        headers=auth_headers,
    )
    assert first.status_code == 200
    first_body = first.json()
    assert first_body["status"] == "undone"

    second = await client.post(
        f"/api/agents/conversations/{conv.id}/proposals/tc-1/undone",
        headers=auth_headers,
    )
    assert second.status_code == 200
    second_body = second.json()
    assert second_body["status"] == "undone"
    assert second_body["created_ref"] == "budget:1"
    assert second_body["resolved_by"] == first_body["resolved_by"]
    assert second_body["resolved_at"] == first_body["resolved_at"]


async def test_undo_requires_an_applied_proposal(
    client: AsyncClient,
    auth_headers: dict,
    session: AsyncSession,
    test_user: User,
    test_workspace: Workspace,
    test_agent,
):
    pending_conv = await _conversation(
        session, workspace=test_workspace, user=test_user, agent=test_agent, title="Pending"
    )
    await _add_proposal(session, pending_conv, tool_call_id="tc-pending")

    r = await client.post(
        f"/api/agents/conversations/{pending_conv.id}/proposals/tc-pending/undone",
        headers=auth_headers,
    )
    assert r.status_code == 404
    assert r.json()["detail"] == "proposal not applied"

    r = await client.post(
        f"/api/agents/conversations/{pending_conv.id}/proposals/missing/undone",
        headers=auth_headers,
    )
    assert r.status_code == 404
    assert r.json()["detail"] == "proposal not found"

    r = await client.post(
        f"/api/agents/conversations/{uuid.uuid4()}/proposals/tc-pending/undone",
        headers=auth_headers,
    )
    assert r.status_code == 404
    assert r.json()["detail"] == "conversation not found"

    dismissed_conv = await _conversation(
        session, workspace=test_workspace, user=test_user, agent=test_agent, title="Dismissed"
    )
    await _add_proposal(session, dismissed_conv, tool_call_id="tc-dismissed")
    dismissed = await client.post(
        f"/api/agents/conversations/{dismissed_conv.id}/proposals/tc-dismissed/dismiss",
        headers=auth_headers,
    )
    assert dismissed.status_code == 200

    r = await client.post(
        f"/api/agents/conversations/{dismissed_conv.id}/proposals/tc-dismissed/undone",
        headers=auth_headers,
    )
    assert r.status_code == 409
    assert r.json()["detail"] == "proposal is not applied"


async def test_undo_in_other_workspace_is_404(
    client: AsyncClient,
    auth_headers: dict,
    session: AsyncSession,
    test_user: User,
    test_workspace: Workspace,
    test_agent,
):
    other_workspace = await _second_workspace(session, test_user)
    conv = await _conversation(
        session, workspace=other_workspace, user=test_user, agent=test_agent
    )
    await _add_proposal(session, conv)
    other_headers = {**auth_headers, "X-Workspace-Id": str(other_workspace.id)}
    applied = await client.post(
        f"/api/agents/conversations/{conv.id}/proposals/tc-1/applied",
        json={"created_ref": "budget:1"},
        headers=other_headers,
    )
    assert applied.status_code == 200

    headers = {**auth_headers, "X-Workspace-Id": str(test_workspace.id)}
    r = await client.post(
        f"/api/agents/conversations/{conv.id}/proposals/tc-1/undone",
        headers=headers,
    )
    assert r.status_code == 404
    assert r.json()["detail"] == "conversation not found"


async def test_pending_proposals_exclude_undone_resolution(
    client: AsyncClient,
    auth_headers: dict,
    session: AsyncSession,
    test_user: User,
    test_workspace: Workspace,
    test_agent,
):
    conv = await _conversation(
        session, workspace=test_workspace, user=test_user, agent=test_agent
    )
    await _add_proposal(session, conv, tool_call_id="undone-one")
    applied = await client.post(
        f"/api/agents/conversations/{conv.id}/proposals/undone-one/applied",
        json={"created_ref": "budget:1"},
        headers=auth_headers,
    )
    assert applied.status_code == 200
    undone = await client.post(
        f"/api/agents/conversations/{conv.id}/proposals/undone-one/undone",
        headers=auth_headers,
    )
    assert undone.status_code == 200
    assert undone.json()["status"] == "undone"

    pending = await client.get("/api/agents/proposals/pending", headers=auth_headers)
    assert pending.status_code == 200
    assert pending.json()["items"] == []

async def test_only_propose_star_tools_are_proposals(
    client: AsyncClient,
    auth_headers: dict,
    session: AsyncSession,
    test_user: User,
    test_workspace: Workspace,
    test_agent,
):
    conv = await _conversation(
        session, workspace=test_workspace, user=test_user, agent=test_agent
    )
    # Other tools carry a `kind` of their own; they are not financial proposals.
    await conversation_service.append_message(
        session,
        conversation_id=conv.id,
        role="assistant",
        content="Opening the page and keeping a note.",
        tool_calls=[
            {"id": "page-1", "name": "show_page", "arguments": {}},
            {"id": "memory-1", "name": "remember", "arguments": {}},
            {"id": "fake-1", "name": "not_propose_create_budget", "arguments": {}},
            {"id": "real-1", "name": "securo__propose_create_budget", "arguments": {}},
        ],
    )
    for tool_id, name, data in [
        ("page-1", "show_page", {"kind": "page", "url": "/transactions"}),
        ("memory-1", "remember", {"kind": "memory", "changes": []}),
        ("fake-1", "not_propose_create_budget", {"kind": "create_budget"}),
        ("real-1", "securo__propose_create_budget", {"kind": "create_budget"}),
    ]:
        await conversation_service.append_message(
            session,
            conversation_id=conv.id,
            role="tool",
            content="{}",
            tool_result={"tool_call_id": tool_id, "name": name, "data": data, "ok": True},
        )

    pending = await client.get("/api/agents/proposals/pending", headers=auth_headers)
    assert pending.status_code == 200
    assert [item["tool_call_id"] for item in pending.json()["items"]] == ["real-1"]

    refused = await client.post(
        f"/api/agents/conversations/{conv.id}/proposals/fake-1/applied",
        json={"created_ref": None},
        headers=auth_headers,
    )
    assert refused.status_code == 404


class _FakeResult:
    def __init__(self, value):
        self.value = value

    def scalar_one_or_none(self):
        return self.value

    def scalars(self):
        return self

    def all(self):
        return []


class _RacingSession:
    """A session whose commit loses the unique-constraint race."""

    def __init__(self, winner):
        self.winner = winner
        self.added = None
        self.lookups = 0

    async def execute(self, statement):
        self.lookups += 1
        if self.lookups == 1:
            return _FakeResult(None)
        return _FakeResult(self.winner)

    def add(self, row):
        self.added = row

    async def commit(self):
        raise IntegrityError("insert", {}, Exception("unique"))

    async def rollback(self):
        return None


@pytest.mark.parametrize(
    ("requested", "winner_status", "expected"),
    [("applied", "applied", "applied"), ("dismissed", "applied", "conflict")],
)
async def test_resolve_proposal_recovers_from_a_concurrent_insert_race(
    session: AsyncSession,
    test_user: User,
    test_workspace: Workspace,
    test_agent,
    requested: str,
    winner_status: str,
    expected: str,
):
    conv = await _conversation(
        session, workspace=test_workspace, user=test_user, agent=test_agent
    )
    message = Message(
        id=uuid.uuid4(),
        conversation_id=conv.id,
        ordinal=1,
        role="assistant",
        tool_calls=[{"id": "tc-race", "name": "propose_create_budget", "arguments": {}}],
    )
    winner = AgentProposalResolution(
        workspace_id=test_workspace.id,
        conversation_id=conv.id,
        tool_call_id="tc-race",
        status=winner_status,
        resolved_by=test_user.id,
    )
    racing = _RacingSession(winner)
    with (
        patch.object(
            proposal_service.conversation_service,
            "get_conversation",
            AsyncMock(return_value=conv),
        ),
        patch.object(proposal_service, "_messages_of", AsyncMock(return_value=[message])),
    ):
        if expected == "conflict":
            with pytest.raises(proposal_service.ProposalConflictError):
                await proposal_service.resolve_proposal(
                    cast(AsyncSession, racing),
                    workspace_id=test_workspace.id,
                    conversation_id=conv.id,
                    tool_call_id="tc-race",
                    status=requested,
                    resolved_by=test_user.id,
                )
        else:
            row = await proposal_service.resolve_proposal(
                cast(AsyncSession, racing),
                workspace_id=test_workspace.id,
                conversation_id=conv.id,
                tool_call_id="tc-race",
                status=requested,
                resolved_by=test_user.id,
            )
            assert row is winner
