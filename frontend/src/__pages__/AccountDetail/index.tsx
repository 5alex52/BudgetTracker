import { useMemo, useState } from 'react'
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom'
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion'
import { ChevronLeft, MoreHorizontal, Plus, Trash2 } from 'lucide-react'
import { useI18n, type TranslationKey } from '@/i18n'
import { spring } from '@/__shared__/motion'
import { ROUTER_STATE_HERO, type HeroRouterState } from '@/__shared__/constants/router-state'
import { accountHeroId } from '@/components/data/AccountCard'
import { cn } from '@/__shared__/utils/cn'
import type { AccountKind, RecordItem } from '@/__shared__/types/models'
import { ApiError } from '@/api'
import { analyticsApi } from '@/api'
import { useApiQuery } from '@/hooks/useApi'
import { toBalancePoints } from '@/api/mappers'
import { useFinanceStore } from '@/store/finance'
import { useRecordsStore } from '@/store/records'
import { transactionsApi } from '@/api'
import { toRecordItem } from '@/api/mappers'
import { AccountDialog } from '@/components/accounts/AccountDialog'
import { ExportMenu } from '@/components/data/ExportMenu'
import { useToast } from '@/components/ui/toast'
import { useRecordDialog } from '@/components/records/RecordDialogContext'
import { AppShell } from '@/components/layout/AppShell'
import { Card } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Amount } from '@/components/data/Amount'
import { RecordAmounts } from '@/components/records/RecordAmounts'
import { Checkbox, SegmentedControl } from '@/components/ui/toggles'
import { LineChart } from '@/components/charts/charts'
import { CategoryIcon } from '@/__shared__/utils/category-icon'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/overlays'
import { Dialog, DialogContent } from '@/components/ui/dialogs'
import { QueryError } from '@/components/data/QueryError'
import {
  useArrivalHighlight,
  useLeavingList,
  useRevealRow,
  rowLayoutTransition,
  rowVariants,
} from '@/components/records/list-motion'

const KIND_LABEL: Record<AccountKind, TranslationKey> = {
  checking: 'accounts.type.checking',
  savings: 'accounts.type.savings',
  cash: 'accounts.type.cash',
  credit_card: 'accounts.type.credit_card',
  investment: 'accounts.type.investment',
}

/**
 * "Account details".
 *
 * Balance, period turnover and the chart come from `/accounts/{id}/summary` and
 * `/analytics/timeseries` (balance across all accounts is a separate service metric),
 * records — from the shared store filtered by account.
 */
export function AccountDetailPage() {
  const { openCreate: onAddRecord, openEdit: onEditRecord } = useRecordDialog()
  const navigate = useNavigate()
  const { toast } = useToast()
  const { t, locale } = useI18n()
  const { accountId } = useParams()
  const location = useLocation()
  const reduced = Boolean(useReducedMotion())

  /* Shared-layout arrival: the dashboard marks which account card it opened
     (location.state.hero). The headline wears that id and the tile is projected
     into it — motion's documented "shared element to another page" recipe. Only
     the account that was actually tapped gets the pair: reaching this page from
     the accounts list or a deep link leaves state empty and the headline is
     just a headline. On reload the state survives (history), which is what keeps
     the back gesture projecting the tile home. */
  const heroFrom = (location.state as HeroRouterState | null)?.[ROUTER_STATE_HERO]

  const accounts = useFinanceStore((state) => state.accounts)
  const baseCurrency = useFinanceStore((state) => state.baseCurrency)
  const deleteAccount = useFinanceStore((state) => state.deleteAccount)

  const [dialogOpen, setDialogOpen] = useState(false)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [dedupeOpen, setDedupeOpen] = useState(false)
  const [dedupeScanning, setDedupeScanning] = useState(false)
  /** Match groups: the first record stays, the rest are offered for deletion */
  const [duplicates, setDuplicates] = useState<Array<{ keep: RecordItem; extras: RecordItem[] }>>([])
  const [dupeSelection, setDupeSelection] = useState<string[]>([])
  const [tab, setTab] = useState<'balance' | 'records'>('balance')
  const [selected, setSelected] = useState<string[]>([])

  const account = accounts.find((item) => item.id === String(accountId))
  /** The id is honoured only for the account that was actually opened from the dashboard */
  const heroId = account && heroFrom === accountHeroId(account.id) ? heroFrom : undefined

  /* Records of this exact account: the page can be opened via a direct link,
     so we load the list here instead of taking it from the shared Records store */
  const recordsQuery = useApiQuery(
    () =>
      transactionsApi
        .listTransactions({ account_ids: [Number(accountId)], sort: 'date_desc', limit: 100 })
        .then((result) => result.items.map((dto) => toRecordItem(dto, { accounts: new Map() }))),
    [accountId],
  )

  /* Account turnover and balance chart: two independent requests under the Balance tab */
  const summary = useApiQuery(
    () => (accountId ? analyticsApi.getByAccount() : Promise.resolve({ items: [], total: 0 })),
    [accountId],
  )
  const balanceSeries = useApiQuery(
    () => analyticsApi.getTimeseries({ metric: 'balance', groupBy: 'day' }),
    [accountId],
  )

  const accountSummary = summary.data?.items.find((item) => String(item.account_id) === String(accountId))
  const points = balanceSeries.data ? toBalancePoints(balanceSeries.data, locale) : []

  const accountRecords = useMemo(() => recordsQuery.data ?? [], [recordsQuery.data])

  /* Deleted rows stay on screen for their exit animation: the reload below
     replaces the array wholesale, so React would otherwise drop the row before
     it could leave. Order and content are the same records either way. */
  const rows = useLeavingList(accountRecords, (item: RecordItem) => item.id)
  /** A record created from this page arrives highlighted, as on the Records page. */
  const arrived = useArrivalHighlight()
  useRevealRow(arrived, !recordsQuery.loading)

  const groups = useMemo(() => {
    const byDate = new Map<string, RecordItem[]>()
    rows.forEach((row) => {
      byDate.set(row.item.date, [...(byDate.get(row.item.date) ?? []), row.item])
    })
    return [...byDate.entries()]
  }, [rows])

  if (!account) {
    return (
      <AppShell context={t('nav.accounts')}>
        <Card>
          <p className="text-body text-fg-secondary">{t('account.notFound')}</p>
          <Link to="/accounts" className="mt-3 inline-block text-label text-accent hover:underline">
            {t('nav.accounts')}
          </Link>
        </Card>
      </AppShell>
    )
  }

  /* Duplicate search: the same list the tab shows, but over the account's whole
     history (up to 500 records — the limit of one request). A match is the same
     amount, date to the minute and category. */
  const scanDuplicates = async () => {
    setDedupeOpen(true)
    setDedupeScanning(true)
    setDuplicates([])
    setDupeSelection([])
    try {
      const { items } = await transactionsApi.listTransactions({
        account_ids: [Number(accountId)],
        sort: 'date_asc',
        limit: 500,
      })
      const records = items.map((dto) => toRecordItem(dto, { accounts: new Map() }))
      const buckets = new Map<string, RecordItem[]>()
      records.forEach((item) => {
        const key = `${item.iso}|${item.amount}|${item.categoryId}`
        buckets.set(key, [...(buckets.get(key) ?? []), item])
      })
      const found = [...buckets.values()]
        .filter((group) => group.length > 1)
        .map((group) => ({ keep: group[0], extras: group.slice(1) }))
      setDuplicates(found)
      setDupeSelection(found.flatMap((group) => group.extras.map((item) => item.id)))
    } catch (caught) {
      setDedupeOpen(false)
      toast({
        title: t('account.dedupe'),
        description: caught instanceof ApiError ? caught.detail : String(caught),
        tone: 'error',
      })
    } finally {
      setDedupeScanning(false)
    }
  }

  const removeDuplicates = async () => {
    if (dupeSelection.length === 0) return
    try {
      const deleted = await useRecordsStore.getState().bulkRemove(dupeSelection)
      setDedupeOpen(false)
      recordsQuery.reload()
      toast({ title: t('account.dedupe'), description: t('account.dedupeDeleted', { count: deleted }), tone: 'success' })
    } catch (caught) {
      toast({
        title: t('account.dedupe'),
        description: caught instanceof ApiError ? caught.detail : String(caught),
        tone: 'error',
      })
    }
  }

  const remove = async () => {
    try {
      await deleteAccount(account.id)
      setConfirmDelete(false)
      toast({ title: t('accounts.deleted'), description: account.name, tone: 'info' })
      navigate('/accounts')
    } catch (caught) {
      toast({
        title: t('accounts.deleteFailed'),
        description: caught instanceof ApiError ? caught.detail : String(caught),
        tone: 'error',
      })
    }
  }

  const removeRecordById = async (id: string) => {
    try {
      await transactionsApi.deleteTransaction(Number(id))
      await recordsQuery.reload()
      toast({ title: t('state.deleted'), tone: 'info' })
    } catch {
      toast({ title: t('records.deleteFailed'), tone: 'error' })
    }
  }

  return (
    <AppShell
      context={t('account.detail')}
      header={
        <div className="space-y-3">
          <Link
            to="/accounts"
            className="inline-flex items-center gap-1 text-caption text-fg-secondary hover:text-fg-primary"
          >
            <ChevronLeft className="size-3.5" aria-hidden="true" />
            {t('account.detail')}
          </Link>
          <div className="flex flex-wrap items-center justify-between gap-3">
            {/* The shared-layout target of the dashboard tile: it grows out of
                the card that was tapped. The h1 keeps its classes, its text and
                its place in the heading order — motion adds transform and radius
                only, and a reduced-motion user gets the plain headline. */}
            <motion.h1
              layoutId={heroId}
              transition={reduced ? { duration: 0 } : spring.layout}
              className="text-title font-semibold tracking-snug text-fg-primary"
            >
              {account.name}
            </motion.h1>
            <div className="flex flex-wrap items-center gap-2">
              <Button variant="subtle" size="sm" onClick={() => setDialogOpen(true)}>
                {t('common.edit')}
              </Button>
              <Button
                variant="ghost"
                size="sm"
                className="text-[var(--negative)]"
                onClick={() => setConfirmDelete(true)}
              >
                <Trash2 className="size-4" aria-hidden="true" />
                {t('common.delete')}
              </Button>
              <Button
                size="sm"
                onClick={onAddRecord}
                className="gap-1.5"
              >
                <Plus className="size-4" aria-hidden="true" />
                {t('nav.addRecord')}
              </Button>
            </div>
          </div>
        </div>
      }
    >
      <div className="w-full space-y-4">
        <QueryError error={recordsQuery.error ?? summary.error ?? balanceSeries.error} />

        <Card>
          <div className="flex flex-wrap items-start justify-between gap-4">
            <dl className="grid gap-3 sm:grid-cols-2">
              <div>
                <dt className="text-caption uppercase tracking-wide text-fg-tertiary">{t('account.name')}</dt>
                <dd className="mt-0.5 text-label font-medium text-fg-primary">{account.name}</dd>
              </div>
              <div>
                <dt className="text-caption uppercase tracking-wide text-fg-tertiary">{t('account.type')}</dt>
                <dd className="mt-0.5 flex items-center gap-2 text-label font-medium text-fg-primary">
                  <span
                    className="size-2 rounded-pill"
                    style={{ backgroundColor: account.tint }}
                    aria-hidden="true"
                  />
                  {t(KIND_LABEL[account.kind])}
                </dd>
              </div>
            </dl>

            <SegmentedControl
              aria-label={t('account.detail')}
              value={tab}
              onValueChange={(value) => setTab(value as 'balance' | 'records')}
              items={[
                { value: 'balance', label: t('account.tab.balance') },
                { value: 'records', label: t('account.tab.records') },
              ]}
            />
          </div>

          <div className="mt-4 flex flex-wrap items-end justify-between gap-3 border-t border-stroke-subtle pt-4">
            <div>
              <p className="text-caption uppercase tracking-wide text-fg-tertiary">{t('dashboard.balance')}</p>
              <Amount value={account.balance} currency={account.currency} size="lg" className="mt-1" />
            </div>
            {accountSummary && (
              <p className="flex flex-wrap items-center gap-3 text-caption text-fg-tertiary">
                <span className="flex items-center gap-1.5">
                  <span className="size-2 rounded-pill bg-positive" aria-hidden="true" />
                  {t('dashboard.incomes')}
                  <Amount value={accountSummary.income} currency={baseCurrency} size="xs" tone="positive" />
                </span>
                <span className="flex items-center gap-1.5">
                  <span className="size-2 rounded-pill bg-negative" aria-hidden="true" />
                  {t('dashboard.expenses')}
                  <Amount value={-accountSummary.expense} currency={baseCurrency} size="xs" tone="negative" />
                </span>
                <span>
                  {t('records.found', { count: accountSummary.transactions_count })}
                </span>
              </p>
            )}
          </div>

          {tab === 'balance' && (
            <>
              {points.length > 1 ? (
                <LineChart
                  points={points}
                  height={200}
                  ariaLabel={`${t('dashboard.balance')} — ${account.name}`}
                  className="mt-4"
                />
              ) : (
                <p className="mt-4 text-caption text-fg-tertiary">
                  {balanceSeries.loading ? t('state.loading') : t('state.empty')}
                </p>
              )}
            </>
          )}
        </Card>

        {tab === 'records' && (
          <Card className="overflow-hidden p-0">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-stroke-subtle px-4 py-2.5">
              <div className="flex items-center gap-2">
                <Checkbox
                  checked={selected.length > 0 && selected.length === accountRecords.length}
                  onCheckedChange={(next) => setSelected(next ? accountRecords.map((item) => item.id) : [])}
                  label={t('records.selectAll')}
                />
                <p className="text-label text-fg-secondary">
                  {t('records.found', { count: accountRecords.length })}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <ExportMenu items={accountRecords} serverFilters={{ account_ids: [Number(accountId)] }} />
                <Button variant="ghost" size="sm" onClick={() => void scanDuplicates()}>
                  {t('account.dedupe')}
                </Button>
              </div>
            </div>

            {accountRecords.length === 0 && (
              <p className="px-4 py-8 text-center text-label text-fg-tertiary">{t('records.empty')}</p>
            )}

            {groups.map(([date, items]) => {
              /* Transfers are listed but not summed: moving money to another own
                 account does not change what the day cost. */
              const dayAmounts = items.filter((item) => item.type !== 'transfer')
              const dayTotal = dayAmounts.reduce((sum, item) => sum + item.amount, 0)
              return (
                <div key={date}>
                  {/* Sticky day header: the date stays readable while its rows
                      scroll under it. Only the layer moves — the text, the level
                      and the order of the headings are unchanged. */}
                  <motion.div
                    data-day-header=""
                    initial={reduced ? false : 'enter'}
                    animate={reduced ? undefined : 'center'}
                    variants={rowVariants}
                    className="sticky top-[var(--header-h,0px)] z-sticky flex items-center justify-between gap-2 border-t border-stroke-subtle bg-surface-2/40 px-4 py-1.5 [backdrop-filter:blur(6px)]"
                  >
                    <span className="text-caption font-medium text-fg-secondary">
                      {new Intl.DateTimeFormat(locale === 'ru' ? 'ru-RU' : 'en-US', {
                        day: 'numeric',
                        month: 'long',
                        year: 'numeric',
                      }).format(new Date(`${date}T00:00:00`))}
                    </span>
                    {dayAmounts.length > 0 && <Amount value={dayTotal} currency={account.currency} size="xs" />}
                  </motion.div>
                  <ul>
                    <AnimatePresence initial={false}>
                    {items.map((item, index) => (
                      <motion.li
                        key={item.id}
                        layout="position"
                        data-row-id={item.id}
                        variants={rowVariants}
                        initial={reduced ? undefined : 'enter'}
                        animate={reduced ? undefined : 'center'}
                        exit="exit"
                        transition={{ layout: rowLayoutTransition }}
                        className={cn(
                          'scroll-mt-28 flex items-center gap-3 px-4 py-2.5 transition-colors duration-fast hover:bg-surface-2/70',
                          index > 0 && 'border-t border-stroke-subtle',
                          arrived === item.id && 'bg-accent-soft',
                        )}
                      >
                        <span className="hidden sm:block">
                          <Checkbox
                            checked={selected.includes(item.id)}
                            onCheckedChange={(next) =>
                              setSelected((prev) =>
                                next ? [...prev, item.id] : prev.filter((id) => id !== item.id),
                              )
                            }
                            aria-label={item.category}
                          />
                        </span>
                        <span
                          className="grid size-8 shrink-0 place-items-center rounded-pill"
                          style={{ backgroundColor: `${item.categoryColor}22`, color: item.categoryColor }}
                        >
                          <CategoryIcon name={item.categoryIcon} className="size-4" />
                        </span>
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-label font-medium text-fg-primary">{item.category}</p>
                          <p className="truncate text-caption text-fg-tertiary">
                            {item.date} · {item.time}
                          </p>
                        </div>
                        <RecordAmounts item={item} className="shrink-0 justify-end text-right" />
                        <DropdownMenu>
                          <DropdownMenuTrigger asChild>
                            <Button variant="ghost" size="icon-sm" aria-label={t('records.rowMenu')}>
                              <MoreHorizontal className="size-4" aria-hidden="true" />
                            </Button>
                          </DropdownMenuTrigger>
                          <DropdownMenuContent align="end" className="relative">
                            <DropdownMenuItem onSelect={() => onEditRecord?.(item)}>
                              {t('common.edit')}
                            </DropdownMenuItem>
                            <DropdownMenuItem
                              className="text-[var(--negative)]"
                              onSelect={() => void removeRecordById(item.id)}
                            >
                              {t('common.delete')}
                            </DropdownMenuItem>
                          </DropdownMenuContent>
                        </DropdownMenu>
                      </motion.li>
                    ))}
                    </AnimatePresence>
                  </ul>
                </div>
              )
            })}
          </Card>
        )}
      </div>

      <AccountDialog open={dialogOpen} onOpenChange={setDialogOpen} account={account} />

      <Dialog open={confirmDelete} onOpenChange={setConfirmDelete}>
        <DialogContent
          title={t('accounts.deleteConfirm')}
          description={account.name}
          footer={
            <div className="flex justify-end gap-2">
              <Button variant="subtle" onClick={() => setConfirmDelete(false)}>
                {t('common.cancel')}
              </Button>
              <Button
                className="bg-[var(--negative)] hover:bg-[var(--negative)]/90"
                onClick={() => void remove()}
              >
                {t('common.delete')}
              </Button>
            </div>
          }
        >
          <p className="text-body text-fg-secondary">{t('accounts.deleteWarning')}</p>
        </DialogContent>
      </Dialog>

      <Dialog open={dedupeOpen} onOpenChange={setDedupeOpen}>
        <DialogContent
          title={t('account.dedupe')}
          description={account.name}
          footer={
            <div className="flex justify-end gap-2">
              <Button variant="subtle" onClick={() => setDedupeOpen(false)}>
                {t('common.close')}
              </Button>
              <Button
                className="bg-[var(--negative)] hover:bg-[var(--negative)]/90"
                disabled={dupeSelection.length === 0}
                onClick={() => void removeDuplicates()}
              >
                {t('account.dedupeDelete', { count: dupeSelection.length })}
              </Button>
            </div>
          }
        >
          <div className="space-y-3">
            <p className="text-body text-fg-secondary">{t('accounts.dedupeWarning')}</p>
            {dedupeScanning && (
              <p role="status" className="text-caption text-fg-tertiary">
                {t('account.dedupeScanning')}
              </p>
            )}
            {!dedupeScanning && duplicates.length === 0 && (
              <p className="text-label text-fg-secondary">{t('accounts.dedupeNone')}</p>
            )}
            {!dedupeScanning && duplicates.length > 0 && (
              <>
                <p className="text-label text-fg-secondary">
                  {t('account.dedupeFound', { count: duplicates.length })}
                </p>
                <ul className="max-h-72 space-y-2 overflow-y-auto pr-1">
                  {duplicates.map((group) => (
                    <li key={group.keep.id} className="rounded-lg border border-[var(--border)] p-2.5">
                      <p className="text-label text-fg-primary">
                        {group.keep.date} · {group.keep.category} ·{' '}
                        <Amount value={group.keep.amount} currency={group.keep.currency} />
                      </p>
                      <ul className="mt-1.5 space-y-1">
                        {group.extras.map((item) => (
                          <li key={item.id} className="flex items-center gap-2 text-caption text-fg-tertiary">
                            <input
                              type="checkbox"
                              className="accent-[var(--accent)]"
                              checked={dupeSelection.includes(item.id)}
                              onChange={(event) =>
                                setDupeSelection((prev) =>
                                  event.target.checked
                                    ? [...prev, item.id]
                                    : prev.filter((id) => id !== item.id),
                                )
                              }
                              aria-label={t('account.dedupeSelect')}
                            />
                            <span>{item.time}</span>
                            <span className="truncate">{item.note || group.keep.category}</span>
                          </li>
                        ))}
                      </ul>
                    </li>
                  ))}
                </ul>
              </>
            )}
          </div>
        </DialogContent>
      </Dialog>
    </AppShell>
  )
}
