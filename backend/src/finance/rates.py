"""Daily exchange rates for the currency catalog, pulled from myfin.by.

myfin.by has no public JSON API: the National Bank rates live in the HTML table
of https://myfin.by/bank/kursy_valjut_nbrb. A row lists a currency, its rate in
BYN for a number of units (the "Единиц" column), and the code — enough to price
one unit of that currency in BYN.

The catalog stores exchange_rate_to_base — the price of one unit in the anchor
currency (USD, see the seed in the initial migration). Every fetched rate is
therefore converted through the dollar row of the same table:

    price_usd = rate_byn / units / usd_byn

BYN itself is not in the table (it is the table's own currency), so it takes the
inverse of the dollar row. Currencies absent from the response keep their current
rate: the sync must never invent or zero a rate.

Failure policy: myfin.by being down, rate-limited or redesigned is a warning, not
an exception — the catalog keeps working with the previous rates and the loop
retries on its next tick.
"""

import asyncio
import logging
import re
from dataclasses import dataclass
from dataclasses import field
from datetime import datetime
from datetime import timedelta
from datetime import timezone
from html.parser import HTMLParser
from typing import Dict
from typing import List
from typing import Optional
from typing import Tuple

import httpx
from sqlalchemy import func
from sqlalchemy import select
from sqlalchemy.ext.asyncio import async_sessionmaker

from .models import CurrencyModel

logger = logging.getLogger(__name__)

MYFIN_NBRB_URL = "https://myfin.by/bank/kursy_valjut_nbrb"
SOURCE_NAME = "myfin.by"
#: Catalog rates are priced in this currency (initial migration seed)
ANCHOR_CURRENCY = "USD"
REQUEST_TIMEOUT_SECONDS = 20.0
HEADERS = {
    "User-Agent": "Mozilla/5.0 (compatible; BudgetTracker/1.0; +https://kurkovskii.dev)",
    "Accept": "text/html,application/xhtml+xml",
}
#: How often the loop looks at the catalog. The national bank publishes once a day,
#: so the staleness threshold (not the tick) decides when to fetch.
LOOP_INTERVAL_SECONDS = 1800
#: Refetch after this long: two pulls a day catch the new numbers without hammering the site
STALE_AFTER = timedelta(hours=12)
#: Precision the rest of the conversion math works with
RATE_PRECISION = 6

CODE_PATTERN = re.compile(r"^[A-Z]{3}$")


def utcnow() -> datetime:
    """Naive UTC: the timestamp columns are without a time zone."""
    return datetime.now(timezone.utc).replace(tzinfo=None)


class _NbrbTableParser(HTMLParser):
    """Collects the cells of every row in the myfin rates table.

    Only the first "default-table" on the page is read: the rest of the page
    carries bank rates and teaser tables with a different shape.

    A row looks like::

        <tr class="row body odd" data-key="0">
          <td><a href="...">Доллар США</a></td>
          <td>3.0276</td>
          <td>3.0228 <sup class="down">-0.0048</sup></td>
          <td><span class="flag flag-us"></span>USD</td>
          <td>1</td>
        </tr>
    """

    def __init__(self) -> None:
        super().__init__(convert_charrefs=True)
        self.rows: List[List[str]] = []
        self._in_table = False
        self._depth = 0
        self._row: Optional[List[str]] = None
        self._cell: Optional[List[str]] = None

    def handle_starttag(self, tag: str, attrs) -> None:
        if tag == "table":
            if not self._in_table and "default-table" in (dict(attrs).get("class") or "").split():
                self._in_table = True
                self._depth = 0
            if self._in_table:
                self._depth += 1
            return
        if not self._in_table:
            return
        if tag == "tr":
            self._row = []
        elif tag in ("td", "th") and self._row is not None:
            self._cell = []

    def handle_endtag(self, tag: str) -> None:
        if not self._in_table:
            return
        if tag == "table":
            self._depth -= 1
            if self._depth <= 0:
                self._in_table = False
        elif tag in ("td", "th") and self._cell is not None and self._row is not None:
            self._row.append(" ".join("".join(self._cell).split()))
            self._cell = None
        elif tag == "tr" and self._row is not None:
            self.rows.append(self._row)
            self._row = None

    def handle_data(self, data: str) -> None:
        if self._cell is not None:
            self._cell.append(data)


def _to_float(text: str) -> Optional[float]:
    try:
        return float(text.replace(" ", "").replace("\u00a0", "").replace(",", "."))
    except ValueError:
        return None


def parse_nbrb_rates(html: str) -> Dict[str, Tuple[float, float]]:
    """code -> (rate in BYN, units it applies to); header and broken rows are skipped."""
    parser = _NbrbTableParser()
    parser.feed(html)
    parser.close()
    rates: Dict[str, Tuple[float, float]] = {}
    for cells in parser.rows:
        if len(cells) < 4:
            continue
        # The site serves two layouts: with and without the "tomorrow" column.
        # The code cell and the last cell are the same in both, so the rate is the
        # first number to the left of the code instead of a fixed column index.
        code_index = next((index for index, cell in enumerate(cells) if CODE_PATTERN.match(cell.strip().upper())), None)
        if code_index is None:
            continue
        code = cells[code_index].strip().upper()
        rate = None
        for cell in cells[1 : code_index + 1]:
            rate = _to_float(cell)
            if rate is not None:
                break
        units = _to_float(cells[-1])
        if rate is None or units is None or rate <= 0 or units <= 0:
            continue
        rates[code] = (rate, units)
    return rates


async def fetch_myfin_rates() -> Dict[str, float]:
    """code -> price of one unit in BYN. Empty on any network or markup problem."""
    try:
        async with httpx.AsyncClient(timeout=REQUEST_TIMEOUT_SECONDS, headers=HEADERS) as client:
            response = await client.get(MYFIN_NBRB_URL, follow_redirects=True)
            response.raise_for_status()
            html = response.text
    except httpx.HTTPError as caught:
        logger.warning("myfin.by rates unavailable: %s", caught)
        return {}
    prices = {code: rate / units for code, (rate, units) in parse_nbrb_rates(html).items()}
    if ANCHOR_CURRENCY not in prices:
        logger.warning("myfin.by rates page has no %s row: shape changed?", ANCHOR_CURRENCY)
        return {}
    return prices


@dataclass
class RatesSyncResult:
    """What a sync run did — for the API response and the log line."""

    source: str = SOURCE_NAME
    #: How many catalog rows now carry a fresh rate
    updated: int = 0
    #: Catalog currencies the source does not quote (they keep their old rate)
    missing: List[str] = field(default_factory=list)
    #: UTC moment of the pull; empty when nothing was fetched
    at: Optional[datetime] = None


async def sync_currency_rates(session_maker: async_sessionmaker) -> RatesSyncResult:
    """Refresh the catalog from myfin.by; returns what changed, never raises on network errors."""
    prices = await fetch_myfin_rates()
    if not prices:
        logger.warning("Currency rates sync skipped: no rates from %s", SOURCE_NAME)
        return RatesSyncResult()
    usd_byn = prices[ANCHOR_CURRENCY]
    pulled_at = utcnow()
    result = RatesSyncResult(at=pulled_at)
    async with session_maker() as session:
        currencies = (await session.execute(select(CurrencyModel))).scalars().all()
        for currency in currencies:
            code = currency.code.upper()
            quoted = prices.get(code)
            if code == "BYN":
                # The source quotes everything against BYN, so BYN itself is 1 / USD
                price = 1.0 / usd_byn
            elif quoted is None:
                result.missing.append(code)
                continue
            else:
                # BYN price of a unit -> anchor (USD) price of a unit
                price = quoted / usd_byn
            currency.exchange_rate_to_base = round(price, RATE_PRECISION)
            currency.rate_source = SOURCE_NAME
            currency.rate_updated_at = pulled_at
            result.updated += 1
        await session.commit()
    return result


async def latest_rates_pull(session_maker: async_sessionmaker) -> Optional[datetime]:
    """When the catalog was last refreshed from an outside source (naive UTC column)."""
    async with session_maker() as session:
        # max() skips NULLs: a currency added by hand before the first pull must not
        # make the loop believe the whole catalog was never refreshed
        return await session.scalar(select(func.max(CurrencyModel.rate_updated_at)))


async def currency_rates_loop(
    session_maker: async_sessionmaker,
    interval: int = LOOP_INTERVAL_SECONDS,
    stale_after: timedelta = STALE_AFTER,
) -> None:
    """Background worker: keep the catalog fresh with at most two pulls a day.

    The tick only decides whether to fetch: the national bank publishes once a
    day, so a failed day is retried on the next tick instead of being lost until
    tomorrow.
    """
    while True:
        try:
            last = await latest_rates_pull(session_maker)
            if last is None or utcnow() - last >= stale_after:
                result = await sync_currency_rates(session_maker)
                if result.at is not None:
                    logger.info(
                        "Currency rates updated from %s: %s rows, missing: %s",
                        result.source,
                        result.updated,
                        ", ".join(result.missing) or "none",
                    )
        except asyncio.CancelledError:
            raise
        except Exception as caught:  # noqa: BLE001 — the loop must survive any error
            logger.exception("Currency rates sync failed: %s", caught)
        await asyncio.sleep(interval)


def as_utc(value: Optional[datetime]) -> Optional[datetime]:
    """The column is naive UTC; the API must say so, or browsers read it as local time."""
    if value is None or value.tzinfo is not None:
        return value
    return value.replace(tzinfo=timezone.utc)
