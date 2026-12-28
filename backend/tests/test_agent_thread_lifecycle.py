"""Persisted lifecycle for assistant conversations (ADR 0108)."""

from __future__ import annotations

import asyncio
import uuid
from datetime import datetime, timedelta, timezone
from unittest.mock import patch

import pytest
from sqlalchemy import select

from app.agents.models.conversation import Conversation, Message
from app.agents.runtime import runs
from app.agents.runtime.executor import AgentExecutor, ExecutorEvent
from app.agents.services import conversation_service, proposal_service, thread_lifecycle_service
from app.core.access_token_scopes import ALL_SCOPES, required_scope
from tests.test_agent_conversation_search import _second_workspace

pytestmark = pytest.mark.asyncio

CONVERSATIONS = "/api/agents/conversations"


def _now() -> datetime:
    return datetime.now(timezone.utc)


def _timestamp(value: str) -> datetime:
    stamp = datetime.fromisoformat(value)
    return stamp.replace(tzinfo=timezone.utc) if stamp.tzinfo is None else stamp


async def _action(client, headers, conversation_id, action, **params):
    return await client.post(f"{CONVERSATIONS}/{conversation_id}/organize", headers=headers, json={
        "action": action, **params,
    })


async def _age(session, conversation, *, days=9, **attributes):
    conversation.created_at = conversation.updated_at = _now() - timedelta(days=days)
    for name, value in attributes.items():
        setattr(conversation, name, value)
    await session.commit()


async def _proposal(session, conversation, tool_call_id):
    proposal = await proposal_service.record_tool_proposal(
        session,
        workspace_id=conversation.workspace_id,
        user_id=conversation.user_id,
        agent_id=conversation.agent_id,
        conversation_id=conversation.id,
        tool_name="propose_create_goal",
        arguments={"name": tool_call_id},
        tool_call_id=tool_call_id,
        result={"kind": "goal_create", "name": tool_call_id},
    )
    assert proposal is not None
    return proposal


async def test_organize_respects_workspace_role_and_access_token(
    client, auth_headers, viewer_auth_headers, test_conversation, test_user, session,
):
    conversation_id = test_conversation.id
    viewer_read = await client.get(f"{CONVERSATIONS}/{conversation_id}", headers=viewer_auth_headers)
    assert viewer_read.status_code == 200
    viewer_write = await _action(client, viewer_auth_headers, conversation_id, "settle")
    assert viewer_write.status_code == 403

    other_workspace = await _second_workspace(session, test_user)
    other_headers = {**auth_headers, "X-Workspace-Id": str(other_workspace.id)}
    cross = await _action(client, other_headers, conversation_id, "settle")
    assert cross.status_code == 404
    missing = await _action(client, auth_headers, uuid.uuid4(), "settle")
    assert missing.status_code == 404

    path = f"{CONVERSATIONS}/{conversation_id}/organize"
    assert required_scope("POST", path) is None
    issued = await client.post("/api/access-tokens", headers=auth_headers, json={
        "name": "Lifecycle API test", "scopes": list(ALL_SCOPES),
    })
    assert issued.status_code == 201
    token_headers = {"Authorization": f"Bearer {issued.json()['token']}"}
    response = await _action(client, token_headers, conversation_id, "settle")
    assert response.status_code == 403


@pytest.mark.parametrize(("wake", "status_code"), [
    ({}, 422),
    ({"snoozed_until": "tomorrow"}, 422),
    ({"snoozed_until": "9999-12-31T23:59:59"}, 422),
    ({"snoozed_until": "9999-12-31T23:59:59-12:00"}, 422),
    ({"snoozed_until": "2000-01-01T00:00:00Z"}, 409),
    ({"snoozed_until": "9999-12-31T23:59:59Z"}, 200),
])
async def test_snooze_requires_a_future_absolute_wake_time(client, auth_headers, test_conversation, wake, status_code):
    response = await _action(client, auth_headers, test_conversation.id, "snooze", **wake)
    assert response.status_code == status_code, response.text
    if status_code == 200:
        assert _timestamp(response.json()["snoozed_until"]).year == 9999


async def test_manual_actions_are_idempotent_and_leave_activity_unchanged(client, auth_headers, test_conversation):
    conversation_id = test_conversation.id
    initial = await client.get(f"{CONVERSATIONS}/{conversation_id}", headers=auth_headers)
    until = (_now() + timedelta(hours=2)).isoformat()
    first = await _action(client, auth_headers, conversation_id, "snooze", snoozed_until=until)
    repeat = await _action(client, auth_headers, conversation_id, "snooze", snoozed_until=until)
    assert first.status_code == repeat.status_code == 200
    assert first.json()["snoozed_at"] == repeat.json()["snoozed_at"]

    wake = await _action(client, auth_headers, conversation_id, "unsnooze")
    repeat_wake = await _action(client, auth_headers, conversation_id, "unsnooze")
    assert wake.status_code == repeat_wake.status_code == 200
    assert wake.json()["snoozed_at"] is wake.json()["snoozed_until"] is None
    assert wake.json()["last_snooze_wake_at"] == repeat_wake.json()["last_snooze_wake_at"]
    assert wake.json()["last_snooze_wake_at"] is not None

    assert (await _action(client, auth_headers, conversation_id, "snooze", snoozed_until=until)).status_code == 200
    settled = await _action(client, auth_headers, conversation_id, "settle")
    repeat = await _action(client, auth_headers, conversation_id, "settle")
    assert settled.status_code == repeat.status_code == 200
    assert settled.json()["settled_override"] == "settled"
    assert settled.json()["settled_at"] == repeat.json()["settled_at"]
    assert settled.json()["snoozed_at"] is settled.json()["snoozed_until"] is None

    active = await _action(client, auth_headers, conversation_id, "unsettle")
    repeat = await _action(client, auth_headers, conversation_id, "unsettle")
    assert active.status_code == repeat.status_code == 200
    assert active.json()["settled_override"] == "active"
    assert active.json()["settled_at"] is None
    assert active.json()["unsettled_at"] == repeat.json()["unsettled_at"]
    assert _timestamp(active.json()["updated_at"]) == _timestamp(initial.json()["updated_at"])


@pytest.mark.parametrize("activity", ["message", "unsettled", "snooze_wake", "run", "opt_out", "active", "pending"])
async def test_recent_activity_and_keep_open_states_prevent_auto_settlement(
    client, auth_headers, test_conversation, session, activity,
):
    conv = test_conversation
    await _age(session, conv)
    if activity == "message":
        # Older versions did not update the conversation timestamp on append.
        session.add(Message(conversation_id=conv.id, ordinal=1, role="assistant", content="Recent answer"))
    if activity == "unsettled":
        conv.unsettled_at = _now()
    if activity == "snooze_wake":
        conv.last_snooze_wake_at = _now()
    if activity == "run":
        conv.updated_at = _now()
    if activity == "opt_out":
        conv.auto_settle_disabled_at = _now() - timedelta(days=10)
    if activity == "active":
        conv.settled_override = "active"
    if activity == "pending":
        await _proposal(session, conv, "current decision")
    await session.commit()
    response = await client.get(CONVERSATIONS, headers=auth_headers)
    assert response.status_code == 200
    data = next(row for row in response.json() if row["id"] == str(conv.id))
    assert data["settled_at"] is None
    assert (data["latest_pending_proposal_at"] is not None) == (activity == "pending")


@pytest.mark.parametrize("wake_days_ago", [None, 2, 8])
async def test_auto_settlement_persists_and_uses_actual_expiry_time(
    client, auth_headers, session, test_conversation, wake_days_ago,
):
    until = None if wake_days_ago is None else _now() - timedelta(days=wake_days_ago)
    await _age(session, test_conversation, snoozed_until=until)
    path = f"{CONVERSATIONS}/{test_conversation.id}"
    response = await client.get(CONVERSATIONS, headers=auth_headers)
    assert response.status_code == 200
    data = next(item for item in response.json() if item["id"] == str(test_conversation.id))
    assert data["settled_override"] is None
    assert (data["settled_at"] is not None) == (wake_days_ago != 2)
    assert data["snoozed_until"] is None
    if until:
        assert _timestamp(data["last_snooze_wake_at"]) == until
    await session.refresh(test_conversation)
    assert (test_conversation.settled_at is not None) == (wake_days_ago != 2)
    assert (await client.get(path, headers=auth_headers)).json()["settled_at"] == data["settled_at"]


async def test_current_run_blocks_auto_settlement_settle_and_archive(client, auth_headers, session, test_conversation):
    conv = test_conversation
    await _age(session, conv)
    finish = asyncio.Event()

    async def execute():
        await finish.wait()
        yield ExecutorEvent(type="done", finish_reason="stop")

    run_id = await runs.start_run(
        conversation_id=conv.id, workspace_id=conv.workspace_id, user_id=conv.user_id, trigger="chat", execute=execute,
    )
    try:
        response = await client.get(CONVERSATIONS, headers=auth_headers)
        data = next(row for row in response.json() if row["id"] == str(conv.id))
        assert data["settled_at"] is None
        for action in ("settle", "archive"):
            assert (await _action(client, auth_headers, conv.id, action)).status_code == 409
    finally:
        finish.set()
        types = [payload["type"] async for _, payload in runs.follow(run_id)]
        assert "done" in types


async def test_new_pending_proposal_wakes_immediately_and_old_pending_stays_snoozed(
    client, auth_headers, session, test_conversation,
):
    conv = test_conversation
    old = await _proposal(session, conv, "old decision")
    until = (_now() + timedelta(hours=1)).isoformat()
    response = await _action(client, auth_headers, conv.id, "snooze", snoozed_until=until)
    assert response.status_code == 200
    snoozed_at = _timestamp(response.json()["snoozed_at"])
    assert _timestamp(response.json()["latest_pending_proposal_at"]) <= snoozed_at
    await conversation_service.append_message(session, conversation_id=conv.id, role="assistant", content="Finished")
    assert (await client.get(f"{CONVERSATIONS}/{conv.id}", headers=auth_headers)).json()["snoozed_until"]

    new = await _proposal(session, conv, "new decision")
    assert new.id != old.id
    # Dismiss before any conversation read. The Inbox decision removes Needs you
    # for the new row and must not undo its already persisted wake.
    dismissed = await client.post(f"/api/inbox/proposals/{new.id}/dismiss", headers=auth_headers)
    assert dismissed.status_code == 200, dismissed.text
    response = await client.get(f"{CONVERSATIONS}/{conv.id}", headers=auth_headers)
    assert response.json()["snoozed_until"] is None
    assert _timestamp(response.json()["last_snooze_wake_at"]) > snoozed_at
    assert _timestamp(response.json()["latest_pending_proposal_at"]) <= snoozed_at
    assert (await client.post(f"/api/inbox/proposals/{old.id}/dismiss", headers=auth_headers)).status_code == 200
    assert (await client.get(f"{CONVERSATIONS}/{conv.id}", headers=auth_headers)).json()["latest_pending_proposal_at"] is None


@pytest.mark.parametrize("override", ["settled", "active", None])
async def test_accepted_user_message_reopens_and_wakes_a_thread(client, auth_headers, session, test_conversation, override):
    conv = test_conversation
    conv.settled_override = override
    if override != "active":
        conv.settled_at = _now() - timedelta(days=1)
    conv.snoozed_at = _now() - timedelta(hours=1)
    conv.snoozed_until = _now() + timedelta(hours=2)
    await session.commit()

    async def execute(self, **kwargs):
        yield ExecutorEvent(type="done", finish_reason="stop")

    with patch.object(AgentExecutor, "run", execute):
        response = await client.post(f"/api/agents/{conv.agent_id}/chat", headers=auth_headers, json={
            "conversation_id": str(conv.id), "content": "Continue this thread",
        })
    assert response.status_code == 200, response.text
    data = (await client.get(f"{CONVERSATIONS}/{conv.id}", headers=auth_headers)).json()
    assert data["settled_at"] is data["snoozed_until"] is data["snoozed_at"] is None
    assert data["settled_override"] == ("active" if override == "active" else None)
    assert data["last_snooze_wake_at"] is not None
    if override != "active":
        assert data["unsettled_at"] is not None


async def test_snooze_set_after_an_accepted_send_survives_the_turn(client, auth_headers, test_conversation):
    conv = test_conversation
    started = asyncio.Event()
    finish = asyncio.Event()

    async def execute(self, *, session, conversation_id, **kwargs):
        started.set()
        await finish.wait()
        await conversation_service.append_message(session, conversation_id=conversation_id, role="user", content="Hi")
        await conversation_service.append_message(session, conversation_id=conversation_id, role="assistant", content="Done")
        yield ExecutorEvent(type="done", finish_reason="stop")

    with patch.object(AgentExecutor, "run", execute):
        request = asyncio.create_task(client.post(f"/api/agents/{conv.agent_id}/chat", headers=auth_headers, json={
            "conversation_id": str(conv.id), "content": "Hi",
        }))
        try:
            await asyncio.wait_for(started.wait(), timeout=2)
            until = (_now() + timedelta(hours=1)).isoformat()
            snoozed = await _action(client, auth_headers, conv.id, "snooze", snoozed_until=until)
            assert snoozed.status_code == 200
        finally:
            finish.set()
            response = await request
    assert response.status_code == 200
    loaded = await client.get(f"{CONVERSATIONS}/{conv.id}", headers=auth_headers)
    assert loaded.json()["snoozed_until"] == snoozed.json()["snoozed_until"]
    assert loaded.json()["last_snooze_wake_at"] is None


async def test_archive_hides_thread_and_preserves_settlement_on_restore(client, auth_headers, test_conversation, session):
    conv = test_conversation
    answer = await conversation_service.append_message(
        session, conversation_id=conv.id, role="assistant", content="Unread archived answer",
    )
    settled = await _action(client, auth_headers, conv.id, "settle")
    archive = await _action(client, auth_headers, conv.id, "archive")
    assert settled.status_code == archive.status_code == 200
    assert archive.json()["archived_at"]
    assert archive.json()["settled_at"] == settled.json()["settled_at"]
    for action in ("archive", "settle", "unsettle", "unsnooze"):
        assert (await _action(client, auth_headers, conv.id, action)).status_code == 409
    until = (_now() + timedelta(hours=1)).isoformat()
    assert (await _action(client, auth_headers, conv.id, "snooze", snoozed_until=until)).status_code == 409

    regular = await client.get(CONVERSATIONS, headers=auth_headers)
    archived = await client.get(CONVERSATIONS, headers=auth_headers, params={"archived_only": True})
    included = await client.get(CONVERSATIONS, headers=auth_headers, params={"include_archived": True})
    assert str(conv.id) not in {row["id"] for row in regular.json()}
    assert {row["id"] for row in archived.json()} == {str(conv.id)}
    assert str(conv.id) in {row["id"] for row in included.json()}
    unread = await client.get(f"{CONVERSATIONS}/unread", headers=auth_headers)
    assert str(conv.id) not in {row["conversation_id"] for row in unread.json()["items"]}

    path = f"{CONVERSATIONS}/{conv.id}"
    assert (await client.get(path, headers=auth_headers)).json()["archived_at"]
    assert (await client.get(f"{path}/messages", headers=auth_headers)).json()[0]["id"] == str(answer.id)
    assert (await client.patch(path, headers=auth_headers, json={"title": "New title"})).status_code == 409
    assert (await client.post(f"{path}/regenerate", headers=auth_headers)).status_code == 409
    assert (await client.post(f"{path}/generate-title", headers=auth_headers)).status_code == 409
    assert (await client.post(
        f"{path}/messages/{answer.id}/feedback", headers=auth_headers, json={"rating": "up"},
    )).status_code == 409
    response = await client.post(f"/api/agents/{conv.agent_id}/chat", headers=auth_headers, json={
        "conversation_id": str(conv.id), "content": "Should not be sent",
    })
    assert response.status_code == 409
    assert response.json()["detail"] == "Unarchive this thread before making changes"
    assert (await client.get(f"{path}/messages", headers=auth_headers)).json()[0]["id"] == str(answer.id)

    restored = await _action(client, auth_headers, conv.id, "unarchive")
    assert restored.status_code == 200
    assert restored.json()["archived_at"] is None
    assert restored.json()["settled_override"] == "settled"
    assert restored.json()["settled_at"] == settled.json()["settled_at"]

    assert (await _action(client, auth_headers, conv.id, "archive")).status_code == 200
    assert (await client.delete(path, headers=auth_headers)).status_code == 204
    assert (await client.get(path, headers=auth_headers)).status_code == 404


async def test_append_and_run_completion_update_conversation_activity(session, test_conversation):
    conv = test_conversation
    await _age(session, conv)
    before = conv.updated_at
    message = await conversation_service.append_message(session, conversation_id=conv.id, role="user", content="New")
    await session.refresh(conv)
    assert conv.updated_at.replace(tzinfo=timezone.utc) > before.replace(tzinfo=timezone.utc)

    await _age(session, conv)
    await conversation_service.record_turn_timing(session, message.id, duration_ms=3000, stopped=True)
    activity = await session.scalar(select(Conversation.updated_at).where(Conversation.id == conv.id))
    assert activity is not None
    assert activity.replace(tzinfo=timezone.utc) > before.replace(tzinfo=timezone.utc)


async def test_stale_run_cannot_change_messages_after_archiving(session, test_conversation):
    conv = test_conversation
    question = await conversation_service.append_message(session, conversation_id=conv.id, role="user", content="Hi")
    answer = await conversation_service.append_message(session, conversation_id=conv.id, role="assistant", content="Hi")
    await _age(session, conv, archived_at=_now())
    await conversation_service.record_turn_timing(session, question.id, duration_ms=1000, stopped=True)
    await session.refresh(question)
    assert question.turn_duration_ms is None and question.turn_stopped is None
    with pytest.raises(thread_lifecycle_service.ArchivedThreadError):
        await conversation_service.prepare_regenerate_turn(session, conversation_id=conv.id, message_id=question.id)
    assert await session.get(Message, answer.id) is not None
