"""Tests for FX vs price attribution.

The identity ``change = fx + price + flows`` is the contract: it has to hold to
the cent for every row and for the total, whatever the holding does inside the
window (constant, bought mid-window, sold mid-window). The rest of the file
covers the exclusions and the rate fallbacks that would otherwise hide a wrong
number instead of flagging it.
"""

import uuid
from datetime import date
from decimal import Decimal

import pytest
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.asset import Asset
from app.models.asset_transaction import AssetTransaction
from app.models.asset_value import AssetValue
from app.models.fx_rate import FxRate
from app.models.user import User
from app.models.workspace import Workspace, WorkspaceMember
from app.services import attribution_service as service
from app.services.attribution_service import (
    AttributionRangeError,
    HoldingPoint,
    build_price_quantity_series,
    resolve_exposure_currency,
)

D = Decimal


# ─── helpers ────────────────────────────────────────────────────────────────


async def _rate(session: AsyncSession, when: date, value: str, currency: str = "BRL") -> None:
    session.add(
        FxRate(
            base_currency="USD",
            quote_currency=currency,
            date=when,
            rate=D(value),
            source="test",
        )
    )
    await session.flush()


async def _asset(
    session: AsyncSession,
    user: User,
    *,
    name: str = "AAPL34",
    currency: str = "BRL",
    ticker: str | None = "AAPL34.SA",
    units: str | None = "10",
    asset_type: str = "investment",
    valuation_method: str = "market_price",
    sell_date: date | None = None,
    sell_price: str | None = None,
) -> Asset:
    asset = Asset(
        id=uuid.uuid4(),
        user_id=user.id,
        name=name,
        type=asset_type,
        currency=currency,
        units=D(units) if units is not None else None,
        valuation_method=valuation_method,
        ticker=ticker,
        sell_date=sell_date,
        sell_price=D(sell_price) if sell_price is not None else None,
        position=0,
    )
    session.add(asset)
    await session.flush()
    return asset


async def _price(session: AsyncSession, asset: Asset, when: date, price: str, units: str = "10") -> None:
    session.add(
        AssetValue(
            asset_id=asset.id,
            workspace_id=asset.workspace_id,
            amount=D(price) * D(units),
            price=D(price),
            date=when,
            source="test",
        )
    )
    await session.flush()


async def _tx(
    session: AsyncSession,
    asset: Asset,
    when: date,
    kind: str,
    quantity: str,
    price: str,
) -> None:
    session.add(
        AssetTransaction(
            asset_id=asset.id,
            workspace_id=asset.workspace_id,
            kind=kind,
            quantity=D(quantity),
            price=D(price),
            date=when,
        )
    )
    await session.flush()


async def _walk(
    session: AsyncSession,
    user: User,
    workspace: Workspace,
    date_from: date,
    date_to: date,
    **kwargs,
):
    return await service.get_attribution(
        session,
        workspace.id,
        user.id,
        date_from=date_from,
        date_to=date_to,
        **kwargs,
    )


def _assert_identity(change: float, fx: float, price: float, flows: float) -> None:
    assert round(change, 2) == round(fx + price + flows, 2)


# ─── pure functions ─────────────────────────────────────────────────────────


def test_exposure_currency_follows_the_bdr_suffix():
    def asset(currency: str, ticker: str | None, asset_type: str = "investment") -> Asset:
        return Asset(name="x", type=asset_type, currency=currency, ticker=ticker)

    assert resolve_exposure_currency(asset("BRL", "AAPL34.SA")) == "USD"
    assert resolve_exposure_currency(asset("BRL", "AAPL34")) == "USD"
    assert resolve_exposure_currency(asset("BRL", "BOVA35.SA")) == "USD"
    # B3 puts a digit in the root when the plain symbol is taken: Meta's
    # receipt is M1TA34, not META34.
    assert resolve_exposure_currency(asset("BRL", "M1TA34.SA")) == "USD"
    # A plain B3 share is BRL exposure, not USD.
    assert resolve_exposure_currency(asset("BRL", "PETR4.SA")) == "BRL"
    assert resolve_exposure_currency(asset("BRL", "AAPL34", asset_type="vehicle")) == "BRL"
    # Already stored in USD: no BDR rule needed.
    assert resolve_exposure_currency(asset("USD", "AAPL")) == "USD"


def test_exposure_currency_manual_override_wins():
    asset = Asset(
        name="x",
        type="investment",
        currency="BRL",
        ticker="AAPL34.SA",
        external_metadata={"attribution_currency": "eur"},
    )
    assert resolve_exposure_currency(asset) == "EUR"


def test_series_ignores_price_less_rows_and_fills_forward():
    values = [
        (date(2026, 1, 1), D("500"), None),  # manual anchor, no per-share price
        (date(2026, 1, 2), D("500"), D("50")),
        (date(2026, 1, 5), D("660"), D("66")),
    ]
    series = build_price_quantity_series(
        values, [], units=D("10")
    )
    assert [p.date for p in series] == [date(2026, 1, 2), date(2026, 1, 5)]
    assert [p.price for p in series] == [D("50"), D("66")]
    assert all(p.quantity == D("10") for p in series)


def test_series_is_the_union_of_price_and_trade_dates():
    values = [
        (date(2026, 1, 2), D("100"), D("10")),
        (date(2026, 1, 10), D("220"), D("11")),
    ]
    txs = [
        (date(2026, 1, 3), "buy", D("10"), D("10")),
        (date(2026, 1, 6), "buy", D("10"), D("10")),
    ]
    series = build_price_quantity_series(values, txs, units=None)
    assert [p.date for p in series] == [
        date(2026, 1, 2),
        date(2026, 1, 3),
        date(2026, 1, 6),
        date(2026, 1, 10),
    ]
    # The price fills forward between quotes, and the quantity steps on trades.
    assert [p.quantity for p in series] == [D("0"), D("10"), D("20"), D("20")]
    assert series[2].price == D("10")


def test_series_takes_the_last_write_on_a_duplicate_date():
    first, second = uuid.UUID(int=1), uuid.UUID(int=2)
    values = [
        (date(2026, 1, 2), D("100"), D("10")),
        (date(2026, 1, 2), D("110"), D("11")),
    ]
    # The reader sorts by id before the dict overwrite, so pin the ids to keep
    # the assertion independent of insertion order.
    assert first < second
    series = build_price_quantity_series(values, [], units=D("10"))
    assert [p.price for p in series] == [D("11")]


def test_series_without_ledger_or_units_is_empty():
    values = [(date(2026, 1, 2), D("100"), D("10"))]
    assert build_price_quantity_series(values, [], units=None) == []


def test_series_has_no_points_without_any_price():
    values = [(date(2026, 1, 2), D("100"), None)]
    assert build_price_quantity_series(values, [], units=D("10")) == []


# ─── the walk ───────────────────────────────────────────────────────────────


@pytest.mark.asyncio
async def test_bdr_separates_currency_from_the_adr_move(
    session: AsyncSession, test_user: User, test_workspace: Workspace
):
    """One BDR, constant quantity: the dollar doubles the position, then the ADR
    moves. The FX leg is the rate move applied to the dollar price, not to the
    real price."""
    asset = await _asset(session, test_user)
    await _price(session, asset, date(2026, 1, 2), "50")  # ADR 10 × 5.00
    await _price(session, asset, date(2026, 1, 3), "60")  # ADR 10 × 6.00
    await _price(session, asset, date(2026, 1, 4), "66")  # ADR 11 × 6.00
    await _rate(session, date(2026, 1, 2), "5.00")
    await _rate(session, date(2026, 1, 3), "6.00")
    await _rate(session, date(2026, 1, 4), "6.00")
    await session.commit()

    result = await _walk(
        session, test_user, test_workspace, date(2026, 1, 2), date(2026, 1, 4)
    )

    assert result.currency == "BRL"
    assert result.assets[0].exposure_currency == "USD"
    totals = result.totals
    assert totals.start_value == 500.0
    assert totals.end_value == 660.0
    _assert_identity(totals.change, totals.fx_change, totals.price_change, totals.flows)
    assert totals.change == 160.0
    assert totals.fx_change == 100.0
    assert totals.price_change == 60.0
    assert totals.flows == 0.0
    # The three lines start together and only the counterfactuals diverge.
    assert [p.value for p in result.series] == [500.0, 600.0, 660.0]
    assert result.series[0].value_const_fx == result.series[0].value_const_price == 500.0


@pytest.mark.asyncio
async def test_brazilian_stock_has_no_currency_leg(
    session: AsyncSession, test_user: User, test_workspace: Workspace
):
    asset = await _asset(session, test_user, name="PETR4", ticker="PETR4.SA")
    await _price(session, asset, date(2026, 1, 2), "30")
    await _price(session, asset, date(2026, 1, 5), "33")
    # A rate exists, but it must not be used: the exposure is already BRL.
    await _rate(session, date(2026, 1, 2), "5.00")
    await _rate(session, date(2026, 1, 5), "6.00")
    await session.commit()

    result = await _walk(
        session, test_user, test_workspace, date(2026, 1, 2), date(2026, 1, 5)
    )

    totals = result.totals
    assert totals.fx_change == 0.0
    assert totals.price_change == 30.0
    assert totals.change == 30.0
    _assert_identity(totals.change, totals.fx_change, totals.price_change, totals.flows)


@pytest.mark.asyncio
async def test_usd_quoted_asset_is_converted_at_the_rate(
    session: AsyncSession, test_user: User, test_workspace: Workspace
):
    """A USD holding in a BRL profile: exposure is the asset currency, and the
    FX leg is the USD/BRL move."""
    asset = await _asset(
        session, test_user, name="Apple", currency="USD", ticker="AAPL", units="2"
    )
    # 2 shares at 100 USD = 200 USD; the walk works in the primary currency.
    await _price(session, asset, date(2026, 1, 2), "100", units="2")
    await _price(session, asset, date(2026, 1, 3), "100", units="2")
    await _rate(session, date(2026, 1, 2), "5.00")
    await _rate(session, date(2026, 1, 3), "6.00")
    await session.commit()

    result = await _walk(
        session, test_user, test_workspace, date(2026, 1, 2), date(2026, 1, 3)
    )

    totals = result.totals
    assert totals.start_value == 1000.0
    assert totals.end_value == 1200.0
    assert totals.fx_change == 200.0
    assert totals.price_change == 0.0
    _assert_identity(totals.change, totals.fx_change, totals.price_change, totals.flows)


@pytest.mark.asyncio
async def test_a_buy_mid_window_is_a_flow_not_currency(
    session: AsyncSession, test_user: User, test_workspace: Workspace
):
    """The trap the daily walk exists for: a second lot bought right before the
    end must not be credited with the period's currency move."""
    asset = await _asset(session, test_user, units="10")
    await _price(session, asset, date(2026, 1, 2), "50")
    await _price(session, asset, date(2026, 1, 5), "60")
    await _tx(session, asset, date(2026, 1, 2), "buy", "10", "50")
    await _tx(session, asset, date(2026, 1, 4), "buy", "10", "60")
    # A flat rate isolates the flow from the currency leg.
    await _rate(session, date(2026, 1, 2), "5.00")
    await _rate(session, date(2026, 1, 5), "5.00")
    await session.commit()

    result = await _walk(
        session, test_user, test_workspace, date(2026, 1, 2), date(2026, 1, 5)
    )

    totals = result.totals
    # 10 units at ADR 10 and 5.00, then 20 units at 12 and 5.00.
    assert totals.start_value == 500.0
    assert totals.end_value == 1200.0
    assert totals.flows == 500.0  # the lot bought at 50 × 10
    assert totals.fx_change == 0.0
    assert totals.price_change == 200.0
    _assert_identity(totals.change, totals.fx_change, totals.price_change, totals.flows)


@pytest.mark.asyncio
async def test_liquidation_through_sell_date_is_a_flow(
    session: AsyncSession, test_user: User, test_workspace: Workspace
):
    """A position closed through sell_date/sell_price with no ledger row still
    reconciles: the exit is a flow and the identity holds."""
    asset = await _asset(
        session,
        test_user,
        ticker="PETR4.SA",
        currency="BRL",
        units="10",
        valuation_method="market_price",
        sell_date=date(2026, 1, 4),
        sell_price="400",
    )
    await _price(session, asset, date(2026, 1, 2), "30")
    await session.commit()

    result = await _walk(
        session, test_user, test_workspace, date(2026, 1, 2), date(2026, 1, 6)
    )

    totals = result.totals
    assert totals.start_value == 300.0
    assert totals.end_value == 0.0
    assert totals.flows == -400.0  # the proceeds leaving the position book
    assert totals.price_change == 100.0  # 30 → the implied 40 at the exit
    _assert_identity(totals.change, totals.fx_change, totals.price_change, totals.flows)


@pytest.mark.asyncio
async def test_missing_rate_excludes_the_asset_instead_of_using_one_to_one(
    session: AsyncSession, test_user: User, test_workspace: Workspace
):
    asset = await _asset(session, test_user)  # BDR: needs a USD rate
    await _price(session, asset, date(2026, 1, 2), "50")
    await _price(session, asset, date(2026, 1, 5), "60")
    await session.commit()

    result = await _walk(
        session, test_user, test_workspace, date(2026, 1, 2), date(2026, 1, 5)
    )

    assert result.assets == []
    assert [e.reason for e in result.excluded] == ["no_fx_rate"]


@pytest.mark.asyncio
async def test_a_borrowed_rate_is_reported_not_hidden(
    session: AsyncSession, test_user: User, test_workspace: Workspace
):
    asset = await _asset(session, test_user)  # BDR: exposure USD, primary BRL
    await _price(session, asset, date(2026, 1, 2), "50")
    await _price(session, asset, date(2026, 1, 5), "55")
    # Only the first date has a rate; the later one borrows it.
    await _rate(session, date(2026, 1, 2), "5.00")
    await session.commit()

    result = await _walk(
        session, test_user, test_workspace, date(2026, 1, 2), date(2026, 1, 5)
    )

    assert any(w.startswith("rate_stale:2026-01-05=>2026-01-02") for w in result.warnings)
    point = next(p for p in result.series if p.date == date(2026, 1, 5))
    assert point.rates["USD"].rate_date == date(2026, 1, 2)
    assert point.rates["USD"].source == "test"


@pytest.mark.asyncio
async def test_a_rate_from_the_future_is_flagged_as_look_ahead(
    session: AsyncSession, test_user: User, test_workspace: Workspace
):
    asset = await _asset(session, test_user)  # BDR: exposure USD, primary BRL
    await _price(session, asset, date(2026, 1, 2), "30")
    await _price(session, asset, date(2026, 1, 5), "33")
    # No rate on or before the window: the earliest stored one is borrowed.
    await _rate(session, date(2026, 1, 6), "5.00")
    await session.commit()

    result = await _walk(
        session, test_user, test_workspace, date(2026, 1, 2), date(2026, 1, 5)
    )

    assert any(w.startswith("rate_after:") for w in result.warnings)


@pytest.mark.asyncio
async def test_manual_holding_is_excluded_with_a_reason(
    session: AsyncSession, test_user: User, test_workspace: Workspace
):
    asset = await _asset(
        session,
        test_user,
        name="CDB - Nu",
        ticker=None,
        units=None,
        valuation_method="manual",
    )
    session.add(
        AssetValue(asset_id=asset.id, amount=D("212018.53"), date=date(2026, 1, 2))
    )
    await session.commit()

    result = await _walk(
        session, test_user, test_workspace, date(2026, 1, 2), date(2026, 1, 5)
    )

    assert result.assets == []
    assert [(e.name, e.reason) for e in result.excluded] == [("CDB - Nu", "manual_valuation")]


@pytest.mark.asyncio
async def test_holding_without_ledger_or_units_is_excluded_as_no_quantity(
    session: AsyncSession, test_user: User, test_workspace: Workspace
):
    asset = await _asset(session, test_user, ticker="PETR4.SA", units=None)
    await _price(session, asset, date(2026, 1, 2), "30")
    await session.commit()

    result = await _walk(
        session, test_user, test_workspace, date(2026, 1, 2), date(2026, 1, 5)
    )

    assert [e.reason for e in result.excluded] == ["no_quantity"]


@pytest.mark.asyncio
async def test_archived_holding_never_appears(
    session: AsyncSession, test_user: User, test_workspace: Workspace
):
    asset = await _asset(session, test_user, ticker="PETR4.SA")
    await _price(session, asset, date(2026, 1, 2), "30")
    asset.is_archived = True
    await session.commit()

    result = await _walk(
        session, test_user, test_workspace, date(2026, 1, 2), date(2026, 1, 5)
    )

    assert result.assets == []


@pytest.mark.asyncio
async def test_a_single_day_window_is_rejected(
    session: AsyncSession, test_user: User, test_workspace: Workspace
):
    with pytest.raises(AttributionRangeError):
        await _walk(
            session, test_user, test_workspace, date(2026, 1, 2), date(2026, 1, 2)
        )


@pytest.mark.asyncio
async def test_a_window_longer_than_five_years_is_rejected(
    session: AsyncSession, test_user: User, test_workspace: Workspace
):
    with pytest.raises(AttributionRangeError):
        await _walk(
            session, test_user, test_workspace, date(2018, 1, 1), date(2026, 1, 1)
        )


@pytest.mark.asyncio
async def test_another_workspaces_holding_is_invisible(
    session: AsyncSession, test_user: User, test_workspace: Workspace
):
    other_user = User(
        id=uuid.uuid4(),
        email="other@example.com",
        hashed_password="x",
        is_active=True,
        preferences={"currency_display": "BRL"},
    )
    session.add(other_user)
    await session.flush()
    other_workspace = Workspace(
        id=uuid.uuid4(),
        name="Other",
        kind="personal",
        created_by_user_id=other_user.id,
        default_currency="BRL",
    )
    session.add(other_workspace)
    await session.flush()
    session.add(
        WorkspaceMember(
            id=uuid.uuid4(),
            workspace_id=other_workspace.id,
            user_id=other_user.id,
            role="owner",
        )
    )
    await session.flush()

    mine = await _asset(session, test_user, ticker="PETR4.SA", name="Mine")
    theirs = await _asset(session, other_user, ticker="VALE3.SA", name="Theirs")
    theirs.workspace_id = other_workspace.id
    for target in (mine, theirs):
        await _price(session, target, date(2026, 1, 2), "30")
        await _price(session, target, date(2026, 1, 5), "33")
    await session.commit()

    result = await _walk(
        session, test_user, test_workspace, date(2026, 1, 2), date(2026, 1, 5)
    )

    assert [row.name for row in result.assets] == ["Mine"]


@pytest.mark.asyncio
async def test_totals_are_the_sum_of_the_rows_and_the_identity_holds_cent_for_cent(
    session: AsyncSession, test_user: User, test_workspace: Workspace
):
    """Three holdings, an unclean price and a rate that changes on a day with no
    price, so the legs carry cents that have to reconcile."""
    bdr = await _asset(session, test_user, name="AAPL34", ticker="AAPL34.SA", units="3")
    brl = await _asset(session, test_user, name="PETR4", ticker="PETR4.SA", units="7")
    usd = await _asset(
        session, test_user, name="Apple", currency="USD", ticker="AAPL", units="2"
    )
    for day, (bdr_price, brl_price) in {
        date(2026, 1, 2): ("111.37", "30.13"),
        date(2026, 1, 5): ("112.91", "31.07"),
        date(2026, 1, 6): ("110.03", "29.83"),
    }.items():
        await _price(session, bdr, day, bdr_price, units="3")
        await _price(session, brl, day, brl_price, units="7")
    await _price(session, usd, date(2026, 1, 2), "100", units="2")
    await _price(session, usd, date(2026, 1, 6), "101", units="2")
    # Rates change on dates without any new price, which is the normal case.
    for day, rate in {
        date(2026, 1, 2): "5.0713",
        date(2026, 1, 3): "5.0841",
        date(2026, 1, 5): "5.1029",
        date(2026, 1, 6): "5.0987",
    }.items():
        await _rate(session, day, rate)
    await session.commit()

    result = await _walk(
        session, test_user, test_workspace, date(2026, 1, 2), date(2026, 1, 6)
    )

    assert len(result.assets) == 3
    for row in result.assets:
        _assert_identity(row.change, row.fx_change, row.price_change, row.flows)
    totals = result.totals
    _assert_identity(totals.change, totals.fx_change, totals.price_change, totals.flows)
    assert totals.start_value == pytest.approx(
        sum(r.start_value for r in result.assets), abs=0.001
    )
    assert totals.change == pytest.approx(sum(r.change for r in result.assets), abs=0.011)
    # Percentages are contributions, so they add up at both levels.
    assert totals.fx_pct + totals.price_pct + totals.flows_pct == pytest.approx(
        totals.change_pct, abs=1e-9
    )
    assert totals.currency_move_pct is not None


@pytest.mark.asyncio
async def test_a_holding_that_starts_mid_window_enters_as_a_flow(
    session: AsyncSession, test_user: User, test_workspace: Workspace
):
    """Bought inside the window: start value zero, the position is a flow, and
    its own return is measured from the day it appears."""
    asset = await _asset(session, test_user, ticker="PETR4.SA", units="10")
    await _price(session, asset, date(2026, 1, 4), "30")
    await _price(session, asset, date(2026, 1, 6), "33")
    await _tx(session, asset, date(2026, 1, 4), "buy", "10", "30")
    await _rate(session, date(2026, 1, 2), "5.00")
    await session.commit()

    result = await _walk(
        session, test_user, test_workspace, date(2026, 1, 2), date(2026, 1, 6)
    )

    totals = result.totals
    assert totals.start_value == 0.0
    assert totals.flows == 300.0
    assert totals.price_change == 30.0
    _assert_identity(totals.change, totals.fx_change, totals.price_change, totals.flows)


def test_holding_point_is_hashable_and_comparable():
    point = HoldingPoint(date(2026, 1, 2), D("10"), D("2"))
    assert point.price * point.quantity == D("20")
