/** Analytics: a separate backend app, prefix `/api/analytics`. */
import { request } from './client'
import type {
  AccountShareDto,
  AnalyticsSummaryDto,
  CategoryShareDto,
  MatrixDto,
  TimeseriesDto,
} from './types'

export interface Range {
  startDate?: string
  endDate?: string
  /**
   * Explicit account selection, sent as a repeated `?account_ids=`.
   *
   * An empty list keeps the default statistics scope (everything except
   * excluded accounts). A non-empty list asks for exactly those accounts — the
   * server then counts an explicitly chosen account even if it is excluded from
   * statistics, so a saved link can open the report of an "invisible" account.
   */
  accountIds?: number[]
}

export interface CategoryShareResponse {
  items: CategoryShareDto[]
  total: number
}

export interface AccountShareResponse {
  items: AccountShareDto[]
  total: number
}

export function getSummary(range: Range & { compare?: boolean } = {}): Promise<AnalyticsSummaryDto> {
  return request<AnalyticsSummaryDto>('/analytics/summary', {
    query: {
      start_date: range.startDate,
      end_date: range.endDate,
      compare: range.compare ?? true,
      account_ids: range.accountIds,
    },
  })
}

export function getTimeseries(
  params: Range & {
    metric?: 'cashflow' | 'balance'
    groupBy?: 'day' | 'week' | 'month'
    /** One balance curve per account in `series` (metric=balance only) */
    splitByAccount?: boolean
  } = {},
): Promise<TimeseriesDto> {
  return request<TimeseriesDto>('/analytics/timeseries', {
    query: {
      metric: params.metric ?? 'cashflow',
      group_by: params.groupBy ?? 'day',
      start_date: params.startDate,
      end_date: params.endDate,
      account_ids: params.accountIds,
      split_by_account: params.splitByAccount,
    },
  })
}

export function getByCategory(
  params: Range & {
    type?: 'income' | 'expense' | 'transfer'
    parentId?: number
    includeChildren?: boolean
    rollup?: boolean
  } = {},
): Promise<CategoryShareResponse> {
  return request<CategoryShareResponse>('/analytics/by-category', {
    query: {
      transaction_type: params.type ?? 'expense',
      parent_id: params.parentId,
      include_children: params.includeChildren ?? true,
      rollup: params.rollup ?? false,
      start_date: params.startDate,
      end_date: params.endDate,
      account_ids: params.accountIds,
    },
  })
}

export function getByAccount(range: Range = {}): Promise<AccountShareResponse> {
  return request<AccountShareResponse>('/analytics/by-account', {
    query: {
      start_date: range.startDate,
      end_date: range.endDate,
      account_ids: range.accountIds,
    },
  })
}

export function getMatrix(
  params: Range & {
    months?: number
    type?: 'income' | 'expense' | 'transfer'
    rollup?: boolean
    endDate?: string
  } = {},
): Promise<MatrixDto> {
  return request<MatrixDto>('/analytics/matrix', {
    query: {
      months: params.months ?? 6,
      transaction_type: params.type ?? 'expense',
      rollup: params.rollup ?? true,
      end_date: params.endDate,
      account_ids: params.accountIds,
    },
  })
}
