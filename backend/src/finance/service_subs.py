"""Tracked service subscriptions (Netflix, Spotify, ...): CRUD, totals, auto charges.

A vertical slice like ``templates.py``: DAO -> service -> router in one module.
Prices are stored as entered; conversion to the user's base currency uses the
same rates as the rest of the app (personal overrides first, catalog second).
When an account is attached, the subscription bills itself at its frequency:
``collect`` writes expense records for every date that has come and advances
the schedule.
"""

import asyncio
import logging
import uuid
from datetime import datetime
from datetime import timedelta
from typing import List
from typing import Optional

from fastapi import APIRouter
from fastapi import Depends
from fastapi import HTTPException
from fastapi import Query
from fastapi import status
from sqlalchemy import select
from sqlalchemy.ext.asyncio import async_sessionmaker
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload
from src.database import get_async_session_maker

from .dependencies import CurrentUser
from .models import AccountModel
from .models import CategoryModel
from .models import ServiceSubRuleModel
from .models import ServiceSubscriptionModel
from .models import TransactionModel
from .schemas import CategoryCreate
from .schemas import CategoryType
from .schemas import ServiceSubCharge
from .schemas import ServiceSubCollect
from .schemas import ServiceSubCreate
from .schemas import ServiceSubList
from .schemas import ServiceSubMonthTotal
from .schemas import ServiceSubResponse
from .schemas import ServiceSubUpdate
from .schemas import SubscriptionFrequency
from .schemas import TransactionCreate
from .schemas import TransactionType
from .service import CategoryService
from .service import TransactionService
from .service import _resolve_base_code
from .service import _resolve_base_rate
from .utils import calculate_next_payment_date
from .utils import convert_amount

service_subs_router = APIRouter(
    prefix="/api/finance/service-subs",
    tags=["Service Subs"],
)

logger = logging.getLogger(__name__)

#: Recent charges shown per subscription in the list response.
CHARGES_SHOWN = 12

#: How often the background worker runs the automatic billing rules.
COLLECT_INTERVAL_SECONDS = 60


#: The standard tree node every subscription charge is filed under.
SUBSCRIPTION_ROOT = "Связь и подписки"
SUBSCRIPTION_LEAF = "Подписки"


class ServiceSubDAO:
    model = ServiceSubscriptionModel

    @classmethod
    async def find_all_by_user(cls, session: AsyncSession, user_id) -> list[ServiceSubscriptionModel]:
        stmt = (
            select(cls.model)
            .where(cls.model.user_id == user_id)
            .options(selectinload(cls.model.rule))
            .order_by(cls.model.name)
        )
        result = await session.execute(stmt)
        return list(result.scalars().all())

    @classmethod
    async def find_one_by_user(cls, session: AsyncSession, sub_id: int, user_id) -> Optional[ServiceSubscriptionModel]:
        stmt = (
            select(cls.model)
            .where(cls.model.id == sub_id, cls.model.user_id == user_id)
            .options(selectinload(cls.model.rule))
        )
        result = await session.execute(stmt)
        return result.scalars().one_or_none()

    @classmethod
    async def create(cls, session: AsyncSession, values: dict) -> ServiceSubscriptionModel:
        sub = cls.model(**values)
        session.add(sub)
        await session.commit()
        await session.refresh(sub)
        return sub


def _not_found() -> HTTPException:
    return HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Subscription not found")


async def _rates(session: AsyncSession, user_id) -> tuple[str, float, dict]:
    """(base code, base rate, currency -> rate to base) with personal overrides."""
    from .dao import CurrencyDAO
    from .dao import UserCurrencyRateDAO

    base_code = await _resolve_base_code(session, user_id)
    base_rate = await _resolve_base_rate(session, user_id)
    catalog = await CurrencyDAO.find_all_ordered(session, limit=1000)
    overrides = {row.code: float(row.rate) for row in await UserCurrencyRateDAO.find_all_by_user(session, user_id)}
    rates = {currency.code: overrides.get(currency.code, float(currency.exchange_rate_to_base)) for currency in catalog}
    return base_code, base_rate, rates


def _to_response(sub: ServiceSubscriptionModel, base_code: str, base_rate: float, rates: dict) -> ServiceSubResponse:
    price = float(sub.price)
    rate = rates.get(sub.currency_id, base_rate)
    return ServiceSubResponse(
        id=sub.id,
        name=sub.name,
        icon=sub.icon,
        price=price,
        price_base=round(convert_amount(price, rate, base_rate), 2),
        currency_id=sub.currency_id,
        started_at=sub.started_at,
        account_id=sub.account_id,
        next_payment_date=sub.next_payment_date,
        frequency=sub.frequency.value,
        rule_active=sub.rule.is_active if sub.rule is not None else None,
        created_at=sub.created_at,
        updated_at=sub.updated_at,
    )


#: Fraction of a month a single payment covers, by billing frequency.
MONTH_FRACTION = {"daily": 12 / 365.25, "weekly": 12 / 52.18, "monthly": 1.0, "quarterly": 1 / 3, "yearly": 1 / 12}


class ServiceSubService:
    dao = ServiceSubDAO

    @classmethod
    async def _subscription_category(cls, session: AsyncSession, user_id, session_maker) -> int:
        """The shared «Связь и подписки → Подписки» category auto-charges land in.

        Every subscription used to get its own top-level category named after the
        service, which littered the tree; one subcategory covers them all now.
        """
        leaf = (
            (
                await session.execute(
                    select(CategoryModel)
                    .where(
                        CategoryModel.user_id == user_id,
                        CategoryModel.name == SUBSCRIPTION_LEAF,
                        CategoryModel.type == CategoryType.EXPENSE,
                    )
                    .limit(1)
                )
            )
            .scalars()
            .first()
        )
        if leaf is not None:
            return leaf.id
        root = (
            (
                await session.execute(
                    select(CategoryModel)
                    .where(
                        CategoryModel.user_id == user_id,
                        CategoryModel.name == SUBSCRIPTION_ROOT,
                        CategoryModel.parent_id.is_(None),
                        CategoryModel.type == CategoryType.EXPENSE,
                    )
                    .limit(1)
                )
            )
            .scalars()
            .first()
        )
        if root is None:
            root = await CategoryService.create_for_user(
                CategoryCreate(name=SUBSCRIPTION_ROOT, type=CategoryType.EXPENSE, icon="smartphone", color="#c26bd6"),
                user_id,
                session_maker,
            )
        leaf = await CategoryService.create_for_user(
            CategoryCreate(
                name=SUBSCRIPTION_LEAF,
                type=CategoryType.EXPENSE,
                parent_id=root.id,
                icon="book",
                color="#5b8fd6",
            ),
            user_id,
            session_maker,
        )
        return leaf.id

    @classmethod
    async def _checked_account(cls, session: AsyncSession, account_id: int, user_id) -> None:
        from .dao import AccountDAO

        if await AccountDAO.find_one_by_user(session, account_id, user_id) is None:
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Account not found")

    @classmethod
    async def list_for_user(cls, user_id, session_maker: async_sessionmaker) -> ServiceSubList:
        async with session_maker() as session:
            subs = await cls.dao.find_all_by_user(session, user_id)
            base_code, base_rate, rates = await _rates(session, user_id)
            items = [_to_response(sub, base_code, base_rate, rates) for sub in subs]
            if subs:
                rows = (
                    (
                        await session.execute(
                            select(TransactionModel)
                            .where(TransactionModel.service_sub_id.in_([sub.id for sub in subs]))
                            .order_by(TransactionModel.date.desc())
                        )
                    )
                    .scalars()
                    .all()
                )
                buckets: dict = {}
                for row in rows:
                    bucket = buckets.setdefault(row.service_sub_id, [])
                    if len(bucket) < CHARGES_SHOWN:
                        bucket.append(
                            ServiceSubCharge(
                                id=row.id,
                                date=row.date,
                                amount=row.amount,
                                currency_id=row.currency_id,
                            )
                        )
                for item in items:
                    item.charges = buckets.get(item.id, [])
        # The total is monthly: a quarterly payment is a third of a month, a yearly one a twelfth.
        total = round(sum(item.price_base * MONTH_FRACTION.get(item.frequency, 1.0) for item in items), 2)
        return ServiceSubList(items=items, total_base=total, base_currency=base_code)

    @classmethod
    async def create_for_user(
        cls,
        schema: ServiceSubCreate,
        user_id: uuid.UUID,
        session_maker: async_sessionmaker,
    ) -> ServiceSubResponse:
        from .dao import CurrencyDAO

        async with session_maker() as session:
            if await CurrencyDAO.find_one_or_none(session, code=schema.currency_id) is None:
                raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Unknown currency")
            category_id = None
            next_due = None
            if schema.account_id is not None:
                await cls._checked_account(session, schema.account_id, user_id)
                category_id = await cls._subscription_category(session, user_id, session_maker)
                # Bill from the start date itself: collect() catches up every
                # passed month, so the first record appears right away.
                next_due = schema.started_at
            values = {**schema.model_dump(), "user_id": user_id}
            values["category_id"] = category_id
            values["next_payment_date"] = next_due
            sub = await cls.dao.create(session, values)
            if schema.account_id is not None:
                # The visible automatic rule: bills from the start date.
                session.add(
                    ServiceSubRuleModel(
                        service_sub_id=sub.id,
                        frequency=schema.frequency,
                        next_payment_date=schema.started_at,
                        is_active=True,
                    )
                )
                await session.commit()
            sub_id = sub.id
            tracked = sub.account_id is not None
        # A same-day (or backdated) subscription must produce its record right
        # away, not wait for the next collect run.
        if tracked:
            await cls.collect_due(user_id, session_maker)
        async with session_maker() as session:
            fresh = await cls.dao.find_one_by_user(session, sub_id, user_id)
            base_code, base_rate, rates = await _rates(session, user_id)
            return _to_response(fresh, base_code, base_rate, rates)

    @classmethod
    async def update_for_user(
        cls,
        sub_id: int,
        schema: ServiceSubUpdate,
        user_id,
        session_maker: async_sessionmaker,
    ) -> ServiceSubResponse:
        from .dao import CurrencyDAO

        async with session_maker() as session:
            sub = await cls.dao.find_one_by_user(session, sub_id, user_id)
            if sub is None:
                raise _not_found()
            data = schema.model_dump(exclude_unset=True)
            rule_active = data.pop("rule_active", None)
            # Also stored on the subscription: a total needs it even without a billing rule.
            frequency = data.get("frequency")
            if "frequency" in data and frequency is None:
                data.pop("frequency")  # explicit null keeps the current frequency
            currency = data.get("currency_id", sub.currency_id)
            if await CurrencyDAO.find_one_or_none(session, code=currency) is None:
                raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Unknown currency")
            if "account_id" in data:
                account_id = data["account_id"]
                if account_id is None:
                    # Detaching the account stops the schedule; the category stays for history.
                    data["category_id"] = None
                    data["next_payment_date"] = None
                else:
                    await cls._checked_account(session, account_id, user_id)
                    data["category_id"] = await cls._subscription_category(session, user_id, session_maker)
                    if sub.next_payment_date is None or "started_at" in data:
                        data["next_payment_date"] = data.get("started_at", sub.started_at)
            for field, value in data.items():
                setattr(sub, field, value)
            # Keep the visible automatic rule in step with the subscription.
            rule = (
                (await session.execute(select(ServiceSubRuleModel).where(ServiceSubRuleModel.service_sub_id == sub.id)))
                .scalars()
                .first()
            )
            if sub.account_id is None or sub.category_id is None:
                if rule is not None:
                    await session.delete(rule)
            else:
                if rule is None:
                    rule = ServiceSubRuleModel(
                        service_sub_id=sub.id,
                        frequency=sub.frequency,
                        next_payment_date=sub.next_payment_date or sub.started_at,
                        is_active=True,
                    )
                    session.add(rule)
                else:
                    rule.next_payment_date = sub.next_payment_date or sub.started_at
                if frequency is not None:
                    rule.frequency = frequency
                if rule_active is not None:
                    rule.is_active = rule_active
            await session.commit()
            await session.refresh(sub)
            sub_id = sub.id
            tracked = sub.account_id is not None
        if tracked:
            await cls.collect_due(user_id, session_maker)
        async with session_maker() as session:
            fresh = await cls.dao.find_one_by_user(session, sub_id, user_id)
            base_code, base_rate, rates = await _rates(session, user_id)
            return _to_response(fresh, base_code, base_rate, rates)

    @classmethod
    async def delete_for_user(cls, sub_id: int, user_id, session_maker: async_sessionmaker) -> None:
        async with session_maker() as session:
            sub = await cls.dao.find_one_by_user(session, sub_id, user_id)
            if sub is None:
                raise _not_found()
            await session.delete(sub)
            await session.commit()

    @classmethod
    async def collect_due(cls, user_id, session_maker: async_sessionmaker) -> ServiceSubCollect:
        """Write a charge record for every due date that has passed.

        A tracked subscription bills from its start date: a never-charged one
        catches up from ``started_at``, not from the watermark. Existing
        (subscription, date) records are skipped, so nothing duplicates.
        """
        now = datetime.now()
        async with session_maker() as session:
            subs = await cls.dao.find_all_by_user(session, user_id)
            tracked = [s for s in subs if s.account_id and s.category_id]
            charged: set = set()
            if tracked:
                rows = (
                    await session.execute(
                        select(TransactionModel.service_sub_id, TransactionModel.date).where(
                            TransactionModel.service_sub_id.in_([s.id for s in tracked])
                        )
                    )
                ).all()
                charged = {(row.service_sub_id, row.date) for row in rows}
            # The charge is written in the account currency, so a USD-priced
            # subscription billed to a RUB account lands as a RUB record.
            accounts = {}
            if tracked:
                accounts = {
                    account.id: account
                    for account in (
                        await session.execute(
                            select(AccountModel).where(AccountModel.id.in_([sub.account_id for sub in tracked]))
                        )
                    )
                    .scalars()
                    .all()
                }
            base_code, base_rate, rates = await _rates(session, user_id)
        billed = {sub_id for sub_id, _ in charged}
        created = 0
        for sub in tracked:
            rule = sub.rule
            if rule is not None and not rule.is_active:
                continue  # paused rule: nothing bills until it is resumed
            frequency = rule.frequency if rule is not None else SubscriptionFrequency.MONTHLY
            charge_date = rule.next_payment_date if rule is not None else (sub.next_payment_date or sub.started_at)
            if sub.id not in billed and sub.started_at < charge_date:
                charge_date = sub.started_at
            if charge_date > now:
                continue
            while charge_date <= now:
                if (sub.id, charge_date) not in charged:
                    price = float(sub.price)
                    account = accounts.get(sub.account_id)
                    billed_in = account.currency_id if account is not None else sub.currency_id
                    amount = price
                    original_amount = None
                    if billed_in != sub.currency_id:
                        # The record lives in the account currency (and can be edited
                        # there); the subscription's own figure is kept for the list.
                        amount = convert_amount(
                            price,
                            rates.get(sub.currency_id, base_rate),
                            rates.get(billed_in, base_rate),
                        )
                        original_amount = price
                    await TransactionService.create_for_user(
                        schema=TransactionCreate(
                            account_id=sub.account_id,
                            category_id=sub.category_id,
                            amount=max(round(amount, 2), 0.01),
                            currency_id=billed_in,
                            service_sub_amount=original_amount,
                            service_sub_currency_id=sub.currency_id if original_amount is not None else None,
                            type=TransactionType.EXPENSE,
                            date=charge_date,
                            note=sub.name,
                            service_sub_id=sub.id,
                        ),
                        user_id=user_id,
                        session_maker=session_maker,
                    )
                    charged.add((sub.id, charge_date))
                    created += 1
                charge_date = calculate_next_payment_date(frequency, charge_date)
            async with session_maker() as session:
                stored = await session.get(ServiceSubscriptionModel, sub.id)
                if stored is not None:
                    stored.next_payment_date = charge_date
                stored_rule = (
                    (
                        await session.execute(
                            select(ServiceSubRuleModel).where(ServiceSubRuleModel.service_sub_id == sub.id)
                        )
                    )
                    .scalars()
                    .first()
                )
                if stored_rule is not None:
                    stored_rule.next_payment_date = charge_date
                await session.commit()
        return ServiceSubCollect(created=created)

    @classmethod
    async def charges_summary(
        cls, user_id, months: int, session_maker: async_sessionmaker
    ) -> List[ServiceSubMonthTotal]:
        """Monthly charge totals across all tracked subscriptions, in base currency."""
        since = datetime.now() - timedelta(days=months * 31 + 3)
        async with session_maker() as session:
            rows = (
                (
                    await session.execute(
                        select(TransactionModel).where(
                            TransactionModel.service_sub_id.in_(
                                select(ServiceSubscriptionModel.id).where(ServiceSubscriptionModel.user_id == user_id)
                            ),
                            TransactionModel.service_sub_id.is_not(None),
                            TransactionModel.date >= since,
                        )
                    )
                )
                .scalars()
                .all()
            )
            base_code, base_rate, rates = await _rates(session, user_id)
        totals: dict = {}
        for row in rows:
            key = row.date.strftime("%Y-%m")
            amount = convert_amount(row.amount, rates.get(row.currency_id, base_rate), base_rate)
            totals[key] = round(totals.get(key, 0.0) + amount, 2)
        # Zero-filled trailing months so the chart always has a continuous axis.
        now = datetime.now()
        base = now.year * 12 + (now.month - 1)
        points = []
        for index in range(months):
            absolute = base - (months - 1) + index
            key = f"{absolute // 12:04d}-{absolute % 12 + 1:02d}"
            points.append(ServiceSubMonthTotal(month=key, total=totals.get(key, 0.0)))
        return points


async def run_due_rules_once(session_maker: async_sessionmaker) -> int:
    """Execute every user's automatic billing rules once; returns records created."""
    async with session_maker() as session:
        user_ids = (
            (
                await session.execute(
                    select(ServiceSubscriptionModel.user_id)
                    .where(ServiceSubscriptionModel.account_id.is_not(None))
                    .distinct()
                )
            )
            .scalars()
            .all()
        )
    created = 0
    for user_id in user_ids:
        try:
            result = await ServiceSubService.collect_due(user_id, session_maker)
            created += result.created
        except Exception:
            logger.exception("Automatic billing failed for user %s", user_id)
    return created


async def subscription_rule_loop(session_maker: async_sessionmaker, interval: int = COLLECT_INTERVAL_SECONDS) -> None:
    """Background worker: run the automatic billing rules every ``interval`` seconds."""
    while True:
        try:
            await run_due_rules_once(session_maker)
        except Exception:
            logger.exception("Automatic billing run failed")
        await asyncio.sleep(interval)


@service_subs_router.get("", status_code=status.HTTP_200_OK, response_model=ServiceSubList)
async def list_service_subs(
    user: CurrentUser,
    session_maker: async_sessionmaker = Depends(get_async_session_maker),
) -> ServiceSubList:
    """All tracked subscriptions with recent charges and the total in base currency."""
    return await ServiceSubService.list_for_user(user.id, session_maker)


@service_subs_router.post("", status_code=status.HTTP_201_CREATED, response_model=ServiceSubResponse)
async def create_service_sub(
    schema: ServiceSubCreate,
    user: CurrentUser,
    session_maker: async_sessionmaker = Depends(get_async_session_maker),
) -> ServiceSubResponse:
    return await ServiceSubService.create_for_user(schema, user.id, session_maker)


@service_subs_router.post("/collect", status_code=status.HTTP_200_OK, response_model=ServiceSubCollect)
async def collect_service_subs(
    user: CurrentUser,
    session_maker: async_sessionmaker = Depends(get_async_session_maker),
) -> ServiceSubCollect:
    """Create records for subscriptions whose charge date has come."""
    return await ServiceSubService.collect_due(user.id, session_maker)


@service_subs_router.get("/charges-summary", status_code=status.HTTP_200_OK, response_model=List[ServiceSubMonthTotal])
async def service_subs_charges_summary(
    user: CurrentUser,
    months: int = Query(6, ge=1, le=24),
    session_maker: async_sessionmaker = Depends(get_async_session_maker),
) -> List[ServiceSubMonthTotal]:
    """Monthly totals of subscription charges in the base currency."""
    return await ServiceSubService.charges_summary(user.id, months, session_maker)


@service_subs_router.patch("/{sub_id}", status_code=status.HTTP_200_OK, response_model=ServiceSubResponse)
async def update_service_sub(
    sub_id: int,
    schema: ServiceSubUpdate,
    user: CurrentUser,
    session_maker: async_sessionmaker = Depends(get_async_session_maker),
) -> ServiceSubResponse:
    return await ServiceSubService.update_for_user(sub_id, schema, user.id, session_maker)


@service_subs_router.delete("/{sub_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_service_sub(
    sub_id: int,
    user: CurrentUser,
    session_maker: async_sessionmaker = Depends(get_async_session_maker),
) -> None:
    await ServiceSubService.delete_for_user(sub_id, user.id, session_maker)
