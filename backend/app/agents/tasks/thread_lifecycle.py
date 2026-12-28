"""Celery side of assistant thread auto-settlement (ADR 0108).

Scheduled only with AGENTS_ENABLED. Settles idle threads in active,
non-suspended workspaces without needing a conversation read. Each workspace
runs in a session bound to it (ADR 0043), and a suspended or closing workspace
is never written into (ADR 0052, ADR 0059).
"""
from __future__ import annotations

import asyncio
import logging
from datetime import datetime, timezone

from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine
from sqlalchemy.pool import NullPool

from app.core.config import get_settings
from app.worker import celery_app

logger = logging.getLogger(__name__)


def _engine_and_maker():
    # A fresh engine per task: a pooled asyncpg connection is bound to the
    # event loop that created it, and asyncio.run() closes that loop.
    engine = create_async_engine(get_settings().database_url, poolclass=NullPool)
    return engine, async_sessionmaker(engine, class_=AsyncSession, expire_on_commit=False)


async def _settle(now: datetime | None = None) -> int:
    from sqlalchemy import select

    from app.agents.services import thread_lifecycle_service
    from app.core.row_security import bound_to, workspace_makers
    from app.models.workspace import Workspace
    from app.services.workspace_status_service import in_active_workspace

    now = now or datetime.now(timezone.utc)
    if now.tzinfo is None:
        now = now.replace(tzinfo=timezone.utc)
    engine, maker = _engine_and_maker()
    settled = 0
    try:
        for scoped in await workspace_makers(maker):
            async with scoped() as session:
                query = select(Workspace.id).where(
                    Workspace.is_archived.is_(False),
                    in_active_workspace(Workspace.id),
                )
                if (bound := bound_to(session)) is not None:
                    query = query.where(Workspace.id == bound)
                workspace_ids = (await session.execute(query)).scalars().all()
            for workspace_id in workspace_ids:
                async with scoped() as session:
                    try:
                        settled += await thread_lifecycle_service.settle_workspace(
                            session, workspace_id, now=now,
                        )
                    except Exception:  # noqa: BLE001 -- one workspace must not stop the sweep
                        await session.rollback()
                        logger.exception(
                            "Thread lifecycle settlement failed for workspace %s", workspace_id,
                        )
        return settled
    finally:
        await engine.dispose()


@celery_app.task(name="app.agents.tasks.thread_lifecycle.settle_idle_threads")
def settle_idle_threads() -> dict:
    """Every 15 minutes: settle idle assistant threads across active workspaces."""
    return {"settled": asyncio.run(_settle())}
