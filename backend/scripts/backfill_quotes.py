#!/usr/bin/env python3
"""Backfill per-share price history so the attribution page has something to walk.

Attribution reads ``asset_values.price``, which the daily sync only starts
writing the day a holding is added. Run this once for a holding that was added
long after it was bought, or a window that starts before the sync existed.

Must run inside the backend container (it needs the app modules):

    docker compose exec backend python scripts/backfill_quotes.py --from 2024-01-01 --dry-run
    docker compose exec backend python scripts/backfill_quotes.py --from 2024-01-01

Rows are written with ``source="backfill"``. A row the live sync, a manual entry
or a growth rule wrote is never touched, and re-running the script changes
nothing the second time. ``--dry-run`` prints the counts without writing.
"""

import argparse
import asyncio
import os
import sys
from datetime import date

# Allow running from repo root or backend root.
sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))

from app.core.database import async_session_maker
from app.providers.market_price import MarketPriceRateLimitedError, get_market_price_provider
from app.services.attribution_backfill_service import backfill_quotes, date_span


def _parse_date(value: str) -> date:
    return date.fromisoformat(value)


async def _run(args: argparse.Namespace) -> int:
    start, end = date_span(args.start, args.end)
    provider = get_market_price_provider()
    async with async_session_maker() as session:
        try:
            result = await backfill_quotes(
                session, provider, start=start, end=end, dry_run=args.dry_run
            )
        except MarketPriceRateLimitedError:
            print("Yahoo Finance rate-limited this run. Try again later.")
            return 1

    print(
        f"{'[dry run] ' if result.dry_run else ''}"
        f"{result.assets} holdings, {len(result.symbols)} symbols, "
        f"{start}..{end}"
    )
    print(
        f"  inserted {result.inserted}, updated {result.updated}, kept {result.kept}"
    )
    if result.empty_symbols:
        print(f"  no history for: {', '.join(result.empty_symbols)}")
    return 0


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--from", dest="start", type=_parse_date, default=None,
                        help="First date to fill (default: 2024-01-01)")
    parser.add_argument("--to", dest="end", type=_parse_date, default=None,
                        help="Last date to fill (default: today)")
    parser.add_argument("--dry-run", action="store_true",
                        help="Report what would change and write nothing")
    return asyncio.run(_run(parser.parse_args()))


if __name__ == "__main__":
    raise SystemExit(main())
