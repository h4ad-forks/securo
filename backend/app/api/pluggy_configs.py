"""Workspace Pluggy configurations, managed by the workspace owner or manager."""

import uuid

from fastapi import APIRouter, Depends, HTTPException, Request, status
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.database import get_async_session
from app.core.workspace_context import (
    WorkspaceContext,
    current_writable_workspace,
    current_workspace,
)
from app.schemas.pluggy_config import PluggyConfigRead
from app.services import pluggy_config_service
from app.services.pluggy_config_service import (
    PluggyConfigConflict,
    PluggyConfigInUse,
    PluggyConfigNotFound,
)
from app.services.provider_settings import SecretStorageUnavailable

router = APIRouter(prefix="/api/pluggy-configs", tags=["pluggy-configs"])


def _fixed_error(status_code: int, detail: str) -> HTTPException:
    return HTTPException(status_code=status_code, detail=detail)


@router.get("", response_model=list[PluggyConfigRead])
async def list_pluggy_configs(
    ctx: WorkspaceContext = Depends(current_workspace),
    session: AsyncSession = Depends(get_async_session),
):
    rows = await pluggy_config_service.list_configs(session, ctx.workspace.id)
    return [PluggyConfigRead.model_validate(pluggy_config_service.config_summary(row)) for row in rows]


@router.post("", response_model=PluggyConfigRead, status_code=status.HTTP_201_CREATED)
async def create_pluggy_config(
    request: Request,
    ctx: WorkspaceContext = Depends(current_writable_workspace),
    session: AsyncSession = Depends(get_async_session),
):
    ctx.require_owner()
    # Parse explicitly so validation never echoes a submitted secret.
    try:
        body = await request.json()
        if not isinstance(body, dict) or set(body) != {"name", "client_id", "client_secret"}:
            raise ValueError("Invalid Pluggy configuration")
        row = await pluggy_config_service.create_config(
            session,
            ctx.workspace.id,
            name=body["name"],
            client_id=body["client_id"],
            client_secret=body["client_secret"],
        )
    except SecretStorageUnavailable as exc:
        raise _fixed_error(status.HTTP_409_CONFLICT, str(exc)) from None
    except PluggyConfigConflict as exc:
        raise _fixed_error(status.HTTP_409_CONFLICT, str(exc)) from None
    except ValueError:
        raise _fixed_error(status.HTTP_400_BAD_REQUEST, "Invalid Pluggy configuration") from None
    return PluggyConfigRead.model_validate(pluggy_config_service.config_summary(row))


@router.patch("/{config_id}", response_model=PluggyConfigRead)
async def update_pluggy_config(
    config_id: uuid.UUID,
    request: Request,
    ctx: WorkspaceContext = Depends(current_writable_workspace),
    session: AsyncSession = Depends(get_async_session),
):
    ctx.require_owner()
    try:
        body = await request.json()
        if not isinstance(body, dict) or not body or set(body) - {"name", "client_id", "client_secret"}:
            raise ValueError("Invalid Pluggy configuration")
        row = await pluggy_config_service.update_config(
            session,
            ctx.workspace.id,
            config_id,
            name=body.get("name"),
            client_id=body.get("client_id"),
            client_secret=body.get("client_secret"),
        )
    except SecretStorageUnavailable as exc:
        raise _fixed_error(status.HTTP_409_CONFLICT, str(exc)) from None
    except PluggyConfigNotFound as exc:
        raise _fixed_error(status.HTTP_404_NOT_FOUND, str(exc)) from None
    except PluggyConfigConflict as exc:
        raise _fixed_error(status.HTTP_409_CONFLICT, str(exc)) from None
    except ValueError:
        raise _fixed_error(status.HTTP_400_BAD_REQUEST, "Invalid Pluggy configuration") from None
    return PluggyConfigRead.model_validate(pluggy_config_service.config_summary(row))


@router.delete("/{config_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_pluggy_config(
    config_id: uuid.UUID,
    ctx: WorkspaceContext = Depends(current_writable_workspace),
    session: AsyncSession = Depends(get_async_session),
):
    ctx.require_owner()
    try:
        await pluggy_config_service.delete_config(session, ctx.workspace.id, config_id)
    except PluggyConfigNotFound as exc:
        raise _fixed_error(status.HTTP_404_NOT_FOUND, str(exc)) from None
    except PluggyConfigInUse as exc:
        raise _fixed_error(status.HTTP_409_CONFLICT, str(exc)) from None
