"""One queue for every decision: proposals, category suggestions and matches.

Mounted even with the agents module off: reconciliation questions still wait
here, while proposals and category suggestions are shown only when agents are
enabled.
"""
from __future__ import annotations

import uuid
from dataclasses import asdict
from datetime import timezone
from typing import Any, Optional

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.database import get_async_session
from app.core.feature_flags import feature_flag
from app.core.workspace_context import (
    WorkspaceContext,
    current_workspace,
    current_writable_workspace,
)
from app.schemas.inbox import InboxItem, InboxList, ProposalDecision

router = APIRouter(prefix="/api/inbox", tags=["inbox"])


def _sort_key(item: dict[str, Any]) -> tuple[int, float]:
    created = item.get("created_at")
    if created is None:
        return (1, 0.0)
    if created.tzinfo is None:
        created = created.replace(tzinfo=timezone.utc)
    return (0, -created.timestamp())


async def _proposal_items(
    session: AsyncSession, workspace_id: uuid.UUID, run_id: Optional[uuid.UUID]
) -> list[dict[str, Any]]:
    if not feature_flag("AGENTS_ENABLED"):
        return []
    from app.agents.services import proposal_service

    rows = await proposal_service.pending_proposals_for_inbox(
        session, workspace_id=workspace_id, run_id=run_id
    )
    return await proposal_service.inbox_items_for_rows(session, rows)


async def _category_items(
    session: AsyncSession, workspace_id: uuid.UUID
) -> list[dict[str, Any]]:
    if not feature_flag("AGENTS_ENABLED"):
        return []
    from app.schemas.category_fallback import CategorySuggestionRead
    from app.services import category_fallback_service as fallback

    if not fallback.available():
        return []
    rows = await fallback.pending_suggestions(session, workspace_id)
    out: list[dict[str, Any]] = []
    for row in rows:
        payload = CategorySuggestionRead.model_validate(asdict(row)).model_dump(mode="json")
        confidence = (
            f"{row.confidence}% confidence"
            if row.confidence is not None
            else "confidence not given"
        )
        summary = " · ".join(
            [
                row.date.isoformat(),
                f"{row.amount} {row.currency}",
                confidence,
            ]
        )
        out.append(
            {
                "id": f"category_suggestion:{row.transaction_id}",
                "type": "category_suggestion",
                "kind": "categorize",
                "title": f"Categorize {row.description}"[:200],
                "summary": summary,
                "source": "Rules & reconciliation",
                "source_kind": "rules",
                "agent_id": None,
                "routine_id": None,
                "run_id": None,
                "conversation_id": None,
                "created_at": None,
                "status": "pending",
                "payload": payload,
            }
        )
    return out


def _reconciliation_title(expectation_kind: str, label: Optional[str]) -> str:
    if expectation_kind == "transaction":
        return f"Link a transfer with {label}" if label else "Link a transfer"
    if expectation_kind == "invoice":
        return f"Link a payment to invoice {label}" if label else "Link a payment to an invoice"
    if expectation_kind == "recurring":
        return f"Link a payment to {label}" if label else "Link a payment to a bill"
    return f"Link a payment to {label}" if label else "Link a payment"


def _reconciliation_summary(read: Any, account_name: Optional[str]) -> str:
    transaction = read.transaction
    if transaction is None:
        return ""
    pieces = [f"{transaction.amount} {transaction.currency or ''}".strip(), str(transaction.date)]
    if account_name:
        pieces.append(account_name)
    if transaction.description:
        pieces.append(transaction.description)
    return " · ".join(pieces)


async def _reconciliation_items(
    session: AsyncSession, workspace_id: uuid.UUID
) -> list[dict[str, Any]]:
    from app.api.reconciliation import _with_label
    from app.models.account import Account
    from app.services import reconciliation_suggestion_service as suggestions

    await suggestions.expire_stale(session, workspace_id)
    await session.commit()
    rows = await suggestions.open_for(session, workspace_id)
    seen: set[uuid.UUID] = set()
    pairs: list[tuple[Any, Any]] = []
    for row in rows:
        if row.group_id is not None:
            if row.group_id in seen:
                continue
            seen.add(row.group_id)
        pairs.append((row, await _with_label(session, row)))

    account_ids = {
        read.transaction.account_id
        for _, read in pairs
        if read.transaction is not None and read.transaction.account_id is not None
    }
    account_names: dict[uuid.UUID, str] = {}
    if account_ids:
        accounts = (
            await session.execute(select(Account).where(Account.id.in_(account_ids)))
        ).scalars().all()
        account_names = {account.id: account.shown_name for account in accounts}

    out: list[dict[str, Any]] = []
    for row, read in pairs:
        account_name = (
            account_names.get(read.transaction.account_id)
            if read.transaction is not None and read.transaction.account_id is not None
            else None
        )
        out.append(
            {
                "id": f"reconciliation:{row.id}",
                "type": "reconciliation",
                "kind": "link_transfer",
                "title": _reconciliation_title(row.expectation_kind, read.expectation_label),
                "summary": _reconciliation_summary(read, account_name),
                "source": "Rules & reconciliation",
                "source_kind": "reconciliation",
                "agent_id": None,
                "routine_id": None,
                "run_id": None,
                "conversation_id": None,
                "created_at": row.created_at,
                "status": row.status,
                "payload": read.model_dump(mode="json"),
            }
        )
    return out


@router.get("", response_model=InboxList)
async def list_inbox(
    run_id: Optional[uuid.UUID] = Query(None),
    source: Optional[str] = Query(None),
    ctx: WorkspaceContext = Depends(current_workspace),
    session: AsyncSession = Depends(get_async_session),
):
    items: list[dict[str, Any]] = []
    items.extend(await _proposal_items(session, ctx.workspace.id, run_id))
    items.extend(await _category_items(session, ctx.workspace.id))
    items.extend(await _reconciliation_items(session, ctx.workspace.id))

    if run_id is not None:
        items = [item for item in items if item.get("run_id") == run_id]
    if source:
        if source == "rules":
            items = [
                item
                for item in items
                if item["type"] in ("category_suggestion", "reconciliation")
            ]
        elif source == "reconciliation":
            items = [item for item in items if item["type"] == "reconciliation"]
        elif source in ("routine", "thread", "external"):
            items = [
                item
                for item in items
                if item["type"] == "proposal" and item["source_kind"] == source
            ]
        else:
            items = [item for item in items if item["source_kind"] == source]

    items.sort(key=_sort_key)
    counts = {
        "all": len(items),
        "proposal": sum(1 for item in items if item["type"] == "proposal"),
        "category_suggestion": sum(
            1 for item in items if item["type"] == "category_suggestion"
        ),
        "reconciliation": sum(1 for item in items if item["type"] == "reconciliation"),
    }
    return InboxList(
        waiting=len(items),
        counts=counts,
        items=[InboxItem(**item) for item in items],
    )


def _decision(row: Any) -> ProposalDecision:
    return ProposalDecision(
        id=row.id,
        status=row.status,
        applied_ref=row.applied_ref,
        applied_kind=row.applied_kind,
        payload=row.payload or {},
    )


async def _load_proposal(session: AsyncSession, ctx: WorkspaceContext, proposal_id: uuid.UUID):
    if not feature_flag("AGENTS_ENABLED"):
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Proposal not found")
    from app.agents.services import proposal_service

    row = await proposal_service.get_proposal(
        session, workspace_id=ctx.workspace.id, proposal_id=proposal_id
    )
    if row is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Proposal not found")
    return proposal_service, row


@router.post("/proposals/{proposal_id}/apply", response_model=ProposalDecision)
async def apply_inbox_proposal(
    proposal_id: uuid.UUID,
    ctx: WorkspaceContext = Depends(current_writable_workspace),
    session: AsyncSession = Depends(get_async_session),
):
    proposals, row = await _load_proposal(session, ctx, proposal_id)
    try:
        row = await proposals.apply_proposal(session, row, ctx.user_id)
    except proposals.ProposalNotFoundError as exc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(exc)) from exc
    except (
        proposals.ProposalStaleError,
        proposals.ProposalDeniedError,
        proposals.ProposalConflictError,
    ) as exc:
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail=str(exc)) from exc
    return _decision(row)


@router.post("/proposals/{proposal_id}/dismiss", response_model=ProposalDecision)
async def dismiss_inbox_proposal(
    proposal_id: uuid.UUID,
    ctx: WorkspaceContext = Depends(current_writable_workspace),
    session: AsyncSession = Depends(get_async_session),
):
    proposals, row = await _load_proposal(session, ctx, proposal_id)
    try:
        row = await proposals.dismiss_proposal(session, row, ctx.user_id)
    except proposals.ProposalNotFoundError as exc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(exc)) from exc
    except proposals.ProposalConflictError as exc:
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail=str(exc)) from exc
    return _decision(row)
