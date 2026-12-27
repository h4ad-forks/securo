"""FX vs price attribution endpoint.

Lives beside the assets router because the data is the same, but it is a
separate module so the feature stays a new file apart from one `include_router`
line. That line must stay **above** ``assets_router``: ``assets_router`` owns
``GET /api/assets/{asset_id}`` with a ``uuid.UUID`` path parameter, and Starlette
matches routes in registration order, so registering this one after it turns
every request into a UUID parse error (422) instead of a chart.
"""

import uuid
from datetime import date
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.database import get_async_session
from app.core.workspace_context import WorkspaceContext, current_workspace
from app.schemas.attribution import AttributionResponse
from app.services import attribution_service

router = APIRouter(prefix="/api/assets", tags=["assets"])


@router.get("/attribution", response_model=AttributionResponse)
async def get_attribution(
    date_from: date = Query(
        alias="from",
        description="First date of the window, inclusive.",
    ),
    date_to: date = Query(alias="to", description="Last date of the window, inclusive."),
    asset_ids: Optional[list[uuid.UUID]] = Query(
        default=None,
        description="Restrict the walk to these holdings. Omit for every holding.",
    ),
    group_id: Optional[uuid.UUID] = Query(
        default=None,
        description="Restrict the walk to one wallet.",
    ),
    currency: Optional[str] = Query(
        default=None,
        max_length=3,
        description="Express the result in this currency instead of the profile's.",
    ),
    ctx: WorkspaceContext = Depends(current_workspace),
    session: AsyncSession = Depends(get_async_session),
):
    """Split the portfolio's change into price, FX and flows.

    Every money field is in the requested (or profile) currency, and
    ``change == fx_change + price_change + flows`` holds to the cent for each
    holding and for the total. Rates come from stored ``fx_rates`` only: this
    endpoint never calls an FX or market provider.
    """
    try:
        return await attribution_service.get_attribution(
            session,
            ctx.workspace.id,
            ctx.user_id,
            date_from=date_from,
            date_to=date_to,
            asset_ids=asset_ids,
            group_id=group_id,
            primary_currency=currency,
        )
    except attribution_service.AttributionRangeError as exc:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT, detail=str(exc)
        ) from exc
