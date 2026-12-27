"""Celery side of routines (ADR 0070): find what is due, run each claimed run.

Scheduled only with AGENTS_ENABLED. Each run is its own task, so one slow
agent never holds back the others, and each opens a session bound to its
workspace with the access of whoever set the routine up (ADR 0043).
"""
from __future__ import annotations

import asyncio
import logging
import uuid

from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine

from app.core.config import get_settings
from app.core.row_security import bind_workspace, scoped_maker, workspace_makers
from app.worker import celery_app

logger = logging.getLogger(__name__)


def _engine_and_maker():
    engine = create_async_engine(get_settings().database_url)
    return engine, async_sessionmaker(engine, class_=AsyncSession, expire_on_commit=False)


async def _fire() -> list[tuple[str, str]]:
    from app.agents.models.routine import AgentRoutineRun
    from app.agents.services import routine_service

    engine, maker = _engine_and_maker()
    out: list[tuple[str, str]] = []
    try:
        for scoped in await workspace_makers(maker):
            async with scoped() as session:
                await routine_service.mark_stale(session)
                for run_id in await routine_service.fire_due(session):
                    run = await session.get(AgentRoutineRun, run_id)
                    if run is not None:
                        out.append((str(run.workspace_id), str(run_id)))
                # Claimed earlier but never picked up (a worker restart): again.
                for run in await routine_service.pending_runs(session):
                    out.append((str(run.workspace_id), str(run.id)))
    finally:
        await engine.dispose()
    return out


@celery_app.task(name="app.agents.tasks.routines.fire_due_routines")
def fire_due_routines() -> dict:
    """Every minute: claim the routines that are due and hand each run off."""
    claimed = asyncio.run(_fire())
    for workspace_id, run_id in dict.fromkeys(claimed):
        run_agent_routine.delay(workspace_id, run_id)
    return {"runs": len(claimed)}


async def _run(workspace_id: str, run_id: str) -> str:
    from app.agents.models.routine import AgentRoutine, AgentRoutineRun
    from app.agents.services import routine_service

    engine, maker = _engine_and_maker()
    try:
        async with scoped_maker(maker, uuid.UUID(workspace_id))() as session:
            run = await session.get(AgentRoutineRun, uuid.UUID(run_id))
            routine = await session.get(AgentRoutine, run.routine_id) if run is not None else None
            if run is None or routine is None or run.status != "queued":
                return "skipped"
            # The run acts as the person who set the routine up.
            await bind_workspace(session, routine.workspace_id, routine.user_id)
            done = await routine_service.execute(session, run.id)
            return done.status
    finally:
        await engine.dispose()


@celery_app.task(name="app.agents.tasks.routines.run_agent_routine")
def run_agent_routine(workspace_id: str, run_id: str) -> dict:
    try:
        return {"status": asyncio.run(_run(workspace_id, run_id))}
    except Exception:  # noqa: BLE001
        logger.exception("routine run %s failed to start", run_id)
        return {"status": "error"}


# --- Events -------------------------------------------------------------------


async def _handle_event(workspace_id: str, event: str) -> list[tuple[str, str]]:
    from app.agents.services import routine_service

    engine, maker = _engine_and_maker()
    try:
        async with scoped_maker(maker, uuid.UUID(workspace_id))() as session:
            run_ids = await routine_service.enqueue_event(
                session, uuid.UUID(workspace_id), event
            )
            return [(workspace_id, str(run_id)) for run_id in run_ids]
    finally:
        await engine.dispose()


@celery_app.task(name="app.agents.tasks.routines.handle_event")
def handle_event(workspace_id: str, event: str) -> dict:
    """An event happened: claim runs for the listening routines and dispatch them."""
    try:
        runs = asyncio.run(_handle_event(workspace_id, event))
    except Exception:  # noqa: BLE001
        logger.exception("routine event %s for workspace %s failed", event, workspace_id)
        return {"runs": 0}
    for ws, run_id in dict.fromkeys(runs):
        run_agent_routine.delay(ws, run_id)
    return {"runs": len(runs)}


def _month_closed_day(now, tz) -> bool:
    """The month closed: the first days of the new month are the catch-up window."""
    return now.astimezone(tz).day <= 3


async def _budget_over_80(session, workspace_id: uuid.UUID, user_ids: list[uuid.UUID], now, tz) -> bool:
    from app.services import budget_service
    from app.services.fx_rate_service import stored_rates_only

    month = now.astimezone(tz).date().replace(day=1)
    for user_id in user_ids:
        with stored_rates_only():
            rows = await budget_service.get_budget_vs_actual(session, workspace_id, user_id, month)
        for row in rows:
            limit = row.budget_amount
            if limit is None or limit <= 0:
                continue
            if row.actual_amount * 100 >= limit * 80:
                return True
    return False


async def _check_events(now=None) -> list[tuple[str, str]]:
    from datetime import datetime, timezone

    from sqlalchemy import select

    from app.agents.models.routine import AgentRoutine
    from app.agents.services import routine_service
    from app.core.app_clock import get_workspace_timezone
    from app.services.workspace_status_service import is_suspended

    now = now or datetime.now(timezone.utc)
    if now.tzinfo is None:
        now = now.replace(tzinfo=timezone.utc)
    engine, maker = _engine_and_maker()
    out: list[tuple[str, str]] = []
    try:
        for scoped in await workspace_makers(maker):
            async with scoped() as session:
                routines = (
                    await session.scalars(
                        select(AgentRoutine).where(
                            AgentRoutine.active.is_(True),
                            AgentRoutine.trigger_kind == "event",
                        )
                    )
                ).all()
                grouped: dict[uuid.UUID, list] = {}
                for routine in routines:
                    event = (routine.trigger_config or {}).get("event")
                    if event in ("budget_80", "month_closed"):
                        grouped.setdefault(routine.workspace_id, []).append(routine)
                for workspace_id, items in grouped.items():
                    if await is_suspended(session, workspace_id):
                        continue
                    events = {(item.trigger_config or {}).get("event") for item in items}
                    tz = await get_workspace_timezone(session, workspace_id)
                    if "month_closed" in events and _month_closed_day(now, tz):
                        run_ids = await routine_service.enqueue_event(
                            session, workspace_id, "month_closed", now=now
                        )
                        out.extend((str(workspace_id), str(run_id)) for run_id in run_ids)
                    if "budget_80" in events:
                        user_ids = sorted(
                            {
                                item.user_id
                                for item in items
                                if (item.trigger_config or {}).get("event") == "budget_80"
                            },
                            key=str,
                        )
                        if await _budget_over_80(session, workspace_id, user_ids, now, tz):
                            run_ids = await routine_service.enqueue_event(
                                session, workspace_id, "budget_80", now=now
                            )
                            out.extend((str(workspace_id), str(run_id)) for run_id in run_ids)
    finally:
        await engine.dispose()
    return out


@celery_app.task(name="app.agents.tasks.routines.check_event_triggers")
def check_event_triggers() -> dict:
    """Every hour: fire budget_80 and month_closed routines when they apply."""
    fired = asyncio.run(_check_events())
    for ws, run_id in dict.fromkeys(fired):
        run_agent_routine.delay(ws, run_id)
    return {"runs": len(fired)}
