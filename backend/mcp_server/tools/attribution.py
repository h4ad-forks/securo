"""MCP tool for FX vs price attribution.

Read-only and deliberately narrow: an agent asking "did my BDRs fall because of
the stock or the dollar?" gets the split from Securo's own stored prices and
rates, with the same numbers the page shows. Nothing here fetches a quote.
"""

from __future__ import annotations

from typing import Any, Optional

from sqlalchemy.ext.asyncio import AsyncSession

from app.services import attribution_service
from mcp_server.auth import CallContext
from mcp_server.registry import tool
from mcp_server.tools._helpers import parse_date, parse_uuid, resolve_workspace_id


@tool(
    name="get_asset_attribution",
    description=(
        "Split a portfolio's value change over a date window into price (the asset's own move, "
        "in its exposure currency), FX (the currency move) and flows (buys and sells). "
        "Use to answer 'the dollar moved, so why did my holdings not move with it?'. "
        "Every money field is in the primary currency and change = fx + price + flows to the cent."
    ),
    parameters={
        "type": "object",
        "properties": {
            "from_date": {"type": "string", "description": "First date, YYYY-MM-DD (inclusive)."},
            "to_date": {"type": "string", "description": "Last date, YYYY-MM-DD (inclusive)."},
            "asset_id": {"type": "string", "description": "Restrict to one holding (UUID)."},
            "group_id": {"type": "string", "description": "Restrict to one wallet (UUID)."},
            "currency": {"type": "string", "description": "Express the result in this currency instead of the profile's."},
        },
        "required": ["from_date", "to_date"],
        "additionalProperties": False,
    },
    tags=["read", "assets"],
)
async def get_asset_attribution(
    *,
    session: AsyncSession,
    ctx: CallContext,
    from_date: str,
    to_date: str,
    asset_id: Optional[str] = None,
    group_id: Optional[str] = None,
    currency: Optional[str] = None,
) -> dict[str, Any]:
    ws_id = await resolve_workspace_id(session, ctx)
    try:
        date_from = parse_date(from_date)
        date_to = parse_date(to_date)
    except ValueError:
        return {"error": "invalid_date", "message": "Dates must be YYYY-MM-DD."}
    if date_from is None or date_to is None:
        return {"error": "invalid_date", "message": "from_date and to_date are required, as YYYY-MM-DD."}

    try:
        result = await attribution_service.get_attribution(
            session,
            ws_id,
            ctx.user_id,
            date_from=date_from,
            date_to=date_to,
            asset_ids=[parsed] if (parsed := parse_uuid(asset_id)) else None,
            group_id=parse_uuid(group_id) if group_id else None,
            primary_currency=currency,
        )
    except attribution_service.AttributionRangeError as exc:
        return {"error": "invalid_range", "message": str(exc)}

    return result.model_dump(mode="json")
