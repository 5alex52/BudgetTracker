import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion'
import { ArrowDownUp, Filter, MoreHorizontal, Plus, Receipt, Search, Trash2, Upload } from 'lucide-react'
import { useI18n, type TranslationKey } from '@/i18n'
import { cn } from '@/__shared__/utils/cn'
import type { RecordItem } from '@/__shared__/types/models'
import { useRecordsStore } from '@/store/records'
import { useFinanceStore } from '@/store/finance'
import { ApiError, transactionsApi } from '@/api'
import { useRecordDialog } from '@/components/records/RecordDialogContext'
import { readableOnTint } from '@/__shared__/utils/contrast'
import { useTheme } from '@/hooks/useTheme'
import { useDebounced } from '@/hooks/useApi'
import { AppShell } from '@/components/layout/AppShell'
import { EMPTY_FILTERS, FilterPanel, type RecordFilters } from '@/components/filters/FilterPanel'
import { Amount } from '@/components/data/Amount'
import { RecordAmounts } from '@/components/records/RecordAmounts'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Input } from '@/components/ui/field'
import { Checkbox } from '@/components/ui/toggles'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  FilterSelect,
} from '@/components/ui/overlays'
import { ExportMenu } from '@/components/data/ExportMenu'
import { EmptyState, SkeletonRows } from '@/components/ui/empty-state'
import { useToast } from '@/components/ui/toast'
import { Sheet, SheetContent, SheetTrigger } from '@/components/ui/dialogs'
import { CategoryIcon } from '@/__shared__/utils/category-icon'
import {
  RowSpotlight,
  rowLayoutTransition,
  rowVariants,
  useArrivalHighlight,
  useLeavingList,
  useRevealRow,
} from '@/components/records/list-motion'
import { useVariantState } from '@/__shared__/motion'

/** Sort order: by time (newest first) — as in the reference. */
type SortKey = 'timeDesc' | 'timeAsc' | 'amountDesc' | 'amountAsc'

const SORT_LABEL_KEYS: Record<SortKey, TranslationKey> = {
  timeDesc: 'records.sortByDateDesc',
  timeAsc: 'records.sortByDateAsc',
  amountDesc: 'records.sortByAmountDesc',
  amountAsc: 'records.sortByAmountAsc',
}

/** UI order → the server's `sort` parameter. */
const SORT_PARAM = {
  timeDesc: 'date_desc',
  timeAsc: 'date_asc',
  amountDesc: 'amount_desc',
  amountAsc: 'amount_asc',
} as const

function formatDay(date: string, locale: 'ru' | 'en') {
  const parsed = new Date(`${date}T00:00:00`)
  return new Intl.DateTimeFormat(locale === 'ru' ? 'ru-RU' : 'en-US', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  }).format(parsed)
}

/**
 * "Records": filters in the sidebar, list by day, period total.
 *
 * Filtering, search and sorting run on the server: the client keeps only the
 * current page. So the "found" counter is `X-Total-Count`, not the length of
 * the loaded chunk.
 */
export function RecordsPage() {
  const { openCreate: onAddRecord, openEdit: onEditRecord } = useRecordDialog()
  const { toast } = useToast()
  const { t, locale } = useI18n()

  const records = useRecordsStore((state) => state.items)
  const totals = useRecordsStore((state) => state.total)
  const rates = useFinanceStore((state) => state.rates)
  const baseCurrency = useFinanceStore((state) => state.baseCurrency)
  const loading = useRecordsStore((state) => state.loading)
  const error = useRecordsStore((state) => state.error)
  const load = useRecordsStore((state) => state.load)
  const bulkRemove = useRecordsStore((state) => state.bulkRemove)
  const removeRecord = useRecordsStore((state) => state.remove)

  const [query, setQuery] = useState('')
  const debouncedQuery = useDebounced(query)
  const [sort, setSort] = useState<SortKey>('timeDesc')
  const [filters, setFilters] = useState<RecordFilters>(EMPTY_FILTERS)
  const [selected, setSelected] = useState<string[]>([])
  const [filterOpen, setFilterOpen] = useState(false)

  /* Current filters in API terms: the server-side export receives the same ones */
  const apiFilters = useMemo(
    () => ({
      q: debouncedQuery.trim() || undefined,
      sort: SORT_PARAM[sort],
      account_ids: filters.accountIds.map(Number),
      category_ids: filters.categoryIds,
      tag_ids: filters.tagIds,
      currency_ids: filters.currencies,
      types: filters.types,
      amount_min: filters.amountMin,
      amount_max: filters.amountMax,
    }),
    [debouncedQuery, sort, filters],
  )

  /* First load and any filter/search/sort change — one request */
  useEffect(() => {
    void load(apiFilters)
    setSelected([])
  }, [apiFilters, load])

  /* Endless list: the next page is fetched before the reader reaches the bottom.
     Two triggers on purpose — an intersection observer (cheap, fires only on
     change) and a scroll-position check that also covers documents where the
     observer is throttled. Both go through one guard, so a fast scroll cannot
     stack two appends of the same page. */
  const sentinel = useRef<HTMLDivElement | null>(null)
  const loadingMore = useRef(false)
  const hasMore = records.length < totals

  useEffect(() => {
    if (!hasMore) return
    /** One page ahead of the sentinel: the rows are in place before the reader gets there */
    const NEAR = 900

    const askForMore = () => {
      const node = sentinel.current
      if (!node || loadingMore.current || useRecordsStore.getState().loading) return
      if (node.getBoundingClientRect().top > window.innerHeight + NEAR) return
      loadingMore.current = true
      void load(undefined, { append: true }).finally(() => {
        loadingMore.current = false
      })
    }

    /* A plain time throttle rather than requestAnimationFrame: the check is one
       bounding box and a comparison, and it must keep working in a background tab
       (where rAF is paused) when the reader returns to a long list. */
    let lastCheck = 0
    const onScroll = () => {
      const now = performance.now()
      if (now - lastCheck < 120) return
      lastCheck = now
      askForMore()
    }

    window.addEventListener('scroll', onScroll, { passive: true })
    const node = sentinel.current
    const observer =
      node &&
      new IntersectionObserver(
        (entries) => {
          if (entries.some((entry) => entry.isIntersecting)) askForMore()
        },
        { rootMargin: `${NEAR}px 0px` },
      )
    if (node && observer) observer.observe(node)
    askForMore()

    return () => {
      window.removeEventListener('scroll', onScroll)
      observer?.disconnect()
    }
  }, [hasMore, load, records.length])

  /* Rows that were just deleted keep their place for the length of their exit
     animation: the store replaces the whole array on "show more" and on a
     refetch, so the deleted row would otherwise be gone before React could
     animate it out. Order, filtering and pagination are untouched — the rows
     are the same records, only the ones on their way out are kept visible. */
  const rowKey = useCallback((item: RecordItem) => item.id, [])
  const rows = useLeavingList(records, rowKey)
  /** The record the dialog has just created: scrolled to and washed once. */
  const arrived = useArrivalHighlight()
  useRevealRow(arrived, !loading)
  const { start: variantStart, animate: variantAnimate } = useVariantState()
  const reduced = Boolean(useReducedMotion())

  /* Grouping by day: the server returns a sorted flat list */
  const grouped = useMemo(() => {
    const map = new Map<string, RecordItem[]>()
    const leaving = new Set<string>()
    rows.forEach((row) => {
      const list = map.get(row.item.date) ?? []
      list.push(row.item)
      map.set(row.item.date, list)
      // A day whose last row is leaving stays on screen until the row is gone
      if (row.leaving) leaving.add(row.item.id)
      else leaving.delete(row.item.id)
    })
    return { days: [...map.entries()], leaving }
  }, [rows])

  /** Rate of each currency: currency units per 1 base unit. */
  const rateMap = useMemo(() => new Map(rates.map((rate) => [rate.code, rate.rate])), [rates])

  /** Totals count money earned and spent. A transfer only moves money between the
      reader's own accounts — it belongs in the list, not in the sum. */
  const countedRecords = useMemo(() => records.filter((item) => item.type !== 'transfer'), [records])

  /** Total in the base currency: all records are converted at the current rate */
  const totalInBase = useMemo(() => {
    let sum = 0
    countedRecords.forEach((item) => {
      const rate = rateMap.get(item.currency) ?? 1
      sum += item.amount / rate
    })
    return sum
  }, [countedRecords, rateMap])
  const allSelected = records.length > 0 && selected.length === records.length

  /** Bulk delete: the server accepts a list of ids in one request */
  const removeSelected = async () => {
    if (selected.length === 0) return
    try {
      const deleted = await bulkRemove(selected)
      setSelected([])
      toast({ title: t('records.deleteSelectedDone', { count: deleted }), tone: 'info' })
    } catch (caught) {
      toast({
        title: t('records.deleteFailed'),
        description: caught instanceof ApiError ? caught.detail : String(caught),
        tone: 'error',
      })
    }
  }

  const removeOne = async (id: string) => {
    try {
      await removeRecord(id)
      toast({ title: t('state.deleted'), tone: 'info' })
    } catch {
      toast({ title: t('records.deleteFailed'), tone: 'error' })
    }
  }

  const importInput = useRef<HTMLInputElement>(null)
  const [importing, setImporting] = useState(false)

  const runImport = async (file: File) => {
    setImporting(true)
    try {
      const result = await transactionsApi.importTransactions(
        file.name.endsWith('.json') ? 'json' : 'csv',
        await file.text(),
      )
      toast({
        title: t('records.importDone', { count: result.created }),
        description: result.skipped ? t('records.importSkipped', { count: result.skipped }) : undefined,
        tone: 'success',
      })
      // Import may have created accounts and categories — refresh reference data and the list.
      void useFinanceStore.getState().reloadAccounts()
      void useFinanceStore.getState().reloadCategories()
      void load(apiFilters)
    } catch (caught) {
      toast({
        title: t('records.importFailed'),
        description: caught instanceof ApiError ? caught.detail : String(caught),
        tone: 'error',
      })
    } finally {
      setImporting(false)
    }
  }

  return (
    <AppShell
      onAddRecord={onAddRecord}
      sidebar={
        <FilterPanel
          value={filters}
          onChange={setFilters}
          onReset={() => toast({ title: t('filters.reset'), description: t('filters.resetDone'), tone: 'info' })}
        />
      }
      header={
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h1 className="text-title font-semibold tracking-snug text-fg-primary">{t('records.title')}</h1>
          <div className="flex flex-wrap items-center gap-2">
            {/* On mobile filters open in a Sheet: the sidebar is hidden */}
            <Sheet open={filterOpen} onOpenChange={setFilterOpen}>
              <SheetTrigger asChild>
                <Button variant="glass" size="sm" className="gap-1.5 md:hidden">
                  <Filter className="size-4" aria-hidden="true" />
                  {t('filters.title')}
                </Button>
              </SheetTrigger>
              <SheetContent side="left" title={t('filters.title')}>
                <FilterPanel
                  value={filters}
                  onChange={setFilters}
                  className="border-0 bg-transparent p-0 shadow-none"
                />
              </SheetContent>
            </Sheet>

            <input
              ref={importInput}
              type="file"
              accept=".csv,.json"
              className="hidden"
              onChange={(event) => {
                const file = event.target.files?.[0]
                if (file) void runImport(file)
                event.target.value = ''
              }}
            />
            <Button
              variant="glass"
              size="sm"
              className="gap-1.5"
              disabled={importing}
              onClick={() => importInput.current?.click()}
            >
              <Upload className="size-4" aria-hidden="true" />
              {t('records.import')}
            </Button>

            <ExportMenu items={records} serverFilters={apiFilters} />
            <Button size="sm" className="gap-1.5" onClick={onAddRecord}>
              <Plus className="size-4" aria-hidden="true" />
              {t('nav.addRecord')}
            </Button>
          </div>
        </div>
      }
    >
      {/* List toolbar */}
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <div className="min-w-48 flex-1">
          <Input
            inputSize="sm"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder={t('common.search')}
            iconLeft={<Search className="size-4" />}
            aria-label={t('common.search')}
          />
        </div>
        <div className="w-full sm:w-48">
          <FilterSelect
            ariaLabel={t('records.sortBy')}
            value={sort}
            onValueChange={(value) => setSort(value as SortKey)}
            icon={<ArrowDownUp className="size-4" />}
            options={(Object.keys(SORT_LABEL_KEYS) as SortKey[]).map((key) => ({
              value: key,
              label: t(SORT_LABEL_KEYS[key]),
            }))}
          />
        </div>
      </div>

      <Card className="overflow-hidden p-0">
        <div className="flex flex-wrap items-center gap-3 border-b border-stroke-subtle px-4 py-2.5">
          <Checkbox
            checked={allSelected ? true : selected.length > 0 ? 'indeterminate' : false}
            onCheckedChange={(value) => setSelected(value === true ? records.map((item) => item.id) : [])}
            aria-label={t('records.selectAll')}
          />
          <span className="text-caption text-fg-tertiary">{t('records.found', { count: totals })}</span>
          {selected.length > 0 && (
            <>
              <span className="text-caption text-accent">
                {t('records.selectedCount', { count: selected.length })}
              </span>
              <Button
                variant="ghost"
                size="sm"
                className="gap-1.5 text-caption text-[var(--negative)]"
                onClick={() => void removeSelected()}
              >
                <Trash2 className="size-3.5" aria-hidden="true" />
                {t('records.deleteSelected')}
              </Button>
            </>
          )}
          {/* A filter that only shows transfers has no total to report */}
          {countedRecords.length > 0 && (
            <span className="ml-auto flex flex-wrap items-center gap-x-2 gap-y-1 text-caption text-fg-tertiary">
              {t('records.total')}:
              <Amount value={totalInBase} currency={baseCurrency} size="sm" tone="neutral" />
            </span>
          )}
        </div>

        {loading && records.length === 0 && (
          <div className="min-h-[var(--card-min-h)] px-4 py-4">
            <p className="sr-only" role="status">
              {t('state.loading')}
            </p>
            <SkeletonRows rows={6} />
          </div>
        )}

        {error && (
          <div className="flex flex-col items-center gap-2 px-4 py-10 text-center">
            <p className="text-label text-fg-secondary">
              {t('records.loadFailed')}: {error}
            </p>
            <Button variant="subtle" size="sm" onClick={() => void load()}>
              {t('state.retry')}
            </Button>
          </div>
        )}

        {!loading && !error && grouped.days.length === 0 && (
          <EmptyState
            icon={Receipt}
            title={t('records.emptyTitle')}
            hint={t('records.emptyHint')}
            role="status"
            action={
              <Button size="sm" className="gap-1.5" onClick={onAddRecord}>
                <Plus className="size-4" aria-hidden="true" />
                {t('nav.addRecord')}
              </Button>
            }
          />
        )}

        {grouped.days.map(([date, items]) => {
          // mixed currencies of the day are converted to base — otherwise $10 would sum with 5 RUB as "10"
          /* The day header sums income and expenses only: transfers are shown below it
             but do not change what the day cost. */
          const dayAmounts = items.filter((item) => item.type !== 'transfer')
          const dayTotal = dayAmounts.reduce((sum, item) => sum + item.amount / (rateMap.get(item.currency) ?? 1), 0)
          return (
            <section key={date} aria-label={formatDay(date, locale)}>
              {/* Sticky: the day stays readable while its rows scroll under it.
                  The heading itself is what sticks — its text, its level and its
                  place in the outline are untouched; only the layer moves. */}
              <motion.div
                data-day-header=""
                initial={variantStart}
                animate={variantAnimate}
                variants={rowVariants}
                className="sticky top-[var(--header-h,0px)] z-sticky flex items-center justify-between gap-2 bg-surface-2/60 px-4 py-1.5 [backdrop-filter:blur(6px)]"
              >
                <h2 className="text-caption font-medium text-fg-secondary">{formatDay(date, locale)}</h2>
                {dayAmounts.length > 0 && (
                  <Amount value={dayTotal} currency={baseCurrency} size="xs" tone="neutral" className="text-fg-tertiary" />
                )}
              </motion.div>
              <ul>
                <AnimatePresence initial={false}>
                  {items.map((item) => (
                    <motion.li
                      key={item.id}
                      layout="position"
                      data-row-id={item.id}
                      variants={rowVariants}
                      initial={variantStart === '@reduced' ? undefined : 'enter'}
                      animate={variantAnimate === '@reduced' ? undefined : 'center'}
                      exit="exit"
                      transition={{ layout: rowLayoutTransition }}
                      // row spacing that keeps a revealed row clear of the bars
                      className="scroll-mt-28"
                      style={
                        items.indexOf(item) === 0 ? undefined : { borderTop: '1px solid var(--border-subtle)' }
                      }
                    >
                      <RecordRow
                        item={item}
                        onEdit={() => onEditRecord?.(item)}
                        onDelete={() => void removeOne(item.id)}
                        checked={selected.includes(item.id)}
                        onToggle={() =>
                          setSelected((prev) =>
                            prev.includes(item.id) ? prev.filter((id) => id !== item.id) : [...prev, item.id],
                          )
                        }
                        isFirst
                        spotlight={arrived === item.id}
                        reduced={reduced}
                      />
                    </motion.li>
                  ))}
                </AnimatePresence>
              </ul>
            </section>
          )
        })}

        {/* The server returns pages of 100 records; scrolling loads the next one.
            The button stays as the keyboard/no-scroll path and as the visible
            "still loading" mark. */}
        {hasMore && (
          <div ref={sentinel} className="border-t border-stroke-subtle px-4 py-3 text-center">
            <Button
              variant="subtle"
              size="sm"
              loading={loading}
              onClick={() => void load(undefined, { append: true })}
            >
              {t('records.showMore')}
            </Button>
          </div>
        )}
      </Card>
    </AppShell>
  )
}

/** Record row: category icon, name, account, time, amount, menu. */
function RecordRow({
  item,
  checked,
  onToggle,
  onEdit,
  onDelete,
  isFirst,
  spotlight = false,
  reduced = false,
}: {
  item: RecordItem
  checked: boolean
  onToggle: () => void
  onEdit?: () => void
  onDelete?: () => void
  /** Kept for the caller's markup; the separators now sit on the list item */
  isFirst: boolean
  /** The row has just been created — wash it once (see RowSpotlight) */
  spotlight?: boolean
  reduced?: boolean
}) {
  const { t } = useI18n()
  const { isDark } = useTheme()

  return (
    <div
      className={cn(
        'group relative isolate flex items-center gap-2.5 px-3 py-2.5 transition-colors duration-fast hover:bg-surface-2/70 sm:gap-3 sm:px-4',
        !isFirst && 'border-t border-stroke-subtle',
      )}
    >
      {/* Behind the row content, above its background: a creation wash that fades
          back to the surface. It sets no text colour, so contrast is unchanged. */}
      <RowSpotlight active={spotlight} reduced={reduced} />
      <span className="hidden sm:block">
        <Checkbox checked={checked} onCheckedChange={onToggle} aria-label={item.category} />
      </span>

      <span
        className="grid size-7 shrink-0 place-items-center rounded-pill sm:size-8"
        style={{
          backgroundColor: `${item.categoryColor}22`,
          color: readableOnTint(item.categoryColor, { dark: isDark, threshold: 3 }),
        }}
      >
        <CategoryIcon name={item.categoryIcon} className="size-4" />
      </span>

      <div className="min-w-0 flex-1">
        <p className="truncate text-label font-medium text-fg-primary">{item.category}</p>
        <p className="flex items-center gap-1.5 truncate text-caption text-fg-tertiary">
          <span
            className="size-1.5 shrink-0 rounded-full"
            style={{ backgroundColor: item.accountTint }}
            aria-hidden="true"
          />
          {item.account}
          {item.transferAccount && (
            <>
              <span aria-hidden="true">→</span>
              {item.transferAccount}
            </>
          )}
          <span aria-hidden="true">·</span>
          {item.time}
          {item.note && (
            <>
              <span aria-hidden="true">·</span>
              <span className="truncate">{item.note}</span>
            </>
          )}
          {item.isExcluded && (
            <span className="rounded-xs bg-surface-2 px-1.5 py-0.5 text-fg-tertiary">
              {t('records.excluded')}
            </span>
          )}
        </p>
      </div>

      <RecordAmounts item={item} className="shrink-0 justify-end text-right" />

      <span>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="ghost" size="icon-sm" aria-label={t('records.rowMenu')}>
              <MoreHorizontal className="size-4" aria-hidden="true" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <DropdownMenuItem onSelect={onEdit}>{t('common.edit')}</DropdownMenuItem>
            <DropdownMenuItem className="text-[var(--negative)]" onSelect={onDelete}>
              {t('common.delete')}
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </span>
    </div>
  )
}
