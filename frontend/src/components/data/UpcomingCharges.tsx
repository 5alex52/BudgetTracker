import { useMemo } from 'react'
import type { ServiceSubDto } from '@/api/types'
import { useI18n } from '@/i18n'
import { cn } from '@/__shared__/utils/cn'
import { useFinanceStore } from '@/store/finance'
import { Amount } from '@/components/data/Amount'
import { Card, CardHeader } from '@/components/ui/card'

/** How many charges the block lists: the three nearest, no chart. */
const NEAREST = 3

/** A yearly rule is a long way off; the list is by date, not by window. */
const GUARD = 400

const startOfDay = (date: Date) => new Date(date.getFullYear(), date.getMonth(), date.getDate())
const addDays = (date: Date, days: number) => new Date(date.getFullYear(), date.getMonth(), date.getDate() + days)
const daysInMonth = (year: number, month: number) => new Date(year, month + 1, 0).getDate()

/** Calendar months, keeping the day of the month when the target has it. */
function addMonths(date: Date, months: number) {
  const target = new Date(date.getFullYear(), date.getMonth() + months, 1)
  const day = Math.min(date.getDate(), daysInMonth(target.getFullYear(), target.getMonth()))
  return new Date(target.getFullYear(), target.getMonth(), day)
}

/** The next charge after this one — the same rule the server bills by. */
function step(date: Date, frequency: string) {
  if (frequency === 'daily') return addDays(date, 1)
  if (frequency === 'weekly') return addDays(date, 7)
  if (frequency === 'quarterly') return addMonths(date, 3)
  if (frequency === 'yearly') return addMonths(date, 12)
  return addMonths(date, 1)
}

interface UpcomingCharge {
  key: string
  date: Date
  name: string
  amount: number
}

/**
 * "Upcoming charges": the three nearest charges, one row each.
 *
 * Subscriptions and auto-rules are the same billing rules seen from two sides,
 * so both pages open with this block: it answers "when does money leave and how
 * much" before the list answers "what exactly". The window used to be a bar per
 * charge date for a month of billing; three dates read faster than a strip and
 * answer the same question.
 *
 * Each rule contributes its own next dates and the three earliest across all
 * rules win, so a weekly rule cannot fill the list by itself while a yearly one
 * sits months away.
 */
export function UpcomingCharges({ items, className }: { items: ServiceSubDto[]; className?: string }) {
  const { t, locale } = useI18n()
  const baseCurrency = useFinanceStore((state) => state.baseCurrency)

  const charges = useMemo<UpcomingCharge[]>(() => {
    const today = startOfDay(new Date())
    const all: UpcomingCharge[] = []

    items.forEach((sub) => {
      // Only a rule wired to an account actually charges; a paused one waits.
      if (sub.account_id === null || sub.rule_active === false || !sub.next_payment_date) return
      const parsed = new Date(sub.next_payment_date)
      if (Number.isNaN(parsed.getTime())) return
      let due = startOfDay(parsed)
      /* The server advances the date when it writes the charge, but a page can
         be opened before that run: a stale date is rolled forward instead of
         listing a charge in the past. */
      let guard = 0
      while (due < today && guard < GUARD) {
        due = step(due, sub.frequency)
        guard += 1
      }
      for (let index = 0; index < NEAREST; index += 1) {
        all.push({ key: `${sub.id}-${index}`, date: due, name: sub.name, amount: sub.price_base })
        due = step(due, sub.frequency)
      }
    })

    return all.sort((left, right) => left.date.getTime() - right.date.getTime()).slice(0, NEAREST)
  }, [items])

  if (charges.length === 0) return null

  const total = charges.reduce((sum, charge) => sum + charge.amount, 0)
  const dayFormat = new Intl.DateTimeFormat(locale === 'ru' ? 'ru-RU' : 'en-US', {
    day: 'numeric',
    month: 'short',
  })

  return (
    <Card className={cn('p-4', className)}>
      <CardHeader
        title={t('subs.upcomingTitle')}
        subtitle={t('subs.upcomingSum', { count: charges.length })}
        actions={<Amount value={total} currency={baseCurrency} size="sm" tone="neutral" />}
      />
      <ul className="mt-3 space-y-1.5">
        {charges.map((charge) => (
          <li key={charge.key} className="flex items-baseline gap-3 text-caption">
            <span className="w-14 shrink-0 tabular-nums text-fg-tertiary">{dayFormat.format(charge.date)}</span>
            <span className="min-w-0 flex-1 truncate text-fg-secondary">{charge.name}</span>
            <Amount value={charge.amount} currency={baseCurrency} size="xs" tone="neutral" />
          </li>
        ))}
      </ul>
    </Card>
  )
}
