#!/usr/bin/env python3
"""Backfill the FX rate history the attribution page needs.

Attribution converts each holding's price into the primary currency at the rate
of the day, and refuses to guess: a missing rate excludes the holding instead of
treating it as 1:1. ``fx_rates`` only holds dates since the daily sync started,
so a window that reaches further back borrows a stale rate for its early days.

This fills the holes. BRL defaults to BCB PTAX (official, free, no key, one
request for the whole range). Any other currency needs ``--provider oxr``, whose
historical endpoint is a paid feature on the Open Exchange Rates plans.

Must run inside the backend container:

    docker compose exec backend python scripts/backfill_fx.py --from 2024-01-01 --dry-run
    docker compose exec backend python scripts/backfill_fx.py --from 2024-01-01

An existing rate row is kept unless ``--overwrite`` is given, so a backfill never
replaces what the live sync wrote.
"""

import argparse
import asyncio
import os
import sys
from datetime import date

# Allow running from repo root or backend root.
sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))

from sqlalchemy import select

from app.core.database import async_session_maker
from app.models.asset import Asset
from app.providers.fx_history import BcbPtaxProvider, OpenExchangeRatesHistoryProvider
from app.services.attribution_backfill_service import (
    backfill_fx,
    currencies_for_attribution,
    date_span,
)


def _parse_date(value: str) -> date:
    return date.fromisoformat(value)


async def _currencies_from_assets() -> list[str]:
    async with async_session_maker() as session:
        assets = list(
            (
                await session.execute(
                    select(Asset).where(Asset.is_archived == False)  # noqa: E712
                )
            )
            .scalars()
            .all()
        )
    return currencies_for_attribution(assets)


async def _run(args: argparse.Namespace) -> int:
    start, end = date_span(args.start, args.end)
    if args.currencies:
        currencies = [c.strip().upper() for c in args.currencies.split(",") if c.strip()]
    else:
        currencies = await _currencies_from_assets()
    if not currencies:
        print("No currencies to backfill: no holdings and no --currencies given.")
        return 0

    provider = BcbPtaxProvider() if args.provider == "bcb" else OpenExchangeRatesHistoryProvider()

    async with async_session_maker() as session:
        result = await backfill_fx(
            session,
            provider,
            currencies=currencies,
            start=start,
            end=end,
            dry_run=args.dry_run,
            overwrite=args.overwrite,
        )

    print(
        f"{'[dry run] ' if result.dry_run else ''}"
        f"{', '.join(result.currencies) or 'nothing'} from {provider.name}, {start}..{end}"
    )
    print(f"  inserted {result.inserted}, updated {result.updated}, kept {result.kept}")
    if result.missing:
        print(f"  no history from this source: {', '.join(result.missing)}")
        if args.provider == "bcb":
            print("  PTAX only publishes USD/BRL; use --provider oxr for anything else.")
    return 0


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--from", dest="start", type=_parse_date, default=None,
                        help="First date to fill (default: 2024-01-01)")
    parser.add_argument("--to", dest="end", type=_parse_date, default=None,
                        help="Last date to fill (default: today)")
    parser.add_argument("--currencies", default=None,
                        help="Comma separated ISO codes (default: what the holdings need)")
    parser.add_argument("--provider", choices=("bcb", "oxr"), default="bcb",
                        help="History source (default: bcb, PTAX)")
    parser.add_argument("--overwrite", action="store_true",
                        help="Replace rates that already exist")
    parser.add_argument("--dry-run", action="store_true",
                        help="Report what would change and write nothing")
    return asyncio.run(_run(parser.parse_args()))


if __name__ == "__main__":
    raise SystemExit(main())
