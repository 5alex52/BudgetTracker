import { Fragment, useCallback, useEffect, useMemo, useRef, useState, type ComponentType, type ReactNode } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import type { DateRange } from 'react-day-picker'
import {
  ChartLine,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Download,
  Info,
  PiggyBank,
  TrendingDown,
  TrendingUp,
  Wallet,
  ArrowLeftRight,
} from 'lucide-react'
import { useI18n } from '@/i18n'
import { cn } from '@/__shared__/utils/cn'
import { toLocalDateISO } from '@/__shared__/utils/format'
import type { ApiError } from '@/api'
import type { MatrixDto, MatrixRowDto } from '@/api/types'
import { analyticsApi, transactionsApi } from '@/api'
import {
  DEFAULT_CATEGORY_COLOR,
  accountTint,
  toBalancePoints,
  toCashflowPoints,
  toDonutSegments,
  toAccountShares,
  toBarSegments,
} from '@/api/mappers'
import { useApiQuery } from '@/hooks/useApi'
import { useAuthStore } from '@/store/auth'
import { useFinanceStore } from '@/store/finance'
import { AppShell } from '@/components/layout/AppShell'
import { Amount, TrendBadge } from '@/components/data/Amount'
import { Card, CardHeader } from '@/components/ui/card'
import { SegmentedControl } from '@/components/ui/toggles'
import { Button } from '@/components/ui/button'
import {
  PERIOD_PRESET_LABELS,
  PeriodPicker,
  isPeriodPreset,
  type PeriodPreset,
  type PeriodPresetKey,
} from '@/components/data/PeriodPicker'
import { readableOnTint } from '@/__shared__/utils/contrast'
import { useTheme } from '@/hooks/useTheme'
import {
  BarChart,
  CalendarHeatmap,
  DeltaBarChart,
  DonutChart,
  LineChart,
  StackedAreaChart,
  StackedBalanceChart,
  WaterfallChart,
  type ColoredSeries,
  type DeltaPoint,
  type HeatmapDay,
  type WaterfallStep,
} from '@/components/charts/charts'
import { Sheet, SheetContent } from '@/components/ui/dialogs'
import { CategoryIcon } from '@/__shared__/utils/category-icon'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/overlays'
import { EmptyState, SkeletonBlock, SkeletonRows } from '@/components/ui/empty-state'
import { useToast } from '@/components/ui/toast'
import { ScrollHost } from '@/components/motion'
import { AccountFilter } from './AccountFilter'
import {
  DEFAULT_PERIOD,
  formatAccounts,
  formatDateValue,
  parseAccounts,
  parseDate,
  parsePeriod,
  parseTab,
  rangeLabel,
  resolveRange,
} from './url-state'

type ReportRow = {
  id: string
  name: string
  icon?: string
  color?: string
  values: number[]
  trends: Array<number | null>
  children: ReportRow[]
}

type ReportSection = {
  key: 'income' | 'expense'
  total: ReportRow
  rows: ReportRow[]
}

type CategoryMeta = { name: string; icon: string | null; color: string | null }

/** Percent vs the previous month; the first month has no baseline. */
function trendSeries(values: number[]): Array<number | null> {
  return values.map((value, index) => {
    if (index === 0) return null
    const previous = values[index - 1]
    if (!previous) return null
    return Math.round(((value - previous) / Math.abs(previous)) * 10000) / 100
  })
}

function sumSeries(series: number[][]): number[] {
  return series[0]?.map((_, index) => series.reduce((sum, values) => sum + (values[index] ?? 0), 0)) ?? []
}

function toReportRow(
  id: string,
  meta: CategoryMeta,
  values: number[],
  sign: 1 | -1,
  children: ReportRow[] = [],
): ReportRow {
  return {
    id,
    name: meta.name,
    icon: meta.icon ?? undefined,
    color: meta.color ?? undefined,
    values: values.map((value) => value * sign),
    trends: trendSeries(values),
    children,
  }
}

/** Parents are rolled up from subcategories: a parent row may have no direct spending. */
function buildReportSection(
  matrix: MatrixDto,
  key: 'income' | 'expense',
  totalLabel: string,
  metaById: Map<number, CategoryMeta>,
): ReportSection {
  const sign = key === 'expense' ? -1 : 1
  const rows = matrix.rows.filter(
    (row): row is MatrixRowDto & { category_id: number } => row.category_id !== null,
  )
  const byId = new Map(rows.map((row) => [row.category_id, row]))
  const parentIds = new Set(rows.map((row) => row.parent_id ?? row.category_id))

  const parents: ReportRow[] = []
  for (const parentId of parentIds) {
    const parent = byId.get(parentId)
    const children = rows.filter((row) => row.parent_id === parentId)
    const meta = parent
      ? { name: parent.name, icon: parent.icon, color: parent.color }
      : metaById.get(parentId)
    if (!meta) continue

    const combined = sumSeries([
      parent?.values ?? matrix.months.map(() => 0),
      ...children.map((row) => row.values),
    ])
    const visibleChildren = children
      .map((child) =>
        toReportRow(
          `${key}-${child.category_id}`,
          {
            name: child.name,
            icon: child.icon,
            color: child.color,
          },
          child.values,
          sign,
        ),
      )
      .filter((child) => child.values.slice(1).some((value) => value !== 0))
      .sort((left, right) => right.values.reduce((sum, value) => sum + Math.abs(value), 0) - left.values.reduce((sum, value) => sum + Math.abs(value), 0))

    if (!combined.slice(1).some((value) => value !== 0) && visibleChildren.length === 0) continue
    parents.push(toReportRow(`${key}-${parentId}`, meta, combined, sign, visibleChildren))
  }

  parents.sort(
    (left, right) =>
      right.values.reduce((sum, value) => sum + Math.abs(value), 0) -
      left.values.reduce((sum, value) => sum + Math.abs(value), 0),
  )

  const totalValues = sumSeries(rows.map((row) => row.values))
  return {
    key,
    total: toReportRow(`${key}-total`, { name: totalLabel, icon: null, color: null }, totalValues, sign),
    rows: parents,
  }
}

/** `2026-10` → "октябрь 2026" */
function monthTitle(key: string, locale: 'ru' | 'en'): string {
  if (!key) return ''
  const date = new Date(`${key}-01T00:00:00`)
  if (Number.isNaN(date.getTime())) return key
  const month = new Intl.DateTimeFormat(locale === 'ru' ? 'ru-RU' : 'en-US', { month: 'long' }).format(date)
  return `${month} ${date.getFullYear()}`
}

/** `2026-10` → "окт. 2026" / "Oct 2026" — a month inside a range, next to its year. */
function monthYear(key: string, locale: 'ru' | 'en'): string {
  if (!key) return ''
  const date = new Date(`${key}-01T00:00:00`)
  if (Number.isNaN(date.getTime())) return key
  const month = new Intl.DateTimeFormat(locale === 'ru' ? 'ru-RU' : 'en-US', { month: 'short' }).format(date)
  return `${month} ${date.getFullYear()}`
}

/**
 * The months the categories×months matrix renders, derived from the dates its
 * request is made with: the endpoint answers with `months` keys counted back
 * from the month of `endDate`, so the last key is that month and each earlier
 * one steps back. A heading that names this window cannot drift from the data.
 */
function matrixMonthKeys(endDate: string, months: number): string[] {
  const [year, month] = endDate.split('-').map((part) => Number(part))
  if (!year || !month || months < 1) return []
  return Array.from({ length: months }, (_, index) => {
    const offset = month - 1 - (months - 1 - index)
    const shifted = year + Math.floor(offset / 12)
    return `${String(shifted).padStart(4, '0')}-${String(((offset % 12) + 12) % 12 + 1).padStart(2, '0')}`
  })
}

/**
 * A range of months that names each year once: within one year "июль —
 * декабрь 2026", across two "дек. 2025 — март 2026". The year lives in the
 * heading, so the first month of a same-year range does not repeat it.
 */
function monthRangeLabel(months: string[], locale: 'ru' | 'en'): string {
  const first = months[0] ?? ''
  const last = months[months.length - 1] ?? ''
  if (!first || !last) return ''
  if (first === last) return monthYear(last, locale)
  const lastTitle = monthTitle(last, locale)
  if (locale === 'ru' && first.slice(0, 4) === last.slice(0, 4)) {
    const date = new Date(`${first}-01T00:00:00`)
    const name = new Intl.DateTimeFormat('ru-RU', { month: 'long' }).format(date)
    return `${name} — ${lastTitle}`
  }
  return `${monthYear(first, locale)} — ${lastTitle}`
}

/** `2026-10` → "окт." — an axis label, so the year lives in the card subtitle. */
function monthShort(key: string, locale: 'ru' | 'en'): string {
  if (!key) return ''
  const date = new Date(`${key}-01T00:00:00`)
  if (Number.isNaN(date.getTime())) return key
  return new Intl.DateTimeFormat(locale === 'ru' ? 'ru-RU' : 'en-US', { month: 'short' }).format(date)
}

/** `2026-10-04` → "4 окт." — the label of one day of a series. */
function dayShort(value: string, locale: 'ru' | 'en'): string {
  const date = new Date(`${value.slice(0, 10)}T00:00:00`)
  if (Number.isNaN(date.getTime())) return value
  return new Intl.DateTimeFormat(locale === 'ru' ? 'ru-RU' : 'en-US', { day: 'numeric', month: 'short' }).format(date)
}

/** The same day spelled out for a heading: "4 октября 2026 г." */
function dayLong(value: string, locale: 'ru' | 'en'): string {
  const date = new Date(`${value.slice(0, 10)}T00:00:00`)
  if (Number.isNaN(date.getTime())) return value
  return new Intl.DateTimeFormat(locale === 'ru' ? 'ru-RU' : 'en-US', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  }).format(date)
}

/**
 * "Analytics": one period, one account scope, four tabs.
 *
 * The period and the accounts are the two things this page is about, so they sit
 * in the sticky header and are stored in the URL: a link reopens the same report,
 * on the same tab, for the same accounts. Everything else is a view of that
 * choice — the summary tiles, the categories×months table and the chart grid.
 * All numbers still come from the five analytics endpoints; the page only
 * decides which period and which accounts they are asked for.
 */
export function AnalyticsPage() {
  const { t, locale, number } = useI18n()
  const { isDark } = useTheme()
  const { toast } = useToast()
  const [searchParams, setSearchParams] = useSearchParams()
  const baseCurrency = useFinanceStore((state) => state.baseCurrency)
  const categories = useFinanceStore((state) => state.categories)
  const accounts = useFinanceStore((state) => state.accounts)

  /* ------------------------------- URL state ------------------------------- */

  const tab = parseTab(searchParams.get('tab'))
  /* The base period from Settings is the page's default; the URL overrides it. */
  const savedPeriod = useAuthStore((state) => state.user?.default_period)
  const basePreset: PeriodPreset = isPeriodPreset(savedPeriod) ? savedPeriod : DEFAULT_PERIOD
  const preset = parsePeriod(searchParams.get('period'), basePreset)
  const customFrom = useMemo(() => parseDate(searchParams.get('from')), [searchParams])
  const customTo = useMemo(() => parseDate(searchParams.get('to')), [searchParams])

  /* An id that is not in the account list is a deleted account from an old
     link: it is dropped instead of asking the server for someone else's id. */
  const selectedAccountIds = useMemo(() => {
    const ids = parseAccounts(searchParams.get('accounts'))
    if (accounts.length === 0) return ids
    const known = new Set(accounts.map((account) => Number(account.id)))
    return ids.filter((id) => known.has(id))
  }, [accounts, searchParams])
  const accountsKey = selectedAccountIds.join(',')

  const range = useMemo<DateRange | undefined>(
    () => resolveRange(preset, customFrom, customTo),
    [preset, customFrom, customTo],
  )
  const startDate = range?.from ? toLocalDateISO(range.from) : undefined
  const endDate = range?.to ? toLocalDateISO(range.to) : undefined
  /** What the cards say under their titles: the preset name or the exact dates. */
  const periodText = preset === 'custom' ? rangeLabel(range, locale) || t('period.empty') : t(PERIOD_PRESET_LABELS[preset])

  const patchParams = useCallback(
    (patch: Record<string, string | null>) => {
      setSearchParams(
        (current) => {
          const next = new URLSearchParams(current)
          for (const [key, value] of Object.entries(patch)) {
            if (value === null) next.delete(key)
            else next.set(key, value)
          }
          return next
        },
        { replace: true },
      )
    },
    [setSearchParams],
  )

  /* A preset click also reports its dates (the dashboard needs them); here the
     dates are derived from the preset, so that second call is skipped. */
  const rangeFromPreset = useRef(false)

  const changePreset = (next: PeriodPresetKey) => {
    // `custom` arrives from the calendar: the range handler writes the dates and the key
    if (next === 'custom') return
    rangeFromPreset.current = true
    setReportOffset(0)
    patchParams({ period: next === basePreset ? null : next, from: null, to: null })
  }

  const changeRange = (next: DateRange | undefined) => {
    if (rangeFromPreset.current) {
      rangeFromPreset.current = false
      return
    }
    setReportOffset(0)
    patchParams({
      period: 'custom',
      from: next?.from ? formatDateValue(next.from) : null,
      to: next?.to ? formatDateValue(next.to) : null,
    })
  }

  const changeTab = (next: string) => patchParams({ tab: next === 'report' ? null : next })

  const changeAccounts = (ids: number[]) => patchParams({ accounts: formatAccounts(ids) })

  /* -------------------------------- report --------------------------------- */

  const [monthCount, setMonthCount] = useState(6)
  /** How many months back the categories×months table ends; the period sets the base. */
  const [reportOffset, setReportOffset] = useState(0)

  const reportEndDate = useMemo(() => {
    const base = range?.to ?? new Date()
    const date = new Date(base.getFullYear(), base.getMonth() + reportOffset + 1, 0)
    return toLocalDateISO(date)
  }, [range?.to, reportOffset])

  /*
   * The trend of the first visible month needs one more month to the left —
   * so we request one month more than we show.
   */
  const reportMonths = monthCount + 1
  const expenseMatrix = useApiQuery(
    () =>
      analyticsApi.getMatrix({
        months: reportMonths,
        type: 'expense',
        rollup: false,
        endDate: reportEndDate,
        accountIds: selectedAccountIds,
      }),
    [reportMonths, reportEndDate, accountsKey],
  )
  const incomeMatrix = useApiQuery(
    () =>
      analyticsApi.getMatrix({
        months: reportMonths,
        type: 'income',
        rollup: false,
        endDate: reportEndDate,
        accountIds: selectedAccountIds,
      }),
    [reportMonths, reportEndDate, accountsKey],
  )

  /* ------------------------------- the period ------------------------------ */

  /*
   * Bucket width follows the chosen period: 7 days read badly as one bar a week,
   * a year reads badly as 365 points. The server accepts day/week/month — this
   * only picks the step at which the same data is legible.
   */
  const groupBy = useMemo<'day' | 'week' | 'month'>(() => {
    if (!range?.from || !range?.to) return 'week'
    const days = Math.round((range.to.getTime() - range.from.getTime()) / 86_400_000) + 1
    if (!Number.isFinite(days) || days <= 0) return 'week'
    return days <= 31 ? 'day' : days <= 120 ? 'week' : 'month'
  }, [range?.from, range?.to])

  const summary = useApiQuery(
    () =>
      analyticsApi.getSummary({ startDate, endDate, compare: true, accountIds: selectedAccountIds }),
    [startDate, endDate, accountsKey],
  )
  const balanceSeries = useApiQuery(
    () =>
      analyticsApi.getTimeseries({
        metric: 'balance',
        groupBy,
        startDate,
        endDate,
        accountIds: selectedAccountIds,
      }),
    [groupBy, startDate, endDate, accountsKey],
  )
  const cashflowSeries = useApiQuery(
    () =>
      analyticsApi.getTimeseries({
        metric: 'cashflow',
        groupBy,
        startDate,
        endDate,
        accountIds: selectedAccountIds,
      }),
    [groupBy, startDate, endDate, accountsKey],
  )
  const expenseStructure = useApiQuery(
    () => analyticsApi.getByCategory({ type: 'expense', startDate, endDate, accountIds: selectedAccountIds }),
    [startDate, endDate, accountsKey],
  )
  const incomeStructure = useApiQuery(
    () => analyticsApi.getByCategory({ type: 'income', startDate, endDate, accountIds: selectedAccountIds }),
    [startDate, endDate, accountsKey],
  )
  const accountShares = useApiQuery(
    () => analyticsApi.getByAccount({ startDate, endDate, accountIds: selectedAccountIds }),
    [startDate, endDate, accountsKey],
  )

  /* ---------------------------- the new charts ----------------------------- */

  /*
   * The calendar heatmap needs one bucket per day whatever step the cashflow
   * bar chart uses, so it asks for the same series at day resolution. Short
   * periods share the answer with the bars (groupBy === 'day') — the grid below
   * reuses `cashflowSeries` then, and no second request is made.
   */
  const dailySeries = useApiQuery(
    () =>
      analyticsApi.getTimeseries({
        metric: 'cashflow',
        groupBy: 'day',
        startDate,
        endDate,
        accountIds: selectedAccountIds,
      }),
    [startDate, endDate, accountsKey],
  )

  /* The previous period of the same length: the summary already compares totals,
     but comparing categories needs their own breakdown for those dates. */
  const previousDates = useMemo(() => {
    if (!range?.from || !range?.to) return null
    const days = Math.round((range.to.getTime() - range.from.getTime()) / 86_400_000) + 1
    if (!Number.isFinite(days) || days <= 0) return null
    const to = new Date(range.from.getFullYear(), range.from.getMonth(), range.from.getDate() - 1)
    const from = new Date(to.getFullYear(), to.getMonth(), to.getDate() - (days - 1))
    return { startDate: toLocalDateISO(from), endDate: toLocalDateISO(to) }
  }, [range?.from, range?.to])

  const previousExpenses = useApiQuery(
    () =>
      previousDates
        ? analyticsApi.getByCategory({
            type: 'expense',
            startDate: previousDates.startDate,
            endDate: previousDates.endDate,
            accountIds: selectedAccountIds,
          })
        : Promise.resolve({ items: [], total: 0 }),
    [previousDates?.startDate, previousDates?.endDate, accountsKey],
  )

  /* Net worth split by account: one band per account for the same period. */
  const balanceByAccount = useApiQuery(
    () =>
      analyticsApi.getTimeseries({
        metric: 'balance',
        groupBy,
        splitByAccount: true,
        startDate,
        endDate,
        accountIds: selectedAccountIds,
      }),
    [groupBy, startDate, endDate, accountsKey],
  )

  /* ------------------------------ report rows ------------------------------ */

  const report = useMemo(() => {
    const source = expenseMatrix.data ?? incomeMatrix.data
    const metaById = new Map<number, CategoryMeta>()
    categories.forEach((category) =>
      metaById.set(category.id, { name: category.name, icon: category.icon, color: category.color }),
    )
    ;[incomeMatrix.data, expenseMatrix.data].forEach((matrix) =>
      matrix?.rows.forEach((row) => {
        if (row.category_id !== null) {
          metaById.set(row.category_id, { name: row.name, icon: row.icon, color: row.color })
        }
      }),
    )

    const sections: ReportSection[] = []
    if (incomeMatrix.data) {
      sections.push(buildReportSection(incomeMatrix.data, 'income', t('analytics.totalIncome'), metaById))
    }
    if (expenseMatrix.data) {
      sections.push(buildReportSection(expenseMatrix.data, 'expense', t('analytics.totalExpense'), metaById))
    }
    return { months: source?.months.slice(1) ?? [], sections }
  }, [categories, expenseMatrix.data, incomeMatrix.data, t])

  const [expanded, setExpanded] = useState<Set<string>>(new Set())
  const toggleExpanded = (id: string) =>
    setExpanded((current) => {
      const next = new Set(current)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })

  /* ------------------------------- chart data ------------------------------ */

  const balancePoints = useMemo(
    () => (balanceSeries.data ? toBalancePoints(balanceSeries.data, locale) : []),
    [balanceSeries.data, locale],
  )
  const cashflowPoints = useMemo(
    () => (cashflowSeries.data ? toCashflowPoints(cashflowSeries.data, locale) : []),
    [cashflowSeries.data, locale],
  )
  const segments = useMemo(
    () => (expenseStructure.data ? toDonutSegments(expenseStructure.data.items, 6) : []),
    [expenseStructure.data],
  )
  const incomeSegments = useMemo(
    () => (incomeStructure.data ? toBarSegments(incomeStructure.data.items, 6) : []),
    [incomeStructure.data],
  )
  const expenseSegments = useMemo(
    () => (expenseStructure.data ? toBarSegments(expenseStructure.data.items, 6) : []),
    [expenseStructure.data],
  )
  const shares = useMemo(
    () => (accountShares.data ? toAccountShares(accountShares.data.items) : []),
    [accountShares.data],
  )
  /** Legend of the donut: exactly the categories the ring is drawn from. */
  const expenseLegend = expenseStructure.data?.items.slice(0, 6) ?? []

  /* -------------------------------- totals --------------------------------- */

  const totals = summary.data
  const change = summary.data?.change
  const previous = totals?.previous ?? null

  const savingsRate =
    totals && totals.income > 0 ? ((totals.income - totals.expense) / totals.income) * 100 : null
  const previousRate =
    previous && previous.income > 0 ? ((previous.income - previous.expense) / previous.income) * 100 : null
  const rateChange = savingsRate !== null && previousRate !== null ? savingsRate - previousRate : null

  /* --------------------------- the charts' data ---------------------------- */

  /** The day whose records the heatmap opened; `null` — the sheet is closed. */
  const [selectedDay, setSelectedDay] = useState<string | null>(null)

  /*
   * Expenses by category by month: the report table already rolls parents up
   * and sorts them by weight, so the stack is its first six rows plus one
   * "other" band — a legend of twenty categories is not a chart.
   */
  const expenseStack = useMemo(() => {
    const section = report.sections.find((item) => item.key === 'expense')
    const months = report.months
    if (!section || months.length === 0) return { points: [], series: [] as ColoredSeries[] }
    const head = section.rows.slice(0, 6)
    const tail = section.rows.slice(6)
    const series: ColoredSeries[] = head.map((row) => ({
      key: row.id,
      name: row.name,
      color: row.color || DEFAULT_CATEGORY_COLOR,
    }))
    if (tail.length > 0) {
      series.push({ key: 'other', name: t('dashboard.otherCategories'), color: DEFAULT_CATEGORY_COLOR })
    }
    const points = months.map((month, index) => {
      const point: { label: string } & Record<string, string | number | null> = {
        label: monthShort(month, locale),
      }
      head.forEach((row) => {
        point[row.id] = Math.abs(row.values[index + 1] ?? 0)
      })
      if (tail.length > 0) {
        point.other = tail.reduce((sum, row) => sum + Math.abs(row.values[index + 1] ?? 0), 0)
      }
      return point
    })
    return { points, series }
  }, [locale, report, t])

  /* The heatmap wants one cell per day; a month-long period already has that
     answer from the bar chart, so the shared response is reused. */
  const heatmapSource = groupBy === 'day' ? cashflowSeries : dailySeries
  const heatmapDays = useMemo<HeatmapDay[]>(() => {
    /* Dates arrive as timestamps ("2026-11-05 00:00:00"); the calendar and the
       drill-down both work in plain days. */
    const spent = new Map(
      (heatmapSource.data?.points ?? []).map((point) => [
        point.date.slice(0, 10),
        Math.abs(point.expense ?? 0),
      ]),
    )
    /*
     * The API returns the days that had money in them, not the days of the
     * period. A calendar with holes is not a calendar: quiet days are drawn as
     * level-0 cells, so a month reads as a month.
     */
    const dayCount =
      range?.from && range?.to
        ? Math.round((range.to.getTime() - range.from.getTime()) / 86_400_000) + 1
        : 0
    if (range?.from && Number.isFinite(dayCount) && dayCount > 0 && dayCount <= 400) {
      const days: HeatmapDay[] = []
      for (let index = 0; index < dayCount; index += 1) {
        const date = new Date(range.from.getFullYear(), range.from.getMonth(), range.from.getDate() + index)
        const key = toLocalDateISO(date)
        days.push({ date: key, value: spent.get(key) ?? 0 })
      }
      return days
    }
    return [...spent].map(([date, value]) => ({ date, value }))
  }, [heatmapSource.data, range?.from, range?.to])

  /** A calendar of zeroes is an empty state, not a chart. */
  const heatmapHasSpending = heatmapDays.some((day) => day.value > 0)

  /** Category by category: this period against the period before it. */
  const deltaPoints = useMemo<DeltaPoint[]>(() => {
    const current = expenseStructure.data?.items ?? []
    if (current.length === 0) return []
    const before = new Map(
      (previousExpenses.data?.items ?? []).map((item) => [item.category_id, Math.abs(item.total)]),
    )
    return current.slice(0, 8).map((item) => ({
      label: item.name,
      current: Math.abs(item.total),
      previous: before.get(item.category_id) ?? 0,
    }))
  }, [expenseStructure.data, previousExpenses.data])

  /** Income → the five heaviest categories → the rest → what is left. */
  const waterfallSteps = useMemo<WaterfallStep[]>(() => {
    if (!totals) return []
    const items = expenseStructure.data?.items ?? []
    const head = items.slice(0, 5)
    const tail = items.slice(5)
    const steps: WaterfallStep[] = [
      { label: t('analytics.totalIncome'), value: totals.income, kind: 'total' },
    ]
    head.forEach((item) => {
      steps.push({ label: item.name, value: -Math.abs(item.total), kind: 'delta' })
    })
    if (tail.length > 0) {
      steps.push({
        label: t('dashboard.otherCategories'),
        value: -tail.reduce((sum, item) => sum + Math.abs(item.total), 0),
        kind: 'delta',
      })
    }
    /* Income minus every expense step: what is left of the period's income. */
    steps.push({
      label: t('dashboard.balance'),
      value: totals.income - Math.abs(totals.expense),
      kind: 'total',
    })
    return steps
  }, [expenseStructure.data, t, totals])

  /** Net worth split by account: the six heaviest accounts get a band each. */
  const balanceStack = useMemo(() => {
    const all = balanceByAccount.data?.series ?? []
    if (all.length === 0) return { points: [], series: [] as ColoredSeries[] }
    const lastValue = (account: (typeof all)[number]) => Math.abs(account.points[account.points.length - 1]?.value ?? 0)
    const picked = [...all].sort((left, right) => lastValue(right) - lastValue(left)).slice(0, 6)
    const dates = picked[0]?.points.map((point) => point.date) ?? []
    const rows = picked.map((account) => ({
      key: String(account.account_id),
      byDate: new Map(account.points.map((point) => [point.date, point.value])),
    }))
    const series: ColoredSeries[] = picked.map((account) => ({
      key: String(account.account_id),
      name: account.name,
      color: account.color || accountTint(account.account_id),
    }))
    const points = dates.map((date) => {
      const point: { label: string } & Record<string, string | number | null> = { label: dayShort(date, locale) }
      rows.forEach((row) => {
        point[row.key] = row.byDate.get(date) ?? 0
      })
      return point
    })
    return { points, series }
  }, [balanceByAccount.data, locale])

  /** Flat zero lines for every account are an empty state too. */
  const balanceStackHasMoney = balanceStack.points.some((point) =>
    balanceStack.series.some((item) => Math.abs(Number(point[item.key] ?? 0)) > 0),
  )

  const reportRangeText = report.months.length
    ? `${monthTitle(report.months[0] ?? '', locale)} — ${monthTitle(report.months[report.months.length - 1] ?? '', locale)}`
    : periodText

  /*
   * The window «Тренды категорий» is drawn for: its own 3/6/12 control and its
   * own month stepper, computed from the same `endDate` and month count the
   * matrix request is made with. The toolbar period says nothing about it —
   * with "Этот год" and the selector on 6 the card shows July—December, and a
   * heading built from the preset would name a window it does not draw.
   */
  const trendWindowMonths = useMemo(
    () => matrixMonthKeys(reportEndDate, monthCount),
    [reportEndDate, monthCount],
  )
  const trendWindowText = monthRangeLabel(trendWindowMonths, locale)

  /* --------------------------------- errors -------------------------------- */

  const error: ApiError | null =
    summary.error ??
    incomeMatrix.error ??
    expenseMatrix.error ??
    balanceSeries.error ??
    cashflowSeries.error ??
    expenseStructure.error ??
    incomeStructure.error ??
    accountShares.error ??
    dailySeries.error ??
    previousExpenses.error ??
    balanceByAccount.error
  const reportedError = useRef<ApiError | null>(null)

  /* One toast per failed request, not one per render: the same error object
     stays until the next attempt, so the guard is the object itself. */
  useEffect(() => {
    if (!error) {
      reportedError.current = null
      return
    }
    if (reportedError.current === error) return
    reportedError.current = error
    toast({
      title: t('api.requestFailed'),
      description:
        error.status === 0
          ? t('api.network')
          : error.status === 401
            ? t('api.unauthorized')
            : error.detail,
      tone: 'error',
    })
  }, [error, toast, t])

  /* -------------------------------- export --------------------------------- */

  const exportReport = () => {
    const escape = (value: string | number) => `"${String(value).replace(/"/g, '""')}"`
    const lines: Array<Array<string | number>> = [['', ...report.months.map((month) => monthTitle(month, locale))]]
    report.sections.forEach((section) => {
      const push = (row: ReportRow, prefix = '') => {
        lines.push([prefix + row.name, ...report.months.map((_, index) => row.values[index + 1] ?? 0)])
        row.children.forEach((child) => push(child, `${prefix}  `))
      }
      push(section.total)
      section.rows.forEach((row) => push(row))
    })
    const csv = '\uFEFF' + lines.map((line) => line.map(escape).join(';')).join('\n')
    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }))
    const link = document.createElement('a')
    link.href = url
    link.download = `analytics-${report.months[0] ?? 'report'}.csv`
    link.click()
    URL.revokeObjectURL(url)
  }

  const summaryLoading = summary.loading && !summary.data

  return (
    <AppShell
      header={
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h1 className="min-w-0 truncate text-title font-semibold tracking-snug text-fg-primary">
            {t('analytics.title')}
          </h1>
          <div className="flex flex-wrap items-center gap-2">
            <PeriodPicker
              label={preset === 'custom' ? rangeLabel(range, locale) : periodText}
              preset={preset}
              onPresetChange={changePreset}
              onRangeChange={changeRange}
              range={range}
              defaultMonth={range?.from ?? new Date()}
            />

            <AccountFilter accounts={accounts} selectedIds={selectedAccountIds} onChange={changeAccounts} />

            <Button
              variant="glass"
              size="sm"
              className="gap-1.5"
              onClick={exportReport}
              disabled={report.months.length === 0}
              aria-label={t('analytics.exportReport')}
              title={t('analytics.exportReport')}
            >
              <Download className="size-4" aria-hidden="true" />
              <span className="hidden sm:inline">{t('records.export')}</span>
            </Button>
          </div>
        </div>
      }
    >
      <ScrollHost className="contents">

        {/* Summary: the same period as four answers, each with its own trend */}
        <div
          className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-4"
          aria-busy={summary.loading || undefined}
        >
          <SummaryTile
            label={t('analytics.totalIncome')}
            icon={TrendingUp}
            loading={summaryLoading}
            trend={change?.income ?? null}
            value={<Amount value={totals?.income ?? 0} currency={baseCurrency} size="md" tone="positive" />}
          />
          <SummaryTile
            label={t('analytics.totalExpense')}
            icon={TrendingDown}
            loading={summaryLoading}
            trend={change?.expense ?? null}
            trendInvert
            value={<Amount value={-(totals?.expense ?? 0)} currency={baseCurrency} size="md" tone="negative" />}
          />
          <SummaryTile
            label={t('dashboard.cashflowTitle')}
            icon={ArrowLeftRight}
            loading={summaryLoading}
            trend={change?.net ?? null}
            hint={
              totals
                ? t('analytics.transactionsCount', { count: totals.transactions_count })
                : undefined
            }
            value={<Amount value={totals?.net ?? 0} currency={baseCurrency} size="md" tone="neutral" />}
          />
          <SummaryTile
            label={t('analytics.savingsRate')}
            icon={PiggyBank}
            loading={summaryLoading}
            trend={rateChange}
            trendSuffix={t('analytics.pp')}
            hint={savingsRate === null ? t('analytics.noIncome') : t('analytics.savingsRateHint')}
            value={
              savingsRate === null ? (
                <span className="num text-metric tabular-nums text-fg-tertiary">—</span>
              ) : (
                <span className="num text-metric tabular-nums text-fg-primary">
                  {number(savingsRate, { maximumFractionDigits: 1 })}
                  <span className="ml-0.5 text-[0.6em] text-fg-tertiary">%</span>
                </span>
              )
            }
          />
        </div>

        {/* Tabs: the same period told from four sides */}
        <div className="mb-4 overflow-x-auto pb-1">
          <div className="min-w-max">
            <SegmentedControl
              aria-label={t('analytics.title')}
              value={tab}
              onValueChange={changeTab}
              items={[
                { value: 'report', label: t('analytics.tab.report') },
                { value: 'balance', label: t('analytics.tab.balance') },
                { value: 'cashflow', label: t('analytics.tab.cashflow') },
                { value: 'advanced', label: t('analytics.tab.advanced') },
              ]}
            />
          </div>
        </div>

        {tab === 'report' && (
          <>
          <Card className="overflow-hidden p-0">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-stroke-subtle px-4 py-2.5">
              <div className="flex items-center gap-1.5">
                <h2 className="text-label font-semibold text-fg-primary">{t('analytics.tab.report')}</h2>
                <Popover>
                  <PopoverTrigger asChild>
                    <button
                      type="button"
                      className="text-fg-tertiary transition-colors hover:text-fg-secondary"
                      aria-label={t('filters.info')}
                    >
                      <Info className="size-3.5" aria-hidden="true" />
                    </button>
                  </PopoverTrigger>
                  <PopoverContent className="max-w-xs">
                    <p className="text-caption leading-relaxed text-fg-secondary">{t('filters.infoHint')}</p>
                  </PopoverContent>
                </Popover>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <SegmentedControl
                  aria-label={t('records.total')}
                  value={String(monthCount)}
                  onValueChange={(value) => setMonthCount(Number(value))}
                  items={[
                    { value: '3', label: '3' },
                    { value: '6', label: '6' },
                    { value: '12', label: '12' },
                  ]}
                />
                {/* Month stepper of the table: the period sets the last month, the arrows move it */}
                <div className="flex items-center gap-1">
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    onClick={() => setReportOffset((value) => value - 1)}
                    aria-label={t('dashboard.monthPrev')}
                  >
                    <ChevronLeft className="size-4" aria-hidden="true" />
                  </Button>
                  <span className="text-caption text-fg-tertiary">{reportRangeText}</span>
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    onClick={() => setReportOffset((value) => Math.min(value + 1, 0))}
                    disabled={reportOffset >= 0}
                    aria-label={t('dashboard.monthNext')}
                  >
                    <ChevronRight className="size-4" aria-hidden="true" />
                  </Button>
                </div>
              </div>
            </div>

            {(incomeMatrix.loading || expenseMatrix.loading) && report.months.length === 0 && (
              <>
                <p className="sr-only" role="status">
                  {t('state.loading')}
                </p>
                <div className="space-y-2 px-4 py-4" aria-hidden="true">
                  {Array.from({ length: 6 }).map((_, index) => (
                    <div key={index} className="flex items-center gap-4">
                      <SkeletonBlock className={index === 0 ? 'h-3 flex-1 max-w-[55%]' : 'h-3 flex-1 max-w-[70%]'} />
                      <SkeletonBlock className="h-3 w-16" />
                      <SkeletonBlock className="h-3 w-16" />
                      <SkeletonBlock className="h-3 w-16" />
                    </div>
                  ))}
                </div>
              </>
            )}

            {!incomeMatrix.loading && !expenseMatrix.loading && report.sections.length === 0 && (
              <EmptyState
                icon={ChartLine}
                title={t('analytics.emptyPeriod')}
                hint={t('analytics.emptyPeriodHint')}
                role="status"
              />
            )}

            {report.sections.length > 0 && (
              <div className="overflow-x-auto">
                {report.sections.map((section) => (
                  <table key={section.key} className="w-full min-w-[600px] border-collapse text-label sm:min-w-[720px]">
                    <caption className="sr-only">{section.total.name}</caption>
                    <thead>
                      <tr>
                        <th
                          scope="col"
                          className="sticky left-0 z-[2] border-b border-stroke-subtle bg-surface-1 px-4 py-2 text-left text-caption font-medium uppercase tracking-wide text-fg-tertiary"
                        >
                          {t('analytics.category')}
                        </th>
                        {report.months.map((month) => (
                          <th
                            key={month}
                            scope="col"
                            className="border-b border-stroke-subtle px-3 py-2 text-right text-caption font-medium uppercase tracking-wide text-fg-tertiary"
                          >
                            {monthTitle(month, locale)}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      <tr className="group bg-surface-2 transition-colors duration-fast hover:bg-surface-3">
                        <th
                          scope="row"
                          className="sticky left-0 z-[1] bg-surface-2 px-4 py-2.5 text-left text-label font-semibold text-fg-primary group-hover:bg-surface-3"
                        >
                          <span className="flex items-center gap-2">
                            <span className="grid size-6 shrink-0 place-items-center rounded-pill bg-accent-soft text-accent-on-soft">
                              <CheckCircle2 className="size-3.5" aria-hidden="true" />
                            </span>
                            {section.total.name}
                          </span>
                        </th>
                        {report.months.map((month, index) => (
                          <td key={`${section.key}-total-${month}`} className="px-3 py-2.5 text-right">
                            <span className="flex flex-col items-end gap-0.5">
                              <Amount value={section.total.values[index + 1] ?? 0} size="sm" tone="auto" />
                              {(section.total.trends[index + 1] ?? 0) !== 0 && (
                                <TrendBadge
                                  value={section.total.trends[index + 1] ?? 0}
                                  invert={section.key === 'expense'}
                                />
                              )}
                            </span>
                          </td>
                        ))}
                      </tr>

                      {section.rows.map((row) => (
                        <Fragment key={row.id}>
                          <tr className="group transition-colors duration-fast hover:bg-surface-2">
                            <th
                              scope="row"
                              className="sticky left-0 z-[1] border-t border-stroke-subtle bg-surface-1 px-4 py-2 text-left text-label font-medium text-fg-primary group-hover:bg-surface-2"
                            >
                              <button
                                type="button"
                                onClick={() => row.children.length > 0 && toggleExpanded(row.id)}
                                aria-expanded={row.children.length > 0 ? expanded.has(row.id) : undefined}
                                className={cn(
                                  'flex w-full items-center gap-2 text-left',
                                  row.children.length > 0 ? 'cursor-pointer' : 'cursor-default',
                                )}
                              >
                                {row.children.length > 0 ? (
                                  expanded.has(row.id) ? (
                                    <ChevronDown className="size-3.5 shrink-0 text-fg-tertiary" aria-hidden="true" />
                                  ) : (
                                    <ChevronRight className="size-3.5 shrink-0 text-fg-tertiary" aria-hidden="true" />
                                  )
                                ) : (
                                  <span className="size-3.5 shrink-0" aria-hidden="true" />
                                )}
                                <span
                                  className="grid size-6 shrink-0 place-items-center rounded-pill"
                                  style={{
                                    backgroundColor: `${row.color ?? '#888'}22`,
                                    color: readableOnTint(row.color ?? '#888', { dark: isDark, threshold: 3 }),
                                  }}
                                >
                                  <CategoryIcon name={row.icon ?? 'circle'} className="size-3.5" />
                                </span>
                                {row.name}
                              </button>
                            </th>
                            {report.months.map((month, index) => (
                              <td key={`${row.id}-${month}`} className="border-t border-stroke-subtle px-3 py-2 text-right">
                                <span className="flex flex-col items-end gap-0.5">
                                  <Amount value={row.values[index + 1] ?? 0} size="sm" tone="auto" />
                                  {(row.trends[index + 1] ?? 0) !== 0 && (
                                    <TrendBadge
                                      value={row.trends[index + 1] ?? 0}
                                      invert={section.key === 'expense'}
                                    />
                                  )}
                                </span>
                              </td>
                            ))}
                          </tr>

                          {expanded.has(row.id) &&
                            row.children.map((child) => (
                              <tr key={child.id} className="group transition-colors duration-fast hover:bg-surface-2">
                                <th
                                  scope="row"
                                  className="sticky left-0 z-[1] border-t border-stroke-subtle bg-surface-1 py-1.5 pl-12 pr-4 text-left text-label font-normal text-fg-secondary group-hover:bg-surface-2"
                                >
                                  <span className="flex items-center gap-2">
                                    <span
                                      className="size-1.5 shrink-0 rounded-pill"
                                      style={{ backgroundColor: child.color ?? '#888' }}
                                      aria-hidden="true"
                                    />
                                    {child.name}
                                  </span>
                                </th>
                                {report.months.map((month, index) => (
                                  <td
                                    key={`${child.id}-${month}`}
                                    className="border-t border-stroke-subtle px-3 py-1.5 text-right"
                                  >
                                    <span className="flex flex-col items-end gap-0.5">
                                      <Amount value={child.values[index + 1] ?? 0} size="xs" tone="auto" />
                                      {(child.trends[index + 1] ?? 0) !== 0 && (
                                        <TrendBadge
                                          value={child.trends[index + 1] ?? 0}
                                          invert={section.key === 'expense'}
                                        />
                                      )}
                                    </span>
                                  </td>
                                ))}
                              </tr>
                            ))}
                        </Fragment>
                      ))}
                    </tbody>
                  </table>
                ))}
              </div>
            )}
          </Card>

          {/* The shape of the period, in three charts: what the table below
              cannot show — the mix over months, the rhythm of the days and the
              move against the period before this one. */}
          <div className="mt-4 grid auto-rows-fr grid-cols-1 gap-4 lg:grid-cols-2">
            <ChartCard
              slot="expense-stack"
              className="lg:col-span-2"
              title={t('analytics.categoryTrends')}
              subtitle={trendWindowText || periodText}
              busy={expenseMatrix.loading}
            >
              {expenseStack.series.length > 0 && expenseStack.points.length > 0 ? (
                <StackedAreaChart
                  points={expenseStack.points}
                  series={expenseStack.series}
                  height={240}
                  ariaLabel={`${t('analytics.categoryTrends')} · ${trendWindowText || periodText}`}
                />
              ) : expenseMatrix.loading ? (
                <SkeletonBlock className="h-[240px] w-full" />
              ) : (
                <EmptyState
                  size="sm"
                  icon={ChartLine}
                  title={t('analytics.emptyPeriod')}
                  hint={t('analytics.emptyPeriodHint')}
                  role="status"
                />
              )}
            </ChartCard>

            <ChartCard
              slot="spending-calendar"
              title={t('dashboard.spendingCharacter')}
              subtitle={periodText}
              busy={heatmapSource.loading}
            >
              {heatmapDays.length > 0 && heatmapHasSpending ? (
                <CalendarHeatmap
                  days={heatmapDays}
                  ariaLabel={`${t('dashboard.spendingCharacter')} · ${periodText}`}
                  onSelectDay={setSelectedDay}
                />
              ) : heatmapSource.loading ? (
                <SkeletonBlock className="h-[170px] w-full" />
              ) : (
                <EmptyState
                  size="sm"
                  icon={ChartLine}
                  title={t('state.empty')}
                  hint={t('dashboard.emptyCashflowHint')}
                  role="status"
                />
              )}
            </ChartCard>

            <ChartCard
              slot="category-delta"
              title={t('dashboard.periodComparison')}
              subtitle={t('dashboard.vsPrevious')}
              busy={expenseStructure.loading || previousExpenses.loading}
            >
              {deltaPoints.length > 0 ? (
                <DeltaBarChart
                  points={deltaPoints}
                  ariaLabel={`${t('dashboard.periodComparison')} · ${periodText}`}
                  height={240}
                />
              ) : expenseStructure.loading ? (
                <SkeletonBlock className="h-[240px] w-full" />
              ) : (
                <EmptyState
                  size="sm"
                  icon={ChartLine}
                  title={t('state.empty')}
                  hint={t('dashboard.emptyExpenseHint')}
                  role="status"
                />
              )}
            </ChartCard>
          </div>
          </>
        )}

        {tab === 'balance' && (
          <div className="grid auto-rows-fr grid-cols-1 gap-4 lg:grid-cols-2">
            <ChartCard
              slot="balance-line"
              title={t('analytics.tab.balance')}
              subtitle={periodText}
              busy={balanceSeries.loading}
            >
              {balancePoints.length > 1 ? (
                <LineChart
                  points={balancePoints}
                  ariaLabel={`${t('analytics.tab.balance')} · ${periodText}`}
                  height={220}
                />
              ) : balanceSeries.loading ? (
                <SkeletonBlock className="h-[220px] w-full" />
              ) : (
                <EmptyState
                  size="sm"
                  icon={ChartLine}
                  title={t('state.empty')}
                  hint={t('analytics.emptyPeriodHint')}
                  role="status"
                />
              )}
            </ChartCard>

            {/* Where the money sits: turnover per account for the same period */}
            <ChartCard slot="account-shares" title={t('nav.accounts')} subtitle={periodText} busy={accountShares.loading}>
              {shares.length === 0 ? (
                accountShares.loading && !accountShares.data ? (
                  <SkeletonRows rows={5} />
                ) : (
                  <EmptyState
                    size="sm"
                    icon={Wallet}
                    title={t('state.empty')}
                    hint={t('dashboard.emptyAccountHint')}
                    role="status"
                  />
                )
              ) : (
                <ul className="space-y-2">
                  {shares.map((share) => (
                    <li key={share.account_id} className="flex items-center gap-2 text-caption">
                      <span
                        className="size-2 shrink-0 rounded-pill"
                        style={{ backgroundColor: share.tint }}
                        aria-hidden="true"
                      />
                      <span className="min-w-0 flex-1 truncate text-fg-secondary">{share.name}</span>
                      <span className="shrink-0 text-fg-tertiary">{share.transactions_count}</span>
                      <Amount value={-Math.abs(share.expense)} size="xs" tone="neutral" />
                    </li>
                  ))}
                </ul>
              )}
            </ChartCard>

            {/*
              Net worth split by account: the same balance, but read per account,
              so a card that eats the savings and the savings themselves are not
              one line. Negative accounts are drawn below zero, not subtracted
              from the stack.
            */}
            <ChartCard
              slot="balance-per-account"
              className="lg:col-span-2"
              title={t('dashboard.balance')}
              subtitle={t('dashboard.expenseByAccount')}
              busy={balanceByAccount.loading}
            >
              {balanceStack.series.length > 0 && balanceStack.points.length > 0 && balanceStackHasMoney ? (
                <StackedBalanceChart
                  points={balanceStack.points}
                  series={balanceStack.series}
                  height={240}
                  ariaLabel={`${t('dashboard.balance')} · ${periodText}`}
                />
              ) : balanceByAccount.loading ? (
                <SkeletonBlock className="h-[240px] w-full" />
              ) : (
                <EmptyState
                  size="sm"
                  icon={Wallet}
                  title={t('state.empty')}
                  hint={t('dashboard.emptyBalanceHint')}
                  role="status"
                />
              )}
            </ChartCard>

            {/*
              t20 slots — same grid, same card shape, so a new chart is one more
              <ChartCard slot="…"> here and nothing else moves:
                • savings-trend
                • weekday-spend
            */}
          </div>
        )}

        {tab === 'cashflow' && (
          <div className="grid auto-rows-fr grid-cols-1 gap-4 lg:grid-cols-2">
            <ChartCard
              slot="cashflow-bars"
              title={t('analytics.tab.cashflow')}
              subtitle={periodText}
              busy={cashflowSeries.loading}
              actions={
                typeof change?.net === 'number' && change.net !== 0 ? <TrendBadge value={change.net} /> : undefined
              }
            >
              {cashflowPoints.length > 0 ? (
                <BarChart
                  points={cashflowPoints}
                  ariaLabel={`${t('analytics.tab.cashflow')} · ${periodText}`}
                  height={220}
                />
              ) : cashflowSeries.loading ? (
                <SkeletonBlock className="h-[220px] w-full" />
              ) : (
                <EmptyState
                  size="sm"
                  icon={ChartLine}
                  title={t('state.empty')}
                  hint={t('dashboard.emptyCashflowHint')}
                  role="status"
                />
              )}
            </ChartCard>

            {/*
              Spending structure: the ring AND its legend. A donut without names
              is a decoration — every segment is listed with its amount, and the
              ring is drawn from exactly this list.
            */}
            <ChartCard
              slot="expense-structure"
              title={t('dashboard.expenseStructure')}
              subtitle={periodText}
              busy={expenseStructure.loading}
              actions={
                typeof change?.expense === 'number' && change.expense !== 0 ? (
                  <TrendBadge value={change.expense} invert />
                ) : undefined
              }
            >
              {segments.length > 0 ? (
                <div className="flex h-full flex-col items-center gap-4 sm:flex-row sm:items-center">
                  <DonutChart
                    segments={segments}
                    ariaLabel={`${t('dashboard.expenseStructure')} · ${periodText}`}
                    size={168}
                    thickness={16}
                    center={
                      <span className="flex flex-col items-center">
                        <span className="text-caption text-fg-tertiary">{t('analytics.totalExpense')}</span>
                        <Amount value={-(expenseStructure.data?.total ?? 0)} size="sm" tone="negative" />
                      </span>
                    }
                  />
                  <ul className="min-w-0 flex-1 space-y-1.5">
                    {expenseLegend.map((item) => (
                      <li key={item.category_id} className="flex items-center gap-2 text-caption">
                        <span
                          className="size-2 shrink-0 rounded-pill"
                          style={{ backgroundColor: item.color || '#7d8a86' }}
                          aria-hidden="true"
                        />
                        <span className="min-w-0 flex-1 truncate text-fg-secondary">{item.name}</span>
                        <span className="shrink-0 text-fg-tertiary">{item.transactions_count}</span>
                        <Amount value={-Math.abs(item.total)} size="xs" tone="neutral" />
                      </li>
                    ))}
                  </ul>
                </div>
              ) : expenseStructure.loading ? (
                <SkeletonBlock className="h-[220px] w-full" />
              ) : (
                <EmptyState
                  size="sm"
                  icon={ChartLine}
                  title={t('state.empty')}
                  hint={t('dashboard.emptyExpenseHint')}
                  role="status"
                />
              )}
            </ChartCard>

            {/*
              The same money read as a staircase: income in, the five heaviest
              categories out, everything else in one step, and the remainder —
              the one view where "where did the income go" is a single picture.
            */}
            <ChartCard
              slot="cashflow-waterfall"
              className="lg:col-span-2"
              title={t('dashboard.categoryBreakdown')}
              subtitle={periodText}
              busy={summary.loading || expenseStructure.loading}
            >
              {waterfallSteps.length > 2 ? (
                <WaterfallChart
                  steps={waterfallSteps}
                  ariaLabel={`${t('dashboard.categoryBreakdown')} · ${periodText}`}
                  height={240}
                />
              ) : summary.loading || expenseStructure.loading ? (
                <SkeletonBlock className="h-[240px] w-full" />
              ) : (
                <EmptyState
                  size="sm"
                  icon={ChartLine}
                  title={t('state.empty')}
                  hint={t('dashboard.emptyCashflowHint')}
                  role="status"
                />
              )}
            </ChartCard>

            {/* t20 slots: cashflow-by-account, income-structure ring, category bars */}
          </div>
        )}

        {tab === 'advanced' && (
          <div className="grid auto-rows-fr grid-cols-1 gap-4 lg:grid-cols-2">
            {/* Comparison with the previous period of the same length */}
            <ChartCard
              slot="period-comparison"
              className="lg:col-span-2"
              title={t('dashboard.periodComparison')}
              subtitle={t('dashboard.vsPrevious')}
              busy={summary.loading}
            >
              {previous ? (
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
                  <ComparisonValue
                    label={t('analytics.totalIncome')}
                    value={<Amount value={totals?.income ?? 0} currency={baseCurrency} size="md" tone="positive" />}
                    hint={t('analytics.vsPrevious', { value: number(previous.income) })}
                    change={change?.income ?? null}
                  />
                  <ComparisonValue
                    label={t('analytics.totalExpense')}
                    value={<Amount value={-(totals?.expense ?? 0)} currency={baseCurrency} size="md" tone="negative" />}
                    hint={t('analytics.vsPrevious', { value: number(-previous.expense) })}
                    change={change?.expense ?? null}
                    invert
                  />
                  <ComparisonValue
                    label={t('dashboard.cashflowTitle')}
                    value={<Amount value={totals?.net ?? 0} currency={baseCurrency} size="md" tone="neutral" />}
                    hint={t('analytics.vsPrevious', { value: number(previous.net) })}
                    change={change?.net ?? null}
                  />
                  <ComparisonValue
                    label={t('analytics.savingsRate')}
                    value={
                      <span className="num text-metric tabular-nums text-fg-primary">
                        {savingsRate === null ? '—' : `${number(savingsRate, { maximumFractionDigits: 1 })}%`}
                      </span>
                    }
                    hint={
                      previousRate === null
                        ? t('analytics.noIncome')
                        : `${number(previousRate, { maximumFractionDigits: 1 })}%`
                    }
                    change={rateChange}
                    suffix={t('analytics.pp')}
                  />
                </div>
              ) : (
                <EmptyState
                  size="sm"
                  icon={ChartLine}
                  title={t('state.empty')}
                  hint={t('analytics.emptyPeriodHint')}
                  role="status"
                />
              )}
            </ChartCard>

            {/* Income by category */}
            <ChartCard slot="income-by-category" title={t('dashboard.incomes')} subtitle={t('analytics.byCategory')} busy={incomeStructure.loading}>
              {incomeSegments.length > 0 ? (
                <div className="space-y-2">
                  {incomeSegments.map((seg) => (
                    <div key={seg.label} className="flex items-center gap-2">
                      <span className="min-w-0 flex-1 truncate text-caption text-fg-secondary">{seg.label}</span>
                      <Amount value={seg.value} currency={baseCurrency} size="sm" tone="positive" />
                    </div>
                  ))}
                </div>
              ) : incomeStructure.loading ? (
                <SkeletonRows rows={4} />
              ) : (
                <EmptyState
                  size="sm"
                  icon={ChartLine}
                  title={t('state.empty')}
                  hint={t('analytics.emptyPeriodHint')}
                  role="status"
                />
              )}
            </ChartCard>

            {/* Expenses by category */}
            <ChartCard slot="expense-by-category" title={t('dashboard.expenses')} subtitle={t('analytics.byCategory')} busy={expenseStructure.loading}>
              {expenseSegments.length > 0 ? (
                <div className="space-y-2">
                  {expenseSegments.map((seg) => (
                    <div key={seg.label} className="flex items-center gap-2">
                      <span className="min-w-0 flex-1 truncate text-caption text-fg-secondary">{seg.label}</span>
                      <Amount value={-seg.value} currency={baseCurrency} size="sm" tone="negative" />
                    </div>
                  ))}
                </div>
              ) : expenseStructure.loading ? (
                <SkeletonRows rows={4} />
              ) : (
                <EmptyState
                  size="sm"
                  icon={ChartLine}
                  title={t('state.empty')}
                  hint={t('analytics.emptyPeriodHint')}
                  role="status"
                />
              )}
            </ChartCard>

            {/*
             * The weight of each category over the toolbar period — the same
             * period as the ring and the tiles above, hence the period subtitle:
             * this is not the twelve-month window of the card above it.
             */}
            <ChartCard
              slot="category-trends"
              title={t('analytics.categoryBars')}
              subtitle={periodText}
              busy={expenseStructure.loading}
            >
              {expenseStructure.data && expenseStructure.data.items.length > 0 ? (
                <div className="space-y-2">
                  {expenseStructure.data.items.slice(0, 5).map((item) => (
                    <div key={item.category_id} className="space-y-1">
                      <div className="flex items-center justify-between text-caption">
                        <span className="text-fg-secondary">{item.name}</span>
                        <Amount value={item.total} currency={baseCurrency} size="xs" tone="negative" />
                      </div>
                      <div className="h-1.5 w-full overflow-hidden rounded-full bg-surface-2">
                        <div
                          className="h-full rounded-full transition-[width] duration-base ease-out"
                          style={{
                            backgroundColor: item.color || undefined,
                            width: `${(item.total / (expenseStructure.data?.total ?? 1)) * 100}%`,
                          }}
                        />
                      </div>
                    </div>
                  ))}
                </div>
              ) : expenseStructure.loading ? (
                <SkeletonRows rows={4} />
              ) : (
                <EmptyState
                  size="sm"
                  icon={ChartLine}
                  title={t('state.empty')}
                  hint={t('analytics.emptyPeriodHint')}
                  role="status"
                />
              )}
            </ChartCard>

            {/* Account activity */}
            <ChartCard slot="account-activity" title={t('analytics.accountActivity')} subtitle={t('analytics.transactionsByAccount')} busy={accountShares.loading}>
              {shares.length === 0 ? (
                accountShares.loading && !accountShares.data ? (
                  <SkeletonRows rows={4} />
                ) : (
                  <EmptyState
                    size="sm"
                    icon={Wallet}
                    title={t('state.empty')}
                    hint={t('dashboard.emptyAccountHint')}
                    role="status"
                  />
                )
              ) : (
                <div className="space-y-2">
                  {shares.map((share) => (
                    <div key={share.account_id} className="flex items-center gap-3">
                      <span
                        className="h-2 w-2 rounded-full"
                        style={{ backgroundColor: share.tint }}
                        aria-hidden="true"
                      />
                      <span className="min-w-0 flex-1 truncate text-caption text-fg-secondary">{share.name}</span>
                      <span className="text-caption text-fg-tertiary">{share.transactions_count}</span>
                    </div>
                  ))}
                </div>
              )}
            </ChartCard>

            {/* t20 slots: month-over-month heatmap, top-categories bar race */}
          </div>
        )}
      </ScrollHost>

      {/* One heatmap cell opens the day: the records behind the number. */}
      {selectedDay !== null && (
        <DayRecordsSheet
          day={selectedDay}
          accountIds={selectedAccountIds}
          onClose={() => setSelectedDay(null)}
        />
      )}
    </AppShell>
  )
}

/* ------------------------------ day drill-down ---------------------------- */

/**
 * The records behind one heatmap cell.
 *
 * The records page filters by accounts, categories, tags and amounts — not by a
 * day — so the day is answered where the calendar is: the cell says how much
 * the day cost, this sheet says on what, with the way to the full list one
 * click away.
 */
function DayRecordsSheet({
  day,
  accountIds,
  onClose,
}: {
  day: string
  accountIds: number[]
  onClose: () => void
}) {
  const { t, locale } = useI18n()
  const navigate = useNavigate()
  const key = accountIds.join(',')
  const query = useApiQuery(
    () =>
      transactionsApi.listTransactions({
        start_date: day,
        end_date: day,
        account_ids: accountIds.length > 0 ? accountIds : undefined,
        limit: 100,
        sort: 'date_desc',
      }),
    [day, key],
  )
  const items = query.data?.items ?? []
  const total = query.data?.total ?? 0

  return (
    <Sheet
      open
      onOpenChange={(open) => {
        if (!open) onClose()
      }}
    >
      <SheetContent side="bottom" title={dayLong(day, locale)} draggable>
        {query.loading ? (
          <SkeletonRows rows={4} />
        ) : items.length > 0 ? (
          <div className="space-y-2">
            <p className="text-caption text-fg-tertiary">
              {t('analytics.transactionsCount', { count: total })}
            </p>
            <ul className="divide-y divide-stroke-subtle">
              {items.map((item) => (
                <li key={item.id} className="flex items-center gap-2 py-2">
                  <span
                    className="size-2 shrink-0 rounded-pill"
                    style={{ backgroundColor: item.category_color || DEFAULT_CATEGORY_COLOR }}
                    aria-hidden="true"
                  />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-label text-fg-primary">{item.category_name}</span>
                    <span className="block truncate text-caption text-fg-tertiary">{item.account_name}</span>
                  </span>
                  <Amount
                    value={item.type === 'income' ? Math.abs(item.amount) : -Math.abs(item.amount)}
                    currency={item.currency_id}
                    size="sm"
                  />
                </li>
              ))}
            </ul>
          </div>
        ) : (
          <EmptyState
            size="sm"
            icon={ChartLine}
            title={t('analytics.emptyPeriod')}
            hint={t('analytics.emptyPeriodHint')}
            role="status"
          />
        )}
        <Button
          variant="subtle"
          size="sm"
          className="mt-3 w-full"
          onClick={() => {
            onClose()
            navigate('/records')
          }}
        >
          {t('nav.records')}
        </Button>
      </SheetContent>
    </Sheet>
  )
}

/* ------------------------------- building blocks --------------------------- */

/**
 * One cell of the analytics grid.
 *
 * Equal heights come from `auto-rows-fr` on the grid and `h-full` here, so a
 * card with three legend rows is exactly as tall as its neighbour with six.
 * `slot` names the place a chart occupies: t20 mounts new charts by adding
 * another <ChartCard slot="…"> next to these, with no changes to the grid.
 */
function ChartCard({
  slot,
  title,
  subtitle,
  actions,
  busy = false,
  className,
  children,
}: {
  /** Stable name of the grid slot (data-chart-slot), for the chart pass to fill */
  slot: string
  title: ReactNode
  subtitle?: ReactNode
  actions?: ReactNode
  busy?: boolean
  className?: string
  children: ReactNode
}) {
  return (
    <div data-chart-slot={slot} className={cn('min-w-0', className)}>
      <Card className="flex h-full min-h-0 flex-col" aria-busy={busy || undefined}>
        <CardHeader title={title} subtitle={subtitle} actions={actions} />
        <div className="mt-3 flex min-h-0 flex-1 flex-col justify-center">{children}</div>
      </Card>
    </div>
  )
}

/** Top tile of the page: a number, its icon, and the trend to the previous period. */
function SummaryTile({
  label,
  icon: Icon,
  value,
  trend,
  trendInvert = false,
  trendSuffix,
  hint,
  loading = false,
}: {
  label: ReactNode
  icon: ComponentType<{ className?: string }>
  value: ReactNode
  trend?: number | null
  /** Expenses: growing spending is bad, so the colour is inverted */
  trendInvert?: boolean
  /** "%" by default; savings rate changes are percentage points */
  trendSuffix?: string
  hint?: ReactNode
  /** First load: a skeleton instead of zeros that look like real numbers */
  loading?: boolean
}) {
  return (
    <Card className="flex h-full flex-col justify-between gap-2 p-4">
      <div className="flex items-start justify-between gap-2">
        <p className="text-caption text-fg-tertiary">{label}</p>
        <span className="grid size-7 shrink-0 place-items-center rounded-pill bg-surface-2 text-fg-tertiary" aria-hidden="true">
          <Icon className="size-4" />
        </span>
      </div>
      <div className="min-h-[1.9rem]">
        {loading ? <SkeletonBlock className="h-6 w-24" /> : value}
      </div>
      <div className="flex min-h-[1.1rem] flex-wrap items-center gap-x-2 gap-y-1">
        {!loading && typeof trend === 'number' && trend !== 0 && (
          <Delta value={trend} invert={trendInvert} suffix={trendSuffix} />
        )}
        {!loading && hint && <span className="truncate text-caption text-fg-tertiary">{hint}</span>}
      </div>
    </Card>
  )
}

/** A value of the period-comparison card: number, trend and the previous value. */
function ComparisonValue({
  label,
  value,
  hint,
  change,
  invert = false,
  suffix,
}: {
  label: ReactNode
  value: ReactNode
  hint: ReactNode
  change: number | null
  invert?: boolean
  suffix?: string
}) {
  return (
    <div className="flex flex-col gap-1">
      <span className="text-overline uppercase text-fg-tertiary">{label}</span>
      <div className="flex items-baseline gap-2">
        {value}
        {typeof change === 'number' && change !== 0 && <Delta value={change} invert={invert} suffix={suffix} />}
      </div>
      <span className="text-caption text-fg-tertiary">{hint}</span>
    </div>
  )
}

/** Change to the previous period: arrow + number, colour duplicated by direction. */
function Delta({ value, invert = false, suffix }: { value: number; invert?: boolean; suffix?: string }) {
  const { number } = useI18n()
  const tone = (invert ? -value : value) > 0 ? 'positive' : value !== 0 ? 'negative' : 'neutral'
  const arrow = value > 0 ? '↗' : value < 0 ? '↘' : '→'
  return (
    <span
      className={cn(
        'tnum inline-flex shrink-0 items-center gap-1 text-caption tabular-nums',
        tone === 'positive' && 'text-positive',
        tone === 'negative' && 'text-negative',
        tone === 'neutral' && 'text-fg-tertiary',
      )}
    >
      <span aria-hidden="true">{arrow}</span>
      <span>
        {number(Math.abs(value), { maximumFractionDigits: 1 })}
        {suffix ?? '%'}
      </span>
    </span>
  )
}
