import { useMemo, useRef, useState } from 'react'
import { AnimatePresence, motion } from 'framer-motion'
import { Pencil, Plus, Repeat, Trash2, Upload, X } from 'lucide-react'
import { ApiError, serviceSubsApi } from '@/api'
import type { ServiceSubCreatePayload, ServiceSubDto, ServiceSubFrequency, ServiceSubUpdatePayload } from '@/api/types'
import { useApiQuery } from '@/hooks/useApi'
import { useI18n, type TranslationKey } from '@/i18n'
import { cn } from '@/__shared__/utils/cn'
import { useFinanceStore } from '@/store/finance'
import { ServiceIcon, SERVICE_ICONS } from '@/components/icons/service-icons'
import { AppShell } from '@/components/layout/AppShell'
import { Amount } from '@/components/data/Amount'
import { UpcomingCharges } from '@/components/data/UpcomingCharges'
import { ValueBarChart } from '@/components/charts/charts'
import { Button } from '@/components/ui/button'
import { Card, CardHeader } from '@/components/ui/card'
import { EmptyState, SkeletonRows } from '@/components/ui/empty-state'
import { Dialog, DialogContent } from '@/components/ui/dialogs'
import { Field, Input } from '@/components/ui/field'
import { DatePicker } from '@/components/ui/date-picker'
import { FilterSelect } from '@/components/ui/overlays'
import { Switch } from '@/components/ui/toggles'
import { useToast } from '@/components/ui/toast'
import { Pressable } from '@/components/motion'
import { rowVariants } from '@/components/records/list-motion'

const MAX_ICON_BYTES = 48 * 1024

const FREQUENCIES: Array<{ value: ServiceSubFrequency; labelKey: TranslationKey }> = [
  { value: 'monthly', labelKey: 'subs.freqMonthly' },
  { value: 'quarterly', labelKey: 'subs.freqQuarterly' },
  { value: 'yearly', labelKey: 'subs.freqYearly' },
]

/** The server also knows daily/weekly — the UI offers only three periods. */
function normalizeFrequency(value: string): ServiceSubFrequency {
  return value === 'quarterly' || value === 'yearly' ? value : 'monthly'
}

function formatDate(iso: string, locale: 'ru' | 'en') {
  return new Intl.DateTimeFormat(locale === 'ru' ? 'ru-RU' : 'en-US', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  }).format(new Date(iso))
}

function formatMonth(month: string, locale: 'ru' | 'en') {
  return new Intl.DateTimeFormat(locale === 'ru' ? 'ru-RU' : 'en-US', { month: 'short' }).format(
    new Date(`${month}-01T00:00:00`),
  )
}

function toPayload(draft: SubDraft): ServiceSubCreatePayload {
  return {
    name: draft.name.trim(),
    icon: draft.icon || undefined,
    price: Number(draft.price.replace(',', '.')),
    currency_id: draft.currency,
    started_at: `${draft.date}T00:00:00`,
    account_id: draft.account === '' ? null : Number(draft.account),
    frequency: draft.frequency,
  }
}

interface SubDraft {
  name: string
  price: string
  currency: string
  date: string
  icon: string
  account: string
  frequency: ServiceSubFrequency
}

const EMPTY_DRAFT: SubDraft = { name: '', price: '', currency: '', date: '', icon: '', account: '', frequency: 'monthly' }

function draftFromSub(sub: ServiceSubDto): SubDraft {
  return {
    name: sub.name,
    price: String(sub.price),
    currency: sub.currency_id,
    date: sub.started_at.slice(0, 10),
    icon: sub.icon ?? '',
    account: sub.account_id === null ? '' : String(sub.account_id),
    frequency: normalizeFrequency(sub.frequency),
  }
}

/** Single subscription form: create and edit in one dialog. */
function SubDialog({
  open,
  sub,
  onClose,
  onSaved,
}: {
  open: boolean
  sub: ServiceSubDto | null
  onClose: () => void
  onSaved: () => void
}) {
  const { t } = useI18n()
  const { toast } = useToast()
  const currencyCodes = useFinanceStore((state) => state.currencyCodes)
  const accounts = useFinanceStore((state) => state.accounts)
  const fileInput = useRef<HTMLInputElement>(null)
  const [draft, setDraft] = useState<SubDraft>(EMPTY_DRAFT)
  const [pending, setPending] = useState(false)
  // Reopening the dialog may be for a different subscription — sync the draft.
  const [lastKey, setLastKey] = useState<string | null>(null)
  const key = open ? String(sub?.id ?? 'new') : null
  if (key !== lastKey) {
    setLastKey(key)
    if (key !== null) setDraft(sub ? draftFromSub(sub) : { ...EMPTY_DRAFT, currency: currencyCodes()[0] ?? 'USD' })
  }

  const priceValue = Number(draft.price.replace(',', '.'))
  const canSave = draft.name.trim() !== '' && Number.isFinite(priceValue) && priceValue > 0 && draft.date !== ''

  const pickFile = (file: File | undefined) => {
    if (!file) return
    if (file.size > MAX_ICON_BYTES) {
      toast({ title: t('subs.iconTooLarge'), tone: 'error' })
      return
    }
    const reader = new FileReader()
    reader.onload = () => setDraft((prev) => ({ ...prev, icon: String(reader.result ?? '') }))
    reader.readAsDataURL(file)
  }

  const save = async () => {
    if (!canSave) return
    setPending(true)
    try {
      const payload = toPayload(draft)
      if (sub) {
        await serviceSubsApi.updateServiceSub(sub.id, payload as ServiceSubUpdatePayload)
      } else {
        await serviceSubsApi.createServiceSub(payload)
      }
      toast({ title: t('subs.saved'), tone: 'success' })
      onSaved()
      onClose()
    } catch (caught) {
      toast({
        title: t('subs.saveFailed'),
        description: caught instanceof ApiError ? caught.detail : String(caught),
        tone: 'error',
      })
    } finally {
      setPending(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={(next) => !next && onClose()}>
      <DialogContent
        title={t(sub ? 'subs.edit' : 'subs.new')}
        footer={
          <>
            <Button variant="ghost" size="sm" onClick={onClose}>
              {t('common.cancel')}
            </Button>
            <Button size="sm" disabled={!canSave} loading={pending} onClick={() => void save()}>
              {t('common.save')}
            </Button>
          </>
        }
      >
        <div className="space-y-4">
          {/* Icon: popular services or a custom image */}
          <Field label={t('subs.icon')}>
            <div className="flex flex-wrap items-center gap-2">
              <span className="grid size-10 shrink-0 place-items-center overflow-hidden rounded-md bg-surface-2 text-fg-secondary">
                {draft.icon ? (
                  <ServiceIcon name={draft.icon} size={24} />
                ) : (
                  <span className="text-label font-semibold">{(draft.name || '?')[0].toUpperCase()}</span>
                )}
              </span>
              <div className="flex flex-wrap gap-1.5">
                {SERVICE_ICONS.map((icon) => (
                  <button
                    key={icon.key}
                    type="button"
                    title={icon.label}
                    aria-label={icon.label}
                    onClick={() => setDraft((prev) => ({ ...prev, icon: prev.icon === icon.key ? '' : icon.key }))}
                    className={
                      'grid size-8 place-items-center rounded-md border transition-colors ' +
                      (draft.icon === icon.key
                        ? 'border-accent bg-accent-soft text-accent'
                        : 'border-stroke-subtle bg-surface-1 text-fg-secondary hover:text-fg-primary')
                    }
                  >
                    <ServiceIcon name={icon.key} size={18} />
                  </button>
                ))}
              </div>
              <input
                ref={fileInput}
                type="file"
                accept="image/*"
                className="hidden"
                onChange={(event) => pickFile(event.target.files?.[0])}
              />
              <Button variant="glass" size="sm" className="gap-1.5" onClick={() => fileInput.current?.click()}>
                <Upload className="size-4" aria-hidden="true" />
                {t('subs.iconUpload')}
              </Button>
              {draft.icon && (
                <Button variant="ghost" size="icon-sm" aria-label={t('subs.iconNone')} onClick={() => setDraft((prev) => ({ ...prev, icon: '' }))}>
                  <X className="size-4" aria-hidden="true" />
                </Button>
              )}
            </div>
          </Field>

          <div className="grid gap-3 sm:grid-cols-2">
            <Field label={t('subs.name')}>
              <Input value={draft.name} onChange={(event) => setDraft((prev) => ({ ...prev, name: event.target.value }))} />
            </Field>
            <Field label={t('subs.price')}>
              <Input
                inputMode="decimal"
                value={draft.price}
                onChange={(event) => setDraft((prev) => ({ ...prev, price: event.target.value }))}
              />
            </Field>
            <Field label={t('subs.currency')}>
              <FilterSelect
                ariaLabel={t('subs.currency')}
                value={draft.currency}
                onValueChange={(value) => setDraft((prev) => ({ ...prev, currency: value }))}
                options={currencyCodes().map((code) => ({ value: code, label: code }))}
              />
            </Field>
            <Field label={t('subs.frequency')}>
              <FilterSelect
                ariaLabel={t('subs.frequency')}
                value={draft.frequency}
                onValueChange={(value) =>
                  setDraft((prev) => ({ ...prev, frequency: value as ServiceSubFrequency }))
                }
                options={FREQUENCIES.map((entry) => ({ value: entry.value, label: t(entry.labelKey) }))}
              />
            </Field>
            <Field label={t('subs.start')}>
              <DatePicker
                value={draft.date}
                onChange={(date) => setDraft((prev) => ({ ...prev, date }))}
                ariaLabel={t('subs.start')}
              />
            </Field>
          </div>

          <Field label={t('subs.account')} hint={t('subs.accountHint')}>
            <FilterSelect
              ariaLabel={t('subs.account')}
              value={draft.account}
              onValueChange={(value) => setDraft((prev) => ({ ...prev, account: value }))}
              options={[
                { value: '', label: t('subs.accountNone') },
                ...accounts
                  .filter((account) => !account.archived && !account.crypto)
                  .map((account) => ({ value: String(account.id), label: account.name })),
              ]}
            />
          </Field>
        </div>
      </DialogContent>
    </Dialog>
  )
}

/**
 * Paid subscription tracking: price in its own currency, total in the base one.
 * A subscription with a linked account charges itself automatically: on page open
 * missed charge records are created, and the chart shows the amounts.
 */
export function SubscriptionsPage() {
  const { t, locale } = useI18n()
  const { toast } = useToast()
  /* On every load, first bring the schedule up to date: due charge dates
     become records, then we fetch the fresh list. */
  const list = useApiQuery(async () => {
    await serviceSubsApi.collectServiceSubs().catch(() => undefined)
    return serviceSubsApi.listServiceSubs()
  }, [])
  const summary = useApiQuery(() => serviceSubsApi.getChargesSummary(6), [list.data])
  const [dialogOpen, setDialogOpen] = useState(false)
  const [editing, setEditing] = useState<ServiceSubDto | null>(null)
  const [removing, setRemoving] = useState<ServiceSubDto | null>(null)
  const [busy, setBusy] = useState(false)

  const items = useMemo(() => list.data?.items ?? [], [list.data])
  const chartPoints = useMemo(
    () =>
      (summary.data ?? []).map((point) => ({
        label: formatMonth(point.month, locale),
        value: point.total,
      })),
    [summary.data, locale],
  )

  const refresh = () => {
    list.reload()
  }

  const openCreate = () => {
    setEditing(null)
    setDialogOpen(true)
  }
  const openEdit = (sub: ServiceSubDto) => {
    setEditing(sub)
    setDialogOpen(true)
  }

  const toggleRule = async (sub: ServiceSubDto, active: boolean) => {
    try {
      await serviceSubsApi.updateServiceSub(sub.id, { rule_active: active })
      toast({ title: active ? t('subs.ruleResumed') : t('subs.rulePaused'), tone: 'success' })
      refresh()
    } catch (caught) {
      toast({
        title: t('subs.saveFailed'),
        description: caught instanceof ApiError ? caught.detail : String(caught),
        tone: 'error',
      })
    }
  }

  const remove = async () => {
    if (!removing) return
    setBusy(true)
    try {
      await serviceSubsApi.deleteServiceSub(removing.id)
      toast({ title: t('subs.deleted'), tone: 'success' })
      setRemoving(null)
      refresh()
    } catch (caught) {
      toast({
        title: t('subs.deleteFailed'),
        description: caught instanceof ApiError ? caught.detail : String(caught),
        tone: 'error',
      })
    } finally {
      setBusy(false)
    }
  }

  return (
    <AppShell
      header={
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-title font-semibold tracking-snug text-fg-primary">{t('subs.title')}</h1>
            <p className="mt-1 text-caption text-fg-tertiary">{t('subs.subtitle')}</p>
          </div>
          <Button size="sm" className="gap-1.5" onClick={openCreate}>
            <Plus className="size-4" aria-hidden="true" />
            {t('subs.add')}
          </Button>
        </div>
      }
    >
      <div className="space-y-4">
        {/* Total in the base currency */}
        <Card className="flex flex-wrap items-center justify-between gap-3 p-4">
          <div>
            <p className="text-caption text-fg-tertiary">{t('subs.total')}</p>
            {list.data ? (
              <Amount value={list.data.total_base} currency={list.data.base_currency} size="lg" tone="neutral" />
            ) : (
              <p className="text-title font-semibold text-fg-primary">—</p>
            )}
          </div>
          <p className="text-caption text-fg-tertiary">{t('subs.count', { count: items.length })}</p>
        </Card>

        {/* Upcoming charges: when the next money leaves, before the list says what */}
        <UpcomingCharges items={items} />

        {/* Charges chart by subscription */}
        {chartPoints.length > 0 && (
          <Card className="p-4">
            <CardHeader title={t('subs.chartTitle')} subtitle={t('subs.chartSubtitle')} />
            <ValueBarChart className="mt-3" points={chartPoints} ariaLabel={t('subs.chargesSeries')} height={140} />
          </Card>
        )}

        {/* My subscriptions */}
        {list.error ? (
          <Card className="flex flex-col items-center gap-2 text-center">
            <p className="text-label text-fg-secondary">{t('state.error')}</p>
            <Button variant="subtle" size="sm" onClick={refresh}>
              {t('state.retry')}
            </Button>
          </Card>
        ) : list.loading && !list.data ? (
          <Card className="content-card--reserved">
            <p className="sr-only" role="status">
              {t('state.loading')}
            </p>
            <SkeletonRows rows={3} />
          </Card>
        ) : items.length === 0 ? (
          <Card className="content-card--reserved">
            <EmptyState
              icon={Repeat}
              title={t('subs.emptyTitle')}
              hint={t('subs.emptyHint')}
              role="status"
              action={
                <Button size="sm" className="gap-1.5" onClick={openCreate}>
                  <Plus className="size-4" aria-hidden="true" />
                  {t('subs.add')}
                </Button>
              }
            />
          </Card>
        ) : (
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
            <AnimatePresence initial={false}>
            {items.map((sub) => (
              <motion.div
                key={sub.id}
                layout="position"
                variants={rowVariants}
                initial="enter"
                animate="center"
                exit="exit"
                className="min-w-0"
              >
              {/* The card body is a Pressable: it answers a touch with the house
                  press spring, and the card material strengthens while the cursor
                  is over it (CSS :hover, so a touch screen never keeps it). The
                  edit/delete buttons sit outside the press surface, so a press on
                  them is never also a press on the card. */}
              <div className="content-card material-card min-w-0 p-4 transition-colors duration-fast">
                <div className="flex items-start gap-3">
                  <span className="grid size-10 shrink-0 place-items-center overflow-hidden rounded-md bg-surface-2 text-fg-secondary">
                    {sub.icon ? <ServiceIcon name={sub.icon} size={24} /> : sub.name[0].toUpperCase()}
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-label font-medium text-fg-primary">{sub.name}</p>
                    <p className="mt-0.5 text-caption text-fg-tertiary">
                      {t('subs.start')}: {formatDate(sub.started_at, locale)}
                    </p>
                  </div>
                  <div className="flex shrink-0 gap-1">
                    <Button
                      variant="ghost"
                      size="icon-sm"
                      aria-label={t('common.edit')}
                      onClick={() => openEdit(sub)}
                    >
                      <Pencil className="size-4" aria-hidden="true" />
                    </Button>
                    <Button
                      variant="ghost"
                      size="icon-sm"
                      aria-label={t('common.delete')}
                      onClick={() => setRemoving(sub)}
                    >
                      <Trash2 className="size-4" aria-hidden="true" />
                    </Button>
                  </div>
                </div>
              <Pressable
                type="button"
                pressScale={0.98}
                aria-label={sub.name}
                tabIndex={-1}
                onClick={() => openEdit(sub)}
                className={cn(
                  'block w-full text-left',
                  'focus-visible:outline-none focus-visible:outline-offset-4 focus-visible:outline-2 focus-visible:outline-[var(--accent)]',
                )}
              >
                <div className="mt-3 flex items-baseline justify-between gap-2">
                  <Amount value={sub.price} currency={sub.currency_id} size="md" tone="neutral" />
                  {list.data && sub.currency_id !== list.data.base_currency && (
                    <span className="text-caption text-fg-tertiary">
                      ≈ <Amount value={sub.price_base} currency={list.data.base_currency} size="sm" tone="neutral" />
                    </span>
                  )}
                </div>
              </Pressable>

                {sub.account_id !== null ? (
                  <div className="mt-3 flex items-center justify-between gap-3 rounded-md border border-stroke-subtle bg-surface-2/60 px-3 py-2">
                    <div className="flex min-w-0 items-center gap-2.5">
                      <span
                        className={`grid size-8 shrink-0 place-items-center rounded-md ${
                          sub.rule_active === true
                            ? 'bg-accent-soft text-accent-on-soft'
                            : 'bg-surface-1 text-fg-tertiary'
                        }`}
                      >
                        <Repeat className="size-4" aria-hidden="true" />
                      </span>
                      <div className="min-w-0">
                        <p className="text-label font-medium text-fg-primary">{t('subs.autoRule')}</p>
                        {/* no truncate: nowrap text pushes the card off-screen on a phone */}
                        <p className="text-caption text-fg-tertiary">
                          {t(FREQUENCIES.find((entry) => entry.value === sub.frequency)?.labelKey ?? 'subs.freqMonthly')}
                          {sub.next_payment_date &&
                            ` · ${t('subs.nextCharge')}: ${formatDate(sub.next_payment_date, locale)}`}
                        </p>
                      </div>
                    </div>
                    <div className="flex shrink-0 items-center gap-2">
                      <span
                        className={`text-caption font-medium ${
                          sub.rule_active === true ? 'text-accent' : 'text-fg-tertiary'
                        }`}
                      >
                        {sub.rule_active === true ? t('subs.ruleOn') : t('subs.ruleOff')}
                      </span>
                      <Switch
                        checked={sub.rule_active === true}
                        onCheckedChange={(active) => void toggleRule(sub, active)}
                        aria-label={t('subs.autoRule')}
                      />
                    </div>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => openEdit(sub)}
                    className="mt-3 flex w-full items-center gap-2.5 rounded-md border border-dashed border-stroke-subtle bg-surface-2/40 px-3 py-2 text-left transition-colors hover:bg-surface-2"
                  >
                    <Repeat className="size-4 shrink-0 text-[var(--warning)]" aria-hidden="true" />
                    <span className="text-caption text-fg-secondary">{t('subs.ruleNeedsAccount')}</span>
                  </button>
                )}
                {sub.charges.length > 0 && (
                  <div className="mt-2 space-y-1 border-t border-stroke-subtle pt-2 text-caption text-fg-tertiary">
                    {sub.charges.slice(0, 3).map((charge) => (
                      <p key={charge.id} className="flex items-center justify-between gap-2">
                        <span>{formatDate(charge.date, locale)}</span>
                        <Amount value={charge.amount} currency={charge.currency_id} size="xs" tone="negative" />
                      </p>
                    ))}
                  </div>
                )}
              </div>
              </motion.div>
            ))}
            </AnimatePresence>
          </div>
        )}
      </div>

      <SubDialog open={dialogOpen} sub={editing} onClose={() => setDialogOpen(false)} onSaved={refresh} />

      <Dialog open={removing !== null} onOpenChange={(next) => !next && setRemoving(null)}>
        <DialogContent
          title={t('subs.deleteTitle')}
          description={removing ? `${removing.name} — ${t('subs.deleteHint')}` : undefined}
          footer={
            <>
              <Button variant="ghost" size="sm" onClick={() => setRemoving(null)}>
                {t('common.cancel')}
              </Button>
              <Button size="sm" loading={busy} onClick={() => void remove()}>
                {t('common.delete')}
              </Button>
            </>
          }
        />
      </Dialog>
    </AppShell>
  )
}
