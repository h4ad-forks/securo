"""Events that wake routines (ADR 0070).

Routines can run when something happens instead of on a schedule:

- ``transactions_arrived``: a sync or an import landed new rows;
- ``budget_80``: a budget reached 80% of its limit this month;
- ``month_closed``: the previous month is ready to be reviewed.

``queue_event`` is the sync post-commit hook and never raises; the worker
opens a session, calls ``enqueue_event`` to claim the runs (one at a time,
debounced so a burst of transactions produces one run, once per period for
the monthly events) and dispatches each run like the scheduler does.
"""
from __future__ import annotations

import logging
import uuid
from datetime import datetime, timedelta, timezone
from typing import Optional
from zoneinfo import ZoneInfo

from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.feature_flags import feature_flag

logger = logging.getLogger(__name__)

EVENT_TYPES = ("transactions_arrived", "budget_80", "month_closed")
#: A burst of transactions closer than this to the last run is the same news.
TRANSACTIONS_DEBOUNCE = timedelta(seconds=60)


def queue_event(workspace_id: uuid.UUID, event: str) -> bool:
    """Tell the worker an event happened. Never raises: the caller's work is done."""
    connection = None
    try:
        if not feature_flag("AGENTS_ENABLED"):
            return False
        from app.worker import celery_app

        # Never hold up an import or a sync on the broker: no retry loop, and
        # this notification has no result to fetch (so the result backend is
        # not touched either).
        options = dict(celery_app.conf.broker_transport_options or {})
        options.update({"max_retries": 0, "interval_start": 0, "interval_step": 0, "interval_max": 0})
        connection = celery_app.connection_for_write(transport_options=options)
        celery_app.send_task(
            "app.agents.tasks.routines.handle_event",
            args=[str(workspace_id), event],
            connection=connection,
            retry=False,
            ignore_result=True,
        )
        return True
    except Exception:  # noqa: BLE001 -- a sync or import must never fail on this
        logger.warning("could not queue routine event %s for workspace %s", event, workspace_id)
        return False
    finally:
        if connection is not None:
            try:
                connection.release()
            except Exception:  # noqa: BLE001
                pass


async def _workspace_timezone(session: AsyncSession, workspace_id: uuid.UUID) -> ZoneInfo:
    from app.core.app_clock import workspace_timezone
    from app.models.workspace import Workspace

    name = await session.scalar(select(Workspace.timezone).where(Workspace.id == workspace_id))
    return workspace_timezone(name)


def event_period(event: str, tz: ZoneInfo, now: datetime) -> tuple[Optional[str], Optional[datetime]]:
    """The period key for an event, and the local start of the window to check.

    ``budget_80`` is once per current month; ``month_closed`` is once per
    previous month, keyed by that previous month.
    """
    local = now.astimezone(tz)
    if event == "budget_80":
        month_start = local.replace(day=1, hour=0, minute=0, second=0, microsecond=0)
        return month_start.strftime("%Y-%m"), month_start.astimezone(timezone.utc)
    if event == "month_closed":
        first = local.replace(day=1, hour=0, minute=0, second=0, microsecond=0)
        previous = first - timedelta(days=1)
        previous_start = first.replace(year=previous.year, month=previous.month, day=1)
        return previous.strftime("%Y-%m"), previous_start.astimezone(timezone.utc)
    return None, None


async def enqueue_event(
    session: AsyncSession,
    workspace_id: uuid.UUID,
    event: str,
    now: Optional[datetime] = None,
) -> list[uuid.UUID]:
    """Create queued event runs for every active routine listening for it.

    One run at a time per routine; a transaction burst within 60 seconds is
    the same event; the budget and month-close events fire once per period.
    """
    from app.agents.models.routine import AgentRoutine, AgentRoutineRun
    from app.services.workspace_status_service import is_suspended

    if event not in EVENT_TYPES:
        raise ValueError(f"Unknown event: {event}")
    now = now or datetime.now(timezone.utc)
    if now.tzinfo is None:
        now = now.replace(tzinfo=timezone.utc)
    if await is_suspended(session, workspace_id):
        return []

    routines = (
        await session.scalars(
            select(AgentRoutine).where(
                AgentRoutine.workspace_id == workspace_id,
                AgentRoutine.active.is_(True),
                AgentRoutine.trigger_kind == "event",
            )
        )
    ).all()
    matching = [r for r in routines if (r.trigger_config or {}).get("event") == event]
    if not matching:
        return []

    tz = await _workspace_timezone(session, workspace_id)
    period, period_start = event_period(event, tz, now)
    created: list[uuid.UUID] = []
    for routine in matching:
        going = await session.scalar(
            select(AgentRoutineRun.id)
            .where(
                AgentRoutineRun.routine_id == routine.id,
                AgentRoutineRun.status.in_(("queued", "running")),
            )
            .limit(1)
        )
        if going is not None:
            continue
        if event == "transactions_arrived":
            recent = await session.scalar(
                select(AgentRoutineRun.id)
                .where(
                    AgentRoutineRun.routine_id == routine.id,
                    AgentRoutineRun.created_at >= now - TRANSACTIONS_DEBOUNCE,
                )
                .limit(1)
            )
            if recent is not None:
                continue
        if period is not None:
            window = select(AgentRoutineRun).where(
                AgentRoutineRun.routine_id == routine.id,
                AgentRoutineRun.trigger == "event",
            )
            if period_start is not None:
                window = window.where(AgentRoutineRun.created_at >= period_start)
            previous = (await session.scalars(window)).all()
            if any(
                (run.data or {}).get("event") == event and (run.data or {}).get("period") == period
                for run in previous
            ):
                continue
        data: dict[str, object] = {"event": event}
        if period is not None:
            data["period"] = period
        run = AgentRoutineRun(
            workspace_id=workspace_id,
            routine_id=routine.id,
            scheduled_for=now,
            trigger="event",
            status="queued",
            data=data,
        )
        session.add(run)
        try:
            await session.flush()
        except IntegrityError:
            # Another worker already claimed this slot; nothing new to run.
            await session.rollback()
            return []
        created.append(run.id)
    if created:
        await session.commit()
    return created
