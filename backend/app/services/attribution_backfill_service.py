"""Backfill price and FX history so attribution has a series to walk.

Attribution reads ``asset_values.price`` and ``fx_rates`` and nothing else, so
its answer is only as long as the history those two tables hold. Both start on
the day their sync job first ran, which is not the day the holding was bought.
These two functions close that gap once, without touching a row the live sync
wrote.

Two rules keep the run safe to repeat:

- **Never overwrite a live row.** A ``sync``, ``manual`` or ``rule`` row wins;
  only rows whose source is ``backfill`` are refreshed. Running the script twice
  changes nothing the second time.
- **Match the reader.** ``asset_values`` has no unique constraint on
  ``(asset_id, date)``, so this is a read-then-insert-or-update, and duplicate
  dates keep the last write, exactly like the series builder reads them.
"""

import logging
from dataclasses import dataclass, field
from datetime import date
from decimal import Decimal
from typing import Optional, Sequence

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.app_clock import app_today
from app.models.asset import Asset
from app.models.asset_transaction import AssetTransaction
from app.models.asset_value import AssetValue
from app.models.fx_rate import FxRate
from app.providers.fx_history import FxHistoryError, FxHistoryProvider
from app.providers.market_price import MarketPriceProvider

logger = logging.getLogger(__name__)

BACKFILL_SOURCE = "backfill"

#: How far back a holding with no purchase date is filled. Deep enough for a
#: one year window with room to spare, shallow enough to stay one request.
DEFAULT_HISTORY_START = date(2024, 1, 1)


@dataclass
class QuoteBackfillResult:
    symbols: list[str] = field(default_factory=list)
    assets: int = 0
    inserted: int = 0
    updated: int = 0
    kept: int = 0
    empty_symbols: list[str] = field(default_factory=list)
    dry_run: bool = False


@dataclass
class FxBackfillResult:
    currencies: list[str] = field(default_factory=list)
    inserted: int = 0
    updated: int = 0
    kept: int = 0
    missing: list[str] = field(default_factory=list)
    dry_run: bool = False


def _quantity_on(
    txs: Sequence[tuple[date, str, Decimal]],
    units: Optional[Decimal],
    day: date,
) -> Decimal:
    """Quantity held on ``day``: the ledger when there is one, else ``units``."""
    if not txs:
        return units if units is not None else Decimal("0")
    total = Decimal("0")
    for tx_date, kind, quantity in txs:
        if tx_date <= day:
            total += quantity if kind == "buy" else -quantity
    return total


async def backfill_quotes(
    session: AsyncSession,
    provider: MarketPriceProvider,
    *,
    start: Optional[date] = None,
    end: Optional[date] = None,
    dry_run: bool = False,
) -> QuoteBackfillResult:
    """Fill ``asset_values.price`` from the market provider's daily closes.

    Only market-priced holdings with a ticker are touched. The window per
    holding starts at its purchase date (or ``start``, defaulting to
    ``DEFAULT_HISTORY_START``) and ends at ``end`` (default: today).
    """
    result = QuoteBackfillResult(dry_run=dry_run)
    end = end or app_today()
    floor = start or DEFAULT_HISTORY_START

    assets = list(
        (
            await session.execute(
                select(Asset).where(
                    Asset.valuation_method == "market_price",
                    Asset.is_archived == False,  # noqa: E712 - SQLAlchemy expression
                    Asset.ticker.is_not(None),
                )
            )
        )
        .scalars()
        .all()
    )
    assets = [a for a in assets if (a.ticker or "").strip()]
    if not assets:
        return result

    result.assets = len(assets)
    symbols = sorted({a.ticker.strip().upper() for a in assets if a.ticker})
    result.symbols = symbols

    windows = {
        a.id: max(a.purchase_date or floor, floor) if a.purchase_date else floor
        for a in assets
    }
    fetch_start = min(windows.values())

    history = await provider.get_history(symbols, fetch_start, end)
    result.empty_symbols = sorted(s for s in symbols if not history.get(s))

    existing = await _existing_value_rows(session, [a.id for a in assets], fetch_start, end)
    ledger = await _ledgers(session, [a.id for a in assets], end)

    for asset in assets:
        symbol = (asset.ticker or "").strip().upper()
        rows = history.get(symbol) or []
        units = asset.units
        txs = ledger.get(asset.id, [])
        for day, close in rows:
            if day < windows[asset.id]:
                continue
            quantity = _quantity_on(txs, units, day)
            if quantity <= 0:
                continue
            key = (asset.id, day)
            current = existing.get(key)
            if current is not None and current.source != BACKFILL_SOURCE:
                result.kept += 1
                continue
            amount = (quantity * close).quantize(Decimal("0.000001"))
            price = close.quantize(Decimal("0.000001"))
            if current is not None and current.price == price and current.amount == amount:
                result.kept += 1
                continue
            if current is not None:
                if not dry_run:
                    current.price = price
                    current.amount = amount
                result.updated += 1
                continue
            if not dry_run:
                row = AssetValue(
                    asset_id=asset.id,
                    workspace_id=asset.workspace_id,
                    date=day,
                    amount=amount,
                    price=price,
                    source=BACKFILL_SOURCE,
                )
                session.add(row)
                existing[key] = row
            result.inserted += 1

    if not dry_run:
        await session.commit()
    return result


async def _existing_value_rows(
    session: AsyncSession,
    asset_ids: Sequence,
    start: date,
    end: date,
) -> dict[tuple, AssetValue]:
    rows = (
        await session.execute(
            select(AssetValue)
            .where(
                AssetValue.asset_id.in_(list(asset_ids)),
                AssetValue.date >= start,
                AssetValue.date <= end,
            )
            .order_by(AssetValue.asset_id, AssetValue.date, AssetValue.id)
        )
    ).scalars()
    # Last write wins on a duplicate date, which is how the reader resolves it.
    return {(row.asset_id, row.date): row for row in rows}


async def _ledgers(
    session: AsyncSession,
    asset_ids: Sequence,
    end: date,
) -> dict:
    rows = (
        await session.execute(
            select(
                AssetTransaction.asset_id,
                AssetTransaction.date,
                AssetTransaction.kind,
                AssetTransaction.quantity,
            )
            .where(
                AssetTransaction.asset_id.in_(list(asset_ids)),
                AssetTransaction.date <= end,
            )
            .order_by(AssetTransaction.asset_id, AssetTransaction.date, AssetTransaction.created_at)
        )
    ).all()
    out: dict = {asset_id: [] for asset_id in asset_ids}
    for asset_id, when, kind, quantity in rows:
        out.setdefault(asset_id, []).append(
            (when, kind, quantity if isinstance(quantity, Decimal) else Decimal(str(quantity)))
        )
    return out


async def backfill_fx(
    session: AsyncSession,
    provider: FxHistoryProvider,
    *,
    currencies: Sequence[str],
    start: date,
    end: date,
    dry_run: bool = False,
    overwrite: bool = False,
) -> FxBackfillResult:
    """Fill missing ``fx_rates`` rows for ``currencies`` over ``[start, end]``.

    USD is implicit (a rate of 1) and never stored. An existing row is kept
    unless ``overwrite`` is set, so a richer source does not get clobbered by a
    backfill that runs later with less information.
    """
    result = FxBackfillResult(dry_run=dry_run)
    wanted = sorted({c.strip().upper() for c in currencies if c and c.strip()} - {"USD"})
    result.currencies = wanted
    if not wanted:
        return result

    existing = {
        (row.quote_currency, row.date): row
        for row in (
            await session.execute(
                select(FxRate).where(
                    FxRate.base_currency == "USD",
                    FxRate.quote_currency.in_(wanted),
                    FxRate.date >= start,
                    FxRate.date <= end,
                )
            )
        )
        .scalars()
        .all()
    }

    for currency in wanted:
        try:
            history = await provider.fetch_currency_history(currency, start, end)
        except FxHistoryError as exc:
            logger.warning("FX backfill failed for %s: %s", currency, exc)
            result.missing.append(currency)
            continue
        if not history:
            result.missing.append(currency)
            continue
        for day, rate in sorted(history.items()):
            current = existing.get((currency, day))
            if current is not None:
                if not overwrite or current.source == provider.name:
                    result.kept += 1
                    continue
                if not dry_run:
                    current.rate = rate
                    current.source = provider.name
                result.updated += 1
                continue
            if not dry_run:
                row = FxRate(
                    base_currency="USD",
                    quote_currency=currency,
                    date=day,
                    rate=rate,
                    source=provider.name,
                )
                session.add(row)
                existing[(currency, day)] = row
            result.inserted += 1

    if not dry_run:
        await session.commit()
    return result


def currencies_for_attribution(
    assets: Sequence[Asset],
) -> list[str]:
    """The currencies attribution would ask rates for: every exposure and native."""
    from app.services.attribution_service import resolve_exposure_currency

    out: set[str] = set()
    for asset in assets:
        out.add(asset.currency)
        out.add(resolve_exposure_currency(asset))
    out.discard("USD")
    return sorted(out)


def date_span(start: Optional[date], end: Optional[date]) -> tuple[date, date]:
    """Normalise a CLI's window, refusing an inverted one."""
    resolved_end = end or app_today()
    resolved_start = start or DEFAULT_HISTORY_START
    if resolved_start > resolved_end:
        raise ValueError("start must not be after end")
    return resolved_start, resolved_end
