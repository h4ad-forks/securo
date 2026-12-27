"""Bulk FX history providers, for backfilling what the daily sync never saw.

``FxRateProvider`` is per date and per all currencies, which is the right shape
for a daily job and the wrong one for filling two years of history: it would be
one HTTP request per day. These providers answer the other question, one
currency over a whole range, in as few requests as the source allows.

BCB PTAX is the default for BRL. It is the official reference rate, published
free with no key and with history back to 1984, and it is the same source the
attribution reference numbers were computed from, so a backfilled series and the
prototype page agree for a reason rather than by luck.
"""

import logging
from abc import ABC, abstractmethod
from datetime import date, timedelta
from decimal import Decimal, InvalidOperation

import httpx

from app.providers.openexchangerates import OpenExchangeRatesProvider

logger = logging.getLogger(__name__)


class FxHistoryError(Exception):
    """The history source could not be read. The caller reports and moves on."""


class FxHistoryProvider(ABC):
    """Daily ``USD -> currency`` rates over a range."""

    name: str = "abstract"

    @abstractmethod
    async def fetch_currency_history(
        self, currency: str, start: date, end: date
    ) -> dict[date, Decimal]:
        """Rates for one currency over ``[start, end]``, keyed by publication date.

        Missing days are normal: central banks do not publish on weekends or
        holidays, and the reader fills forward. Return an empty dict, not a
        guess, when the source has nothing for the range.
        """


class BcbPtaxProvider(FxHistoryProvider):
    """Brazilian central bank PTAX, SGS series 1: BRL per USD, one value a day.

    The endpoint is public and takes the whole range in one request:
    ``https://api.bcb.gov.br/dados/serie/bcdata.sgs.1/dados``.
    """

    name = "bcb-ptax"
    #: SGS series 1 is "Dólar comercial (venda)", quoted BRL per 1 USD.
    BRL_SERIES_URL = "https://api.bcb.gov.br/dados/serie/bcdata.sgs.1/dados"

    def __init__(self, client: httpx.AsyncClient | None = None) -> None:
        self._client = client

    async def fetch_currency_history(
        self, currency: str, start: date, end: date
    ) -> dict[date, Decimal]:
        if currency.upper() != "BRL":
            # Only the USD/BRL series exists here. Anything else needs the
            # fallback provider, and pretending otherwise would write a wrong
            # rate under an official-looking source name.
            return {}
        params = {
            "formato": "json",
            "dataInicial": start.strftime("%d/%m/%Y"),
            "dataFinal": end.strftime("%d/%m/%Y"),
        }
        try:
            if self._client is not None:
                response = await self._client.get(self.BRL_SERIES_URL, params=params)
            else:
                async with httpx.AsyncClient(timeout=60) as client:
                    response = await client.get(self.BRL_SERIES_URL, params=params)
            if response.status_code == 304:
                # BCB answers 304 with an empty body for a range whose last day
                # has no published rate yet, which is every range ending today
                # before PTAX goes out. It means "nothing new", not a failure.
                return {}
            response.raise_for_status()
            payload = response.json()
        except (httpx.HTTPError, ValueError) as exc:
            raise FxHistoryError(f"BCB PTAX request failed: {exc}") from exc

        out: dict[date, Decimal] = {}
        for row in payload or []:
            raw_date = row.get("data")
            raw_rate = row.get("valor")
            if not raw_date or raw_rate is None:
                continue
            try:
                published = date(
                    int(raw_date[6:10]), int(raw_date[3:5]), int(raw_date[0:2])
                )
                out[published] = Decimal(str(raw_rate))
            except (ValueError, InvalidOperation, IndexError):
                logger.warning("Skipping unparseable PTAX row: %s", row)
        return out


class OpenExchangeRatesHistoryProvider(FxHistoryProvider):
    """Fallback: the OXR historical endpoint, one request per working day.

    Paid on OXR's plans (the free tier serves only the latest rates), so it is
    the fallback and not the default. It is what covers a currency PTAX does
    not publish.
    """

    name = "openexchangerates-history"

    def __init__(self) -> None:
        self._provider = OpenExchangeRatesProvider()

    async def fetch_currency_history(
        self, currency: str, start: date, end: date
    ) -> dict[date, Decimal]:
        code = currency.upper()
        if code == "USD":
            return {}
        out: dict[date, Decimal] = {}
        current = start
        while current <= end:
            if current.weekday() < 5:
                rates = await self._provider.fetch_historical(current)
                rate = rates.get(code)
                if rate is not None:
                    out[current] = rate
            current += timedelta(days=1)
        return out
