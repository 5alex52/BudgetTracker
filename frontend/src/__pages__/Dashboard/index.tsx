import { useMemo, useState } from 'react'
import { ChartLine, LayoutGrid, MoreHorizontal, Plus, Sparkles, Wallet } from 'lucide-react'
import { useNavigate } from 'react-router-dom'
import { motion, useReducedMotion } from 'framer-motion'
import { useI18n } from '@/i18n'
import { AnimatedNumber, MotionBoundary, ScrollHost, Stage, StageItem } from '@/components/motion'
import { ROUTER_STATE_HERO } from '@/__shared__/constants/router-state'
import { spring } from '@/__shared__/motion'
import { accountsApi, analyticsApi } from '@/api'
import { toBalancePoints, toCashflowPoints, toDonutSegments } from '@/api/mappers'
import { toLocalDateISO } from '@/__shared__/utils/format'
import { useApiQuery } from '@/hooks/useApi'
import { useAuthStore } from '@/store/auth'
import { useFinanceStore } from '@/store/finance'
import { AppShell } from '@/components/layout/AppShell'
import { accountHeroId, AccountCard } from '@/components/data/AccountCard'
import { QueryError } from '@/components/data/QueryError'
import { useRecordDialog } from '@/components/records/RecordDialogContext'
import {
  PeriodPicker,
  isPeriodPreset,
  presetRange,
  type PeriodPreset,
} from '@/components/data/PeriodPicker'
import { Amount, TrendBadge } from '@/components/data/Amount'
import { Card, CardHeader } from '@/components/ui/card'
import { EmptyState, SkeletonBlock, SkeletonRows } from '@/components/ui/empty-state'
import { Button } from '@/components/ui/button'
import { BarChart, DonutChart, LineChart } from '@/components/charts/charts'
import { SegmentedControl } from '@/components/ui/toggles'
import { AccountDialog } from '@/components/accounts/AccountDialog'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/overlays'

/**
 * Money that glides to its new value instead of swapping text.
 *
 * The accessible text is owned by Amount (sign, currency symbol, aria-label with
 * the final value); AnimatedNumber fills the aria-hidden digits in place, so a
 * screen reader never hears a count-up and the element keeps tabular figures —
 * the width does not change while the number runs. Only the digit run is
 * replaced: the sign and the currency stay exactly as Amount renders them.
 */
function AnimatedAmount({
  value,
  currency,
  size = 'sm',
  tone = 'neutral',
  className,
}: {
  value: number
  currency?: import('@/__shared__/types/models').Currency
  size?: 'xs' | 'sm' | 'md' | 'lg'
  tone?: 'neutral' | 'positive' | 'negative'
  className?: string
}) {
  const { number } = useI18n()
  /* useI18n hands back a locale-bound formatter, so the memo only has to follow it */
  const format = useMemo(
    () => (v: number) => number(Math.abs(v), { minimumFractionDigits: 2, maximumFractionDigits: 2 }),
    [number],
  )
  return (
    <Amount value={value} currency={currency} size={size} tone={tone} className={className}>
      <AnimatedNumber value={Math.abs(value)} format={format} className="tabular-nums" />
    </Amount>
  )
}

/**
 * Two lines on "Balance dynamics" need a key: the accent one is the period on
 * screen, the dashed one is the period before it. The strokes are the same ones
 * the chart draws, so the swatch is the line, not a recolored dot.
 */
function BalanceDynamicsLegend() {
  const { t } = useI18n()
  return (
    <ul className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-caption text-fg-tertiary">
      {(
        [
          { key: 'dashboard.thisPeriod', color: 'var(--accent)', dash: undefined, width: 2 },
          { key: 'dashboard.previousPeriod', color: 'var(--chart-5)', dash: '5 4', width: 2 },
        ] as const
      ).map((item) => (
        <li key={item.key} className="flex items-center gap-1.5">
          <svg width="16" height="6" aria-hidden="true" className="shrink-0">
            <line
              x1="0"
              y1="3"
              x2="16"
              y2="3"
              stroke={item.color}
              strokeWidth={item.width}
              strokeDasharray={item.dash}
              strokeLinecap="round"
            />
          </svg>
          {t(item.key)}
        </li>
      ))}
    </ul>
  )
}

/** Base period boundaries: day, week or month shifted back. */
function periodBounds(period: 'day' | 'week' | 'month', offset: number) {
  const now = new Date()

  if (period === 'day') {
    const day = new Date(now.getFullYear(), now.getMonth(), now.getDate() + offset)
    return { start: toLocalDateISO(day), end: toLocalDateISO(day), month: day }
  }
  if (period === 'week') {
    // The week starts on Monday: getDay() returns 0 for Sunday
    const shift = (now.getDay() + 6) % 7
    const monday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - shift + offset * 7)
    const sunday = new Date(monday.getFullYear(), monday.getMonth(), monday.getDate() + 6)
    return { start: toLocalDateISO(monday), end: toLocalDateISO(sunday), month: monday }
  }
  return monthBounds(offset)
}

/**
 * The previous period: the one that ends right before this one starts.
 *
 * A whole calendar month compares with the previous calendar month (December
 * with November, not with November 1 — December 1); any other range is shifted
 * back by its own length, so "last 30 days" compares with the 30 days before it.
 */
function previousRange(startISO: string, endISO: string) {
  const start = new Date(startISO + 'T00:00:00')
  const end = new Date(endISO + 'T00:00:00')
  const lastDay = new Date(start.getFullYear(), start.getMonth() + 1, 0).getDate()
  const wholeMonth =
    start.getDate() === 1 &&
    start.getMonth() === end.getMonth() &&
    start.getFullYear() === end.getFullYear() &&
    end.getDate() === lastDay
  if (wholeMonth) {
    return {
      start: toLocalDateISO(new Date(start.getFullYear(), start.getMonth() - 1, 1)),
      end: toLocalDateISO(new Date(start.getFullYear(), start.getMonth(), 0)),
    }
  }
  const days = Math.max(1, Math.round((end.getTime() - start.getTime()) / 86_400_000) + 1)
  const previousEnd = new Date(start.getTime() - 86_400_000)
  const previousStart = new Date(previousEnd.getTime() - (days - 1) * 86_400_000)
  return { start: toLocalDateISO(previousStart), end: toLocalDateISO(previousEnd) }
}

/** Month boundaries by offset from the current one: 0 — this month, −1 — last. */
function monthBounds(offset: number) {
  const now = new Date()
  const start = new Date(now.getFullYear(), now.getMonth() + offset, 1)
  const end = new Date(now.getFullYear(), now.getMonth() + offset + 1, 0)
  return { start: toLocalDateISO(start), end: toLocalDateISO(end), month: start }
}

/**
 * "Overview".
 *
 * All KPIs, charts and the spending breakdown are computed on the server:
 * `/analytics/summary` returns totals and comparison with the previous period,
 * `/analytics/timeseries` — lines and bars, `/analytics/by-category` — shares.
 * The client only lays the responses out into widgets.
 */
export function DashboardPage() {
  const { t, locale } = useI18n()
  const { openCreate: onAddRecord } = useRecordDialog()
  const navigate = useNavigate()
  const reduced = Boolean(useReducedMotion())

  const accounts = useFinanceStore((state) => state.accounts)
  const baseCurrency = useFinanceStore((state) => state.baseCurrency)

  /* Base period from Settings — it *is* what Overview opens with. Resolved before
     the first render: starting from `undefined` would request the fallback first
     and replace it a frame later. */
  const savedPeriod = useAuthStore((state) => state.user?.default_period)
  const basePreset: PeriodPreset = isPeriodPreset(savedPeriod) ? savedPeriod : 'thisMonth'
  const [range, setRange] = useState<import('react-day-picker').DateRange | undefined>(() =>
    presetRange(basePreset),
  )
  const [monthOffset, setMonthOffset] = useState(0)
  const [accountDialogOpen, setAccountDialogOpen] = useState(false)
  const [comparison, setComparison] = useState<'cashflow' | 'expense' | 'income'>('cashflow')
  /** Which KPIs to show: the Customize menu really toggles the tiles */
  const [hiddenKpi, setHiddenKpi] = useState<Array<'balance' | 'cashflow' | 'expenses'>>([])

  /* The arrows shift by one unit of the base period: the day, the week, or a month */
  const period: 'day' | 'week' | 'month' =
    basePreset === 'today' ? 'day' : basePreset === 'thisWeek' || basePreset === 'lastWeek' ? 'week' : 'month'

  const bounds = periodBounds(period, monthOffset)
  const startDate = range?.from ? toLocalDateISO(range.from) : bounds.start
  const endDate = range?.to ? toLocalDateISO(range.to) : bounds.end

  const monthLabel = new Intl.DateTimeFormat(locale === 'ru' ? 'ru-RU' : 'en-US', {
    month: 'long',
    year: 'numeric',
  }).format(bounds.month)
  const defaultLabel =
    period === 'month'
      ? monthLabel
      : `${new Date(bounds.start + 'T00:00:00').toLocaleDateString(locale === 'ru' ? 'ru-RU' : 'en-US')} — ${new Date(bounds.end + 'T00:00:00').toLocaleDateString(locale === 'ru' ? 'ru-RU' : 'en-US')}`
  const rangeLabel =
    range?.from && range?.to
      ? `${range.from.toLocaleDateString(locale === 'ru' ? 'ru-RU' : 'en-US')} — ${range.to.toLocaleDateString(locale === 'ru' ? 'ru-RU' : 'en-US')}`
      : defaultLabel

  /* Four independent requests: totals, balance, cashflow, spending breakdown */
  const summary = useApiQuery(
    () => analyticsApi.getSummary({ startDate, endDate, compare: true }),
    [startDate, endDate],
  )
  const balanceSeries = useApiQuery(
    () => analyticsApi.getTimeseries({ metric: 'balance', groupBy: 'day', startDate, endDate }),
    [startDate, endDate],
  )
  const cashflowSeries = useApiQuery(
    () => analyticsApi.getTimeseries({ metric: 'cashflow', groupBy: 'day', startDate, endDate }),
    [startDate, endDate],
  )
  const expenseStructure = useApiQuery(
    () => analyticsApi.getByCategory({ type: 'expense', startDate, endDate }),
    [startDate, endDate],
  )
  const byAccount = useApiQuery(
    () => analyticsApi.getByAccount({ startDate, endDate }),
    [startDate, endDate],
  )

  const balancePoints = useMemo(
    () => (balanceSeries.data ? toBalancePoints(balanceSeries.data, locale) : []),
    [balanceSeries.data, locale],
  )
  /*
   * Actual up to today, dashed after: the future has no balance of its own, so
   * the line holds the last known figure instead of guessing. The two segments
   * share the boundary point, which is what keeps the curve continuous — a
   * forecast that starts one step later reads as a broken chart.
   */
  const balanceChart = useMemo(() => {
    const raw = balanceSeries.data?.points ?? []
    if (!raw.length) return []
    const today = toLocalDateISO(new Date())
    let boundary = -1
    raw.forEach((point, index) => {
      if (point.date.slice(0, 10) <= today && point.value != null) boundary = index
    })
    /* The level the dashed tail holds. A period that lies entirely in the future
       has no actual day at all: then the whole line is a forecast. */
    const known = boundary >= 0 ? raw[boundary].value : raw.find((point) => point.value != null)?.value
    const level = typeof known === 'number' ? known : null
    return raw.map((point, index) => {
      const actual = boundary >= 0 && index <= boundary
      return {
        label: balancePoints[index]?.label ?? String(index + 1),
        value: actual ? (point.value ?? level) : null,
        forecast: level === null || index < boundary ? null : level,
      }
    })
  }, [balanceSeries.data, balancePoints])
  const cashflowPoints = useMemo(
    () => (cashflowSeries.data ? toCashflowPoints(cashflowSeries.data, locale) : []),
    [cashflowSeries.data, locale],
  )
  const segments = useMemo(
    () => (expenseStructure.data ? toDonutSegments(expenseStructure.data.items, 5) : []),
    [expenseStructure.data],
  )
  const expenseItems = useMemo(
    () => (expenseStructure.data ? expenseStructure.data.items : []),
    [expenseStructure.data],
  )
  /** Expenses by account for the period: only non-zero, from largest to smallest */
  const accountExpenses = useMemo(
    () =>
      (byAccount.data?.items ?? [])
        .filter((item) => item.expense > 0)
        .sort((a, b) => b.expense - a.expense),
    [byAccount.data],
  )

  /** Longest bar: every account's bar is scaled against the biggest expense */
  const largestExpense = useMemo(
    () => accountExpenses.reduce((max, item) => Math.max(max, item.expense), 0),
    [accountExpenses],
  )

  const totals = summary.data
  const change = summary.data?.change

  /** Account cards: archived ones are hidden. Excluded-from-statistics accounts are visible
 * in the list but don't affect the numbers — that's what the "excluded" flag is for.
 * Up to 10 cards: the wide-screen grid has 5 columns, so >5 accounts fill two rows. */
  const cards = useMemo(
    () => accounts.filter((account) => !account.archived).slice(0, 10),
    [accounts],
  )

  /*
   * "Bank-style" balance: the server returns the balance at the end of the selected period,
   * already converted to the base currency. Summing `account.balance` on the client
   * is wrong: accounts have different currencies, and the number must match the period.
   */
  const balanceOverview = useApiQuery(
    () => accountsApi.getTotalBalance({ startDate, endDate }),
    [startDate, endDate],
  )
  const totalBalance = balanceOverview.data?.total ?? 0


  /** "Spending character": top category, average day and the most expensive day */
  const spendingStats = useMemo(() => {
    const top = segments[0]
    const expenseTotal = totals?.expense ?? 0
    const topShare = top && expenseTotal > 0 ? (Math.abs(top.value) / expenseTotal) * 100 : null

    const start = new Date(startDate).getTime()
    const end = new Date(endDate).getTime()
    const days = Number.isFinite(start) && Number.isFinite(end) && end >= start
      ? Math.round((end - start) / 86_400_000) + 1
      : 1
    const avgPerDay = expenseTotal > 0 ? expenseTotal / Math.max(1, days) : 0

    const busiest = cashflowPoints.reduce(
      (worst, point) => (Math.abs(point.expense) > Math.abs(worst.expense) ? point : worst),
      { label: '', income: 0, expense: 0 },
    )

    // Count transactions by category
    const totalTransactions = expenseItems.reduce((sum, item) => sum + item.transactions_count, 0)
    const avgTransaction = totalTransactions > 0 ? Math.abs(expenseTotal) / totalTransactions : 0
    const categoryCount = expenseItems.length

    // Top 5 categories with shares
    const topCategories = expenseItems.slice(0, 5).map((item) => ({
      name: item.name,
      value: Math.abs(item.total),
      share: expenseTotal > 0 ? (Math.abs(item.total) / Math.abs(expenseTotal)) * 100 : 0,
      transactions: item.transactions_count,
    }))

    return {
      topCategory: top?.name ?? null,
      topShare,
      avgPerDay,
      busiestDay: busiest.expense !== 0 ? busiest.label : null,
      busiestDayValue: Math.abs(busiest.expense),
      totalTransactions,
      avgTransaction,
      categoryCount,
      topCategories,
    }
  }, [segments, totals, cashflowPoints, startDate, endDate, expenseItems])

  /* Period comparison: the same numbers over the period right before this one */
  const previousBounds = previousRange(startDate, endDate)
  const previousSeries = useApiQuery(
    () => analyticsApi.getTimeseries({ metric: 'cashflow', groupBy: 'day', startDate: previousBounds.start, endDate: previousBounds.end }),
    [previousBounds.start, previousBounds.end],
  )
  /* The balance curve of the previous period: the dashed line under the
     current one on "Balance dynamics" — the shape answers "is it growing?"
     better than the percentage badge alone. */
  const previousBalanceSeries = useApiQuery(
    () => analyticsApi.getTimeseries({ metric: 'balance', groupBy: 'day', startDate: previousBounds.start, endDate: previousBounds.end }),
    [previousBounds.start, previousBounds.end],
  )

  /** Comparison line: match by day number so the periods overlay */
  const comparisonPoints = useMemo(() => {
    const previous = previousSeries.data ? toCashflowPoints(previousSeries.data, locale) : []
    const pick = (point: { income: number; expense: number }) =>
      comparison === 'expense' ? point.expense : comparison === 'income' ? point.income : point.income + point.expense
    const current = cashflowPoints.map(pick)
    const before = previous.map(pick)
    return current.map((value, index) => ({
      label: cashflowPoints[index]?.label ?? String(index + 1),
      value: value - (before[index] ?? 0),
    }))
  }, [cashflowPoints, previousSeries.data, comparison, locale])

  /**
   * Balance dynamics: this period over the previous one, day by day.
   *
   * The periods are matched by position, not by date — December 12 sits above
   * November 12 — so two months of different length still overlay, and the
   * shorter one simply ends. A day the previous period has no figure for stays
   * null: the dashed line breaks there instead of dropping to zero.
   */
  const balanceDynamics = useMemo(() => {
    const previous = previousBalanceSeries.data
      ? toBalancePoints(previousBalanceSeries.data, locale)
      : []
    return balancePoints.map((point, index) => ({
      label: point.label,
      value: point.value,
      previous: previous[index]?.value ?? null,
    }))
  }, [balancePoints, previousBalanceSeries.data, locale])

  return (
    <AppShell onAddRecord={onAddRecord}>
      {/* Everything below is ONE cascade. MotionBoundary gives the page a single
          stagger budget, so the sections enter one after another — 40 ms apart,
          and the budget stops at 8 animated elements, which is why the stage list
          is split into three Stages (accounts / toolbar+error / the grid of cards)
          instead of one Stage per card. Ordering below is the reading order of the
          questions the page answers: where the money is → how the period went →
          is it growing → better or worse than last month → what exactly was it →
          the long read that explains it. */}
      <ScrollHost className="contents">
        <MotionBoundary>
          {/* Accounts: identity first — "where the money is" answers the question
              the page is opened with, before any period is chosen. */}
          <StageItem as="div" className="mb-4">
            <section aria-label={t('nav.accounts')}>
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 xl:grid-cols-5">
                {cards.map((account) => (
                  <AccountCard
                    key={account.id}
                    account={account}
                    shared={cards.length === 1}
                    onOpen={() => navigate(`/accounts/${account.id}`, { state: { [ROUTER_STATE_HERO]: accountHeroId(account.id) } })}
                  />
                ))}
                <button
                  type="button"
                  onClick={() => setAccountDialogOpen(true)}
                  className="flex h-[50px] items-center justify-center gap-1.5 rounded-md border border-dashed border-stroke-strong text-caption text-fg-tertiary transition-colors hover:border-accent hover:text-accent disabled:cursor-not-allowed disabled:opacity-45 xl:hidden"
                >
                  <Plus className="size-3.5" aria-hidden="true" />
                  {t('dashboard.addAccount')}
                </button>
              </div>
              {accounts.length === 0 && (
                <button
                  type="button"
                  onClick={() => setAccountDialogOpen(true)}
                  className="mt-2 flex w-full items-center justify-center gap-1.5 rounded-md border border-dashed border-stroke-strong py-3 text-caption text-fg-tertiary transition-colors hover:border-accent hover:text-accent disabled:cursor-not-allowed disabled:opacity-45"
                >
                  <Plus className="size-3.5" aria-hidden="true" />
                  {t('dashboard.addAccount')}
                </button>
              )}
            </section>
          </StageItem>

          {/* Period toolbar: the controls that choose what "the period" means,
              directly under the data they filter. */}
          <StageItem as="div" className="mb-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <PeriodPicker
                label={range ? rangeLabel : defaultLabel}
                range={range}
                onRangeChange={setRange}
                defaultPreset={basePreset}
                defaultMonth={bounds.month}
                onPrev={() => {
                  setRange(undefined)
                  setMonthOffset((value) => value - 1)
                }}
                onNext={() => {
                  setRange(undefined)
                  setMonthOffset((value) => value + 1)
                }}
              />
            </div>
          </StageItem>

          {/* Not a section of its own: a load failure has to be read before the
              numbers, or zeros in the KPIs look like real data. */}
          <StageItem as="div" className="mb-4">
            <QueryError
              error={summary.error ?? balanceSeries.error ?? cashflowSeries.error ?? expenseStructure.error ?? byAccount.error}
            />
          </StageItem>

          <Stage as="div" className="grid grid-cols-1 gap-4 lg:grid-cols-3">
            {/* 1. Overview — "how did the period go": three KPIs + the balance
                line. The widest slot, the first thing the eye lands on. */}
            <StageItem as="div" className="lg:col-span-2">
              <Card className="h-full">
                <CardHeader
                  title={t('dashboard.overview')}
                  subtitle={summary.loading ? <SkeletonBlock className="mt-1 h-3 w-28" /> : rangeLabel}
                  actions={
                    <>
                      <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                          <Button variant="ghost" size="icon-sm" aria-label={t('dashboard.customize')}>
                            <LayoutGrid className="size-4" aria-hidden="true" />
                          </Button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end" className="w-56">
                          <DropdownMenuLabel>{t('dashboard.customize')}</DropdownMenuLabel>
                          {(['balance', 'cashflow', 'expenses'] as const).map((key) => (
                            <DropdownMenuItem
                              key={key}
                              onSelect={(event) => {
                                // The menu closes itself: don't let it reset the selection
                                event.preventDefault()
                                setHiddenKpi((prev) =>
                                  prev.includes(key) ? prev.filter((item) => item !== key) : [...prev, key],
                                )
                              }}
                            >
                              <span className="mr-1.5 inline-block w-3 text-accent">
                                {hiddenKpi.includes(key) ? '' : '✓'}
                              </span>
                              {t(`dashboard.${key}`)}
                            </DropdownMenuItem>
                          ))}
                          <DropdownMenuSeparator />
                          <DropdownMenuItem onSelect={() => navigate('/settings')}>
                            {t('nav.settings')}
                          </DropdownMenuItem>
                        </DropdownMenuContent>
                      </DropdownMenu>
                      <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                          <Button variant="ghost" size="icon-sm" aria-label={t('common.more')}>
                            <MoreHorizontal className="size-4" aria-hidden="true" />
                          </Button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end" className="w-56">
                          <DropdownMenuItem onSelect={() => navigate('/analytics')}>
                            {t('nav.analytics')}
                          </DropdownMenuItem>
                          <DropdownMenuItem onSelect={() => navigate('/records')}>
                            {t('nav.records')}
                          </DropdownMenuItem>
                        </DropdownMenuContent>
                      </DropdownMenu>
                    </>
                  }
                />
                <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-3">
                  {([
                    { key: 'balance' as const, label: t('dashboard.balance'), value: totalBalance, currency: baseCurrency },
                    { key: 'cashflow' as const, label: t('dashboard.cashflow'), value: totals?.net ?? 0, currency: baseCurrency },
                    { key: 'expenses' as const, label: t('dashboard.expenses'), value: -(totals?.expense ?? 0), currency: baseCurrency },
                  ]).filter((item) => !hiddenKpi.includes(item.key)).map((item) => (
                    <div key={item.label} className="flex flex-col gap-1">
                      <span className="text-overline uppercase text-fg-tertiary">{item.label}</span>
                      {summary.loading || (item.key === 'balance' && balanceOverview.loading) ? (
                        <SkeletonBlock className="h-4 w-24" />
                      ) : (
                        <AnimatedAmount value={item.value} currency={item.currency} />
                      )}
                    </div>
                  ))}
                </div>
                {/* A static surface: the chart underneath answers the pointer
                    on its own (guide, active point, tooltip), so the wrapper
                    must not advertise a click it doesn't have. No bg, no
                    shadow, cursor stays auto. */}
                <div className="mt-2 rounded-lg">
                  {balancePoints.length > 1 ? (
                    <LineChart
                      points={balanceChart}
                      dashedKey="forecast"
                      ariaLabel={`${t('dashboard.balance')} ${rangeLabel}`}
                      height={180}
                    />
                  ) : balanceSeries.loading ? (
                    <SkeletonBlock className="mt-4 h-[180px] w-full" />
                  ) : (
                    <EmptyState
                      size="sm"
                      icon={ChartLine}
                      title={t('state.empty')}
                      hint={t('dashboard.emptyBalanceHint')}
                      role="status"
                    />
                  )}
                </div>
              </Card>
            </StageItem>

            {/* 2. Balance dynamics — the same balance, but as a line over the
                period with the change badge: the answer to "is it growing?". */}
            <StageItem as="div">
              <Card className="h-full">
                <CardHeader
                  title={t('dashboard.balanceDynamics')}
                  subtitle={t('dashboard.vsPrevious')}
                  actions={
                    change?.net !== null && change?.net !== undefined ? (
                      <TrendBadge value={change.net} />
                    ) : undefined
                  }
                />
                {balanceOverview.loading ? (
                  <SkeletonBlock className="mt-2 h-7 w-36" />
                ) : (
                  <AnimatedAmount value={totalBalance} currency={baseCurrency} size="lg" className="mt-2" />
                )}
                {balancePoints.length > 1 ? (
                  <>
                    <LineChart
                      className="mt-2"
                      points={balanceDynamics}
                      series={[
                        /* The fill comes from the chart's own gradient, so the
                           line has to be the same accent colour as that gradient */
                        { key: 'value', name: t('dashboard.thisPeriod'), color: 'var(--accent)', area: true },
                        {
                          key: 'previous',
                          name: t('dashboard.previousPeriod'),
                          color: 'var(--chart-5)',
                          dash: '5 4',
                        },
                      ]}
                      ariaLabel={t('dashboard.balanceDynamics')}
                      height={120}
                    />
                    <BalanceDynamicsLegend />
                  </>
                ) : balanceSeries.loading ? (
                  <SkeletonBlock className="mt-2 h-[120px] w-full" />
                ) : (
                  <EmptyState
                    size="sm"
                    icon={ChartLine}
                    title={t('state.empty')}
                    hint={t('dashboard.emptyBalanceHint')}
                    role="status"
                  />
                )}
              </Card>
            </StageItem>

            {/* 3. Period comparison — "better or worse than last month" right
                after the trend, while the question is still open. */}
            <StageItem as="div" className="lg:col-span-2">
              <Card className="h-full">
                <CardHeader title={t('dashboard.periodComparison')} subtitle={t('dashboard.vsPrevious')} />
                <div className="mt-3">
                  <SegmentedControl
                    aria-label={t('dashboard.periodComparison')}
                    value={comparison}
                    onValueChange={(value) => setComparison(value as typeof comparison)}
                    items={[
                      { value: 'cashflow', label: t('dashboard.cashflow') },
                      { value: 'expense', label: t('dashboard.expenses') },
                      { value: 'income', label: t('dashboard.incomes') },
                    ]}
                  />
                </div>
                {comparisonPoints.length > 1 ? (
                  <LineChart
                    className="mt-3"
                    points={comparisonPoints}
                    ariaLabel={t('dashboard.periodComparison')}
                    height={150}
                  />
                ) : previousSeries.loading ? (
                  <SkeletonBlock className="mt-3 h-[150px] w-full" />
                ) : (
                  <EmptyState
                    size="sm"
                    icon={ChartLine}
                    title={t('state.empty')}
                    hint={t('dashboard.emptyComparisonHint')}
                    role="status"
                  />
                )}
              </Card>
            </StageItem>

            {/* 4. Expense structure — after "better or worse" comes "what
                exactly": shares and the donut. */}
            <StageItem as="div">
              <Card className="h-full">
                <CardHeader title={t('dashboard.expenseStructure')} subtitle={rangeLabel} />
                {segments.length > 0 ? (
                  <div className="mt-3 flex items-center gap-4">
                    <DonutChart
                      segments={segments}
                      ariaLabel={t('dashboard.expenseStructure')}
                      center={
                        <span className="flex flex-col items-center">
                          <AnimatedAmount value={-(totals?.expense ?? 0)} size="sm" tone="negative" />
                        </span>
                      }
                      size={132}
                      thickness={14}
                    />
                    <ul className="min-w-0 flex-1 space-y-1.5">
                      {segments.map((item) => (
                        <li key={item.name} className="flex items-center gap-2 text-caption">
                          <span
                            className="size-2 shrink-0 rounded-pill"
                            style={{ backgroundColor: item.color }}
                            aria-hidden="true"
                          />
                          <span className="truncate text-fg-secondary">{item.name}</span>
                          <Amount value={-item.value} size="xs" tone="neutral" className="ml-auto" />
                        </li>
                      ))}
                    </ul>
                  </div>
                ) : expenseStructure.loading ? (
                  <div className="mt-3 flex items-center gap-4" aria-hidden="true">
                    <SkeletonBlock className="size-[132px] rounded-full" />
                    <SkeletonRows rows={4} className="flex-1" />
                  </div>
                ) : (
                  <EmptyState
                    size="sm"
                    icon={ChartLine}
                    title={t('state.empty')}
                    hint={t('dashboard.emptyExpenseHint')}
                    role="status"
                  />
                )}
              </Card>
            </StageItem>

            {/* 5. Cashflow and 6. expenses per account: the same period, told
                from the other side — money in/out, and where it left from.
                Rows 1–2 run 2+1; row 3 does the same, so its right edge lands
                on the grid's own right edge instead of leaving a column empty.
                The wide slot also gives the cashflow bars room to read. */}
            <StageItem as="div">
              <Card className="h-full">
                <CardHeader
                  title={t('dashboard.cashflowTitle')}
                  subtitle={t('dashboard.vsPrevious')}
                  actions={
                    change?.income !== null && change?.income !== undefined ? (
                      <TrendBadge value={change.income} />
                    ) : undefined
                  }
                />
                {summary.loading ? (
                  <SkeletonBlock className="mt-2 h-7 w-36" />
                ) : (
                  <AnimatedAmount value={totals?.net ?? 0} currency={baseCurrency} size="lg" className="mt-2" />
                )}
                <div className="mt-3 flex flex-wrap items-center gap-4 text-caption">
                  <span className="flex items-center gap-1.5 text-fg-secondary">
                    <span className="size-2 rounded-pill bg-positive" aria-hidden="true" />
                    {t('dashboard.incomes')}
                    <Amount value={totals?.income ?? 0} size="xs" tone="positive" className="ml-1" />
                  </span>
                  <span className="flex items-center gap-1.5 text-fg-secondary">
                    <span className="size-2 rounded-pill bg-negative" aria-hidden="true" />
                    {t('dashboard.expenses')}
                    <Amount value={-(totals?.expense ?? 0)} size="xs" tone="negative" className="ml-1" />
                  </span>
                </div>
                {cashflowPoints.length > 0 ? (
                  <BarChart
                    className="mt-3"
                    points={cashflowPoints}
                    ariaLabel={t('dashboard.cashflowTitle')}
                    height={170}
                  />
                ) : cashflowSeries.loading ? (
                  <SkeletonBlock className="mt-3 h-[170px] w-full" />
                ) : (
                  <EmptyState
                    size="sm"
                    icon={ChartLine}
                    title={t('state.empty')}
                    hint={t('dashboard.emptyCashflowHint')}
                    role="status"
                  />
                )}
              </Card>
            </StageItem>

            <StageItem as="div" className="lg:col-span-2">
              <Card className="flex h-full flex-col">
                <CardHeader title={t('dashboard.expenseByAccount')} subtitle={rangeLabel} />
                {accountExpenses.length > 0 ? (
                  /* A bar per account: the same number the list shows, ranked by
                     length, so the card fills its slot with the comparison it is
                     there for instead of empty space under three numbers. */
                  /* Evenly spread: the card is as tall as the row, and the rows
                     share that height instead of stacking at the top. */
                  <ul className="mt-4 flex flex-1 flex-col justify-evenly gap-3">
                    {accountExpenses.map((item) => {
                      const share = largestExpense > 0 ? (item.expense / largestExpense) * 100 : 0
                      return (
                        <li key={item.account_id} className="flex flex-col gap-1.5">
                          <div className="flex items-baseline justify-between gap-2 text-caption">
                            <span className="min-w-0 truncate text-fg-secondary">{item.name}</span>
                            <Amount value={-item.expense} size="xs" tone="negative" />
                          </div>
                          <span
                            className="h-1.5 w-full overflow-hidden rounded-pill bg-surface-3"
                            aria-hidden="true"
                          >
                            <span
                              className="block h-full rounded-pill bg-negative"
                              style={{ width: `${Math.max(share, 2)}%` }}
                            />
                          </span>
                        </li>
                      )
                    })}
                  </ul>
                ) : byAccount.loading ? (
                  <SkeletonRows rows={4} className="mt-3" />
                ) : (
                  <EmptyState
                    size="sm"
                    icon={Wallet}
                    title={t('state.empty')}
                    hint={t('dashboard.emptyAccountHint')}
                    role="status"
                  />
                )}
              </Card>
            </StageItem>

            {/* 7. Spending character — the long read. It closes the page: the
                blocks above answer the question, this one explains it. */}
            <StageItem as="div" className="lg:col-span-3">
              <Card className="h-full">
                <div className="flex flex-wrap items-start gap-4">
                  <span className="grid size-10 place-items-center rounded-md bg-accent-soft text-accent-on-soft">
                    <Sparkles className="size-5" aria-hidden="true" />
                  </span>
                  <div className="min-w-0">
                    <h2 className="text-headline font-semibold text-fg-primary">
                      {t('dashboard.spendingCharacter')}
                    </h2>
                  </div>
                </div>

                <div className="mt-4 space-y-5">
                  {/* Metrics */}
                  <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
                    <div className="flex flex-col gap-1">
                      <span className="text-overline uppercase text-fg-tertiary">{t('dashboard.topCategory')}</span>
                      <span className="truncate text-label font-medium text-fg-primary">
                        {spendingStats.topCategory ?? '—'}
                      </span>
                      <span className="text-caption text-fg-tertiary">
                        {spendingStats.topShare === null ? '—' : `${spendingStats.topShare.toFixed(0)}%`}
                      </span>
                    </div>
                    <div className="flex flex-col gap-1">
                      <span className="text-overline uppercase text-fg-tertiary">{t('dashboard.avgPerDay')}</span>
                      <AnimatedAmount value={spendingStats.avgPerDay} currency={baseCurrency} size="sm" />
                    </div>
                    <div className="flex flex-col gap-1">
                      <span className="text-overline uppercase text-fg-tertiary">{t('dashboard.busiestDay')}</span>
                      <span className="truncate text-label font-medium text-fg-primary">
                        {spendingStats.busiestDay ?? '—'}
                      </span>
                      <AnimatedAmount
                        value={spendingStats.busiestDayValue}
                        currency={baseCurrency}
                        size="sm"
                        tone="negative"
                      />
                    </div>
                    <div className="flex flex-col gap-1">
                      <span className="text-overline uppercase text-fg-tertiary">{t('dashboard.totalTransactions')}</span>
                      {/* A count, not money: the same tween, without a currency */}
                      <span className="num text-metric-sm tabular-nums text-fg-primary">
                        <AnimatedNumber value={spendingStats.totalTransactions} format={(v) => String(Math.round(v))} />
                        <span className="sr-only">{spendingStats.totalTransactions}</span>
                      </span>
                      <span className="text-caption text-fg-tertiary">
                        {t('dashboard.avgTx')}: {spendingStats.avgTransaction > 0 ? spendingStats.avgTransaction.toFixed(2) : '—'} {baseCurrency}
                      </span>
                    </div>
                  </div>

                  {/* Category breakdown */}
                  {spendingStats.topCategories.length > 0 && (
                    <div className="space-y-3">
                      <div className="flex items-center justify-between">
                        <span className="text-caption font-medium text-fg-secondary">
                          {t('dashboard.categoryBreakdown')}
                        </span>
                        <span className="text-caption text-fg-tertiary">
                          {spendingStats.categoryCount} {t('dashboard.categories')}
                        </span>
                      </div>
                      <div className="space-y-2">
                        {spendingStats.topCategories.map((cat, idx) => (
                          <div key={cat.name} className="space-y-1">
                            <div className="flex items-center gap-2 text-caption">
                              <span className="min-w-0 flex-1 truncate text-fg-secondary">
                                {cat.name}
                              </span>
                              <span className="shrink-0 text-fg-tertiary">
                                {cat.transactions} {t('dashboard.tx')}
                              </span>
                              <span className="shrink-0 text-fg-tertiary">
                                {cat.share.toFixed(0)}%
                              </span>
                              <Amount value={-cat.value} size="xs" tone="negative" />
                            </div>
                            {/* The bar grows once, on mount, from the same
                                motion tokens as everything else. */}
                            <div className="h-1.5 w-full overflow-hidden rounded-full bg-surface-2">
                              <motion.div
                                className="h-full rounded-full"
                                style={{ backgroundColor: `var(--chart-${(idx % 8) + 1})`, originX: 0 }}
                                initial={{ scaleX: reduced ? 1 : 0 }}
                                animate={{ scaleX: 1 }}
                                transition={reduced ? { duration: 0 } : spring.soft}
                              />
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              </Card>
            </StageItem>
          </Stage>
        </MotionBoundary>
      </ScrollHost>

      <AccountDialog open={accountDialogOpen} onOpenChange={setAccountDialogOpen} account={null} />
    </AppShell>
  )
}
