import { useEffect, useMemo, useRef, useState } from 'react'
import { motion, useReducedMotion } from 'framer-motion'
import { CalendarClock, Tags } from 'lucide-react'
import { EASE_OUT, RISE, durations, reducedDurations } from '@/__shared__/motion'
import { useI18n } from '@/i18n'
import type { RecordItem } from '@/__shared__/types/models'
import type { TransactionTypeValue } from '@/api/types'
import { ApiError } from '@/api'
import { useFinanceStore } from '@/store/finance'
import { useRecordsStore } from '@/store/records'
import { Dialog, DialogContent } from '@/components/ui/dialogs'
import { Button } from '@/components/ui/button'
import { Field, Input, Textarea } from '@/components/ui/field'
import { DatePicker } from '@/components/ui/date-picker'
import { SegmentedControl, Switch } from '@/components/ui/toggles'
import { FilterSelect } from '@/components/ui/overlays'
import { useToast } from '@/components/ui/toast'
import { CategoryIcon } from '@/__shared__/utils/category-icon'
import { visibleCategories } from '@/__shared__/utils/categories'
import { CategorySelect } from '@/components/records/CategorySelect'
import { cn } from '@/__shared__/utils/cn'
import { toLocalDateISO } from '@/__shared__/utils/format'

/** Amount parsing: accept "12,50", "12.50" and space thousand separators. */
function parseAmount(value: string): number | null {
  const normalized = value.replace(/\s/g, '').replace(',', '.')
  const parsed = Number(normalized)
  return Number.isFinite(parsed) && parsed > 0 ? parsed : null
}

/** An exchange rate as the hint reads it: 82,58 · 0,0121 — never 0,0121094. */
function formatRate(rate: number): string {
  const digits = rate >= 1 ? 2 : rate >= 0.01 ? 4 : 6
  return String(Number(rate.toFixed(digits))).replace('.', ',')
}

/** Form date and time → ISO without a timezone (the server stores "naive" time). */
function toIso(date: string, time: string): string {
  return `${date}T${time || '00:00'}:00`
}

/* The form remembers the account and the moment of the last record it created:
   entering the next expense of the same day rarely starts from a blank form.
   The memory expires after half an hour and then the defaults are back. */
const PREFILL_KEY = 'bt:record-prefill'
const PREFILL_TTL_MS = 30 * 60 * 1000

interface Prefill {
  accountId: string
  date: string
  time: string
  at: number
}

function readPrefill(): Prefill | null {
  try {
    const raw = localStorage.getItem(PREFILL_KEY)
    if (!raw) return null
    const parsed = JSON.parse(raw) as Partial<Prefill>
    if (
      typeof parsed.at !== 'number' ||
      Date.now() - parsed.at > PREFILL_TTL_MS ||
      typeof parsed.accountId !== 'string' ||
      typeof parsed.date !== 'string' ||
      typeof parsed.time !== 'string'
    ) {
      return null
    }
    return parsed as Prefill
  } catch {
    return null
  }
}

function writePrefill(prefill: Omit<Prefill, 'at'>): void {
  try {
    localStorage.setItem(PREFILL_KEY, JSON.stringify({ ...prefill, at: Date.now() }))
  } catch {
    // private mode or a full quota: the form simply opens with the defaults
  }
}

/**
 * The form's two columns arrive one after the other: a rise of RISE px, 40 ms
 * apart, on the house ease. Nothing here moves a field into place — the blocks
 * are in their final position from the first frame — so typing can start at
 * once. Under reduced motion they render settled (the caller passes initial=false).
 */
const fieldCascade = {
  hidden: {},
  show: { transition: { staggerChildren: 0.04, delayChildren: 0.02 } },
}

const fieldBlock = {
  hidden: { opacity: 0, y: RISE },
  show: { opacity: 1, y: 0, transition: { duration: durations.base, ease: EASE_OUT } },
  '@reduced': { opacity: 1, y: 0, transition: { duration: reducedDurations.base, ease: EASE_OUT } },
}

/**
 * "Add record" — the two-column glass modal from the reference.
 *
 * Sends the record to the server: auto-categorization rules, account balance and tags
 * are computed by the backend. The "payment type", "payer" and "confirmed" fields from the mockup
 * were dropped: the data model has no such fields, there'd be nowhere to store them.
 * A transfer has no category: the form asks for the destination account, and the server
 * substitutes a system category and converts currencies at personal rates.
 */
export function AddRecordDialog({
  open,
  onOpenChange,
  record,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  /** If passed — the modal works in record edit mode */
  record?: RecordItem | null
}) {
  const editing = Boolean(record)
  const { t } = useI18n()
  const { toast } = useToast()
  /* The form fields arrive one after another while the sheet opens. The groups
     are the form's own blocks (type switch, amount, account, category, note /
     the details column) — the cascade never delays a field the user is about to
     type into: it starts after the sheet has settled and lasts under 150 ms. */
  const reduced = Boolean(useReducedMotion())

  const accounts = useFinanceStore((state) => state.accounts)
  const rates = useFinanceStore((state) => state.rates)
  const categories = useFinanceStore((state) => state.categories)
  const tags = useFinanceStore((state) => state.tags)
  const createTemplate = useFinanceStore((state) => state.createTemplate)
  const createRecord = useRecordsStore((state) => state.create)
  const updateRecord = useRecordsStore((state) => state.update)

  const [type, setType] = useState<TransactionTypeValue>('expense')
  const [amount, setAmount] = useState('')
  const [accountId, setAccountId] = useState('')
  const [toAccountId, setToAccountId] = useState('')
  const [toAmount, setToAmount] = useState('')
  const [fee, setFee] = useState('')
  const [categoryId, setCategoryId] = useState('')
  const [note, setNote] = useState('')
  const [date, setDate] = useState(() => toLocalDateISO(new Date()))
  const [time, setTime] = useState(() =>
    new Date().toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' }),
  )
  const [tagIds, setTagIds] = useState<number[]>([])
  const [makeTemplate, setMakeTemplate] = useState(false)
  const [touched, setTouched] = useState(false)
  const [pending, setPending] = useState(false)
  /* "Received on account" follows the amount until the reader types a figure of
     their own — banks give their own rate, so the conversion is a default, not a
     rule. */
  const [toAmountEdited, setToAmountEdited] = useState(false)
  /* The amount that seeded the received figure. An edit opens with the figure
     the record carries; it is only recalculated once the amount itself moves. */
  const seededFor = useRef<string | null>(null)

  const isTransfer = type === 'transfer'

  /* Categories for the current record type: expense and income don't mix.
     Hidden categories stay out of the picker, and hiding a parent hides its
     whole branch — visibleCategories() already walks that rule. The exception is
     the category of the record being edited: if it was hidden after the record
     was created, dropping it would empty the select and make the record
     impossible to save without switching categories. So the current category and
     every parent above it stay selectable, which also keeps the branch reachable
     in the dropdown. A transfer has no category at all. */
  const availableCategories = useMemo(() => {
    if (isTransfer) return []
    const visibleIds = new Set(visibleCategories(categories).map((category) => category.id))
    const keepIds = new Set<number>()
    if (editing && record) {
      const byId = new Map(categories.map((category) => [category.id, category]))
      // The edited record's category plus its ancestors, up to the root
      let current = byId.get(record.categoryId)
      while (current && !keepIds.has(current.id)) {
        keepIds.add(current.id)
        current = current.parentId === null ? undefined : byId.get(current.parentId)
      }
    }
    return categories.filter(
      (category) =>
        category.type === (type === 'income' ? 'income' : 'expense') &&
        (visibleIds.has(category.id) || keepIds.has(category.id)),
    )
  }, [categories, type, isTransfer, editing, record])

  /* The picker lists parents only, so the default is a root category: opening
     the form must not pre-select a subcategory the list would have to unfold. */
  const firstCategory = useMemo(
    () => availableCategories.find((category) => category.parentId === null) ?? availableCategories[0],
    [availableCategories],
  )

  const formAccounts = useMemo(
    () => accounts.filter((item) => !item.archived && !item.crypto),
    [accounts],
  )

  const account = accounts.find((item) => item.id === accountId)
  const currency = account?.currency ?? 'BYN'

  useEffect(() => {
    if (!open) return
    if (record) {
      setType(record.type)
      setAmount(String(Math.abs(record.amount)).replace('.', ','))
      setAccountId(record.accountId)
      setToAccountId(record.transferAccountId ?? '')
      setToAmount(record.transferAmount != null ? String(record.transferAmount).replace('.', ',') : '')
      /* An edit opens with the figure the record carries: no conversion runs
         until the amount itself changes. */
      setToAmountEdited(false)
      seededFor.current = String(Math.abs(record.amount)).replace('.', ',')
      setFee(record.transferFee != null ? String(record.transferFee).replace('.', ',') : '')
      setCategoryId(String(record.categoryId))
      setNote(record.note ?? '')
      setDate(record.date)
      setTime(record.time)
      setTagIds(record.tags.map((tag) => tag.id))
      setMakeTemplate(false)
      setTouched(false)
      return
    }

    /* A fresh record starts where the previous one did, while that memory is
       fresh; an account that is gone (archived, deleted) falls back to the default. */
    const prefill = readPrefill()
    const prefillAccount = prefill ? formAccounts.find((item) => item.id === prefill.accountId) : undefined
    setType('expense')
    setAmount('')
    setAccountId(prefillAccount?.id ?? formAccounts[0]?.id ?? '')
    setToAccountId('')
    setToAmount('')
    setToAmountEdited(false)
    seededFor.current = null
    setFee('')
    setCategoryId('')
    setNote('')
    setDate(prefillAccount ? prefill!.date : toLocalDateISO(new Date()))
    setTime(
      prefillAccount ? prefill!.time : new Date().toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' }),
    )
    setTagIds([])
    setMakeTemplate(false)
    setTouched(false)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, record])

  /* Default category — the first suitable one: an empty select looks like an error */
  useEffect(() => {
    if (!open || editing || isTransfer) return
    if (categoryId && availableCategories.some((category) => String(category.id) === categoryId)) return
    setCategoryId(firstCategory ? String(firstCategory.id) : '')
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, editing, isTransfer, firstCategory])

  /* The transfer destination can't equal the source: keep the selection valid */
  useEffect(() => {
    if (!open || !isTransfer) return
    if (toAccountId && toAccountId !== accountId) return
    setToAccountId(formAccounts.find((item) => item.id !== accountId)?.id ?? '')
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, isTransfer, accountId, formAccounts])

  const amountValue = parseAmount(amount)
  const amountInvalid = touched && amountValue === null
  const accountInvalid = touched && !accountId
  const toAccount = accounts.find((item) => item.id === toAccountId)
  const toAccountInvalid = touched && isTransfer && (!toAccountId || toAccountId === accountId)
  /* Cross-currency transfers need the second figure: what actually arrives */
  const crossCurrency = Boolean(isTransfer && toAccount && toAccount.currency !== currency)

  /* The rate the conversion uses: the store keeps "units of this currency per
     one base unit", so a pair converts as amount × rate(to) / rate(from). */
  const conversionRate = useMemo(() => {
    if (!crossCurrency || !toAccount) return null
    const from = rates.find((item) => item.code === currency)?.rate
    const to = rates.find((item) => item.code === toAccount.currency)?.rate
    if (!from || !to || from <= 0 || to <= 0) return null
    return to / from
  }, [crossCurrency, toAccount, rates, currency])

  /* The credit is filled in as the amount is typed — the whole point of the
     field is to show what arrives, not to make the reader open a rate table.
     A figure the reader typed wins and stops the follow. */
  useEffect(() => {
    if (!open || !crossCurrency || conversionRate === null || toAmountEdited) return
    /* An opened record already shows its own credit: the follow starts when the
       amount moves, not on the first render. */
    if (seededFor.current === amount) return
    seededFor.current = amount
    setToAmount(
      amountValue === null ? '' : String(Number((amountValue * conversionRate).toFixed(2))).replace('.', ','),
    )
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, crossCurrency, conversionRate, amountValue, toAmountEdited])

  const toAmountValue = toAmount.trim() ? parseAmount(toAmount) : null
  const toAmountInvalid = touched && toAmount.trim() !== '' && toAmountValue === null
  /* Optional: what the bank took for the transfer itself. It is not part of the
     transferred amount — the server writes it as a separate expense. */
  const feeValue = fee.trim() ? parseAmount(fee) : null
  const feeInvalid = touched && fee.trim() !== '' && feeValue === null
  const categoryInvalid = touched && !isTransfer && !categoryId

  const accent =
    type === 'expense'
      ? {
          text: 'text-[var(--negative)]',
          ring: 'focus-visible:ring-[var(--negative)]/35',
          border: 'border-[var(--negative)]/45',
          strip: 'bg-[var(--negative)]',
          chip: 'accent-negative',
        }
      : type === 'transfer'
        ? {
            text: 'text-accent',
            ring: 'focus-visible:ring-[var(--accent-ring)]',
            border: 'border-accent/45',
            strip: 'bg-accent-fill',
            chip: '',
          }
        : {
            text: 'text-[var(--positive)]',
            ring: 'focus-visible:ring-[var(--positive)]/35',
            border: 'border-[var(--positive)]/45',
            strip: 'bg-[var(--positive)]',
            chip: 'accent-positive',
          }

  const toggleTag = (id: number) =>
    setTagIds((prev) => (prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]))

  const submit = async () => {
    setTouched(true)
    if (amountValue === null || !accountId) return
    if (
      isTransfer
        ? !toAccountId || toAccountId === accountId || toAmountInvalid || feeInvalid
        : !categoryId
    )
      return
    setPending(true)
    try {
      const payload = {
        account_id: Number(accountId),
        ...(isTransfer
          ? {
              transfer_account_id: Number(toAccountId),
              // null = convert at the personal rates
              transfer_amount: crossCurrency ? toAmountValue : undefined,
              // 0 clears a fee the transfer used to have
              transfer_fee: feeValue ?? 0,
            }
          : { category_id: Number(categoryId) }),
        amount: amountValue,
        currency_id: currency,
        type,
        date: toIso(date, time),
        note: note.trim() || null,
        tag_ids: tagIds,
      }

      if (editing && record) {
        await updateRecord(record.id, payload)
        toast({ title: t('state.saved'), description: t('records.updateSuccess'), tone: 'success' })
      } else {
        await createRecord(payload)
        writePrefill({ accountId: String(accountId), date, time })
        toast({ title: t('records.created'), description: t('records.createSuccess'), tone: 'success' })
        // "Create a template" is a separate request: the template lives its own life
        if (makeTemplate) {
          await createTemplate({
            name: note.trim() || t('records.title'),
            type,
            amount: amountValue,
            currency_id: currency,
            account_id: Number(accountId),
            category_id: Number(categoryId),
            note: note.trim() || null,
            tag_ids: tagIds,
          })
          toast({ title: t('templates.created'), tone: 'success' })
        }
      }
      onOpenChange(false)
    } catch (caught) {
      toast({
        title: editing ? t('records.updateFailed') : t('records.createFailed'),
        description: caught instanceof ApiError ? caught.detail : String(caught),
        tone: 'error',
      })
    } finally {
      setPending(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        title={editing ? t('recordForm.editTitle') : t('recordForm.title')}
        description={t('recordForm.subtitle')}
        // mobile: bottom sheet with its own scroll area and a draggable handle;
        // from md: the two-column dialog
        draggable
        className="[--dialog-w:min(760px,calc(100vw-2rem))]"
        footer={
          <div className="flex items-center justify-end gap-2">
            <Button variant="subtle" onClick={() => onOpenChange(false)}>
              {t('common.cancel')}
            </Button>
            <Button
              onClick={() => void submit()}
              disabled={pending}
            >
              {pending ? t('state.saving') : editing ? t('common.save') : t('common.add')}
            </Button>
          </div>
        }
      >
        {/* Field cascade: the blocks below rise 40 ms apart while the sheet opens.
            `initial` is read on mount only, so switching the record type or
            picking a category never replays it. The container is keyed by the
            open state: a reopened dialog starts its cascade from the top again. */}
        <motion.div
          key={open ? 'open' : 'closed'}
          initial={reduced ? false : 'hidden'}
          animate="show"
          variants={fieldCascade}
          className="grid gap-5 md:grid-cols-[1.2fr_1fr]"
        >
          {/* Left column: amount, account, category, note */}
          <motion.div variants={fieldBlock} className={cn('min-w-0 space-y-4 rounded-md border p-4', accent.border)}>
            <div className={cn('flex gap-2', accent.chip)}>
              <SegmentedControl
                aria-label={t('recordForm.type')}
                className="flex w-full [&>button]:flex-1 [&>button]:min-w-0 [&>button]:truncate"
                value={type}
                onValueChange={(value) => setType(value as TransactionTypeValue)}
                items={[
                  { value: 'expense', label: t('recordForm.expense') },
                  { value: 'income', label: t('recordForm.income') },
                  { value: 'transfer', label: t('recordForm.transfer') },
                ]}
              />
            </div>

            <Field
              label={`${
                crossCurrency ? t('recordForm.transferAmountFrom') : t('recordForm.amount')
              } (${currency})`}
              error={amountInvalid ? t('recordForm.amountInvalid') : undefined}
              required
            >
              <Input
                value={amount}
                onChange={(event) => setAmount(event.target.value)}
                onBlur={() => setTouched(true)}
                inputMode="decimal"
                placeholder="0,00"
                invalid={amountInvalid}
                className={cn('text-metric', accent.text)}
              />
            </Field>

            <Field
              label={isTransfer ? t('recordForm.fromAccount') : t('recordForm.account')}
              error={accountInvalid ? t('recordForm.required') : undefined}
              required
            >
              <FilterSelect
                ariaLabel={isTransfer ? t('recordForm.fromAccount') : t('recordForm.account')}
                value={accountId}
                onValueChange={(value) => {
                  setAccountId(value)
                  setToAmountEdited(false)
                }}
                options={formAccounts.map((item) => ({
                  value: item.id,
                  label: `${item.name} · ${item.currency}`,
                  dotColor: item.tint,
                }))}
              />
            </Field>

            {isTransfer && (
              <Field
                label={t('recordForm.toAccount')}
                error={toAccountInvalid ? t('recordForm.required') : undefined}
                hint={
                  toAccount
                    ? toAccount.currency === currency
                      ? t('recordForm.transferSameCurrency')
                      : `${t('recordForm.transferDifferentCurrency')} · ${toAccount.currency}`
                    : undefined
                }
                required
              >
                <FilterSelect
                  ariaLabel={t('recordForm.toAccount')}
                  value={toAccountId}
                  onValueChange={(value) => {
                    setToAccountId(value)
                    setToAmountEdited(false)
                  }}
                  options={formAccounts
                    .filter((item) => item.id !== accountId)
                    .map((item) => ({
                      value: item.id,
                      label: `${item.name} · ${item.currency}`,
                      dotColor: item.tint,
                    }))}
                />
              </Field>
            )}

            {crossCurrency && toAccount && (
              <Field
                label={`${t('recordForm.transferAmountTo')} (${toAccount.currency})`}
                error={toAmountInvalid ? t('recordForm.amountInvalid') : undefined}
                hint={
                  conversionRate === null
                    ? t('recordForm.transferAmountAuto')
                    : t('recordForm.transferRateHint', {
                        from: currency,
                        to: toAccount.currency,
                        rate: formatRate(conversionRate),
                      })
                }
              >
                <Input
                  value={toAmount}
                  onChange={(event) => {
                    setToAmount(event.target.value)
                    /* A figure of their own: the bank's rate, not ours */
                    setToAmountEdited(true)
                  }}
                  onBlur={() => setTouched(true)}
                  inputMode="decimal"
                  placeholder="0,00"
                  invalid={toAmountInvalid}
                  className={accent.text}
                />
              </Field>
            )}

            {isTransfer && (
              <Field
                label={`${t('recordForm.transferFee')} (${currency})`}
                hint={t('recordForm.transferFeeHint')}
                error={feeInvalid ? t('recordForm.amountInvalid') : undefined}
              >
                <Input
                  value={fee}
                  onChange={(event) => setFee(event.target.value)}
                  onBlur={() => setTouched(true)}
                  inputMode="decimal"
                  placeholder="0,00"
                  invalid={feeInvalid}
                />
              </Field>
            )}

            {!isTransfer && (
              <Field
                label={t('recordForm.category')}
                error={categoryInvalid ? t('recordForm.required') : undefined}
                required
              >
                <CategorySelect
                  ariaLabel={t('recordForm.category')}
                  categories={availableCategories}
                  value={categoryId}
                  onValueChange={setCategoryId}
                  invalid={categoryInvalid}
                />
              </Field>
            )}

            <Field label={t('recordForm.note')}>
              <Textarea
                value={note}
                onChange={(event) => setNote(event.target.value)}
                placeholder={t('recordForm.notePlaceholder')}
                rows={2}
              />
            </Field>
          </motion.div>

          {/* Right column: "other details" */}
          <motion.div variants={fieldBlock} className="min-w-0 space-y-4">
            <div className="rounded-md bg-surface-2/60 p-3">
              <p className="mb-2 flex items-center gap-1.5 text-caption font-medium uppercase tracking-wide text-fg-tertiary">
                <CalendarClock className="size-3.5" aria-hidden="true" />
                {t('recordForm.date')}
              </p>
              <div className="grid min-w-0 grid-cols-2 gap-2 [&>*]:min-w-0">
                <DatePicker value={date} onChange={setDate} ariaLabel={t('recordForm.date')} inputSize="sm" />
                <Input
                  type="time"
                  value={time}
                  onChange={(event) => setTime(event.target.value)}
                  aria-label={t('recordForm.time')}
                  inputSize="sm"
                />
              </div>
            </div>

            <div className="rounded-md bg-surface-2/60 p-3">
              <p className="mb-2 flex items-center gap-1.5 text-caption font-medium uppercase tracking-wide text-fg-tertiary">
                <Tags className="size-3.5" aria-hidden="true" />
                {t('recordForm.tags')}
              </p>
              {tags.length === 0 ? (
                <p className="text-caption text-fg-tertiary">{t('state.empty')}</p>
              ) : (
                <div className="flex flex-wrap gap-1.5">
                  {tags.map((tag) => {
                    const active = tagIds.includes(tag.id)
                    return (
                      <button
                        key={tag.id}
                        type="button"
                        onClick={() => toggleTag(tag.id)}
                        aria-pressed={active}
                        className={cn(
                          'inline-flex items-center gap-1.5 rounded-pill border px-2 py-0.5 text-caption transition-colors',
                          active
                            ? 'border-accent bg-accent-soft text-accent-on-soft'
                            : 'border-stroke-subtle text-fg-secondary hover:border-stroke-strong',
                        )}
                      >
                        <span
                          className="size-1.5 rounded-pill"
                          style={{ backgroundColor: tag.color }}
                          aria-hidden="true"
                        />
                        {tag.name}
                      </button>
                    )
                  })}
                </div>
              )}
            </div>

            {!editing && !isTransfer && (
              <Switch
                checked={makeTemplate}
                onCheckedChange={setMakeTemplate}
                label={t('recordForm.templateFromRecord')}
              />
            )}

            {!isTransfer && availableCategories.length === 0 && (
              <p className="text-caption text-[var(--negative)]">
                {t('recordForm.noCategories')}{' '}
                <CategoryIcon name="circle" className="inline size-3" />
              </p>
            )}
          </motion.div>
        </motion.div>
      </DialogContent>
    </Dialog>
  )
}
