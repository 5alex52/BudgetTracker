"""Analytics HTTP layer: GET-only endpoints."""

from datetime import datetime
from typing import List
from typing import Optional

from fastapi import APIRouter
from fastapi import Depends
from fastapi import Query
from fastapi import Request
from fastapi import status
from sqlalchemy.ext.asyncio import async_sessionmaker
from src.database import get_async_session_maker
from src.finance.schemas import CategoryType
from src.finance.schemas import TransactionType

from .dependencies import CurrentUser
from .schemas import AccountShareResponse
from .schemas import AnalyticsSummary
from .schemas import CategoryShareResponse
from .schemas import MatrixResponse
from .schemas import TimeseriesResponse
from .viewsets import AnalyticsViewSet

analytics_router = APIRouter(prefix="/api/analytics", tags=["Analytics"])


@analytics_router.get("/summary", status_code=status.HTTP_200_OK, response_model=AnalyticsSummary)
async def get_analytics_summary(
    request: Request,
    user: CurrentUser,
    start_date: Optional[datetime] = Query(None, description="Period start"),
    end_date: Optional[datetime] = Query(None, description="Period end"),
    compare: bool = Query(True, description="Compare with the previous period of the same length"),
    account_ids: List[int] = Query(
        default_factory=list,
        description="Only these accounts: an explicitly chosen account counts even if excluded from statistics",
    ),
    session_maker: async_sessionmaker = Depends(get_async_session_maker),
) -> AnalyticsSummary:
    """Income, expense and net for the period in the base currency."""
    return await AnalyticsViewSet.summary(
        request=request,
        user=user,
        start_date=start_date,
        end_date=end_date,
        compare=compare,
        account_ids=account_ids,
        session_maker=session_maker,
    )


@analytics_router.get("/timeseries", status_code=status.HTTP_200_OK, response_model=TimeseriesResponse)
async def get_analytics_timeseries(
    request: Request,
    user: CurrentUser,
    metric: str = Query("cashflow", pattern="^(cashflow|balance)$", description="cashflow or balance"),
    group_by: str = Query("day", pattern="^(day|week|month)$", description="Grouping step"),
    start_date: Optional[datetime] = Query(None, description="Period start"),
    end_date: Optional[datetime] = Query(None, description="Period end"),
    account_ids: List[int] = Query(
        default_factory=list,
        description="Only these accounts: an explicitly chosen account counts even if excluded from statistics",
    ),
    split_by_account: bool = Query(False, description="Add one balance curve per account (metric=balance)"),
    session_maker: async_sessionmaker = Depends(get_async_session_maker),
) -> TimeseriesResponse:
    """Series for Overview charts: cash flow or balance by interval."""
    return await AnalyticsViewSet.timeseries(
        request=request,
        user=user,
        metric=metric,
        group_by=group_by,
        start_date=start_date,
        end_date=end_date,
        account_ids=account_ids,
        split_by_account=split_by_account,
        session_maker=session_maker,
    )


@analytics_router.get("/by-category", status_code=status.HTTP_200_OK, response_model=CategoryShareResponse)
async def get_analytics_by_category(
    request: Request,
    user: CurrentUser,
    transaction_type: Optional[TransactionType] = Query(None, description="Record type"),
    parent_id: Optional[int] = Query(None, description="Drill into subcategories of this category"),
    include_children: bool = Query(True, description="Include subcategories"),
    rollup: bool = Query(False, description="Roll up subcategories into parent categories"),
    start_date: Optional[datetime] = Query(None),
    end_date: Optional[datetime] = Query(None),
    account_ids: List[int] = Query(
        default_factory=list,
        description="Only these accounts: an explicitly chosen account counts even if excluded from statistics",
    ),
    session_maker: async_sessionmaker = Depends(get_async_session_maker),
) -> CategoryShareResponse:
    """Category shares in expenses or income for the period."""
    return await AnalyticsViewSet.by_category(
        request=request,
        user=user,
        category_type=(CategoryType(transaction_type.value) if transaction_type else None),
        parent_id=parent_id,
        include_children=include_children,
        rollup=rollup,
        start_date=start_date,
        end_date=end_date,
        account_ids=account_ids,
        session_maker=session_maker,
    )


@analytics_router.get("/by-account", status_code=status.HTTP_200_OK, response_model=AccountShareResponse)
async def get_analytics_by_account(
    request: Request,
    user: CurrentUser,
    start_date: Optional[datetime] = Query(None),
    end_date: Optional[datetime] = Query(None),
    account_ids: List[int] = Query(
        default_factory=list,
        description="Only these accounts: an explicitly chosen account counts even if excluded from statistics",
    ),
    session_maker: async_sessionmaker = Depends(get_async_session_maker),
) -> AccountShareResponse:
    """Account turnover for the period."""
    return await AnalyticsViewSet.by_account(
        request=request,
        user=user,
        start_date=start_date,
        end_date=end_date,
        account_ids=account_ids,
        session_maker=session_maker,
    )


@analytics_router.get("/matrix", status_code=status.HTTP_200_OK, response_model=MatrixResponse)
async def get_analytics_matrix(
    request: Request,
    user: CurrentUser,
    months: int = Query(6, ge=1, le=36, description="How many months to show"),
    transaction_type: Optional[TransactionType] = Query(None, description="Record type"),
    rollup: bool = Query(True, description="Roll up subcategories into parent categories"),
    end_date: Optional[datetime] = Query(None, description="Last day of the report"),
    account_ids: List[int] = Query(
        default_factory=list,
        description="Only these accounts: an explicitly chosen account counts even if excluded from statistics",
    ),
    session_maker: async_sessionmaker = Depends(get_async_session_maker),
) -> MatrixResponse:
    """Categories × months report for the analytics page."""
    return await AnalyticsViewSet.matrix(
        request=request,
        user=user,
        months=months,
        category_type=(CategoryType(transaction_type.value) if transaction_type else None),
        rollup=rollup,
        end_date=end_date,
        account_ids=account_ids,
        session_maker=session_maker,
    )
