"""API tests for the attribution endpoint.

The route registration is part of the contract: ``assets_router`` owns
``GET /api/assets/{asset_id}`` with a UUID path parameter, so a request that is
matched by that router instead of this one fails as a 422. These tests exist to
keep that from regressing.
"""

import uuid
from datetime import date
from decimal import Decimal

import pytest
import pytest_asyncio
from httpx import AsyncClient
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.asset import Asset
from app.models.asset_value import AssetValue
from app.models.fx_rate import FxRate
from app.models.user import User
from app.models.workspace import Workspace, WorkspaceMember

D = Decimal


@pytest_asyncio.fixture
async def bdr_portfolio(
    session: AsyncSession, test_user: User
) -> Asset:
    """A single BDR with two quotes and the matching USD rate."""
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


@pytest.mark.asyncio
async def test_attribution_route_is_not_shadowed_by_the_asset_detail_route(
    client: AsyncClient, auth_headers: dict, bdr_portfolio: Asset
):
    response = await client.get(
        "/api/assets/attribution",
        params={"from": "2026-01-02", "to": "2026-01-05"},
        headers=auth_headers,
    )

    assert response.status_code == 200
    body = response.json()
    assert body["currency"] == "BRL"
    assert body["from"] == "2026-01-02"
    assert body["to"] == "2026-01-05"
    assert body["totals"]["start_value"] == 500.0
    assert body["totals"]["end_value"] == 600.0
    assert body["totals"]["fx_change"] == 100.0
    assert body["totals"]["price_change"] == 0.0
    assert body["assets"][0]["exposure_currency"] == "USD"
    assert body["series"][0]["rates"]["USD"]["rate"] == 5.0


@pytest.mark.asyncio
async def test_attribution_requires_auth(client: AsyncClient, bdr_portfolio: Asset):
    response = await client.get(
        "/api/assets/attribution",
        params={"from": "2026-01-02", "to": "2026-01-05"},
    )
    assert response.status_code in (401, 403)


@pytest.mark.asyncio
async def test_single_day_window_is_a_422_with_a_message(
    client: AsyncClient, auth_headers: dict, bdr_portfolio: Asset
):
    response = await client.get(
        "/api/assets/attribution",
        params={"from": "2026-01-02", "to": "2026-01-02"},
        headers=auth_headers,
    )

    assert response.status_code == 422
    assert "before the end date" in response.json()["detail"]


@pytest.mark.asyncio
async def test_window_longer_than_five_years_is_a_422(
    client: AsyncClient, auth_headers: dict, bdr_portfolio: Asset
):
    response = await client.get(
        "/api/assets/attribution",
        params={"from": "2018-01-01", "to": "2026-01-05"},
        headers=auth_headers,
    )

    assert response.status_code == 422
    assert "longer than" in response.json()["detail"]


@pytest.mark.asyncio
async def test_missing_dates_are_a_422(
    client: AsyncClient, auth_headers: dict, bdr_portfolio: Asset
):
    response = await client.get("/api/assets/attribution", headers=auth_headers)
    assert response.status_code == 422


@pytest.mark.asyncio
async def test_asset_ids_narrows_the_walk(
    client: AsyncClient,
    auth_headers: dict,
    session: AsyncSession,
    test_user: User,
    bdr_portfolio: Asset,
):
    other = Asset(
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
    session.add(other)
    await session.flush()
    session.add(
        AssetValue(
            asset_id=other.id,
            workspace_id=other.workspace_id,
            amount=D("300"),
            price=D("30"),
            date=date(2026, 1, 2),
            source="test",
        )
    )
    await session.commit()

    both = await client.get(
        "/api/assets/attribution",
        params={"from": "2026-01-02", "to": "2026-01-05"},
        headers=auth_headers,
    )
    assert {row["name"] for row in both.json()["assets"]} == {"AAPL34", "PETR4"}

    only_bdr = await client.get(
        "/api/assets/attribution",
        params={
            "from": "2026-01-02",
            "to": "2026-01-05",
            "asset_ids": [str(bdr_portfolio.id)],
        },
        headers=auth_headers,
    )
    assert [row["name"] for row in only_bdr.json()["assets"]] == ["AAPL34"]


@pytest.mark.asyncio
async def test_the_other_workspace_portfolio_is_not_mixed_in(
    client: AsyncClient,
    auth_headers: dict,
    session: AsyncSession,
    test_user: User,
    test_workspace: Workspace,
    bdr_portfolio: Asset,
):
    other_workspace = Workspace(
        id=uuid.uuid4(),
        name="Second portfolio",
        kind="personal",
        created_by_user_id=test_user.id,
        default_currency="BRL",
    )
    session.add(other_workspace)
    await session.flush()
    session.add(
        WorkspaceMember(
            id=uuid.uuid4(),
            workspace_id=other_workspace.id,
            user_id=test_user.id,
            role="owner",
        )
    )
    await session.flush()
    theirs = Asset(
        id=uuid.uuid4(),
        user_id=test_user.id,
        workspace_id=other_workspace.id,
        name="VALE3",
        type="investment",
        currency="BRL",
        units=D("10"),
        valuation_method="market_price",
        ticker="VALE3.SA",
        position=0,
    )
    session.add(theirs)
    await session.flush()
    session.add(
        AssetValue(
            asset_id=theirs.id,
            workspace_id=other_workspace.id,
            amount=D("600"),
            price=D("60"),
            date=date(2026, 1, 2),
            source="test",
        )
    )
    await session.commit()

    headers = {**auth_headers, "X-Workspace-Id": str(test_workspace.id)}
    response = await client.get(
        "/api/assets/attribution",
        params={"from": "2026-01-02", "to": "2026-01-05"},
        headers=headers,
    )

    assert response.status_code == 200
    assert [row["name"] for row in response.json()["assets"]] == ["AAPL34"]
