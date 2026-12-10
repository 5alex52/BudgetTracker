import { useMemo } from 'react'
import type { ServiceSubDto } from '@/api/types'
import { useI18n } from '@/i18n'
import { cn } from '@/__shared__/utils/cn'
import { useFinanceStore } from '@/store/finance'
import { toLocalDateISO } from '@/__shared__/utils/format'
import { Amount } from '@/components/data/Amount'
import { ValueBarChart } from '@/components/charts/charts'
import { Card, CardHeader } from '@/components/ui/card'

/** How far ahead the strip looks: a month of scheduled charges. */
const WINDOW_DAYS = 30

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

/**
 * "Upcoming charges": the next month of scheduled billing as one small bar per day.
 *
 * Subscriptions and auto-rules are the same billing rules seen from two sides, so
 * both pages open with this strip: it answers "when does money leave" before the
 * list answers "what exactly". Charges are expanded from each rule's next due date
 * by its own frequency, so a weekly rule shows up four times and a yearly one —
 * only if it falls inside the window.
 */
export function UpcomingCharges({ items, className }: { items: ServiceSubDto[]; className?: string }) {
  const { t, locale } = useI18n()
  const baseCurrency = useFinanceStore((state) => state.baseCurrency)

  const forecast = useMemo(() => {
    const today = startOfDay(new Date())
    const end = addDays(today, WINDOW_DAYS)
    const buckets = new Map<string, number>()
    let total = 0
    let count = 0
    let next: { date: Date; name: string; amount: number } | null = null

    items.forEach((sub) => {
      // Only a rule wired to an account actually charges; a paused one waits.
      if (sub.account_id === null || sub.rule_active === false || !sub.next_payment_date) return
      let due = startOfDay(new Date(sub.next_payment_date))
      /* The server advances the date when it writes the charge, but a page can be
         opened before that run: a stale date is rolled forward instead of showing
         a charge in the past. */
      let guard = 0
      while (due < today && guard < 400) {
        due = step(due, sub.frequency)
        guard += 1
      }
      let charges = 0
      while (due < end && charges < 400) {
        const key = toLocalDateISO(due)
        buckets.set(key, (buckets.get(key) ?? 0) + sub.price_base)
        total += sub.price_base
        count += 1
        if (!next || due < next.date) next = { date: due, name: sub.name, amount: sub.price_base }
        due = step(due, sub.frequency)
        charges += 1
      }
    })

    /* One bar per charge date, not per calendar day: the shared chart draws a
       hairline for a zero value, so a full month of empty days would read as a
       dotted baseline. Charges only, in date order. */
    const points = [...buckets.entries()]
      .sort(([left], [right]) => left.localeCompare(right))
      .map(([iso, value]) => ({ label: String(Number(iso.slice(8, 10))), value }))

    return { points, total, count, next: next as { date: Date; name: string; amount: number } | null }
  }, [items])

  if (forecast.count === 0) return null

  const dayFormat = new Intl.DateTimeFormat(locale === 'ru' ? 'ru-RU' : 'en-US', { day: 'numeric', month: 'short' })
  const nearest = forecast.next

  return (
    <Card className={cn('p-4', className)}>
      <CardHeader
        title={t('subs.upcomingTitle')}
        subtitle={t('subs.upcomingHint', { days: WINDOW_DAYS })}
        actions={<Amount value={forecast.total} currency={baseCurrency} size="sm" tone="neutral" />}
      />
      <ValueBarChart
        className="mt-2"
        points={forecast.points}
        ariaLabel={`${t('subs.upcomingTitle')} · ${t('subs.upcomingHint', { days: WINDOW_DAYS })}`}
        height={96}
      />
      <p className="mt-2 text-caption text-fg-tertiary">
        {nearest
          ? t('subs.upcomingNext', { name: nearest.name, date: dayFormat.format(nearest.date) })
          : t('subs.upcomingEmpty')}
      </p>
    </Card>
  )
}
