"""Analytics service: assembles aggregates from DAO into API responses."""

import logging

logger = logging.getLogger(__name__)

from datetime import datetime
from datetime import timedelta
from typing import List
from typing import Optional

from fastapi import HTTPException
from fastapi import status
from sqlalchemy.ext.asyncio import async_sessionmaker

from src.database import async_session_maker
from src.finance.dao import CategoryDAO
from src.finance.schemas import CategoryType
from src.finance.schemas import TransactionType
from src.finance.utils import normalize_period

from .dao import AnalyticsDAO
from .schemas import AccountBalancePoint
from .schemas import AccountBalanceSeries
from .schemas import AccountShare
from .schemas import AccountShareResponse
from .schemas import AnalyticsSummary
from .schemas import BalancePoint
from .schemas import CategoryShare
from .schemas import CategoryShareResponse
from .schemas import MatrixResponse
from .schemas import MatrixRow
from .schemas import PeriodChange
from .schemas import PeriodTotals
from .schemas import SeriesPoint
from .schemas import TimeseriesResponse

from ..cache import Cache


def _resolve_session_maker(
    session_maker: Optional[async_sessionmaker],
) -> async_sessionmaker:
    return session_maker or async_session_maker


class AnalyticsService:
    """Aggregates for the Overview and Analytics pages.

    The class is not tied to a single table, so it inherits directly from ``object``:
    the viewset calls the service, the service goes to the DAO — the same layer
    pattern as in other apps, just without CRUD.
    """

    @staticmethod
    def _percent(now: float, before: float) -> Optional[float]:
        """Percentage change; ``None`` if there is nothing to compare with."""
        if before == 0:
            return None
        return round((now - before) / abs(before) * 100, 2)

    @classmethod
    def _previous_period(cls, start_date: datetime, end_date: datetime) -> tuple:
        """Previous period of the same length, immediately adjacent to the current one."""
        length = end_date - start_date
        previous_end = start_date - timedelta(microseconds=1)
        previous_start = previous_end - length
        return previous_start, previous_end

    @classmethod
    def _totals(cls, rows: dict) -> tuple:
        income = round(rows.get("income", (0.0, 0))[0], 2)
        expense = round(rows.get("expense", (0.0, 0))[0], 2)
        count = sum(value[1] for value in rows.values())
        return income, expense, count

    @classmethod
    async def _selected_account_ids(
        cls,
        user_id,
        account_ids: Optional[List[int]],
        session_maker: Optional[async_sessionmaker] = None,
    ) -> Optional[List[int]]:
        """Explicit account selection: deduplicate it and check ownership.

        ``None`` means "no explicit selection": the default statistics scope
        (all accounts except the ones excluded from statistics) stays in force.
        A foreign or unknown id fails the whole request with 404 — the same
        answer the rest of the API gives for a record the user does not own — so
        a report can never change because of somebody else's id. The account
        flags themselves are not checked here: an explicitly chosen account
        reaches the report even when it is excluded or archived.
        """
        if not account_ids:
            return None
        requested = list(dict.fromkeys(int(item) for item in account_ids))
        maker = _resolve_session_maker(session_maker)
        async with maker() as session:
            owned = await AnalyticsDAO.owned_account_ids(session, user_id, requested)
        if len(owned) != len(requested):
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Account not found",
            )
        return requested

    @classmethod
    async def summary(
        cls,
        user_id,
        start_date: Optional[datetime] = None,
        end_date: Optional[datetime] = None,
        compare: bool = True,
        account_ids: Optional[List[int]] = None,
        session_maker: Optional[async_sessionmaker] = None,
    ) -> AnalyticsSummary:
        """Period totals with a one-minute cache.

        The Overview page redraws frequently, but the numbers only change after a
        write, so the response lives in Redis and is invalidated on any transaction
        operation. ``account_ids`` narrows the report to the chosen accounts;
        an empty list keeps the default statistics scope.
        """
        start_date, end_date = normalize_period(start_date, end_date)
        selected = await cls._selected_account_ids(user_id, account_ids, session_maker)
        key = Cache.make_key(
            "analytics:summary",
            user=str(user_id),
            start=start_date,
            end=end_date,
            compare=compare,
            accounts=selected,
        )
        hit = await Cache.get(key)
        if hit is not None:
            return AnalyticsSummary(**hit)

        result = await cls._summary(user_id, start_date, end_date, compare, selected, session_maker)
        await Cache.set(key, result.model_dump(), ttl=60)
        return result

    @classmethod
    async def _summary(
        cls,
        user_id,
        start_date: Optional[datetime],
        end_date: Optional[datetime],
        compare: bool,
        account_ids: Optional[List[int]],
        session_maker: Optional[async_sessionmaker],
    ) -> AnalyticsSummary:
        """Calculate period totals without cache."""
        start_date, end_date = normalize_period(start_date, end_date)
        maker = _resolve_session_maker(session_maker)
        async with maker() as session:
            rows = await AnalyticsDAO.totals_by_type(
                session, user_id, start_date=start_date, end_date=end_date, account_ids=account_ids
            )
            income, expense, count = cls._totals(rows)

            previous = None
            change = None
            # Comparison only makes sense when the period is explicit: otherwise there's nothing to compare with
            if compare and start_date is not None and end_date is not None:
                previous_start, previous_end = cls._previous_period(start_date, end_date)
                previous_rows = await AnalyticsDAO.totals_by_type(
                    session,
                    user_id,
                    start_date=previous_start,
                    end_date=previous_end,
                    account_ids=account_ids,
                )
                previous_income, previous_expense, previous_count = cls._totals(previous_rows)
                previous = PeriodTotals(
                    start_date=previous_start,
                    end_date=previous_end,
                    income=previous_income,
                    expense=previous_expense,
                    net=round(previous_income - previous_expense, 2),
                    transactions_count=previous_count,
                )
                change = PeriodChange(
                    income=cls._percent(income, previous_income),
                    expense=cls._percent(expense, previous_expense),
                    net=cls._percent(income - expense, previous_income - previous_expense),
                )

        return AnalyticsSummary(
            start_date=start_date,
            end_date=end_date,
            income=income,
            expense=expense,
            net=round(income - expense, 2),
            transactions_count=count,
            previous=previous,
            change=change,
        )

    @classmethod
    def _bucket_bounds(cls, group_by: str, start_date: datetime, end_date: datetime) -> List[datetime]:
        """Bucket boundaries between the start and end of the period.

        Boundaries must sit on the same grid as the DAO's date_trunc buckets
        (midnight / Monday / 1st of month), otherwise deltas never match them.
        """
        step = {"day": timedelta(days=1), "week": timedelta(weeks=1), "month": None}[group_by]
        midnight = start_date.replace(hour=0, minute=0, second=0, microsecond=0)
        if group_by == "week":
            cursor = midnight - timedelta(days=midnight.weekday())
        elif group_by == "month":
            cursor = midnight.replace(day=1)
        else:
            cursor = midnight
        bounds: List[datetime] = []
        while cursor <= end_date:
            bounds.append(cursor)
            if step is not None:
                cursor = cursor + step
            else:
                cursor = (cursor.replace(day=1) + timedelta(days=32)).replace(day=1)
        return bounds

    @classmethod
    async def timeseries(
        cls,
        user_id,
        metric: str = "cashflow",
        group_by: str = "day",
        start_date: Optional[datetime] = None,
        end_date: Optional[datetime] = None,
        account_ids: Optional[List[int]] = None,
        split_by_account: bool = False,
        session_maker: Optional[async_sessionmaker] = None,
    ) -> TimeseriesResponse:
        """Chart points with a one-minute cache: charts shouldn't hit the DB every time.

        ``account_ids`` narrows the chart to the chosen accounts.
        ``split_by_account`` additionally returns one balance curve per
        account (only for ``metric=balance``); the field is optional, so the
        payload of the existing charts does not change.
        """
        start_date, end_date = normalize_period(start_date, end_date)
        selected = await cls._selected_account_ids(user_id, account_ids, session_maker)
        key = Cache.make_key(
            "analytics:timeseries",
            user=str(user_id),
            metric=metric,
            group=group_by,
            start=start_date,
            end=end_date,
            accounts=selected,
            split=split_by_account,
        )
        hit = await Cache.get(key)
        if hit is not None:
            return TimeseriesResponse(**hit)

        result = await cls._timeseries(
            user_id,
            metric,
            group_by,
            start_date,
            end_date,
            selected,
            split_by_account,
            session_maker,
        )
        await Cache.set(key, result.model_dump(), ttl=60)
        return result

    @classmethod
    async def _timeseries(
        cls,
        user_id,
        metric: str,
        group_by: str,
        start_date: Optional[datetime],
        end_date: Optional[datetime],
        account_ids: Optional[List[int]],
        split_by_account: bool,
        session_maker: Optional[async_sessionmaker],
    ) -> TimeseriesResponse:
        """Calculate chart points without cache."""
        if group_by not in AnalyticsDAO.GROUP_BY_OPTIONS:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=f"group_by must be one of: {', '.join(AnalyticsDAO.GROUP_BY_OPTIONS)}",
            )
        if metric not in {"cashflow", "balance"}:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="metric must be one of: cashflow, balance",
            )
        start_date, end_date = normalize_period(start_date, end_date)
        if start_date is None or end_date is None:
            # Default period is the last 30 days: a chart can't be built without boundaries
            end_date = end_date or datetime.now()
            start_date = start_date or (end_date - timedelta(days=30))

        maker = _resolve_session_maker(session_maker)
        async with maker() as session:
            if metric == "balance":
                return await cls._balance_series(
                    session,
                    user_id,
                    group_by,
                    start_date,
                    end_date,
                    account_ids,
                    split_by_account,
                )

            rows = await AnalyticsDAO.series_by_bucket(
                session,
                user_id,
                group_by,
                start_date=start_date,
                end_date=end_date,
                account_ids=account_ids,
            )
            points: dict = {}
            for row in rows:
                point = points.setdefault(row.bucket, SeriesPoint(date=row.bucket))
                if row.type == TransactionType.INCOME:
                    point.income = round(float(row.total), 2)
                else:
                    # Expense returned as positive number: sign is a rendering concern,
                    # and in the API all amounts are comparable to each other (as in summary)
                    point.expense = round(float(row.total), 2)
            for point in points.values():
                point.net = round(point.income - point.expense, 2)

            ordered = [points[key] for key in sorted(points)]
            return TimeseriesResponse(group_by=group_by, metric=metric, points=ordered)

    @classmethod
    async def _balance_series(
        cls,
        session,
        user_id,
        group_by,
        start_date,
        end_date,
        account_ids: Optional[List[int]] = None,
        split_by_account: bool = False,
    ) -> TimeseriesResponse:
        """Balance at the end of the interval: current balance minus everything that happened after.

        Crypto wallet-accounts enter the curve by their daily snapshot value:
        ``current_total`` already contains today's crypto balance, so each bucket
        swaps it for that day's value (days before the first snapshot carry the
        earliest known snapshot backward as an opening balance). No crypto →
        identical math as before.

        With ``split_by_account`` the response also carries that curve per
        account. The total keeps its own (already published) maths, so nothing
        changes for the existing consumers.
        """
        from src.crypto.service import crypto_balance_base, crypto_daily_value_base

        selected = set(account_ids) if account_ids else None
        current_total = await AnalyticsDAO.total_balance_base(session, user_id, account_ids=account_ids)
        rows = await AnalyticsDAO.balances_by_bucket(
            session, user_id, group_by, start_date, end_date, account_ids=account_ids
        )
        after = await AnalyticsDAO.signed_total_after(session, user_id, end_date, account_ids=account_ids)

        bounds = cls._bucket_bounds(group_by, start_date, end_date)
        bucket_days = [bound.date() for bound in bounds]
        crypto_by_day = await crypto_daily_value_base(session, user_id, bucket_days)
        covered = {account_id for per_day in crypto_by_day.values() for account_id in per_day}
        account_rows: List = []
        if split_by_account or selected is not None:
            account_rows = await AnalyticsDAO.account_balances_base(session, user_id, account_ids)
        if selected is None:
            crypto_now = await crypto_balance_base(session, user_id)
        else:
            # Only the chosen crypto accounts move with the curve: their current
            # balances are the "now" side of the per-day snapshot restatement.
            crypto_now = sum(
                float(row.balance_base)
                for row in account_rows
                if row.crypto_kind is not None and row.account_id in covered
            )

        def crypto_at(day) -> float:
            values = crypto_by_day.get(day, {})
            if selected is None:
                return float(sum(values.values()))
            return float(sum(value for account_id, value in values.items() if account_id in selected))

        deltas = {row.bucket: float(row.total) for row in rows}
        points: List[BalancePoint] = []
        tail = after
        for bound in reversed(bounds):
            crypto_at_day = crypto_at(bound.date())
            value = current_total - tail + crypto_at_day - crypto_now
            points.append(BalancePoint(date=bound, value=round(value, 2)))
            tail += deltas.get(bound, 0.0)
        points.reverse()

        series = None
        if split_by_account:
            series = await cls._accounts_balance_series(
                session,
                user_id,
                group_by,
                start_date,
                end_date,
                account_rows,
                crypto_by_day,
                account_ids,
            )
        return TimeseriesResponse(group_by=group_by, metric="balance", points=points, series=series)

    @classmethod
    async def _accounts_balance_series(
        cls,
        session,
        user_id,
        group_by: str,
        start_date: datetime,
        end_date: datetime,
        account_rows: List,
        crypto_by_day: dict,
        account_ids: Optional[List[int]] = None,
    ) -> List[AccountBalanceSeries]:
        """Balance of every account at the end of each interval.

        The same "current balance minus what happened later" idea as the total
        curve, but the transfer leg is counted on both sides — see
        ``AnalyticsDAO.account_balance_deltas``. A transfer changes the balances
        of two accounts without changing the total, so the total curve can skip
        it while the per-account curves cannot.
        """
        bucket_rows = await AnalyticsDAO.account_balance_deltas(
            session,
            user_id,
            start_date=start_date,
            end_date=end_date,
            account_ids=account_ids,
            group_by=group_by,
        )
        later_rows = await AnalyticsDAO.account_balance_deltas(
            session,
            user_id,
            start_date=end_date + timedelta(microseconds=1),
            account_ids=account_ids,
        )
        deltas: dict = {}
        for bucket, account_id, total in bucket_rows:
            key = (account_id, bucket)
            deltas[key] = deltas.get(key, 0.0) + total
        later: dict = {}
        for _bucket, account_id, total in later_rows:
            later[account_id] = later.get(account_id, 0.0) + total

        covered = {account_id for per_day in crypto_by_day.values() for account_id in per_day}
        bounds = cls._bucket_bounds(group_by, start_date, end_date)
        series: List[AccountBalanceSeries] = []
        for account in account_rows:
            balance_now = float(account.balance_base)
            # A synced crypto account's current balance already is today's crypto
            # value: the bucket swaps it for that day's snapshot value.
            restated = account.crypto_kind is not None and account.account_id in covered
            tail = later.get(account.account_id, 0.0)
            points: List[AccountBalancePoint] = []
            for bound in reversed(bounds):
                snapshot = float(crypto_by_day.get(bound.date(), {}).get(account.account_id, 0.0)) if restated else 0.0
                value = balance_now - tail + snapshot - (balance_now if restated else 0.0)
                points.append(AccountBalancePoint(date=bound, value=round(value, 2)))
                tail += deltas.get((account.account_id, bound), 0.0)
            points.reverse()
            series.append(
                AccountBalanceSeries(
                    account_id=account.account_id,
                    name=account.name,
                    currency_id=account.currency_id,
                    color=None,
                    points=points,
                )
            )
        return series

    @classmethod
    async def by_category(
        cls,
        user_id,
        category_type: Optional[CategoryType] = None,
        parent_id: Optional[int] = None,
        include_children: bool = True,
        rollup: bool = False,
        start_date: Optional[datetime] = None,
        end_date: Optional[datetime] = None,
        account_ids: Optional[List[int]] = None,
        session_maker: Optional[async_sessionmaker] = None,
    ) -> CategoryShareResponse:
        """Category shares for the period with a one-minute cache.

        ``account_ids`` narrows the breakdown to the chosen accounts.
        """
        start_date, end_date = normalize_period(start_date, end_date)
        selected = await cls._selected_account_ids(user_id, account_ids, session_maker)
        key = Cache.make_key(
            "analytics:by-category",
            user=str(user_id),
            type=category_type.value if category_type is not None else None,
            parent=parent_id,
            children=include_children,
            rollup=rollup,
            start=start_date,
            end=end_date,
            accounts=selected,
        )
        hit = await Cache.get(key)
        if hit is not None:
            return CategoryShareResponse(**hit)

        result = await cls._by_category(
            user_id,
            category_type,
            parent_id,
            include_children,
            rollup,
            start_date,
            end_date,
            selected,
            session_maker,
        )
        await Cache.set(key, result.model_dump(), ttl=60)
        return result

    @classmethod
    async def _by_category(
        cls,
        user_id,
        category_type: Optional[CategoryType],
        parent_id: Optional[int],
        include_children: bool,
        rollup: bool,
        start_date: Optional[datetime],
        end_date: Optional[datetime],
        account_ids: Optional[List[int]],
        session_maker: Optional[async_sessionmaker],
    ) -> CategoryShareResponse:
        """Calculate category shares without cache."""
        start_date, end_date = normalize_period(start_date, end_date)
        maker = _resolve_session_maker(session_maker)
        async with maker() as session:
            categories = await CategoryDAO.find_all_by_user(session, user_id, limit=500)
            by_id = {category.id: category for category in categories}

            allowed_ids: Optional[List[int]] = None
            if parent_id is not None:
                if parent_id not in by_id:
                    raise HTTPException(
                        status_code=status.HTTP_404_NOT_FOUND,
                        detail="Category not found",
                    )
                allowed_ids = [parent_id]
                if include_children:
                    allowed_ids += [item.id for item in categories if item.parent_id == parent_id]

            rows = await AnalyticsDAO.totals_by_category(
                session,
                user_id,
                start_date=start_date,
                end_date=end_date,
                category_type=category_type,
                rollup=rollup,
                account_ids=account_ids,
            )

        items: List[CategoryShare] = []
        for row in rows:
            if allowed_ids is not None and row.group_id not in allowed_ids:
                continue
            category = by_id.get(row.group_id)
            if category is None:
                continue
            items.append(
                CategoryShare(
                    category_id=category.id,
                    name=category.name,
                    type=category.type,
                    parent_id=category.parent_id,
                    color=category.color,
                    icon=category.icon,
                    total=round(float(row.total), 2),
                    share=0.0,
                    transactions_count=int(row.count),
                )
            )

        total = round(sum(item.total for item in items), 2)
        for item in items:
            item.share = round(item.total / total * 100, 2) if total else 0.0
        return CategoryShareResponse(items=items, total=total)

    @classmethod
    async def by_account(
        cls,
        user_id,
        start_date: Optional[datetime] = None,
        end_date: Optional[datetime] = None,
        account_ids: Optional[List[int]] = None,
        session_maker: Optional[async_sessionmaker] = None,
    ) -> AccountShareResponse:
        """Account turnover for the period.

        ``account_ids`` narrows the report to the chosen accounts.
        """
        start_date, end_date = normalize_period(start_date, end_date)
        selected = await cls._selected_account_ids(user_id, account_ids, session_maker)
        maker = _resolve_session_maker(session_maker)
        async with maker() as session:
            rows = await AnalyticsDAO.totals_by_account(
                session,
                user_id,
                start_date=start_date,
                end_date=end_date,
                account_ids=selected,
            )
        items = [
            AccountShare(
                account_id=row.account_id,
                name=row.name,
                currency_id=row.currency_id,
                income=round(float(row.income), 2),
                expense=round(float(row.expense), 2),
                net=round(float(row.income) - float(row.expense), 2),
                transactions_count=int(row.count),
            )
            for row in rows
        ]
        return AccountShareResponse(items=items, total=round(sum(item.net for item in items), 2))

    @classmethod
    async def matrix(
        cls,
        user_id,
        months: int = 6,
        category_type: Optional[CategoryType] = None,
        rollup: bool = True,
        end_date: Optional[datetime] = None,
        account_ids: Optional[List[int]] = None,
        session_maker: Optional[async_sessionmaker] = None,
    ) -> MatrixResponse:
        """Categories × months report for the Analytics page.

        ``account_ids`` narrows the report to the chosen accounts.
        """
        if months < 1 or months > 36:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="months must be between 1 and 36",
            )
        end_date = end_date or datetime.now()
        first_month = end_date.replace(day=1, hour=0, minute=0, second=0, microsecond=0)
        for _ in range(months - 1):
            first_month = (first_month - timedelta(days=1)).replace(day=1)
        start_date = first_month

        selected = await cls._selected_account_ids(user_id, account_ids, session_maker)
        maker = _resolve_session_maker(session_maker)
        async with maker() as session:
            categories = await CategoryDAO.find_all_by_user(session, user_id, limit=500)
            rows = await AnalyticsDAO.totals_by_category_and_month(
                session,
                user_id,
                "month",
                start_date=start_date,
                end_date=end_date,
                category_type=category_type,
                rollup=rollup,
                account_ids=selected,
            )
        by_id = {category.id: category for category in categories}

        month_keys = [
            f"{first_month.year + (first_month.month - 1 + offset) // 12:04d}-"
            f"{(first_month.month - 1 + offset) % 12 + 1:02d}"
            for offset in range(months)
        ]
        values: dict = {}
        for row in rows:
            bucket = row.bucket.strftime("%Y-%m")
            values.setdefault(row.group_id, {}).setdefault(bucket, 0.0)
            values[row.group_id][bucket] += float(row.total)

        matrix_rows: List[MatrixRow] = []
        for group_id, per_month in values.items():
            category = by_id.get(group_id)
            if category is None:
                continue
            series = [round(per_month.get(key, 0.0), 2) for key in month_keys]
            trends: List[Optional[float]] = []
            for index, value in enumerate(series):
                if index == 0:
                    trends.append(None)
                    continue
                trends.append(cls._percent(value, series[index - 1]))
            matrix_rows.append(
                MatrixRow(
                    category_id=category.id,
                    name=category.name,
                    parent_id=category.parent_id,
                    color=category.color,
                    icon=category.icon,
                    values=series,
                    trends=trends,
                )
            )
        matrix_rows.sort(key=lambda row: sum(row.values), reverse=True)
        return MatrixResponse(months=month_keys, rows=matrix_rows)
