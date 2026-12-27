"""FX vs price attribution for holdings.

Answers the question "the dollar moved, so why did my holdings not move with
it?" by splitting each holding's value change, expressed in the primary
currency, into three legs:

- **price**: the asset's own move, measured in its *exposure* currency
- **FX**: the move of that exposure currency against the primary currency
- **flows**: buys and sells, which are not return

The split is an exact daily walk, not a start-vs-end ratio:

    V(t) - V(t-1) = q(t-1) * P(t-1) * (R(t) - R(t-1))     # fx
                  + q(t-1) * (P(t) - P(t-1)) * R(t)       # price
                  + (q(t) - q(t-1)) * P(t) * R(t)         # flow

with ``V(t) = q(t) * P(t) * R(t)``, ``P`` the per-share price in the exposure
currency and ``R`` the exposure-to-primary rate. Summed over a window the three
legs equal the total change to the cent, even when the quantity changes: a buy
two days before the end is a flow, not a currency gain.

Start-vs-end attribution (``units * (FX1/FX0 - 1)``) is what the throwaway
prototype in ``~/scratch/bdr-vs-dollar`` shows, and it is wrong as soon as the
holding changes. The difference between the two is the cross term, which the
walk allocates day by day.

A BDR makes the exposure-currency step necessary. It is stored as a BRL asset,
so the usual conversion path is an identity for it and the currency leg
vanishes. ``resolve_exposure_currency`` recognises ``XXXX34``/``XXXX35``
tickers and treats them as USD exposure, so ``P_expo = P_brl / R`` is the ADR
price in dollars and the FX leg is the actual BRL/USD move.

Only stored data is read: ``asset_values.price`` for the price history,
``asset_transactions`` for the quantity path, and ``fx_rates`` for the rates.
Nothing here calls a market or FX provider, so a page load costs no HTTP calls.
"""

import bisect
import logging
import re
import uuid
from dataclasses import dataclass
from datetime import date, timedelta
from decimal import ROUND_HALF_UP, Decimal
from typing import Optional, Sequence

from sqlalchemy import asc, desc, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import get_settings
from app.models.asset import Asset
from app.models.asset_transaction import AssetTransaction
from app.models.asset_value import AssetValue
from app.models.fx_rate import FxRate
from app.models.user import User
from app.schemas.attribution import (
    AttributionPoint,
    AttributionRate,
    AttributionResponse,
    AttributionRow,
    AttributionTotals,
    ExcludedAsset,
)
from app.services.asset_service import TxRecord, ValueRecord

logger = logging.getLogger(__name__)

#: Attribution is a chart, not an archive. Five years keeps the walk bounded
#: (about 1,800 dates) while covering every holding this was built for.
MAX_RANGE_DAYS = 365 * 5

#: A B3 BDR receipt carries the 34 (non-sponsored) or 35 (sponsored) suffix;
#: `ticker` stores the Yahoo symbol, so the exchange suffix is optional. The
#: four-character root may contain a digit, which is how B3 names a receipt
#: whose underlying collides with a local ticker: M1TA34 for Meta. Excluding
#: digits there silently zeroed the currency leg for exactly that holding.
_BDR_TICKER = re.compile(r"^[A-Z0-9]{4}3[45](\.[A-Z]+)?$")

MONEY = Decimal("0.01")
_ONE = Decimal("1")

#: How many stale-rate warnings to spell out before summarising the rest.
MAX_RATE_WARNINGS = 10


class AttributionRangeError(ValueError):
    """The requested window cannot be attributed. The API turns it into a 422."""


def _dec(value: object) -> Decimal:
    return value if isinstance(value, Decimal) else Decimal(str(value))


def resolve_exposure_currency(asset: Asset) -> str:
    """The currency the holding is economically exposed to.

    Resolution order:

    1. ``external_metadata["attribution_currency"]``, a manual override that
       costs no migration because the column is JSON.
    2. A non-sponsored/sponsored BDR receipt: a BRL investment whose ticker is
       ``XXXX34``/``XXXX35`` (optionally with the exchange suffix) is exposed to
       USD. B3 requires those suffixes, so no configuration is needed for the
       common case.
    3. The asset's own currency.
    """
    metadata = asset.external_metadata or {}
    override = metadata.get("attribution_currency") if isinstance(metadata, dict) else None
    if isinstance(override, str) and len(override.strip()) == 3:
        return override.strip().upper()
    ticker = (asset.ticker or "").strip().upper()
    if (
        asset.currency == "BRL"
        and asset.type == "investment"
        and ticker
        and _BDR_TICKER.match(ticker)
    ):
        return "USD"
    return asset.currency


# ---------------------------------------------------------------------------
# Price and quantity history
# ---------------------------------------------------------------------------


@dataclass(frozen=True)
class HoldingPoint:
    """A holding's per-share price and quantity on one date."""

    date: date
    price: Decimal  # native (asset) currency, per share
    quantity: Decimal


def build_price_quantity_series(
    value_rows: Sequence[ValueRecord],
    txs: Sequence[TxRecord],
    *,
    units: Optional[Decimal] = None,
    sell_date: Optional[date] = None,
    sell_price: Optional[Decimal] = None,
) -> list[HoldingPoint]:
    """Rebuild ``(date, price, quantity)`` from stored values and the ledger.

    Mirrors ``asset_service.build_market_value_series`` where it matters, so the
    two never disagree about the same holding:

    - the date axis is the union of the price dates and the trade dates, because
      a quantity change has to land on the date it happened;
    - duplicate dates resolve last-write-wins;
    - rows whose ``price`` is NULL (manual anchors, ``purchase_backfill`` rows
      that only carry an ``amount``) are skipped, never read as a per-share
      price or as a value;
    - the price is filled forward from the most recent real quote.

    The quantity path comes from the ledger when the holding has one. A holding
    with no ledger keeps ``units`` constant, which is how the app stores a
    position that was added without buys.

    A position liquidated through ``sell_date``/``sell_price`` with no ledger
    row gets a synthetic exit: the price on ``sell_date`` becomes the implied
    per-share sale price (``sell_price`` is the total proceeds), and the
    quantity drops to zero afterwards. Without that, the value would just stop
    and the identity would break for the asset.
    """
    # Last-write-wins on duplicate dates, which matches the reader.
    price_by_date: dict[date, Decimal] = {}
    for row_date, _amount, price in sorted(value_rows, key=lambda r: r[0]):
        if price is not None:
            price_by_date[row_date] = _dec(price)

    if not price_by_date:
        return []

    has_ledger = bool(txs)
    if not has_ledger and (units is None or _dec(units) <= 0):
        return []
    constant_units = _dec(units) if units is not None else Decimal("0")

    delta: dict[date, Decimal] = {}
    if has_ledger:
        for tx_date, kind, quantity, _price in txs:
            signed = _dec(quantity) if kind == "buy" else -_dec(quantity)
            delta[tx_date] = delta.get(tx_date, Decimal("0")) + signed

    points: list[HoldingPoint] = []
    quantity = Decimal("0")
    last_price: Optional[Decimal] = None
    axis = set(price_by_date) | set(delta)
    if not has_ledger and sell_date is not None:
        # The exit itself and the day after it: the day of the sale still holds
        # the value (what was received), and the position is gone the day after.
        axis.add(sell_date)
        axis.add(sell_date + timedelta(days=1))
    for current in sorted(axis):
        if has_ledger:
            quantity += delta.get(current, Decimal("0"))
        else:
            quantity = constant_units
            if sell_date is not None and current > sell_date:
                quantity = Decimal("0")

        if current in price_by_date:
            last_price = price_by_date[current]

        if (
            not has_ledger
            and sell_price is not None
            and sell_date is not None
            and current == sell_date
            and quantity > 0
        ):
            # `sell_price` is the total proceeds, so this is the implied
            # per-share exit price. Folding it into the price keeps the value
            # on sell_date equal to what was actually received.
            last_price = _dec(sell_price) / quantity

        if last_price is None:
            # A trade before any recorded price: nothing to value it with yet.
            continue
        points.append(
            HoldingPoint(
                date=current,
                price=last_price,
                quantity=quantity if quantity > 0 else Decimal("0"),
            )
        )
    return points


class HoldingSeries:
    """A :class:`HoldingPoint` list indexed for fill-forward lookups."""

    def __init__(self, points: Sequence[HoldingPoint]) -> None:
        self.points = list(points)
        self._dates = [p.date for p in self.points]

    def __bool__(self) -> bool:
        return bool(self.points)

    def at(self, when: date) -> Optional[HoldingPoint]:
        """The point in effect on ``when`` (most recent one at or before it)."""
        index = bisect.bisect_right(self._dates, when) - 1
        if index < 0:
            return None
        return self.points[index]


# ---------------------------------------------------------------------------
# Rates
# ---------------------------------------------------------------------------


@dataclass(frozen=True)
class _Rate:
    value: Decimal
    rate_date: date
    source: Optional[str]


class _CurrencyRates:
    """USD-based rate history for one currency, with the service's fallbacks."""

    def __init__(self, rows: Sequence[tuple[date, Decimal, Optional[str]]]) -> None:
        ordered = sorted(rows, key=lambda r: r[0])
        self._dates = [r[0] for r in ordered]
        self._values = [_dec(r[1]) for r in ordered]
        self._sources = [r[2] for r in ordered]

    @property
    def publish_dates(self) -> Sequence[date]:
        """The dates this currency actually has a stored rate on."""
        return self._dates

    def at(self, when: date) -> Optional[_Rate]:
        """Exact date, then the closest prior date, then the closest next one.

        The fallbacks are the same ones ``fx_rate_service._get_closest_rate``
        applies. The returned ``rate_date`` is what lets the caller say so
        instead of hiding it: a date before every stored row borrows a future
        rate, which is look-ahead bias.
        """
        index = bisect.bisect_right(self._dates, when) - 1
        if index >= 0:
            return _Rate(self._values[index], self._dates[index], self._sources[index])
        if self._dates:
            return _Rate(self._values[0], self._dates[0], self._sources[0])
        return None


async def _load_currency_rates(
    session: AsyncSession,
    currencies: Sequence[str],
    date_from: date,
    date_to: date,
) -> dict[str, _CurrencyRates]:
    """Batch-load every USD pair the window needs: one query per currency.

    Not one query per date, and never a provider call: ``_resolve_rate`` with
    its default ``allow_fetch=True`` would run ``sync_rates`` (an HTTP call plus
    a commit) for every missing date on a chart read.
    """
    loaded: dict[str, _CurrencyRates] = {}
    for currency in sorted({c.strip().upper() for c in currencies if c}):
        if currency == "USD":
            continue
        rows = list(
            (
                await session.execute(
                    select(FxRate.date, FxRate.rate, FxRate.source)
                    .where(
                        FxRate.base_currency == "USD",
                        FxRate.quote_currency == currency,
                        FxRate.date >= date_from,
                        FxRate.date <= date_to,
                    )
                    .order_by(asc(FxRate.date))
                )
            ).all()
        )
        prior = (
            await session.execute(
                select(FxRate.date, FxRate.rate, FxRate.source)
                .where(
                    FxRate.base_currency == "USD",
                    FxRate.quote_currency == currency,
                    FxRate.date < date_from,
                )
                .order_by(desc(FxRate.date))
                .limit(1)
            )
        ).first()
        if prior is not None:
            rows.insert(0, prior)
        elif not rows:
            # Nothing on or before the window: one look-ahead row is all the
            # fallback can offer, and the warnings will flag it.
            following = (
                await session.execute(
                    select(FxRate.date, FxRate.rate, FxRate.source)
                    .where(
                        FxRate.base_currency == "USD",
                        FxRate.quote_currency == currency,
                        FxRate.date > date_to,
                    )
                    .order_by(asc(FxRate.date))
                    .limit(1)
                )
            ).first()
            if following is not None:
                rows.append(following)
        loaded[currency] = _CurrencyRates(
            [(d, _dec(rate), source) for d, rate, source in rows]
        )
    return loaded


def _usd_leg(rates: dict[str, _CurrencyRates], currency: str, when: date) -> Optional[_Rate]:
    if currency == "USD":
        return _Rate(_ONE, when, None)
    series = rates.get(currency)
    return series.at(when) if series else None


def _pair_rate(
    rates: dict[str, _CurrencyRates],
    base: str,
    quote: str,
    when: date,
) -> Optional[_Rate]:
    """Rate from ``base`` to ``quote`` on ``when``, crossed through USD.

    ``rate_date`` is the staler of the two legs so a borrowed rate is visible,
    and ``source`` is the quote currency's writer, which is the one that moved
    the pair for a BRL primary currency with a USD exposure.
    """
    if base == quote:
        return _Rate(_ONE, when, None)
    from_leg = _usd_leg(rates, base, when)
    to_leg = _usd_leg(rates, quote, when)
    if from_leg is None or to_leg is None or from_leg.value == 0:
        return None
    # A USD leg is 1 by definition and its "publication date" is the request
    # date, so including it in the min() would hide the other leg's staleness.
    if base == "USD":
        rate_date = to_leg.rate_date
    elif quote == "USD":
        rate_date = from_leg.rate_date
    else:
        rate_date = min(from_leg.rate_date, to_leg.rate_date)
    return _Rate(to_leg.value / from_leg.value, rate_date, to_leg.source)


# ---------------------------------------------------------------------------
# Money helpers
# ---------------------------------------------------------------------------


def _quantize(value: Decimal) -> Decimal:
    return value.quantize(MONEY, rounding=ROUND_HALF_UP)


def _split_rounding(
    change: Decimal, fx: Decimal, price: Decimal, flows: Decimal
) -> tuple[Decimal, Decimal, Decimal, Decimal]:
    """Round four legs to cents while keeping ``change == fx + price + flows``.

    The unrounded legs already add up exactly (the walk telescopes), so any
    mismatch here is pure cent rounding. The largest leg absorbs it, which keeps
    a zero-flow window reporting ``flows = 0.00`` instead of a phantom cent.
    """
    rounded = {
        "change": _quantize(change),
        "fx": _quantize(fx),
        "price": _quantize(price),
        "flows": _quantize(flows),
    }
    residual = rounded["change"] - (rounded["fx"] + rounded["price"] + rounded["flows"])
    if residual:
        key = max(("fx", "price", "flows"), key=lambda k: (abs(rounded[k]), k))
        rounded[key] += residual
    return rounded["change"], rounded["fx"], rounded["price"], rounded["flows"]


def _pct(part: Decimal, base: Decimal) -> float:
    if base == 0:
        return 0.0
    return float(part / base)


def _stale_warnings(stale: list[tuple[date, date]]) -> list[str]:
    """Rate-borrowing warnings, bounded so a long window cannot flood them."""
    unique = sorted(set(stale))
    rendered: list[str] = []
    for when, rate_date in unique[:MAX_RATE_WARNINGS]:
        direction = "rate_stale" if rate_date < when else "rate_after"
        rendered.append(f"{direction}:{when.isoformat()}=>{rate_date.isoformat()}")
    extra = len(unique) - MAX_RATE_WARNINGS
    if extra > 0:
        rendered.append(f"rate_stale:+{extra} more")
    return rendered


# ---------------------------------------------------------------------------
# Orchestration
# ---------------------------------------------------------------------------


@dataclass
class _WalkPoint:
    when: date
    quantity: Decimal
    p_expo: Decimal
    rate: Decimal
    rate_info: Optional[_Rate]


async def get_attribution(
    session: AsyncSession,
    workspace_id: uuid.UUID,
    user_id: Optional[uuid.UUID],
    *,
    date_from: date,
    date_to: date,
    asset_ids: Optional[Sequence[uuid.UUID]] = None,
    group_id: Optional[uuid.UUID] = None,
    primary_currency: Optional[str] = None,
) -> AttributionResponse:
    """Split the portfolio's change over ``[date_from, date_to]`` into legs."""
    if date_from >= date_to:
        raise AttributionRangeError(
            "The start date must be before the end date; a single day has no "
            "change to attribute."
        )
    if (date_to - date_from).days > MAX_RANGE_DAYS:
        raise AttributionRangeError(
            f"The window is longer than {MAX_RANGE_DAYS // 365} years."
        )

    user = await session.get(User, user_id) if user_id is not None else None
    primary = (
        primary_currency
        or (user.primary_currency if user else None)
        or get_settings().default_currency
    ).strip().upper()

    query = select(Asset).where(
        Asset.workspace_id == workspace_id,
        Asset.is_archived == False,  # noqa: E712 - SQLAlchemy expression
    )
    if asset_ids:
        query = query.where(Asset.id.in_(list(asset_ids)))
    if group_id is not None:
        query = query.where(Asset.group_id == group_id)
    assets = list(
        (await session.execute(query.order_by(Asset.position, Asset.name))).scalars().all()
    )
    # A position sold before the window has nothing to attribute; one sold
    # inside it still contributes its pre-sale history plus the exit flow.
    assets = [a for a in assets if a.sell_date is None or a.sell_date >= date_from]

    excluded: list[ExcludedAsset] = []
    if not assets:
        return _empty_response(primary, date_from, date_to, excluded)

    values_by_asset, txs_by_asset = await _load_history(session, assets, date_to)

    holdings: list[tuple[Asset, str, HoldingSeries]] = []
    for asset in assets:
        series = HoldingSeries(
            build_price_quantity_series(
                values_by_asset.get(asset.id, []),
                txs_by_asset.get(asset.id, []),
                units=asset.units,
                sell_date=asset.sell_date,
                sell_price=asset.sell_price,
            )
        )
        if not series:
            rows = values_by_asset.get(asset.id, [])
            has_price = any(price is not None for _d, _a, price in rows)
            excluded.append(
                ExcludedAsset(
                    asset_id=asset.id,
                    name=asset.name,
                    reason="manual_valuation" if not has_price else "no_quantity",
                )
            )
            continue
        first = series.points[0]
        if first.date > date_from and _quantity_at(asset, txs_by_asset.get(asset.id), date_from) > 0:
            # Held during the window but with no price to value it: the backfill
            # script is what closes this, so say it instead of guessing.
            excluded.append(
                ExcludedAsset(asset_id=asset.id, name=asset.name, reason="no_history")
            )
            continue
        holdings.append((asset, resolve_exposure_currency(asset), series))

    if not holdings:
        return _empty_response(primary, date_from, date_to, excluded)

    currencies = {primary}
    for asset, exposure, _series in holdings:
        currencies.add(asset.currency)
        currencies.add(exposure)
    rates = await _load_currency_rates(session, sorted(currencies), date_from, date_to)

    walk_dates = _walk_dates(holdings, rates, date_from, date_to, primary)

    series_totals: dict[date, dict[str, Decimal]] = {
        d: {"value": Decimal("0"), "const_fx": Decimal("0"), "const_price": Decimal("0")}
        for d in walk_dates
    }
    series_rates: dict[date, dict[str, _Rate]] = {d: {} for d in walk_dates}
    stale: list[tuple[date, date]] = []
    rows: list[AttributionRow] = []

    for asset, exposure, holding in holdings:
        walked = _walk_holding(asset, exposure, holding, rates, walk_dates, primary)
        if walked is None:
            excluded.append(
                ExcludedAsset(asset_id=asset.id, name=asset.name, reason="no_fx_rate")
            )
            continue
        points, totals = walked

        for point in points:
            bucket = series_totals[point.when]
            if point.rate_info is not None:
                series_rates[point.when][exposure] = point.rate_info
                if point.rate_info.rate_date != point.when:
                    stale.append((point.when, point.rate_info.rate_date))
            if point.quantity == 0:
                continue
            frozen = totals["frozen"]
            bucket["value"] += point.quantity * point.p_expo * point.rate
            bucket["const_fx"] += point.quantity * point.p_expo * frozen["rate"]
            bucket["const_price"] += point.quantity * frozen["p_expo"] * point.rate

        rows.append(
            AttributionRow(
                asset_id=asset.id,
                name=asset.name,
                ticker=asset.ticker,
                exposure_currency=exposure,
                start_price=float(totals["start_price"]),
                end_price=float(totals["end_price"]),
                start_value=float(totals["start_value"]),
                end_value=float(totals["end_value"]),
                change=float(totals["change"]),
                change_pct=_pct(totals["change"], totals["start_value"]),
                fx_change=float(totals["fx"]),
                fx_pct=_pct(totals["fx"], totals["start_value"]),
                price_change=float(totals["price"]),
                price_pct=_pct(totals["price"], totals["start_value"]),
                flows=float(totals["flows"]),
                flows_pct=_pct(totals["flows"], totals["start_value"]),
            )
        )

    series = [
        AttributionPoint(
            date=d,
            value=float(_quantize(series_totals[d]["value"])),
            value_const_fx=float(_quantize(series_totals[d]["const_fx"])),
            value_const_price=float(_quantize(series_totals[d]["const_price"])),
            rates={
                currency: AttributionRate(
                    rate=float(rate.value),
                    rate_date=rate.rate_date,
                    source=rate.source,
                )
                for currency, rate in sorted(series_rates[d].items())
            },
        )
        for d in walk_dates
    ]

    totals = _build_totals(rows)
    totals.currency_move_pct = _currency_move(rates, primary, date_from, date_to)

    return AttributionResponse(
        from_=date_from,
        to=date_to,
        currency=primary,
        totals=totals,
        series=series,
        assets=rows,
        excluded=excluded,
        warnings=_stale_warnings(stale),
    )


def _quantity_at(
    asset: Asset,
    txs: Optional[Sequence[TxRecord]],
    when: date,
) -> Decimal:
    """Quantity held on ``when``, from the ledger or from ``units``."""
    if not txs:
        return _dec(asset.units) if asset.units is not None else Decimal("0")
    total = Decimal("0")
    for tx_date, kind, quantity, _price in txs:
        if tx_date <= when:
            signed = _dec(quantity) if kind == "buy" else -_dec(quantity)
            total += signed
    return total


async def _load_history(
    session: AsyncSession,
    assets: Sequence[Asset],
    date_to: date,
) -> tuple[dict[uuid.UUID, list[ValueRecord]], dict[uuid.UUID, list[TxRecord]]]:
    """Bulk-load prices and the ledger for every holding, in two queries."""
    ids = [a.id for a in assets]
    value_rows = (
        await session.execute(
            select(
                AssetValue.asset_id,
                AssetValue.date,
                AssetValue.amount,
                AssetValue.price,
            )
            .where(AssetValue.asset_id.in_(ids), AssetValue.date <= date_to)
            .order_by(AssetValue.asset_id, AssetValue.date, AssetValue.id)
        )
    ).all()
    values: dict[uuid.UUID, list[ValueRecord]] = {a.id: [] for a in assets}
    for asset_id, when, amount, price in value_rows:
        values.setdefault(asset_id, []).append(
            (when, _dec(amount), _dec(price) if price is not None else None)
        )

    tx_rows = (
        await session.execute(
            select(
                AssetTransaction.asset_id,
                AssetTransaction.date,
                AssetTransaction.kind,
                AssetTransaction.quantity,
                AssetTransaction.price,
            )
            .where(AssetTransaction.asset_id.in_(ids), AssetTransaction.date <= date_to)
            .order_by(AssetTransaction.asset_id, AssetTransaction.date, AssetTransaction.created_at)
        )
    ).all()
    txs: dict[uuid.UUID, list[TxRecord]] = {a.id: [] for a in assets}
    for asset_id, when, kind, quantity, price in tx_rows:
        txs.setdefault(asset_id, []).append(
            (when, kind, _dec(quantity), _dec(price) if price is not None else None)
        )
    return values, txs


def _walk_dates(
    holdings: Sequence[tuple[Asset, str, HoldingSeries]],
    rates: dict[str, _CurrencyRates],
    date_from: date,
    date_to: date,
    primary: str,
) -> list[date]:
    """Every date the walk needs to step on.

    The endpoints, every price or trade date, and every date a used rate was
    published. Between two of these nothing changes, so stepping only on them is
    the same walk as a calendar-day loop and much cheaper.
    """
    dates: set[date] = {date_from, date_to}
    used: set[str] = set()
    for _asset, exposure, series in holdings:
        for point in series.points:
            if date_from < point.date <= date_to:
                dates.add(point.date)
        if exposure != primary:
            used.add(exposure)
    for currency in used:
        currency_rates = rates.get(currency)
        if currency_rates is None:
            continue
        for published in currency_rates.publish_dates:
            if date_from < published <= date_to:
                dates.add(published)
    return sorted(dates)


def _walk_holding(
    asset: Asset,
    exposure: str,
    holding: HoldingSeries,
    rates: dict[str, _CurrencyRates],
    walk_dates: Sequence[date],
    primary: str,
) -> Optional[tuple[list[_WalkPoint], dict]]:
    """Walk one holding across ``walk_dates`` and return its points and legs.

    Returns None when a rate is missing on a date the holding actually holds
    something, which is the one case where the asset must be excluded instead of
    falling back to 1:1.
    """
    points: list[_WalkPoint] = []
    identity_pair = exposure == primary
    for when in walk_dates:
        point = holding.at(when)
        if point is None:
            points.append(_WalkPoint(when, Decimal("0"), Decimal("0"), Decimal("0"), None))
            continue
        native_to_exposure = _pair_rate(rates, asset.currency, exposure, when)
        exposure_to_primary = None if identity_pair else _pair_rate(
            rates, exposure, primary, when
        )
        if native_to_exposure is None or (not identity_pair and exposure_to_primary is None):
            if point.quantity > 0:
                return None
            points.append(_WalkPoint(when, Decimal("0"), Decimal("0"), Decimal("0"), None))
            continue
        points.append(
            _WalkPoint(
                when=when,
                quantity=point.quantity,
                p_expo=point.price * native_to_exposure.value,
                rate=exposure_to_primary.value if exposure_to_primary else _ONE,
                rate_info=exposure_to_primary,
            )
        )

    start_value = points[0].quantity * points[0].p_expo * points[0].rate
    end_value = points[-1].quantity * points[-1].p_expo * points[-1].rate

    fx = Decimal("0")
    price = Decimal("0")
    flows = Decimal("0")
    for previous, current in zip(points, points[1:]):
        fx += previous.quantity * previous.p_expo * (current.rate - previous.rate)
        price += previous.quantity * (current.p_expo - previous.p_expo) * current.rate
        flows += (current.quantity - previous.quantity) * current.p_expo * current.rate

    # Report the values and the change they imply, then round the legs around
    # that change. Rounding `change` on its own and the legs on their own can
    # disagree by a cent, which is exactly what the identity test would catch.
    start_value = _quantize(start_value)
    end_value = _quantize(end_value)
    change, fx, price, flows = _split_rounding(end_value - start_value, fx, price, flows)

    frozen_at = next((i for i, point in enumerate(points) if point.quantity > 0), 0)
    frozen = {
        "p_expo": points[frozen_at].p_expo,
        "rate": points[frozen_at].rate,
    }

    return points, {
        "start_value": start_value,
        "end_value": end_value,
        "change": change,
        "fx": fx,
        "price": price,
        "flows": flows,
        "start_price": points[0].p_expo * points[0].rate,
        "end_price": points[-1].p_expo * points[-1].rate,
        "frozen": frozen,
    }


def _build_totals(rows: Sequence[AttributionRow]) -> AttributionTotals:
    start = sum((_dec(r.start_value) for r in rows), Decimal("0"))
    end = sum((_dec(r.end_value) for r in rows), Decimal("0"))
    fx = sum((_dec(r.fx_change) for r in rows), Decimal("0"))
    price = sum((_dec(r.price_change) for r in rows), Decimal("0"))
    flows = sum((_dec(r.flows) for r in rows), Decimal("0"))
    change, fx, price, flows = _split_rounding(end - start, fx, price, flows)
    return AttributionTotals(
        start_value=float(start),
        end_value=float(end),
        change=float(change),
        change_pct=_pct(change, start),
        fx_change=float(fx),
        fx_pct=_pct(fx, start),
        price_change=float(price),
        price_pct=_pct(price, start),
        flows=float(flows),
        flows_pct=_pct(flows, start),
    )


def _currency_move(
    rates: dict[str, _CurrencyRates],
    primary: str,
    date_from: date,
    date_to: date,
) -> Optional[float]:
    """The primary currency's own move against USD over the window."""
    if primary == "USD":
        return None
    start = _usd_leg(rates, primary, date_from)
    end = _usd_leg(rates, primary, date_to)
    if start is None or end is None or start.value == 0:
        return None
    return float(end.value / start.value - 1)


def _empty_response(
    primary: str,
    date_from: date,
    date_to: date,
    excluded: Sequence[ExcludedAsset],
) -> AttributionResponse:
    return AttributionResponse(
        from_=date_from,
        to=date_to,
        currency=primary,
        totals=AttributionTotals(
            start_value=0.0,
            end_value=0.0,
            change=0.0,
            change_pct=0.0,
            fx_change=0.0,
            fx_pct=0.0,
            price_change=0.0,
            price_pct=0.0,
            flows=0.0,
            flows_pct=0.0,
        ),
        series=[],
        assets=[],
        excluded=list(excluded),
        warnings=[],
    )
