"""Routines: triggers, approval policy, built-in categorization and events."""
from __future__ import annotations

import json
import uuid
from datetime import date, datetime, timedelta, timezone
from decimal import Decimal
from types import SimpleNamespace
from unittest.mock import patch
from zoneinfo import ZoneInfo

from sqlalchemy import select

import mcp_server.tools  # noqa: F401
from app.agents.models.conversation import Conversation
from app.agents.models.routine import AgentRoutine, AgentRoutineRun
from app.agents.providers.base import ChatChunk
from app.agents.services import routine_service
from app.services import category_fallback_service as fallback
from app.models.category import Category
from app.models.category_suggestion import CategorySuggestion
from app.models.notification import Notification
from app.models.transaction import Transaction
from app.services import budget_service
from tests.test_agents_executor import _ScriptedProvider

UTC = timezone.utc
DAILY = {"frequency": "daily", "time": "08:00"}


class _Engine:
    async def dispose(self):
        return None


async def _create(client, headers, agent_id, **over):
    body = {
        "agent_id": str(agent_id),
        "name": "Morning check",
        "instructions": "Look for uncategorized transactions.",
        **over,
    }
    return await client.post("/api/agents/routines", json=body, headers=headers)


async def _tx(session, account, description, **over) -> Transaction:
    tx = Transaction(
        user_id=account.user_id,
        workspace_id=account.workspace_id,
        account_id=account.id,
        description=description,
        amount=Decimal(over.pop("amount", "-12.50")),
        currency="USD",
        date=over.pop("date", date(2026, 12, 1)),
        effective_date=over.pop("effective_date", date(2026, 12, 1)),
        type=over.pop("type", "debit"),
        source=over.pop("source", "manual"),
        **over,
    )
    session.add(tx)
    await session.commit()
    await session.refresh(tx)
    return tx


async def _categories(session, workspace, user) -> dict[str, Category]:
    out = {}
    for name in ("Groceries", "Transport"):
        cat = Category(user_id=user.id, workspace_id=workspace.id, name=name)
        session.add(cat)
        out[name] = cat
    await session.commit()
    return out


def _answer(results: list[dict]) -> list[ChatChunk]:
    return [
        ChatChunk(type="text_delta", text=json.dumps({"results": results})),
        ChatChunk(type="finish", finish_reason="stop"),
    ]


# --- schedule, event and manual triggers -----------------------------------------


async def test_a_schedule_only_create_still_works(client, auth_headers, test_agent):
    r = await _create(client, auth_headers, test_agent.id, schedule=DAILY)
    assert r.status_code == 201, r.text
    body = r.json()
    assert body["kind"] == "agent"
    assert body["trigger"] == {"kind": "schedule"}
    assert body["approval"] == "ask"
    assert body["schedule"] == DAILY and body["next_run_at"]


async def test_a_manual_routine_has_no_schedule_or_next_run(client, auth_headers, test_agent):
    r = await _create(client, auth_headers, test_agent.id, trigger={"kind": "manual"})
    assert r.status_code == 201, r.text
    body = r.json()
    assert body["trigger"] == {"kind": "manual"}
    assert body["schedule"] is None and body["next_run_at"] is None


async def test_an_event_routine_validates_the_event_and_clears_next_run(
    client, auth_headers, test_agent,
):
    bad = await _create(
        client, auth_headers, test_agent.id,
        trigger={"kind": "event", "event": "new_moon"},
    )
    assert bad.status_code == 422 and "Event" in bad.json()["detail"]
    bad_kind = await _create(client, auth_headers, test_agent.id, trigger={"kind": "cron"})
    assert bad_kind.status_code == 422 and "Trigger" in bad_kind.json()["detail"]

    r = await _create(
        client, auth_headers, test_agent.id,
        trigger={"kind": "event", "event": "transactions_arrived"},
    )
    assert r.status_code == 201, r.text
    body = r.json()
    assert body["trigger"] == {"kind": "event", "event": "transactions_arrived"}
    assert body["schedule"] is None and body["next_run_at"] is None


async def test_bad_kind_and_approval_are_refused(client, auth_headers, test_agent):
    bad_kind = await _create(
        client, auth_headers, test_agent.id, kind="magic", trigger={"kind": "manual"},
    )
    assert bad_kind.status_code == 422 and "Kind" in bad_kind.json()["detail"]
    bad_approval = await _create(
        client, auth_headers, test_agent.id, kind="categorize_transactions",
        approval="always", trigger={"kind": "manual"},
    )
    assert bad_approval.status_code == 422 and "Approval" in bad_approval.json()["detail"]


async def test_updating_trigger_kind_and_approval_keeps_next_run_in_step(
    client, auth_headers, test_agent,
):
    created = (await _create(client, auth_headers, test_agent.id, schedule=DAILY)).json()
    rid = created["id"]

    manual = await client.patch(
        f"/api/agents/routines/{rid}", json={"trigger": {"kind": "manual"}}, headers=auth_headers
    )
    assert manual.status_code == 200, manual.text
    assert manual.json()["trigger"] == {"kind": "manual"}
    assert manual.json()["schedule"] is None and manual.json()["next_run_at"] is None

    builtin = await client.patch(
        f"/api/agents/routines/{rid}",
        json={"kind": "categorize_transactions", "approval": "repeat_merchants"},
        headers=auth_headers,
    )
    assert builtin.status_code == 200, builtin.text
    assert builtin.json()["kind"] == "categorize_transactions"
    assert builtin.json()["approval"] == "repeat_merchants"

    agent_again = await client.patch(
        f"/api/agents/routines/{rid}", json={"kind": "agent"}, headers=auth_headers
    )
    assert agent_again.status_code == 200
    assert agent_again.json()["approval"] == "ask"

    event = await client.patch(
        f"/api/agents/routines/{rid}",
        json={"trigger": {"kind": "event", "event": "budget_80"}},
        headers=auth_headers,
    )
    assert event.status_code == 200
    assert event.json()["trigger"] == {"kind": "event", "event": "budget_80"}
    assert event.json()["schedule"] is None and event.json()["next_run_at"] is None

    scheduled = await client.patch(
        f"/api/agents/routines/{rid}",
        json={"trigger": {"kind": "schedule"}, "schedule": DAILY},
        headers=auth_headers,
    )
    assert scheduled.status_code == 200
    assert scheduled.json()["trigger"] == {"kind": "schedule"}
    assert scheduled.json()["schedule"] == DAILY and scheduled.json()["next_run_at"]


async def test_a_manual_routine_is_not_picked_by_the_scheduler(
    client, auth_headers, session, test_workspace, test_agent,
):
    created = (await _create(client, auth_headers, test_agent.id, trigger={"kind": "manual"})).json()
    routine = await routine_service.get(session, test_workspace.id, uuid.UUID(created["id"]))
    assert routine is not None and routine.next_run_at is None
    assert await routine_service.fire_due(session) == []


async def test_only_one_active_builtin_categorize_routine_per_workspace(
    client, auth_headers, test_agent,
):
    first = await _create(
        client, auth_headers, test_agent.id, kind="categorize_transactions",
        approval="repeat_merchants", trigger={"kind": "manual"},
    )
    assert first.status_code == 201, first.text
    second = await _create(
        client, auth_headers, test_agent.id, kind="categorize_transactions",
        approval="ask", trigger={"kind": "manual"},
    )
    assert second.status_code == 422 and "built-in" in second.json()["detail"]

    paused = await client.patch(
        f"/api/agents/routines/{first.json()['id']}", json={"active": False}, headers=auth_headers
    )
    assert paused.status_code == 200
    second = await _create(
        client, auth_headers, test_agent.id, kind="categorize_transactions",
        approval="ask", trigger={"kind": "manual"},
    )
    assert second.status_code == 201, second.text
    resumed = await client.patch(
        f"/api/agents/routines/{first.json()['id']}", json={"active": True}, headers=auth_headers
    )
    assert resumed.status_code == 422


# --- events -------------------------------------------------------------------


async def test_event_enqueue_debounces_a_burst_and_runs_again_after_it(
    session, test_workspace, test_user, test_agent,
):
    test_workspace.timezone = "UTC"
    await session.commit()
    routine = await routine_service.create(
        session, test_workspace.id, test_user.id, agent_id=test_agent.id,
        name="On arrival", instructions="Categorize new rows.",
        trigger={"kind": "event", "event": "transactions_arrived"},
    )
    now = datetime(2026, 12, 10, 12, 0, tzinfo=UTC)
    first = await routine_service.enqueue_event(
        session, test_workspace.id, "transactions_arrived", now=now
    )
    assert len(first) == 1
    run = await session.get(AgentRoutineRun, first[0])
    assert run is not None and run.trigger == "event" and run.status == "queued"
    assert run.data == {"event": "transactions_arrived"}
    # Queued/running: nothing new.
    assert await routine_service.enqueue_event(
        session, test_workspace.id, "transactions_arrived", now=now + timedelta(seconds=5)
    ) == []
    # Finished, but within 60 seconds of the last run: still the same burst.
    run.status = "silent"
    await session.commit()
    assert await routine_service.enqueue_event(
        session, test_workspace.id, "transactions_arrived", now=now + timedelta(seconds=30)
    ) == []
    # Finished and older than the debounce window: a new run.
    run.created_at = now - timedelta(minutes=5)
    await session.commit()
    second = await routine_service.enqueue_event(
        session, test_workspace.id, "transactions_arrived", now=now + timedelta(minutes=1)
    )
    assert len(second) == 1
    assert routine.id


async def test_budget_event_fires_once_per_month(
    session, test_workspace, test_user, test_agent,
):
    test_workspace.timezone = "UTC"
    await session.commit()
    await routine_service.create(
        session, test_workspace.id, test_user.id, agent_id=test_agent.id,
        name="Budget watch", instructions="Tell me about budgets.",
        trigger={"kind": "event", "event": "budget_80"},
    )
    december = datetime(2026, 12, 10, 12, 0, tzinfo=UTC)
    ids = await routine_service.enqueue_event(
        session, test_workspace.id, "budget_80", now=december
    )
    assert len(ids) == 1
    run = await session.get(AgentRoutineRun, ids[0])
    assert run.data == {"event": "budget_80", "period": "2026-12"}
    run.status = "reported"
    run.created_at = december - timedelta(hours=1)
    await session.commit()
    assert await routine_service.enqueue_event(
        session, test_workspace.id, "budget_80", now=december + timedelta(minutes=10)
    ) == []
    january = datetime(2027, 1, 5, 12, 0, tzinfo=UTC)
    again = await routine_service.enqueue_event(
        session, test_workspace.id, "budget_80", now=january
    )
    assert len(again) == 1
    new_run = await session.get(AgentRoutineRun, again[0])
    assert new_run.data == {"event": "budget_80", "period": "2027-01"}


async def test_month_closed_event_uses_the_previous_month_key(
    session, test_workspace, test_user, test_agent,
):
    test_workspace.timezone = "UTC"
    await session.commit()
    await routine_service.create(
        session, test_workspace.id, test_user.id, agent_id=test_agent.id,
        name="Month close", instructions="Review the month.",
        trigger={"kind": "event", "event": "month_closed"},
    )
    now = datetime(2026, 1, 2, 12, 0, tzinfo=UTC)
    ids = await routine_service.enqueue_event(
        session, test_workspace.id, "month_closed", now=now
    )
    assert len(ids) == 1
    run = await session.get(AgentRoutineRun, ids[0])
    assert run.data == {"event": "month_closed", "period": "2025-12"}
    run.status = "reported"
    run.created_at = now - timedelta(hours=1)
    await session.commit()
    assert await routine_service.enqueue_event(
        session, test_workspace.id, "month_closed", now=now + timedelta(days=1)
    ) == []
    next_month = datetime(2026, 2, 2, 12, 0, tzinfo=UTC)
    again = await routine_service.enqueue_event(
        session, test_workspace.id, "month_closed", now=next_month
    )
    assert len(again) == 1
    new_run = await session.get(AgentRoutineRun, again[0])
    assert new_run.data == {"event": "month_closed", "period": "2026-01"}


async def test_handle_event_opens_a_session_and_creates_the_run(
    session, test_workspace, test_user, test_agent, monkeypatch,
):
    from app.agents.tasks import routines as tasks
    from tests.conftest import TestSessionLocal

    await routine_service.create(
        session, test_workspace.id, test_user.id, agent_id=test_agent.id,
        name="On arrival", instructions="Categorize new rows.",
        trigger={"kind": "event", "event": "transactions_arrived"},
    )
    monkeypatch.setattr(tasks, "_engine_and_maker", lambda: (_Engine(), TestSessionLocal))
    runs = await tasks._handle_event(str(test_workspace.id), "transactions_arrived")
    assert len(runs) == 1 and runs[0][0] == str(test_workspace.id)
    run = await session.get(AgentRoutineRun, uuid.UUID(runs[0][1]))
    assert run is not None and run.trigger == "event"


def test_queue_event_hands_the_event_to_celery(monkeypatch):
    from app.agents.services import routine_events
    from app.worker import celery_app

    sent: list[tuple] = []

    def fake_send(name, args=None, **kwargs):
        sent.append((name, args))

    monkeypatch.setattr(celery_app, "send_task", fake_send)
    workspace_id = uuid.uuid4()
    assert routine_events.queue_event(workspace_id, "transactions_arrived") is True
    assert sent == [
        ("app.agents.tasks.routines.handle_event", [str(workspace_id), "transactions_arrived"])
    ]


def test_handle_event_task_dispatches_each_run(monkeypatch):
    from app.agents.tasks import routines as tasks

    async def fake_handle(workspace_id: str, event: str):
        return [("w1", "r1"), ("w2", "r2")]

    sent: list[tuple] = []
    monkeypatch.setattr(tasks, "_handle_event", fake_handle)
    monkeypatch.setattr(tasks.run_agent_routine, "delay", lambda *a: sent.append(a))
    assert tasks.handle_event("w1", "transactions_arrived") == {"runs": 2}
    assert sent == [("w1", "r1"), ("w2", "r2")]


async def test_hourly_check_fires_budget_and_month_closed_once(
    session, test_workspace, test_user, test_agent, monkeypatch,
):
    from app.agents.tasks import routines as tasks
    from tests.conftest import TestSessionLocal

    test_workspace.timezone = "UTC"
    await session.commit()
    await routine_service.create(
        session, test_workspace.id, test_user.id, agent_id=test_agent.id,
        name="Budget watch", instructions="Tell me about budgets.",
        trigger={"kind": "event", "event": "budget_80"},
    )
    await routine_service.create(
        session, test_workspace.id, test_user.id, agent_id=test_agent.id,
        name="Month close", instructions="Review the month.",
        trigger={"kind": "event", "event": "month_closed"},
    )
    monkeypatch.setattr(tasks, "_engine_and_maker", lambda: (_Engine(), TestSessionLocal))

    async def over(session_, workspace_id, user_id, month):
        return [SimpleNamespace(budget_amount=Decimal("100"), actual_amount=Decimal("85"))]

    monkeypatch.setattr(budget_service, "get_budget_vs_actual", over)
    now = datetime(2026, 12, 2, 12, 0, tzinfo=UTC)
    fired = await tasks._check_events(now=now)
    assert len(fired) == 2
    runs = (
        await session.scalars(
            select(AgentRoutineRun).where(AgentRoutineRun.workspace_id == test_workspace.id)
        )
    ).all()
    assert {r.data["event"]: r.data["period"] for r in runs} == {
        "budget_80": "2026-12",
        "month_closed": "2026-11",
    }
    assert await tasks._check_events(now=now) == []

    async def under(session_, workspace_id, user_id, month):
        return [SimpleNamespace(budget_amount=Decimal("100"), actual_amount=Decimal("79"))]

    monkeypatch.setattr(budget_service, "get_budget_vs_actual", under)
    assert not await tasks._budget_over_80(
        session, test_workspace.id, [test_user.id], now, ZoneInfo("UTC")
    )


async def test_event_checks_skip_a_suspended_workspace(
    session, test_workspace, test_user, test_agent, monkeypatch,
):
    from app.agents.tasks import routines as tasks
    from tests.conftest import TestSessionLocal

    test_workspace.timezone = "UTC"
    await session.commit()
    await routine_service.create(
        session, test_workspace.id, test_user.id, agent_id=test_agent.id,
        name="Month close", instructions="Review the month.",
        trigger={"kind": "event", "event": "month_closed"},
    )
    test_workspace.status = "suspended"
    await session.commit()
    monkeypatch.setattr(tasks, "_engine_and_maker", lambda: (_Engine(), TestSessionLocal))
    assert await tasks._check_events(now=datetime(2026, 12, 2, 12, 0, tzinfo=UTC)) == []


# --- built-in categorize execution --------------------------------------------


async def test_builtin_categorize_executes_through_the_fallback(
    session, test_workspace, test_user, test_agent, monkeypatch,
):
    routine = await routine_service.create(
        session, test_workspace.id, test_user.id, agent_id=test_agent.id,
        name="Categorize new transactions",
        instructions="Categorize new transactions as they arrive.",
        kind="categorize_transactions", approval="repeat_merchants",
        trigger={"kind": "event", "event": "transactions_arrived"},
    )
    seen: dict = {}

    async def fake_run(
        session_, workspace_id, *, backfill=False, heartbeat=None,
        mode_override=None, agent_id_override=None, actor_user_id=None,
    ):
        seen.update(
            workspace_id=workspace_id, backfill=backfill, mode_override=mode_override,
            agent_id_override=agent_id_override, actor_user_id=actor_user_id,
        )
        return fallback.RunResult(status="done", read=3, applied=1, suggested=1, unanswered=1)

    monkeypatch.setattr(fallback, "run", fake_run)
    run = await routine_service.claim(session, routine, slot=datetime.now(UTC), trigger="event")
    assert run is not None
    await session.commit()
    done = await routine_service.execute(session, run.id)
    assert seen == {
        "workspace_id": test_workspace.id,
        "backfill": False,
        "mode_override": "repeat_merchants",
        "agent_id_override": test_agent.id,
        "actor_user_id": test_user.id,
    }
    assert done.status == "reported"
    assert done.conversation_id is None
    assert done.report_title == "Categorized 3 new transactions"
    assert done.report == "Applied 1, sent 1 to Inbox, 1 left uncategorized."
    assert done.data["read"] == 3 and done.data["applied"] == 1
    assert done.data["suggested"] == 1 and done.data["unanswered"] == 1
    note = await session.scalar(select(Notification).where(Notification.kind == "agent_routine"))
    assert note is not None and note.data["run_id"] == str(done.id)
    assert (await session.scalars(select(Conversation))).all() == []


async def test_builtin_categorize_is_silent_when_nothing_new_came(
    session, test_workspace, test_user, test_agent, monkeypatch,
):
    routine = await routine_service.create(
        session, test_workspace.id, test_user.id, agent_id=test_agent.id,
        name="Categorize new transactions",
        instructions="Categorize new transactions as they arrive.",
        kind="categorize_transactions", approval="ask",
        trigger={"kind": "event", "event": "transactions_arrived"},
    )

    async def empty(
        session_, workspace_id, *, backfill=False, heartbeat=None,
        mode_override=None, agent_id_override=None, actor_user_id=None,
    ):
        return fallback.RunResult(status="done", read=0)

    monkeypatch.setattr(fallback, "run", empty)
    run = await routine_service.claim(session, routine, slot=datetime.now(UTC), trigger="event")
    assert run is not None
    await session.commit()
    done = await routine_service.execute(session, run.id)
    assert done.status == "silent" and done.report is None
    assert await session.scalar(select(Notification).where(Notification.kind == "agent_routine")) is None


async def test_builtin_categorize_failure_marks_the_run_failed(
    session, test_workspace, test_user, test_agent, monkeypatch,
):
    routine = await routine_service.create(
        session, test_workspace.id, test_user.id, agent_id=test_agent.id,
        name="Categorize new transactions",
        instructions="Categorize new transactions as they arrive.",
        kind="categorize_transactions", approval="apply_all",
        trigger={"kind": "manual"},
    )
    seen: dict = {}

    async def failed(
        session_, workspace_id, *, backfill=False, heartbeat=None,
        mode_override=None, agent_id_override=None, actor_user_id=None,
    ):
        seen["mode_override"] = mode_override
        return fallback.RunResult(status="failed", error="401 bad key")

    monkeypatch.setattr(fallback, "run", failed)
    run = await routine_service.claim(session, routine, slot=datetime.now(UTC), trigger="manual")
    assert run is not None
    await session.commit()
    done = await routine_service.execute(session, run.id)
    assert done.status == "failed" and done.error == "401 bad key"
    assert done.data["reason"] == "agent_error" and seen["mode_override"] == "apply"


async def test_repeat_merchants_auto_applies_known_merchants_and_suggests_the_rest(
    session, test_user, test_workspace, test_account, test_agent,
):
    cats = await _categories(session, test_workspace, test_user)
    now = datetime.now(UTC)
    prior = await _tx(session, test_account, "PADARIA SAO JOAO 12/03")
    session.add(
        CategorySuggestion(
            workspace_id=test_workspace.id, transaction_id=prior.id,
            category_id=cats["Groceries"].id, final_category_id=cats["Groceries"].id,
            status="accepted", decided_at=now,
        )
    )
    await session.commit()
    repeat = await _tx(session, test_account, "PADARIA SAO JOAO 20/06", date=date(2026, 12, 2))
    fresh = await _tx(session, test_account, "NEW SHOP 100", date=date(2026, 12, 1))

    provider = _ScriptedProvider([
        _answer([{"t": 1, "c": 1, "confidence": 95}, {"t": 2, "c": 2, "confidence": 90}])
    ])
    with patch("app.agents.runtime.executor._provider_for", return_value=provider):
        result = await fallback.run(
            session, test_workspace.id, backfill=True,
            mode_override="repeat_merchants", agent_id_override=test_agent.id,
            actor_user_id=test_user.id,
        )
    assert result.status == "done" and result.read == 2
    assert result.applied == 1 and result.suggested == 1
    await session.refresh(repeat)
    await session.refresh(fresh)
    assert repeat.category_id == cats["Groceries"].id
    assert fresh.category_id is None
    rows = {
        s.transaction_id: s
        for s in (await session.execute(select(CategorySuggestion))).scalars()
    }
    assert rows[repeat.id].status == "applied"
    assert rows[fresh.id].status == "pending"
    assert rows[repeat.id].final_category_id == cats["Groceries"].id


async def test_repeat_merchants_learns_from_previous_applied_rows(
    session, test_user, test_workspace, test_account, test_agent,
):
    cats = await _categories(session, test_workspace, test_user)
    now = datetime.now(UTC)
    prior = await _tx(session, test_account, "UBER TRIP 1", category_id=cats["Transport"].id)
    session.add(
        CategorySuggestion(
            workspace_id=test_workspace.id, transaction_id=prior.id,
            category_id=cats["Transport"].id, final_category_id=cats["Transport"].id,
            status="applied", decided_at=now,
        )
    )
    await session.commit()
    new = await _tx(session, test_account, "UBER TRIP 2")

    provider = _ScriptedProvider([_answer([{"t": 1, "c": 2, "confidence": 90}])])
    with patch("app.agents.runtime.executor._provider_for", return_value=provider):
        result = await fallback.run(
            session, test_workspace.id, backfill=True,
            mode_override="repeat_merchants", agent_id_override=test_agent.id,
            actor_user_id=test_user.id,
        )
    assert result.applied == 1 and result.suggested == 0
    await session.refresh(new)
    assert new.category_id == cats["Transport"].id


async def test_ask_policy_always_sends_to_inbox_even_for_a_known_merchant(
    session, test_user, test_workspace, test_account, test_agent,
):
    cats = await _categories(session, test_workspace, test_user)
    now = datetime.now(UTC)
    prior = await _tx(session, test_account, "PADARIA SAO JOAO 12/03")
    session.add(
        CategorySuggestion(
            workspace_id=test_workspace.id, transaction_id=prior.id,
            category_id=cats["Groceries"].id, final_category_id=cats["Groceries"].id,
            status="accepted", decided_at=now,
        )
    )
    await session.commit()
    new = await _tx(session, test_account, "PADARIA SAO JOAO 20/06")
    provider = _ScriptedProvider([_answer([{"t": 1, "c": 1, "confidence": 95}])])
    with patch("app.agents.runtime.executor._provider_for", return_value=provider):
        result = await fallback.run(
            session, test_workspace.id, backfill=True,
            mode_override="suggest", agent_id_override=test_agent.id,
            actor_user_id=test_user.id,
        )
    assert result.suggested == 1 and result.applied == 0
    await session.refresh(new)
    assert new.category_id is None


async def test_sweep_skips_a_workspace_with_the_builtin_routine(
    session, test_workspace, test_user, test_agent, monkeypatch,
):
    from app.tasks import category_fallback_tasks as tasks
    from tests.conftest import TestSessionLocal

    async def workspaces(session_):
        return [test_workspace.id]

    monkeypatch.setattr(fallback, "workspaces_with_agent", workspaces)
    monkeypatch.setattr(fallback, "available", lambda: True)
    monkeypatch.setattr(tasks, "_engine_and_maker", lambda: (_Engine(), TestSessionLocal))
    routine = await routine_service.create(
        session, test_workspace.id, test_user.id, agent_id=test_agent.id,
        name="Categorize new transactions",
        instructions="Categorize new transactions as they arrive.",
        kind="categorize_transactions", approval="repeat_merchants",
        trigger={"kind": "manual"},
    )
    assert await tasks._workspaces() == []
    await routine_service.update_routine(session, routine, active=False)
    assert await tasks._workspaces() == [str(test_workspace.id)]


# --- agent tools --------------------------------------------------------------


async def test_routine_tools_accept_triggers_kind_and_approval(
    session, test_user, test_workspace, test_agent,
):
    from mcp_server.auth import CallContext
    from mcp_server.registry import REGISTRY

    ctx = CallContext(user_id=test_user.id, workspace_id=test_workspace.id, agent_id=test_agent.id)
    create_tool = REGISTRY["propose_create_routine"].handler
    preview = await create_tool(
        session=session, ctx=ctx, name="Categorize new transactions",
        instructions="Categorize new transactions as they arrive.",
        kind="categorize_transactions", approval="repeat_merchants",
        trigger={"kind": "event", "event": "transactions_arrived"},
    )
    assert preview["kind"] == "create_routine"
    proposed = preview["proposed"]
    assert proposed["kind"] == "categorize_transactions"
    assert proposed["trigger"] == {"kind": "event", "event": "transactions_arrived"}
    assert proposed["approval"] == "repeat_merchants"
    assert proposed["schedule"] is None and proposed["first_run"] is None
    assert (await session.scalars(select(AgentRoutine))).all() == []

    manual = await create_tool(
        session=session, ctx=ctx, name="Manual routine", instructions="Look later.",
        trigger={"kind": "manual"},
    )
    assert manual["proposed"]["trigger"] == {"kind": "manual"}
    bad = await create_tool(
        session=session, ctx=ctx, name="Bad", instructions="Bad.",
        trigger={"kind": "event", "event": "unknown"},
    )
    assert "Event" in bad["error"]

    routine = await routine_service.create(
        session, test_workspace.id, test_user.id, agent_id=test_agent.id,
        name="Manual routine", instructions="Look later.", trigger={"kind": "manual"},
    )
    update_tool = REGISTRY["propose_update_routine"].handler
    change = await update_tool(
        session=session, ctx=ctx, routine_id=str(routine.id),
        kind="categorize_transactions", approval="apply_all",
        trigger={"kind": "event", "event": "budget_80"},
    )
    assert change["changes"] == {
        "kind": "categorize_transactions",
        "approval": "apply_all",
        "trigger": {"kind": "event", "event": "budget_80"},
    }


# --- run read -----------------------------------------------------------------


async def test_run_read_includes_timing_and_proposals(
    client, auth_headers, session, test_workspace, test_user, test_agent, monkeypatch,
):
    from app.agents.services import proposal_service

    routine = AgentRoutine(
        workspace_id=test_workspace.id, agent_id=test_agent.id, user_id=test_user.id,
        name="Morning check", instructions="Look.", schedule=DAILY,
    )
    session.add(routine)
    await session.commit()
    await session.refresh(routine)
    now = datetime.now(UTC)
    run = AgentRoutineRun(
        workspace_id=test_workspace.id, routine_id=routine.id, scheduled_for=now,
        trigger="manual", status="reported", data={}, report_title="Title", report="Body",
        started_at=now - timedelta(seconds=2), finished_at=now,
    )
    session.add(run)
    await session.commit()
    await session.refresh(run)
    item = {"id": "proposal:1", "type": "proposal", "title": "A proposal"}

    async def fake(session_, *, workspace_id, run_id):
        assert workspace_id == test_workspace.id and run_id == run.id
        return [item]

    monkeypatch.setattr(proposal_service, "inbox_items_for_run", fake)
    response = await client.get(f"/api/agents/routines/runs/{run.id}", headers=auth_headers)
    assert response.status_code == 200, response.text
    body = response.json()
    assert body["proposals"] == [item]
    assert body["proposal_count"] == 1
    assert body["started_at"] is not None and body["duration_ms"] is not None
    assert abs(body["duration_ms"] - 2000) < 10
    listed = (
        await client.get(f"/api/agents/routines/{routine.id}/runs", headers=auth_headers)
    ).json()
    assert listed[0]["proposal_count"] == 1
