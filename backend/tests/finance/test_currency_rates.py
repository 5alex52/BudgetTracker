"""Daily currency rate sync from myfin.by: parsing, conversion and reporting."""

import pytest
from sqlalchemy import select
from src.finance import rates as rates_module
from src.finance.models import CurrencyModel
from src.finance.rates import RatesSyncResult
from src.finance.rates import parse_nbrb_rates
from src.finance.rates import sync_currency_rates
from src.finance.schemas import CurrencyCreate
from src.finance.schemas import CurrencyUpdate
from src.finance.service import CurrencyService
from src.users.models import UserModel

#: Trimmed copy of https://myfin.by/bank/kursy_valjut_nbrb — the parts the sync reads
NBRB_HTML = """
<html><body>
<table class="currencies-courses"><tr><td>Банк</td><td>3.008</td></tr></table>
<table class="default-table">
  <thead>
    <tr class="row head"><th>Валюта</th><th>Курс</th><th>Курс на завтра</th><th>Код</th><th>Единиц</th></tr>
  </thead>
  <tbody>
    <tr class=" row body odd" data-key="0"><td><a href="/bank/kursy_valjut_nbrb/usd">Доллар США</a></td>
      <td>3.0276</td><td>3.0228 <sup class="down">-0.0048</sup></td>
      <td><span class="flag flag-us"></span>USD</td><td>1</td></tr>
    <tr class=" row body even" data-key="1"><td><a href="/bank/kursy_valjut_nbrb/eur">Евро</a></td>
      <td>3.2905</td><td>3.2848 <sup class="down">-0.0057</sup></td>
      <td><span class="flag flag-eu"></span>EUR</td><td>1</td></tr>
    <tr class=" row body odd" data-key="2"><td><a href="/bank/kursy_valjut_nbrb/rub">Российский рубль</a></td>
      <td>3.6661</td><td>3.6688 <sup class="up">+0.0027</sup></td>
      <td><span class="flag flag-ru"></span>RUB</td><td>100</td></tr>
  </tbody>
</table>
</body></html>
"""


def test_parse_reads_code_rate_and_units():
    parsed = parse_nbrb_rates(NBRB_HTML)

    assert parsed["USD"] == (3.0276, 1)
    # RUB is quoted per 100 units: one unit is 3.6661 / 100 BYN
    assert parsed["RUB"] == (3.6661, 100)
    # The header row carries a word instead of a code
    assert "ВАЛЮТА" not in parsed


def test_parse_ignores_the_other_tables_on_the_page():
    assert set(parse_nbrb_rates(NBRB_HTML)) == {"USD", "EUR", "RUB"}


#: The same page sometimes arrives without the "Курс на завтра" column
NBRB_HTML_COMPACT = """
<table class="default-table"><thead><tr class="row head"><th>Валюта</th><th>Курс</th><th>Код</th><th>Единиц</th></tr></thead>
<tbody>
<tr class=" row body odd" data-key="0"><td><a href="/bank/kursy_valjut_nbrb/usd">Доллар США</a></td>
  <td>3.0228</td><td><span class="flag flag-us"></span>USD</td><td>1</td></tr>
<tr class=" row body even" data-key="1"><td><a href="/bank/kursy_valjut_nbrb/rub">Российский рубль</a></td>
  <td>3.6688</td><td><span class="flag flag-ru"></span>RUB</td><td>100</td></tr>
</tbody></table>
"""


def test_parse_handles_the_layout_without_the_tomorrow_column():
    """myfin.by serves two table shapes; both must yield the same codes and units."""
    parsed = parse_nbrb_rates(NBRB_HTML_COMPACT)

    assert parsed == {"USD": (3.0228, 1), "RUB": (3.6688, 100)}


def test_parse_skips_a_row_without_a_code():
    broken = """
    <table class="default-table">
    <tr><td>Доллар США</td><td>3.0</td><td>1</td></tr>
    <tr><td>Евро</td><td>нет данных</td><td>EUR</td><td>1</td></tr>
    </table>
    """

    assert parse_nbrb_rates(broken) == {}


def _fake_fetch(prices):
    """Stand-in for the HTTP call: the tests never touch myfin.by."""

    async def fetch():
        return prices

    return fetch


async def _stored(session_maker, code):
    async with session_maker() as session:
        return (await session.execute(select(CurrencyModel).where(CurrencyModel.code == code))).scalar_one()


@pytest.mark.asyncio
async def test_sync_converts_byn_quotes_to_the_usd_anchor(monkeypatch, currencies, session_maker):
    """The catalog is priced in USD, the source in BYN: every rate goes through the dollar row."""
    monkeypatch.setattr(rates_module, "fetch_myfin_rates", _fake_fetch({"USD": 3.0, "EUR": 3.3}))

    result = await sync_currency_rates(session_maker)

    assert isinstance(result, RatesSyncResult)
    assert (result.source, result.updated, result.at is not None) == ("myfin.by", 2, True)
    assert (await _stored(session_maker, "USD")).exchange_rate_to_base == pytest.approx(1.0)
    assert (await _stored(session_maker, "EUR")).exchange_rate_to_base == pytest.approx(1.1)


@pytest.mark.asyncio
async def test_sync_stamps_its_source_and_pull_time(monkeypatch, currencies, session_maker):
    monkeypatch.setattr(rates_module, "fetch_myfin_rates", _fake_fetch({"USD": 3.0, "EUR": 3.3}))

    await sync_currency_rates(session_maker)

    eur = await _stored(session_maker, "EUR")
    assert eur.rate_source == "myfin.by"
    assert eur.rate_updated_at is not None


@pytest.mark.asyncio
async def test_sync_keeps_rates_when_the_source_is_unreachable(monkeypatch, currencies, session_maker):
    monkeypatch.setattr(rates_module, "fetch_myfin_rates", _fake_fetch({}))

    result = await sync_currency_rates(session_maker)

    assert result.at is None
    usd = await _stored(session_maker, "USD")
    assert usd.exchange_rate_to_base == pytest.approx(1.0)
    assert usd.rate_source is None


@pytest.mark.asyncio
async def test_sync_reports_catalog_currencies_the_source_does_not_quote(monkeypatch, currencies, session_maker):
    await CurrencyService.create(
        CurrencyCreate(code="JPY", name="Japanese Yen", symbol="¥", exchange_rate_to_base=0.0064),
        session_maker=session_maker,
    )
    monkeypatch.setattr(rates_module, "fetch_myfin_rates", _fake_fetch({"USD": 3.0, "EUR": 3.3}))

    result = await sync_currency_rates(session_maker)

    assert result.missing == ["JPY"]
    # A currency the source skipped keeps its previous rate instead of being zeroed
    assert (await _stored(session_maker, "JPY")).exchange_rate_to_base == pytest.approx(0.0064)


@pytest.mark.asyncio
async def test_rates_endpoint_reports_source_time_and_hides_it_for_personal_rates(
    monkeypatch, verified_user_client, currencies, session_maker
):
    client, user_id, _ = verified_user_client
    monkeypatch.setattr(rates_module, "fetch_myfin_rates", _fake_fetch({"USD": 3.0, "EUR": 3.3}))
    await sync_currency_rates(session_maker)
    await CurrencyService.set_user_rate(code="EUR", rate=2.0, user_id=user_id, session_maker=session_maker)

    response = await client.get("/api/finance/currencies/rates", params={"base": "USD"})

    assert response.status_code == 200
    by_code = {rate["code"]: rate for rate in response.json()}
    assert by_code["USD"]["source"] == "myfin.by"
    assert by_code["USD"]["updated_at"] is not None
    # The personal rate is the user's own number: no source is credited for it
    assert by_code["EUR"]["is_custom"] is True
    assert by_code["EUR"]["source"] is None
    assert by_code["EUR"]["updated_at"] is None


@pytest.mark.asyncio
async def test_manual_rate_edit_drops_the_sync_source(currencies, session_maker):
    async with session_maker() as session:
        eur = (await session.execute(select(CurrencyModel).where(CurrencyModel.code == "EUR"))).scalar_one()
        eur.rate_source = "myfin.by"
        eur.rate_updated_at = eur.last_updated
        await session.commit()

    await CurrencyService.update(
        code="EUR", schema=CurrencyUpdate(exchange_rate_to_base=1.2), session_maker=session_maker
    )

    eur = await _stored(session_maker, "EUR")
    assert eur.exchange_rate_to_base == pytest.approx(1.2)
    assert eur.rate_source is None
    assert eur.rate_updated_at is None


async def _make_superuser(session_maker, user_id) -> None:
    """The permission is read from the database on every request, so the flag is enough."""
    async with session_maker() as session:
        user = await session.get(UserModel, user_id)
        user.is_superuser = True
        await session.commit()


@pytest.mark.asyncio
async def test_refresh_endpoint_is_superuser_only(verified_user_client, currencies, monkeypatch):
    client, _, _ = verified_user_client
    monkeypatch.setattr(rates_module, "fetch_myfin_rates", _fake_fetch({"USD": 3.0, "EUR": 3.3}))

    response = await client.post("/api/finance/currencies/refresh")

    assert response.status_code == 403


@pytest.mark.asyncio
async def test_refresh_endpoint_pulls_rates_for_a_superuser(
    verified_user_client, currencies, session_maker, monkeypatch
):
    client, user_id, _ = verified_user_client
    monkeypatch.setattr(rates_module, "fetch_myfin_rates", _fake_fetch({"USD": 3.0, "EUR": 3.3}))
    await _make_superuser(session_maker, user_id)

    response = await client.post("/api/finance/currencies/refresh")

    assert response.status_code == 200
    body = response.json()
    assert body["source"] == "myfin.by"
    assert body["updated"] == 2
    assert body["at"] is not None
