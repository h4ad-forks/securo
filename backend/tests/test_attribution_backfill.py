"""Tests for the price and FX backfill that feeds attribution.

Two properties matter more than the numbers: the run is idempotent, and it never
replaces a row the live sync wrote. Both are asserted here, along with the
provider-side bits that make the run cheap (bulk history, one request per
range).
"""

import uuid
from datetime import date
from decimal import Decimal
from typing import cast

import httpx
import pytest
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.asset import Asset
from app.models.asset_transaction import AssetTransaction
from app.models.asset_value import AssetValue
from app.models.fx_rate import FxRate
from app.models.user import User
from app.providers.fx_history import (
    BcbPtaxProvider,
    FxHistoryError,
    FxHistoryProvider,
)
from app.providers.market_price import (
    MarketPriceProvider,
    MarketSymbolMatch,
    MarketSymbolQuote,
    YFinanceProvider,
)
from app.services.attribution_backfill_service import backfill_fx, backfill_quotes

D = Decimal


class FakeMarketProvider(MarketPriceProvider):
    name = "fake"

    def __init__(self, history: dict[str, list[tuple[date, Decimal]]]) -> None:
        self.history = history
        self.calls: list[tuple[list[str], date, date]] = []

    async def search(self, query: str, limit: int = 20) -> list[MarketSymbolMatch]:
        return []

    async def get_quote(self, symbol: str) -> MarketSymbolQuote | None:
        return None

    async def get_history(self, symbols, start, end):
        self.calls.append((list(symbols), start, end))
        return {s: self.history.get(s, []) for s in symbols}


class FakeFxProvider(FxHistoryProvider):
    name = "fake-ptax"

    def __init__(self, history: dict[str, dict[date, Decimal]], fail: set[str] | None = None):
        self.history = history
        self.fail = fail or set()
        self.calls: list[tuple[str, date, date]] = []

    async def fetch_currency_history(self, currency, start, end):
        self.calls.append((currency, start, end))
        if currency in self.fail:
            raise FxHistoryError("boom")
        return {
            day: rate
            for day, rate in self.history.get(currency, {}).items()
            if start <= day <= end
        }


async def _asset(
    session: AsyncSession,
    user: User,
    *,
    name: str = "AAPL34",
    ticker: str = "AAPL34.SA",
    units: str | None = "10",
    purchase_date: date | None = None,
) -> Asset:
    asset = Asset(
        id=uuid.uuid4(),
        user_id=user.id,
        name=name,
        type="investment",
        currency="BRL",
        units=D(units) if units is not None else None,
        valuation_method="market_price",
        ticker=ticker,
        purchase_date=purchase_date,
        position=0,
    )
    session.add(asset)
    await session.flush()
    return asset


# ─── quotes ─────────────────────────────────────────────────────────────────


@pytest.mark.asyncio
async def test_quotes_are_written_with_the_quantity_of_each_day(
    session: AsyncSession, test_user: User
):
    asset = await _asset(session, test_user)
    session.add(
        AssetTransaction(
            asset_id=asset.id,
            workspace_id=asset.workspace_id,
            kind="buy",
            quantity=D("10"),
            price=D("50"),
            date=date(2026, 1, 3),
        )
    )
    await session.commit()

    provider = FakeMarketProvider(
        {
            "AAPL34.SA": [
                (date(2026, 1, 2), D("50")),
                (date(2026, 1, 3), D("51")),
                (date(2026, 1, 5), D("52")),
            ]
        }
    )
    result = await backfill_quotes(
        session, provider, start=date(2026, 1, 1), end=date(2026, 1, 6)
    )

    # One bulk call for every symbol, not one per day.
    assert provider.calls == [(["AAPL34.SA"], date(2026, 1, 1), date(2026, 1, 6))]
    # The day before the buy holds nothing, so it is not worth a row.
    assert result.inserted == 2
    rows = (
        await session.execute(
            select(AssetValue).where(AssetValue.asset_id == asset.id).order_by(AssetValue.date)
        )
    ).scalars().all()
    assert [(r.date, r.price, r.amount, r.source) for r in rows] == [
        (date(2026, 1, 3), D("51.000000"), D("510.000000"), "backfill"),
        (date(2026, 1, 5), D("52.000000"), D("520.000000"), "backfill"),
    ]


@pytest.mark.asyncio
async def test_quotes_never_replace_a_live_row_and_are_idempotent(
    session: AsyncSession, test_user: User
):
    asset = await _asset(session, test_user)
    session.add(
        AssetValue(
            asset_id=asset.id,
            workspace_id=asset.workspace_id,
            date=date(2026, 1, 2),
            price=D("49"),
            amount=D("490"),
            source="sync",
        )
    )
    await session.commit()

    provider = FakeMarketProvider(
        {"AAPL34.SA": [(date(2026, 1, 2), D("50")), (date(2026, 1, 5), D("52"))]}
    )
    first = await backfill_quotes(
        session, provider, start=date(2026, 1, 1), end=date(2026, 1, 6)
    )
    # The sync row wins even though the fetched close is different.
    assert (first.inserted, first.updated, first.kept) == (1, 0, 1)

    second = await backfill_quotes(
        session, provider, start=date(2026, 1, 1), end=date(2026, 1, 6)
    )
    assert (second.inserted, second.updated) == (0, 0)

    live = (
        await session.execute(
            select(AssetValue).where(
                AssetValue.asset_id == asset.id, AssetValue.date == date(2026, 1, 2)
            )
        )
    ).scalars().one()
    assert live.price == D("49")
    assert live.source == "sync"


@pytest.mark.asyncio
async def test_dry_run_writes_nothing(session: AsyncSession, test_user: User):
    await _asset(session, test_user)
    provider = FakeMarketProvider({"AAPL34.SA": [(date(2026, 1, 2), D("50"))]})
    result = await backfill_quotes(
        session, provider, start=date(2026, 1, 1), end=date(2026, 1, 6), dry_run=True
    )

    assert result.inserted == 1
    assert (await session.execute(select(AssetValue))).scalars().all() == []


@pytest.mark.asyncio
async def test_a_purchase_date_trims_the_window_per_holding(
    session: AsyncSession, test_user: User
):
    await _asset(session, test_user, purchase_date=date(2026, 1, 5))
    provider = FakeMarketProvider(
        {"AAPL34.SA": [(date(2026, 1, 2), D("50")), (date(2026, 1, 5), D("52"))]}
    )
    result = await backfill_quotes(
        session, provider, start=date(2026, 1, 1), end=date(2026, 1, 6)
    )

    assert result.inserted == 1
    rows = (await session.execute(select(AssetValue))).scalars().all()
    assert [r.date for r in rows] == [date(2026, 1, 5)]


@pytest.mark.asyncio
async def test_a_symbol_without_history_is_reported_not_fatal(
    session: AsyncSession, test_user: User
):
    await _asset(session, test_user, name="Delisted", ticker="GONE34.SA")
    provider = FakeMarketProvider({})
    result = await backfill_quotes(
        session, provider, start=date(2026, 1, 1), end=date(2026, 1, 6)
    )

    assert result.empty_symbols == ["GONE34.SA"]
    assert result.inserted == 0


def test_the_abstract_provider_refuses_history():
    import asyncio

    class Bare(MarketPriceProvider):
        name = "bare"

        async def search(self, query, limit=20):
            return []

        async def get_quote(self, symbol):
            return None

    with pytest.raises(NotImplementedError):
        asyncio.run(Bare().get_history(["AAPL"], date(2026, 1, 1), date(2026, 1, 2)))


@pytest.mark.asyncio
async def test_yfinance_history_chunks_and_merges():
    calls: list[list[str]] = []

    class Stub(YFinanceProvider):
        _HISTORY_CHUNK_SIZE = 2
        _HISTORY_PAUSE_SECONDS = 0

        @staticmethod
        def _download_history_sync(symbols, start, end):
            calls.append(list(symbols))
            return {s: [(date(2026, 1, 2), D("10"))] for s in symbols}

    provider = Stub()
    result = await provider.get_history(
        ["A", "B", "C"], date(2026, 1, 1), date(2026, 1, 3)
    )

    assert calls == [["A", "B"], ["C"]]
    assert result == {
        "A": [(date(2026, 1, 2), D("10"))],
        "B": [(date(2026, 1, 2), D("10"))],
        "C": [(date(2026, 1, 2), D("10"))],
    }


# ─── fx ─────────────────────────────────────────────────────────────────────


@pytest.mark.asyncio
async def test_fx_inserts_only_the_missing_dates(session: AsyncSession, test_user: User):
    session.add(
        FxRate(
            base_currency="USD",
            quote_currency="BRL",
            date=date(2026, 1, 2),
            rate=D("5.00"),
            source="openexchangerates",
        )
    )
    await session.commit()

    provider = FakeFxProvider(
        {
            "BRL": {
                date(2026, 1, 2): D("5.10"),
                date(2026, 1, 3): D("5.20"),
            }
        }
    )
    result = await backfill_fx(
        session, provider, currencies=["BRL"], start=date(2026, 1, 1), end=date(2026, 1, 5)
    )

    assert (result.inserted, result.kept, result.updated) == (1, 1, 0)
    rows = (
        await session.execute(select(FxRate).order_by(FxRate.date))
    ).scalars().all()
    assert [(r.date, r.rate, r.source) for r in rows] == [
        (date(2026, 1, 2), D("5.00"), "openexchangerates"),
        (date(2026, 1, 3), D("5.20"), "fake-ptax"),
    ]


@pytest.mark.asyncio
async def test_fx_overwrite_replaces_an_existing_row(session: AsyncSession, test_user: User):
    session.add(
        FxRate(
            base_currency="USD",
            quote_currency="BRL",
            date=date(2026, 1, 2),
            rate=D("5.00"),
            source="openexchangerates",
        )
    )
    await session.commit()

    provider = FakeFxProvider({"BRL": {date(2026, 1, 2): D("5.10")}})
    result = await backfill_fx(
        session,
        provider,
        currencies=["BRL"],
        start=date(2026, 1, 2),
        end=date(2026, 1, 2),
        overwrite=True,
    )

    assert result.updated == 1
    row = (await session.execute(select(FxRate))).scalars().one()
    assert (row.rate, row.source) == (D("5.10"), "fake-ptax")


@pytest.mark.asyncio
async def test_fx_reports_a_currency_the_source_cannot_answer(
    session: AsyncSession, test_user: User
):
    provider = FakeFxProvider({"BRL": {date(2026, 1, 2): D("5.10")}}, fail={"EUR"})
    result = await backfill_fx(
        session,
        provider,
        currencies=["BRL", "EUR", "USD"],
        start=date(2026, 1, 2),
        end=date(2026, 1, 2),
    )

    assert result.currencies == ["BRL", "EUR"]  # USD is implicit
    assert result.missing == ["EUR"]
    assert result.inserted == 1


@pytest.mark.asyncio
async def test_bcb_ptax_parses_its_own_date_format():
    seen: dict = {}

    def handler(request: httpx.Request) -> httpx.Response:
        seen["params"] = dict(request.url.params)
        return httpx.Response(
            200,
            json=[
                {"data": "02/01/2026", "valor": "5.12340000"},
                {"data": "05/01/2026", "valor": "5.23450000"},
            ],
        )

    transport = httpx.MockTransport(handler)
    async with httpx.AsyncClient(transport=transport) as client:
        provider = BcbPtaxProvider(client=client)
        rates = await provider.fetch_currency_history(
            "BRL", date(2026, 1, 1), date(2026, 1, 6)
        )

    assert rates == {date(2026, 1, 2): D("5.1234"), date(2026, 1, 5): D("5.2345")}
    assert seen["params"]["dataInicial"] == "01/01/2026"
    assert seen["params"]["dataFinal"] == "06/01/2026"


@pytest.mark.asyncio
async def test_bcb_ptax_answers_nothing_for_a_currency_it_does_not_publish():
    async with httpx.AsyncClient(transport=httpx.MockTransport(lambda r: httpx.Response(500))) as client:
        provider = BcbPtaxProvider(client=client)
        assert await provider.fetch_currency_history("EUR", date(2026, 1, 1), date(2026, 1, 2)) == {}


@pytest.mark.asyncio
async def test_bcb_ptax_treats_304_as_nothing_new():
    """BCB answers 304 with no body for a range whose last day has no rate yet.

    Every range ending today hits this before PTAX is published, so it has to
    read as "no new rows", never as a failed request.
    """
    async with httpx.AsyncClient(
        transport=httpx.MockTransport(lambda r: httpx.Response(304))
    ) as client:
        provider = BcbPtaxProvider(client=client)
        assert await provider.fetch_currency_history("BRL", date(2026, 1, 1), date(2026, 1, 2)) == {}


@pytest.mark.asyncio
async def test_bcb_ptax_wraps_a_transport_failure():
    def handler(request: httpx.Request) -> httpx.Response:
        raise httpx.ConnectError("no route")

    async with httpx.AsyncClient(transport=httpx.MockTransport(handler)) as client:
        provider = BcbPtaxProvider(client=client)
        with pytest.raises(FxHistoryError):
            await provider.fetch_currency_history("BRL", date(2026, 1, 1), date(2026, 1, 6))


@pytest.mark.asyncio
async def test_the_composite_provider_routes_history_around_tesouro():
    """The live path is the composite provider, not YFinanceProvider: the
    backfill has to reach Yahoo through it, and a Tesouro bond has no history
    endpoint at all."""
    from app.providers.market_price import CompositeMarketPriceProvider

    calls: list[list[str]] = []

    class Stub:
        async def get_history(self, symbols, start, end):
            calls.append(list(symbols))
            return {s: [(date(2026, 1, 2), D("10"))] for s in symbols}

    provider = CompositeMarketPriceProvider(default_provider=cast(MarketPriceProvider, Stub()))
    result = await provider.get_history(
        ["AAPL34.SA", "TD:SELIC2031"], date(2026, 1, 1), date(2026, 1, 3)
    )

    assert calls == [["AAPL34.SA"]]
    assert result["AAPL34.SA"] == [(date(2026, 1, 2), D("10"))]
    assert result["TD:SELIC2031"] == []
