"""Persistent agent proposals and the unified Inbox (BE1)."""
from __future__ import annotations

import uuid
from datetime import date, datetime, timedelta, timezone
from decimal import Decimal

import pytest
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

import mcp_server.tools  # noqa: F401
from app.agents.models.conversation import AgentProposalResolution, Conversation
from app.agents.models.proposal import AgentProposal
from app.agents.models.routine import AgentRoutine, AgentRoutineRun
from app.agents.services import conversation_service, proposal_service
from app.models.budget import Budget
from app.models.category_suggestion import CategorySuggestion
from app.models.notification import Notification
from app.models.reconciliation import ReconciliationSuggestion
from app.models.transaction import Transaction
from app.models.user import User
from app.models.workspace import Workspace, WorkspaceMember
from app.services import notification_service
from mcp_server.auth import CallContext
from mcp_server.registry import call_tool

pytestmark = pytest.mark.asyncio


async def _rows(session: AsyncSession) -> list[AgentProposal]:
    return list(
        (
            await session.execute(
                select(AgentProposal).order_by(AgentProposal.created_at, AgentProposal.id)
            )
        )
        .scalars()
        .all()
    )


async def _conversation(
    session: AsyncSession,
    *,
    workspace: Workspace,
    user: User,
    agent,
    channel: str = "web",
    title: str = "Thread",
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


async def _routine_run(
    session: AsyncSession,
    *,
    workspace: Workspace,
    user: User,
    agent,
    name: str = "Weekly budgets",
) -> tuple[AgentRoutine, AgentRoutineRun, Conversation]:
    routine = AgentRoutine(
        workspace_id=workspace.id,
        agent_id=agent.id,
        user_id=user.id,
        name=name,
        instructions="Check the budgets.",
        schedule={"frequency": "weekly", "weekdays": [0], "time": "09:00"},
    )
    session.add(routine)
    await session.flush()
    conv = Conversation(
        id=uuid.uuid4(),
        workspace_id=workspace.id,
        user_id=user.id,
        agent_id=agent.id,
        channel="routine",
        title=name,
    )
    session.add(conv)
    await session.flush()
    run = AgentRoutineRun(
        workspace_id=workspace.id,
        routine_id=routine.id,
        scheduled_for=datetime.now(timezone.utc),
        trigger="schedule",
        status="reported",
        conversation_id=conv.id,
        data={},
    )
    session.add(run)
    await session.commit()
    await session.refresh(routine)
    await session.refresh(conv)
    await session.refresh(run)
    return routine, run, conv


async def _tx(
    session: AsyncSession,
    account,
    description: str,
    *,
    amount: Decimal = Decimal("12.50"),
    tx_date: date = date(2026, 12, 1),
) -> Transaction:
    tx = Transaction(
        id=uuid.uuid4(),
        user_id=account.user_id,
        workspace_id=account.workspace_id,
        account_id=account.id,
        description=description,
        amount=amount,
        currency=account.currency,
        date=tx_date,
        effective_date=tx_date,
        type="debit",
        source="manual",
    )
    session.add(tx)
    await session.commit()
    await session.refresh(tx)
    return tx


async def test_external_preview_is_recorded_deduplicated_and_applied_skipped(
    session: AsyncSession,
    test_user: User,
    test_workspace: Workspace,
    test_categories,
    test_transactions,
):
    category = test_categories[0]
    tx = test_transactions[4]  # NETFLIX, uncategorized
    args = {"transaction_ids": [str(tx.id)], "category_id": str(category.id)}
    ctx = CallContext(user_id=test_user.id, workspace_id=test_workspace.id, external=True)

    preview = await call_tool(session, ctx, "propose_categorize", args)
    assert preview["kind"] == "categorize"

    rows = await _rows(session)
    assert len(rows) == 1
    row = rows[0]
    assert row.workspace_id == test_workspace.id
    assert row.user_id == test_user.id
    assert row.agent_id is None and row.conversation_id is None
    assert row.source == "external"
    assert row.kind == "categorize"
    assert row.title == "Categorize 1 transaction"
    assert "Alimentação" in (row.summary or "")
    assert row.payload["kind"] == "categorize"
    assert row.tool_name == "propose_categorize"
    assert row.arguments == args and "apply" not in row.arguments
    assert row.tool_call_id is None
    assert row.status == "pending"
    assert row.dedupe_key is not None and len(row.dedupe_key) == 64

    # The same preview again updates the pending row instead of duplicating it.
    again = await call_tool(session, ctx, "propose_categorize", args)
    assert again["kind"] == "categorize"
    assert len(await _rows(session)) == 1

    # An external apply=true result is already done and is not a proposal.
    applied = await call_tool(
        session, ctx, "propose_categorize", {**args, "apply": True}
    )
    assert applied["applied"] is True
    assert len(await _rows(session)) == 1
    await session.refresh(tx)
    assert tx.category_id == category.id

    # An error preview writes nothing.
    bad = await call_tool(
        session,
        ctx,
        "propose_categorize",
        {"transaction_ids": [str(tx.id)], "category_id": str(uuid.uuid4())},
    )
    assert "error" in bad
    assert len(await _rows(session)) == 1


async def test_thread_and_routine_proposals_keep_their_source(
    client,
    auth_headers,
    session: AsyncSession,
    test_user: User,
    test_workspace: Workspace,
    test_agent,
    test_categories,
    test_transactions,
):
    category = test_categories[0]
    tx = test_transactions[4]
    thread_args = {"transaction_ids": [str(tx.id)], "category_id": str(category.id)}
    conv = await _conversation(
        session, workspace=test_workspace, user=test_user, agent=test_agent
    )
    await conversation_service.append_message(
        session,
        conversation_id=conv.id,
        role="assistant",
        content=None,
        tool_calls=[
            {"id": "tc-thread", "name": "propose_categorize", "arguments": thread_args}
        ],
    )
    thread_ctx = CallContext(
        user_id=test_user.id,
        workspace_id=test_workspace.id,
        conversation_id=conv.id,
        agent_id=test_agent.id,
    )
    preview = await call_tool(session, thread_ctx, "propose_categorize", thread_args)
    assert preview["kind"] == "categorize"
    rows = await _rows(session)
    assert len(rows) == 1
    thread_row = rows[0]
    assert thread_row.source == "thread"
    assert thread_row.conversation_id == conv.id
    assert thread_row.agent_id == test_agent.id
    assert thread_row.tool_call_id == "tc-thread"
    assert thread_row.user_id == test_user.id
    assert thread_row.routine_id is None and thread_row.run_id is None

    pending = await client.get("/api/agents/proposals/pending", headers=auth_headers)
    assert pending.status_code == 200
    assert pending.json()["items"] == [
        {
            "conversation_id": str(conv.id),
            "tool_call_id": "tc-thread",
            "agent_id": str(test_agent.id),
            "proposal_id": str(thread_row.id),
        }
    ]

    routine, run, run_conv = await _routine_run(
        session,
        workspace=test_workspace,
        user=test_user,
        agent=test_agent,
        name="Budget watch",
    )
    budget_args = {
        "category_id": str(category.id),
        "month": "2026-12-01",
        "amount": 500,
    }
    routine_ctx = CallContext(
        user_id=test_user.id,
        workspace_id=test_workspace.id,
        conversation_id=run_conv.id,
        agent_id=test_agent.id,
    )
    routine_preview = await call_tool(
        session, routine_ctx, "propose_create_budget", budget_args
    )
    assert routine_preview["kind"] == "create_budget"
    rows = await _rows(session)
    routine_row = next(row for row in rows if row.run_id == run.id)
    assert routine_row.source == "routine"
    assert routine_row.routine_id == routine.id
    assert routine_row.run_id == run.id
    assert routine_row.conversation_id == run_conv.id
    assert routine_row.user_id == test_user.id
    assert routine_row.title == f"Create {category.name} budget"

    items = await proposal_service.inbox_items_for_run(
        session, workspace_id=test_workspace.id, run_id=run.id
    )
    assert len(items) == 1
    assert items[0]["id"] == f"proposal:{routine_row.id}"
    assert items[0]["source"] == "Budget watch"
    assert items[0]["source_kind"] == "routine"
    assert items[0]["run_id"] == run.id
    assert items[0]["payload"]["kind"] == "create_budget"

    # Dedupe fills missing run/routine linkage on an existing pending row.
    external_item = await proposal_service.record_tool_proposal(
        session,
        workspace_id=test_workspace.id,
        user_id=test_user.id,
        agent_id=None,
        conversation_id=None,
        tool_name="propose_create_routine",
        arguments={"name": "Later"},
        tool_call_id=None,
        result={
            "kind": "create_routine",
            "proposed": {"name": "Later", "instructions": "Do it later."},
        },
    )
    assert external_item is not None and external_item.run_id is None
    linked_item = await proposal_service.record_tool_proposal(
        session,
        workspace_id=test_workspace.id,
        user_id=test_user.id,
        agent_id=test_agent.id,
        conversation_id=run_conv.id,
        tool_name="propose_create_routine",
        arguments={"name": "Later"},
        tool_call_id=None,
        result={
            "kind": "create_routine",
            "proposed": {"name": "Later", "instructions": "Do it later."},
        },
    )
    assert linked_item is not None
    assert linked_item.id == external_item.id
    assert linked_item.run_id == run.id
    assert linked_item.routine_id == routine.id
    assert linked_item.source == "routine"


async def test_apply_runs_the_tool_and_is_idempotent(
    client,
    auth_headers,
    session: AsyncSession,
    test_user: User,
    test_workspace: Workspace,
    test_categories,
):
    category = test_categories[0]
    args = {"category_id": str(category.id), "month": "2026-12-01", "amount": 300}
    ctx = CallContext(user_id=test_user.id, workspace_id=test_workspace.id, external=True)
    preview = await call_tool(session, ctx, "propose_create_budget", args)
    assert preview["kind"] == "create_budget"
    row = (await _rows(session))[0]

    response = await client.post(
        f"/api/inbox/proposals/{row.id}/apply", headers=auth_headers
    )
    assert response.status_code == 200, response.text
    body = response.json()
    assert body["id"] == str(row.id)
    assert body["status"] == "applied"
    assert body["applied_kind"] == "create_budget"
    assert body["applied_ref"] is not None
    assert body["payload"]["kind"] == "create_budget"

    await session.refresh(row)
    assert row.status == "applied"
    assert row.decided_by_user_id == test_user.id
    assert row.decided_at is not None
    assert row.applied_ref == body["applied_ref"]

    budget = (
        await session.execute(
            select(Budget).where(Budget.id == uuid.UUID(body["applied_ref"]))
        )
    ).scalar_one()
    assert budget.category_id == category.id
    assert budget.amount == Decimal("300")

    again = await client.post(
        f"/api/inbox/proposals/{row.id}/apply", headers=auth_headers
    )
    assert again.status_code == 200
    assert again.json()["applied_ref"] == body["applied_ref"]
    budgets = (await session.execute(select(Budget))).scalars().all()
    assert len(budgets) == 1

    conflict = await client.post(
        f"/api/inbox/proposals/{row.id}/dismiss", headers=auth_headers
    )
    assert conflict.status_code == 409


async def test_apply_categorize_changes_transactions_and_conflict_is_409(
    client,
    auth_headers,
    session: AsyncSession,
    test_user: User,
    test_workspace: Workspace,
    test_categories,
    test_transactions,
):
    category = test_categories[0]
    tx = test_transactions[4]
    args = {"transaction_ids": [str(tx.id)], "category_id": str(category.id)}
    ctx = CallContext(user_id=test_user.id, workspace_id=test_workspace.id, external=True)
    await call_tool(session, ctx, "propose_categorize", args)
    row = (await _rows(session))[0]

    response = await client.post(
        f"/api/inbox/proposals/{row.id}/apply", headers=auth_headers
    )
    assert response.status_code == 200, response.text
    body = response.json()
    assert body["status"] == "applied"
    assert body["applied_kind"] == "categorize"
    await session.refresh(tx)
    assert tx.category_id == category.id


async def test_stale_preview_refreshes_then_marks_stale_on_error(
    client,
    auth_headers,
    session: AsyncSession,
    test_user: User,
    test_workspace: Workspace,
    test_categories,
    test_transactions,
):
    category = test_categories[0]
    other = test_categories[1]
    tx = test_transactions[4]
    args = {"transaction_ids": [str(tx.id)], "category_id": str(category.id)}
    ctx = CallContext(user_id=test_user.id, workspace_id=test_workspace.id, external=True)
    await call_tool(session, ctx, "propose_categorize", args)
    row = (await _rows(session))[0]

    tx.category_id = other.id
    await session.commit()

    stale = await client.post(
        f"/api/inbox/proposals/{row.id}/apply", headers=auth_headers
    )
    assert stale.status_code == 409
    await session.refresh(row)
    assert row.status == "pending"
    assert row.payload["affected"][0]["current_category_id"] == str(other.id)
    await session.refresh(tx)
    assert tx.category_id == other.id

    # With the refreshed preview, the next apply succeeds.
    retried = await client.post(
        f"/api/inbox/proposals/{row.id}/apply", headers=auth_headers
    )
    assert retried.status_code == 200, retried.text
    assert retried.json()["status"] == "applied"
    await session.refresh(tx)
    assert tx.category_id == category.id

    # A fresh preview that refuses (the row disappeared) marks stale.
    budget = Budget(
        id=uuid.uuid4(),
        user_id=test_user.id,
        workspace_id=test_workspace.id,
        category_id=category.id,
        amount=Decimal("100"),
        month=date(2027, 1, 1),
        currency="BRL",
    )
    session.add(budget)
    await session.commit()
    budget_args = {"budget_id": str(budget.id), "amount": 150}
    await call_tool(session, ctx, "propose_update_budget", budget_args)
    budget_row = next(item for item in await _rows(session) if item.kind == "update_budget")
    await session.delete(budget)
    await session.commit()

    gone = await client.post(
        f"/api/inbox/proposals/{budget_row.id}/apply", headers=auth_headers
    )
    assert gone.status_code == 409
    await session.refresh(budget_row)
    assert budget_row.status == "stale"


async def test_dismiss_is_idempotent_and_permissions_apply(
    client,
    auth_headers,
    viewer_auth_headers,
    session: AsyncSession,
    test_user: User,
    test_workspace: Workspace,
    test_agent,
    test_categories,
    test_transactions,
):
    category = test_categories[0]
    tx = test_transactions[4]
    args = {"transaction_ids": [str(tx.id)], "category_id": str(category.id)}
    ctx = CallContext(user_id=test_user.id, workspace_id=test_workspace.id, external=True)
    await call_tool(session, ctx, "propose_categorize", args)
    row = (await _rows(session))[0]

    response = await client.post(
        f"/api/inbox/proposals/{row.id}/dismiss", headers=auth_headers
    )
    assert response.status_code == 200, response.text
    assert response.json()["status"] == "dismissed"
    assert response.json()["applied_ref"] is None
    await session.refresh(row)
    assert row.decided_by_user_id == test_user.id
    assert row.decided_at is not None

    again = await client.post(
        f"/api/inbox/proposals/{row.id}/dismiss", headers=auth_headers
    )
    assert again.status_code == 200
    assert again.json()["status"] == "dismissed"

    applied = await client.post(
        f"/api/inbox/proposals/{row.id}/apply", headers=auth_headers
    )
    assert applied.status_code == 409

    # A viewer can see the Inbox but not decide.
    listing = await client.get("/api/inbox", headers=viewer_auth_headers)
    assert listing.status_code == 200
    assert listing.json()["items"] == []
    for path in ("apply", "dismiss"):
        refused = await client.post(
            f"/api/inbox/proposals/{row.id}/{path}", headers=viewer_auth_headers
        )
        assert refused.status_code == 403

    # The service itself refuses an approver who cannot write.
    await call_tool(session, ctx, "propose_categorize", {
        "transaction_ids": [str(test_transactions[3].id)],
        "category_id": str(category.id),
    })
    pending = next(item for item in await _rows(session) if item.status == "pending")
    viewer = (
        await session.execute(select(User).where(User.email == "viewer-role@example.com"))
    ).scalar_one()
    with pytest.raises(proposal_service.ProposalDeniedError):
        await proposal_service.apply_proposal(session, pending, viewer.id)


async def test_thread_resolution_and_undo_sync_the_proposal(
    client,
    auth_headers,
    session: AsyncSession,
    test_user: User,
    test_workspace: Workspace,
    test_agent,
    test_categories,
    test_transactions,
):
    category = test_categories[0]
    tx = test_transactions[4]
    args = {"transaction_ids": [str(tx.id)], "category_id": str(category.id)}
    conv = await _conversation(
        session, workspace=test_workspace, user=test_user, agent=test_agent
    )
    await conversation_service.append_message(
        session,
        conversation_id=conv.id,
        role="assistant",
        content=None,
        tool_calls=[{"id": "tc-sync", "name": "propose_categorize", "arguments": args}],
    )
    ctx = CallContext(
        user_id=test_user.id,
        workspace_id=test_workspace.id,
        conversation_id=conv.id,
        agent_id=test_agent.id,
    )
    await call_tool(session, ctx, "propose_categorize", args)
    row = (await _rows(session))[0]
    assert row.tool_call_id == "tc-sync"

    resolved = await client.post(
        f"/api/agents/conversations/{conv.id}/proposals/tc-sync/applied",
        json={"created_ref": "budget:1"},
        headers=auth_headers,
    )
    assert resolved.status_code == 200, resolved.text
    await session.refresh(row)
    assert row.status == "applied"
    assert row.applied_ref == "budget:1"
    assert row.applied_kind == "categorize"
    assert row.decided_by_user_id == test_user.id
    resolution = (
        await session.execute(
            select(AgentProposalResolution).where(
                AgentProposalResolution.conversation_id == conv.id,
                AgentProposalResolution.tool_call_id == "tc-sync",
            )
        )
    ).scalar_one()
    assert resolution.status == "applied"

    undone = await client.post(
        f"/api/agents/conversations/{conv.id}/proposals/tc-sync/undone",
        headers=auth_headers,
    )
    assert undone.status_code == 200, undone.text
    await session.refresh(row)
    assert row.status == "dismissed"
    assert row.applied_ref is None


@pytest.mark.parametrize("decision", ["applied", "dismissed"])
async def test_conversation_resolution_syncs_a_proposal_without_tool_call_id(
    client,
    auth_headers,
    session: AsyncSession,
    test_user: User,
    test_workspace: Workspace,
    test_agent,
    decision,
):
    conv = await _conversation(
        session, workspace=test_workspace, user=test_user, agent=test_agent
    )
    payload = {"kind": "create_budget", "proposed": {"name": "Dining", "amount": 100}}
    await conversation_service.append_message(
        session,
        conversation_id=conv.id,
        role="assistant",
        content=None,
        tool_calls=[{"id": "tc-legacy", "name": "propose_create_budget", "arguments": {}}],
    )
    await conversation_service.append_message(
        session,
        conversation_id=conv.id,
        role="tool",
        content="{}",
        tool_result={
            "tool_call_id": "tc-legacy",
            "name": "propose_create_budget",
            "data": payload,
            "ok": True,
        },
    )
    row = AgentProposal(
        workspace_id=test_workspace.id,
        user_id=test_user.id,
        agent_id=test_agent.id,
        conversation_id=conv.id,
        source="thread",
        kind="create_budget",
        title="Create a budget",
        payload=payload,
        tool_name="propose_create_budget",
        arguments={},
        tool_call_id=None,
        status="pending",
        dedupe_key=proposal_service._dedupe_key("create_budget", payload),
    )
    session.add(row)
    await session.commit()
    await session.refresh(row)

    pending = await client.get("/api/agents/proposals/pending", headers=auth_headers)
    assert pending.status_code == 200
    assert pending.json()["items"] == [
        {
            "conversation_id": str(conv.id),
            "tool_call_id": "tc-legacy",
            "agent_id": str(test_agent.id),
            "proposal_id": str(row.id),
        }
    ]

    if decision == "applied":
        resolved = await client.post(
            f"/api/agents/conversations/{conv.id}/proposals/tc-legacy/applied",
            json={"created_ref": "budget:9"},
            headers=auth_headers,
        )
    else:
        resolved = await client.post(
            f"/api/agents/conversations/{conv.id}/proposals/tc-legacy/dismiss",
            headers=auth_headers,
        )
    assert resolved.status_code == 200, resolved.text
    await session.refresh(row)
    assert row.status == decision
    assert row.decided_by_user_id == test_user.id
    assert row.decided_at is not None
    if decision == "applied":
        assert row.applied_ref == "budget:9"
        assert row.applied_kind == "create_budget"
        undone = await client.post(
            f"/api/agents/conversations/{conv.id}/proposals/tc-legacy/undone",
            headers=auth_headers,
        )
        assert undone.status_code == 200, undone.text
        await session.refresh(row)
        assert row.status == "dismissed"
        assert row.applied_ref is None
    pending_after = await client.get("/api/agents/proposals/pending", headers=auth_headers)
    assert pending_after.status_code == 200
    assert pending_after.json()["items"] == []


@pytest.mark.parametrize("decision", ["applied", "dismissed"])
async def test_inbox_decision_links_a_legacy_proposal_to_its_conversation_tool_call(
    client,
    auth_headers,
    session: AsyncSession,
    test_user: User,
    test_workspace: Workspace,
    test_agent,
    test_categories,
    test_transactions,
    decision,
):
    category = test_categories[0]
    tx = test_transactions[4]
    args = {"transaction_ids": [str(tx.id)], "category_id": str(category.id)}
    conv = await _conversation(
        session, workspace=test_workspace, user=test_user, agent=test_agent
    )
    ctx = CallContext(
        user_id=test_user.id,
        workspace_id=test_workspace.id,
        conversation_id=conv.id,
        agent_id=test_agent.id,
    )
    preview = await call_tool(session, ctx, "propose_categorize", args)
    row = (await _rows(session))[0]
    assert row.tool_call_id is None

    await conversation_service.append_message(
        session,
        conversation_id=conv.id,
        role="assistant",
        content=None,
        tool_calls=[{"id": "tc-legacy-inbox", "name": "propose_categorize", "arguments": args}],
    )
    await conversation_service.append_message(
        session,
        conversation_id=conv.id,
        role="tool",
        content="{}",
        tool_result={
            "tool_call_id": "tc-legacy-inbox",
            "name": "propose_categorize",
            "data": preview,
            "ok": True,
        },
    )
    pending = await client.get("/api/agents/proposals/pending", headers=auth_headers)
    assert pending.status_code == 200
    assert [item["proposal_id"] for item in pending.json()["items"]] == [str(row.id)]

    route = "apply" if decision == "applied" else "dismiss"
    response = await client.post(
        f"/api/inbox/proposals/{row.id}/{route}", headers=auth_headers
    )
    assert response.status_code == 200, response.text
    await session.refresh(row)
    assert row.tool_call_id == "tc-legacy-inbox"
    assert row.status == decision

    resolution = (
        await session.execute(
            select(AgentProposalResolution).where(
                AgentProposalResolution.conversation_id == conv.id,
                AgentProposalResolution.tool_call_id == "tc-legacy-inbox",
            )
        )
    ).scalar_one_or_none()
    assert resolution is not None
    assert resolution.status == decision
    pending_after = await client.get("/api/agents/proposals/pending", headers=auth_headers)
    assert pending_after.status_code == 200
    assert pending_after.json()["items"] == []

    if decision == "applied":
        undone = await client.post(
            f"/api/agents/conversations/{conv.id}/proposals/tc-legacy-inbox/undone",
            headers=auth_headers,
        )
        assert undone.status_code == 200, undone.text
        await session.refresh(row)
        await session.refresh(resolution)
        assert row.status == "dismissed"
        assert row.applied_ref is None
        assert resolution.status == "undone"


async def test_inbox_aggregates_proposals_categories_and_reconciliation(
    client,
    auth_headers,
    session: AsyncSession,
    test_user: User,
    test_workspace: Workspace,
    test_agent,
    test_account,
    test_categories,
    test_transactions,
):
    category = test_categories[0]
    tx = test_transactions[4]
    ctx = CallContext(user_id=test_user.id, workspace_id=test_workspace.id, external=True)
    await call_tool(
        session,
        ctx,
        "propose_categorize",
        {"transaction_ids": [str(tx.id)], "category_id": str(category.id)},
    )
    proposal = (await _rows(session))[0]

    suggested_tx = await _tx(session, test_account, "PADARIA CENTRAL", amount=Decimal("18.00"))
    session.add(
        CategorySuggestion(
            workspace_id=test_workspace.id,
            transaction_id=suggested_tx.id,
            category_id=test_categories[1].id,
            status="pending",
            confidence=90,
            agent_id=test_agent.id,
        )
    )
    reconciliation = ReconciliationSuggestion(
        workspace_id=test_workspace.id,
        transaction_id=test_transactions[0].id,
        expectation_kind="transaction",
        expectation_id=test_transactions[1].id,
        strategy_id="same_amount",
        node="transfer_pairing",
        amount=Decimal("25.50"),
        scores={"amount_exact": True},
        status="pending",
    )
    stale = ReconciliationSuggestion(
        workspace_id=test_workspace.id,
        transaction_id=test_transactions[2].id,
        expectation_kind="transaction",
        expectation_id=test_transactions[3].id,
        strategy_id="same_amount",
        node="transfer_pairing",
        amount=Decimal("150.00"),
        scores={},
        status="pending",
        created_at=datetime.now(timezone.utc) - timedelta(days=61),
    )
    session.add_all([reconciliation, stale])
    await session.commit()

    response = await client.get("/api/inbox", headers=auth_headers)
    assert response.status_code == 200, response.text
    body = response.json()
    assert body["waiting"] == 3
    assert body["counts"] == {
        "all": 3,
        "proposal": 1,
        "category_suggestion": 1,
        "reconciliation": 1,
    }
    ids = {item["id"] for item in body["items"]}
    assert ids == {
        f"proposal:{proposal.id}",
        f"category_suggestion:{suggested_tx.id}",
        f"reconciliation:{reconciliation.id}",
    }
    by_type = {item["type"]: item for item in body["items"]}
    assert by_type["proposal"]["source"] == "External MCP"
    assert by_type["proposal"]["source_kind"] == "external"
    assert by_type["proposal"]["kind"] == "categorize"

    category_item = by_type["category_suggestion"]
    assert category_item["kind"] == "categorize"
    assert category_item["source"] == "Rules & reconciliation"
    assert category_item["source_kind"] == "rules"
    assert category_item["title"] == "Categorize PADARIA CENTRAL"
    assert "90% confidence" in category_item["summary"]
    assert "18.00" in category_item["summary"]
    assert category_item["payload"]["transaction_id"] == str(suggested_tx.id)
    assert category_item["payload"]["category_id"] == str(test_categories[1].id)
    assert category_item["payload"]["category_name"] == test_categories[1].name

    reconciliation_item = by_type["reconciliation"]
    assert reconciliation_item["kind"] == "link_transfer"
    assert reconciliation_item["source"] == "Rules & reconciliation"
    assert reconciliation_item["source_kind"] == "reconciliation"
    assert reconciliation_item["payload"]["id"] == str(reconciliation.id)
    assert reconciliation_item["payload"]["scores"]["amount_exact"] is True
    assert "25.50" in reconciliation_item["summary"]

    assert body["items"][-1]["type"] == "category_suggestion"
    await session.refresh(stale)
    assert stale.status == "expired"

    rules_only = await client.get("/api/inbox?source=rules", headers=auth_headers)
    assert rules_only.status_code == 200
    rules_body = rules_only.json()
    assert rules_body["waiting"] == 2
    assert rules_body["counts"] == {
        "all": 2,
        "proposal": 0,
        "category_suggestion": 1,
        "reconciliation": 1,
    }
    assert {item["type"] for item in rules_body["items"]} == {
        "category_suggestion",
        "reconciliation",
    }

    no_run = await client.get(f"/api/inbox?run_id={uuid.uuid4()}", headers=auth_headers)
    assert no_run.status_code == 200
    assert no_run.json()["waiting"] == 0


async def test_inbox_workspace_boundary_and_notification(
    client,
    auth_headers,
    session: AsyncSession,
    test_user: User,
    test_workspace: Workspace,
    test_categories,
    test_transactions,
):
    category = test_categories[0]
    tx = test_transactions[4]
    ctx = CallContext(user_id=test_user.id, workspace_id=test_workspace.id, external=True)
    await call_tool(
        session,
        ctx,
        "propose_categorize",
        {"transaction_ids": [str(tx.id)], "category_id": str(category.id)},
    )
    row = (await _rows(session))[0]

    other = Workspace(
        id=uuid.uuid4(),
        name="Other",
        kind="personal",
        created_by_user_id=test_user.id,
        default_currency="BRL",
        locale="pt-BR",
    )
    session.add(other)
    await session.flush()
    session.add(
        WorkspaceMember(
            id=uuid.uuid4(), workspace_id=other.id, user_id=test_user.id, role="owner"
        )
    )
    await session.commit()
    other_row = await proposal_service.record_tool_proposal(
        session,
        workspace_id=other.id,
        user_id=test_user.id,
        agent_id=None,
        conversation_id=None,
        tool_name="propose_categorize",
        arguments={"transaction_ids": [str(tx.id)], "category_id": str(category.id)},
        tool_call_id=None,
        result={"kind": "categorize", "affected_count": 1, "affected": []},
    )
    assert other_row is not None

    listing = await client.get("/api/inbox", headers=auth_headers)
    assert listing.status_code == 200
    assert [item["id"] for item in listing.json()["items"]] == [f"proposal:{row.id}"]

    hidden = await client.post(
        f"/api/inbox/proposals/{other_row.id}/apply", headers=auth_headers
    )
    assert hidden.status_code == 404

    await notification_service.evaluate_workspace(session, test_workspace.id)
    open_notes = list(
        (
            await session.execute(
                select(Notification).where(
                    Notification.workspace_id == test_workspace.id,
                    Notification.kind == "agent_proposals",
                    Notification.resolved_at.is_(None),
                )
            )
        )
        .scalars()
        .all()
    )
    assert len(open_notes) == 1
    assert open_notes[0].user_id == test_user.id
    assert open_notes[0].data["count"] == 1

    dismissed = await client.post(
        f"/api/inbox/proposals/{row.id}/dismiss", headers=auth_headers
    )
    assert dismissed.status_code == 200
    await notification_service.evaluate_workspace(session, test_workspace.id)
    open_notes = list(
        (
            await session.execute(
                select(Notification).where(
                    Notification.workspace_id == test_workspace.id,
                    Notification.kind == "agent_proposals",
                    Notification.resolved_at.is_(None),
                )
            )
        )
        .scalars()
        .all()
    )
    assert open_notes == []
