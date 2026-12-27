"""FX vs price attribution response models.

Every money field is in the primary currency, and every row satisfies
``change == fx_change + price_change + flows`` to the cent, by construction of
the daily walk in ``services/attribution_service.py``.

The percentage fields are *contributions*: each leg divided by the start value
of the same scope (the row's start value, or the portfolio's). That makes them
add up to ``change_pct`` exactly, at both levels. For the "how much did the
currency itself move" question the totals carry ``currency_move_pct``, which is
the rate series' own move over the window, independent of any holding.
"""

import uuid
from datetime import date as _date
from typing import Optional

from pydantic import BaseModel, ConfigDict, Field


class AttributionRate(BaseModel):
    """One conversion rate used by a series point.

    ``rate_date`` is the date the stored rate was actually published, so a
    point can show that it borrowed an older (or, at the start of a window, a
    future) rate. ``source`` names the writer of the row that won.
    """

    rate: float
    rate_date: _date
    source: Optional[str] = None


class AttributionPoint(BaseModel):
    """A portfolio value on one date, with the two counterfactual series.

    - ``value``: the portfolio as it was, in the primary currency.
    - ``value_const_fx``: same holdings, prices move, the exposure-to-primary
      rate frozen at the start of the window.
    - ``value_const_price``: same holdings, the exchange rate moves, prices
      frozen at the start.
    """

    date: _date
    value: float
    value_const_fx: float
    value_const_price: float
    # Keyed by exposure currency ("USD") so a portfolio with more than one
    # non-primary leg stays representable.
    rates: dict[str, AttributionRate] = Field(default_factory=dict)


class AttributionRow(BaseModel):
    asset_id: uuid.UUID
    name: str
    ticker: Optional[str] = None
    exposure_currency: str
    # Per-share price in the primary currency (price in the exposure currency
    # times the rate), so ``end_price / start_price - 1`` is the row's total
    # move for a constant quantity.
    start_price: float
    end_price: float
    start_value: float
    end_value: float
    change: float
    change_pct: float
    fx_change: float
    fx_pct: float
    price_change: float
    price_pct: float
    flows: float
    flows_pct: float


class AttributionTotals(BaseModel):
    start_value: float
    end_value: float
    change: float
    change_pct: float
    fx_change: float
    fx_pct: float
    price_change: float
    price_pct: float
    flows: float
    flows_pct: float
    # The primary currency's own move against USD over the window, when the
    # rate exists. None when the primary currency is USD.
    currency_move_pct: Optional[float] = None


class ExcludedAsset(BaseModel):
    asset_id: uuid.UUID
    name: str
    # manual_valuation | no_quantity | no_history | no_fx_rate
    reason: str


class AttributionResponse(BaseModel):
    model_config = ConfigDict(populate_by_name=True)

    from_: _date = Field(alias="from")
    to: _date
    currency: str
    totals: AttributionTotals
    series: list[AttributionPoint]
    assets: list[AttributionRow]
    excluded: list[ExcludedAsset]
    warnings: list[str]
