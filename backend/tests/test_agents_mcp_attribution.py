"""MCP wrapper for the attribution tool.

The maths is covered by ``test_attribution_service.py``; this file checks the
wrapper: it is registered, it is read-only, it serializes, and it answers with
the same shape the API returns.
"""

import uuid
from datetime import date
from decimal import Decimal

import pytest
import pytest_asyncio
from sqlalchemy.ext.asyncio import AsyncSession

import mcp_server.tools  # noqa: F401 - registers every tool
from app.models.asset import Asset
from app.models.asset_value import AssetValue
from app.models.fx_rate import FxRate
from mcp_server.auth import CallContext
from mcp_server.registry import REGISTRY

D = Decimal


@pytest_asyncio.fixture
async def ctx(test_user) -> CallContext:
    return CallContext(user_id=test_user.id, conversation_id=uuid.uuid4())


@pytest_asyncio.fixture
async def bdr(session: AsyncSession, test_user) -> Asset:
    asset = Asset(
        id=uuid.uuid4(),
        user_id=test_user.id,
        name="AAPL34",
        type="investment",
        currency="BRL",
        units=D("10"),
        valuation_method="market_price",
        ticker="AAPL34.SA",
        position=0,
    )
    session.add(asset)
    await session.flush()
    for when, price in ((date(2026, 1, 2), "50"), (date(2026, 1, 5), "60")):
        session.add(
            AssetValue(
                asset_id=asset.id,
                workspace_id=asset.workspace_id,
                amount=D(price) * D("10"),
                price=D(price),
                date=when,
                source="test",
            )
        )
    for when, rate in ((date(2026, 1, 2), "5.00"), (date(2026, 1, 5), "6.00")):
        session.add(
            FxRate(
                base_currency="USD",
                quote_currency="BRL",
                date=when,
                rate=D(rate),
                source="test",
            )
        )
    await session.commit()
    return asset


def test_the_tool_is_registered_as_a_read_tool():
    spec = REGISTRY["get_asset_attribution"]
    assert spec.tags == ["read", "assets"]
    assert not spec.is_proposal
    assert spec.parameters["required"] == ["from_date", "to_date"]


@pytest.mark.asyncio
async def test_it_answers_the_same_shape_as_the_endpoint(
    session: AsyncSession, ctx: CallContext, bdr: Asset
):
    handler = REGISTRY["get_asset_attribution"].handler
    result = await handler(
        session=session, ctx=ctx, from_date="2026-01-02", to_date="2026-01-05"
    )

    assert result["totals"]["start_value"] == 500.0
    assert result["totals"]["fx_change"] == 100.0
    assert result["totals"]["price_change"] == 0.0
    assert result["assets"][0]["exposure_currency"] == "USD"
    assert result["series"][0]["rates"]["USD"]["rate"] == 5.0


@pytest.mark.asyncio
async def test_a_single_day_window_answers_an_error_not_an_exception(
    session: AsyncSession, ctx: CallContext, bdr: Asset
):
    handler = REGISTRY["get_asset_attribution"].handler
    result = await handler(
        session=session, ctx=ctx, from_date="2026-01-02", to_date="2026-01-02"
    )

    assert result["error"] == "invalid_range"
    assert "before the end date" in result["message"]


@pytest.mark.asyncio
async def test_an_unparseable_date_answers_an_error(
    session: AsyncSession, ctx: CallContext, bdr: Asset
):
    handler = REGISTRY["get_asset_attribution"].handler
    result = await handler(session=session, ctx=ctx, from_date="02/01/2026", to_date="2026-01-05")

    assert result["error"] == "invalid_date"


@pytest.mark.asyncio
async def test_it_can_narrow_to_one_asset(
    session: AsyncSession, ctx: CallContext, bdr: Asset, test_user
):
    session.add(
        Asset(
            id=uuid.uuid4(),
            user_id=test_user.id,
            name="PETR4",
            type="investment",
            currency="BRL",
            units=D("10"),
            valuation_method="market_price",
            ticker="PETR4.SA",
            position=1,
        )
    )
    await session.commit()

    handler = REGISTRY["get_asset_attribution"].handler
    result = await handler(
        session=session,
        ctx=ctx,
        from_date="2026-01-02",
        to_date="2026-01-05",
        asset_id=str(bdr.id),
    )

    assert [row["name"] for row in result["assets"]] == ["AAPL34"]
