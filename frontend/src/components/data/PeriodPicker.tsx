import { useEffect, useRef, useState } from 'react'
import type { DateRange } from 'react-day-picker'
import { DayPicker } from 'react-day-picker'
import { ru, enUS } from 'date-fns/locale'
import { CalendarRange, Check, ChevronDown, ChevronLeft, ChevronRight } from 'lucide-react'
import { useI18n, type TranslationKey } from '@/i18n'
import { cn } from '@/__shared__/utils/cn'
import { Button } from '@/components/ui/button'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/overlays'
import 'react-day-picker/style.css'

/** Whether the calendar is single-column: two months don't fit on narrow screens. */
function useCompactLayout() {
  const [compact, setCompact] = useState(
    () => typeof window !== 'undefined' && window.matchMedia('(max-width: 639px)').matches,
  )
  useEffect(() => {
    const query = window.matchMedia('(max-width: 639px)')
    const onChange = (event: MediaQueryListEvent) => setCompact(event.matches)
    query.addEventListener('change', onChange)
    return () => query.removeEventListener('change', onChange)
  }, [])
  return compact
}

/* ------------------------------- presets ---------------------------------- */

/**
 * Periods the picker applies in one click. `custom` is not a button: it is the
 * calendar below the preset list, and it is what an arbitrary range is called.
 */
export type PeriodPresetKey =
  | 'today'
  | 'thisWeek'
  | 'lastWeek'
  | 'last7Days'
  | 'last14Days'
  | 'last30Days'
  | 'last90Days'
  | 'thisMonth'
  | 'lastMonth'
  | 'last3Months'
  | 'thisYear'
  | 'custom'

export type PeriodPreset = Exclude<PeriodPresetKey, 'custom'>

/** Order of the preset list: from the shortest period to the longest. */
export const PERIOD_PRESETS: readonly PeriodPreset[] = [
  'today',
  'thisWeek',
  'lastWeek',
  'last7Days',
  'last14Days',
  'last30Days',
  'last90Days',
  'thisMonth',
  'lastMonth',
  'last3Months',
  'thisYear',
]

/** i18n key of every preset: the trigger shows the preset name, not the dates. */
export const PERIOD_PRESET_LABELS: Record<PeriodPreset, TranslationKey> = {
  today: 'period.today',
  thisWeek: 'period.thisWeek',
  lastWeek: 'period.lastWeek',
  last7Days: 'period.last7Days',
  last14Days: 'period.last14Days',
  last30Days: 'period.last30Days',
  last90Days: 'period.last90Days',
  thisMonth: 'period.thisMonth',
  lastMonth: 'period.lastMonth',
  last3Months: 'period.last3Months',
  thisYear: 'period.thisYear',
}

const startOfDay = (date: Date) => new Date(date.getFullYear(), date.getMonth(), date.getDate())
const addDays = (date: Date, days: number) =>
  new Date(date.getFullYear(), date.getMonth(), date.getDate() + days)
const startOfMonth = (date: Date) => new Date(date.getFullYear(), date.getMonth(), 1)
const endOfMonth = (date: Date) => new Date(date.getFullYear(), date.getMonth() + 1, 0)

/** Monday of the week the date belongs to: weeks are ISO, not Sunday-first. */
function startOfWeek(date: Date) {
  return addDays(startOfDay(date), -((date.getDay() + 6) % 7))
}

/**
 * The dates a preset stands for, on the user's local calendar.
 *
 * Weeks start on Monday (ISO). "Last N days" includes today: 7 days are today
 * and the six before it, so the period never ends in the future. Month and year
 * presets run to the last day of the month/year — the dashboard's period bounds
 * work the same way, and an empty tail simply has no records.
 */
export function presetRange(preset: PeriodPresetKey, now: Date = new Date()): DateRange | undefined {
  const today = startOfDay(now)
  const monday = startOfWeek(today)

  switch (preset) {
    case 'today':
      return { from: today, to: today }
    case 'thisWeek':
      return { from: monday, to: addDays(monday, 6) }
    case 'lastWeek':
      return { from: addDays(monday, -7), to: addDays(monday, -1) }
    case 'last7Days':
      return { from: addDays(today, -6), to: today }
    case 'last14Days':
      return { from: addDays(today, -13), to: today }
    case 'last30Days':
      return { from: addDays(today, -29), to: today }
    case 'last90Days':
      return { from: addDays(today, -89), to: today }
    case 'thisMonth':
      return { from: startOfMonth(today), to: endOfMonth(today) }
    case 'lastMonth': {
      const first = new Date(today.getFullYear(), today.getMonth() - 1, 1)
      return { from: first, to: endOfMonth(first) }
    }
    case 'last3Months':
      return { from: new Date(today.getFullYear(), today.getMonth() - 2, 1), to: endOfMonth(today) }
    case 'thisYear':
      return { from: new Date(today.getFullYear(), 0, 1), to: new Date(today.getFullYear(), 11, 31) }
    case 'custom':
    default:
      return undefined
  }
}

/* ------------------------------ component ---------------------------------- */

/**
 * The period an uncontrolled picker asks for when it mounts.
 *
 * The dashboard uses the picker uncontrolled: without a range it would show the
 * current month, which on a month that has just started is a page of zeroes.
 * The last 90 days is a window with a shape, so that is what the picker reports
 * to its parent once, on mount. A controlled page (analytics) stores the period
 * in the URL and is unaffected.
 */
export const DEFAULT_UNCONTROLLED_PERIOD: PeriodPresetKey = 'last90Days'

/** A value from storage or the API may be anything: only the presets mean a period. */
export function isPeriodPreset(value: unknown): value is PeriodPreset {
  return (
    typeof value === 'string' &&
    value !== 'custom' &&
    (PERIOD_PRESETS as readonly string[]).includes(value)
  )
}

/**
 * Period picker: preset list + a date-range calendar, with optional month arrows.
 *
 * The calendar uses `react-day-picker` — the standard date-picking library in
 * the shadcn/Radix ecosystem: range mode, locales, keyboard accessibility.
 * Presets are one click: the chosen period is applied and the popover closes.
 * The calendar stays for an arbitrary range and only applies on "Apply".
 *
 * `preset` is optional: a page that stores the period in the URL controls it
 * (analytics), the dashboard lets the picker remember the chosen preset itself.
 */
export interface PeriodPickerProps {
  /** Fallback label for an arbitrary range: "October 2025" / "1–31 Oct 2025" */
  label: string
  onPrev?: () => void
  onNext?: () => void
  range?: DateRange
  onRangeChange?: (range: DateRange | undefined) => void
  /** Controlled preset. Omit to let the picker keep it internally. */
  preset?: PeriodPresetKey
  /** A preset was chosen, or a calendar range was applied (`custom`) */
  onPresetChange?: (preset: PeriodPresetKey) => void
  /** Month the calendar opens on (current by default) */
  defaultMonth?: Date
  /** The preset an uncontrolled picker opens with (the user's base period) */
  defaultPreset?: PeriodPresetKey
  className?: string
}

export function PeriodPicker({
  label,
  onPrev,
  onNext,
  range,
  onRangeChange,
  preset,
  onPresetChange,
  defaultMonth,
  defaultPreset = DEFAULT_UNCONTROLLED_PERIOD,
  className,
}: PeriodPickerProps) {
  const { t, locale } = useI18n()
  const compact = useCompactLayout()
  const [open, setOpen] = useState(false)
  const [draft, setDraft] = useState<DateRange | undefined>(range)
  /** The preset of an uncontrolled picker (dashboard); `custom` until one is picked. */
  const [ownPreset, setOwnPreset] = useState<PeriodPresetKey>(() =>
    preset === undefined && onRangeChange ? defaultPreset : 'custom',
  )
  const active = preset ?? ownPreset

  /* An uncontrolled picker owns the default period, but the parent owns the data:
     it is told the dates once, so what is drawn and what is requested agree. */
  const reportedDefault = useRef(false)
  useEffect(() => {
    if (preset !== undefined || reportedDefault.current) return
    reportedDefault.current = true
    onRangeChange?.(presetRange(defaultPreset))
  }, [preset, onRangeChange, defaultPreset])

  /* The parent cleared the range (month arrows): the preset no longer describes
     what is shown, so the label falls back to the parent's own period text.
     Skipped on the first render — that is the default above, not a cleared range. */
  const firstRender = useRef(true)
  useEffect(() => {
    if (firstRender.current) {
      firstRender.current = false
      return
    }
    if (preset !== undefined || range) return
    setOwnPreset('custom')
  }, [preset, range])

  const applyPreset = (key: PeriodPreset) => {
    setOwnPreset(key)
    onPresetChange?.(key)
    onRangeChange?.(presetRange(key))
    setOpen(false)
  }

  const applyRange = () => {
    setOwnPreset('custom')
    onPresetChange?.('custom')
    onRangeChange?.(draft)
    setOpen(false)
  }

  const reset = () => {
    setDraft(undefined)
    setOwnPreset('custom')
    onPresetChange?.('custom')
    onRangeChange?.(undefined)
    setOpen(false)
  }

  const triggerText = active === 'custom' ? label : t(PERIOD_PRESET_LABELS[active])
  const localeTag = locale === 'ru' ? 'ru-RU' : 'en-US'
  const draftText = draft?.from
    ? draft.to
      ? `${draft.from.toLocaleDateString(localeTag)} — ${draft.to.toLocaleDateString(localeTag)}`
      : draft.from.toLocaleDateString(localeTag)
    : t('period.empty')

  return (
    <div className={cn('flex flex-wrap items-center gap-1', className)}>
      {onPrev && (
        <Button variant="ghost" size="icon-sm" onClick={onPrev} aria-label={t('dashboard.monthPrev')}>
          <ChevronLeft className="size-4" aria-hidden="true" />
        </Button>
      )}

      <Popover
        open={open}
        onOpenChange={(next) => {
          setOpen(next)
          if (next) setDraft(range)
        }}
      >
        <PopoverTrigger asChild>
          <button
            type="button"
            className={cn(
              'flex h-[34px] max-w-[16rem] items-center gap-2 rounded-sm border border-stroke-control bg-surface-2 px-2.5',
              'text-label font-medium text-fg-primary transition-colors duration-fast',
              'hover:bg-surface-3 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-ring)]',
            )}
            aria-label={`${t('period.choose')}: ${triggerText}`}
          >
            <CalendarRange className="size-4 shrink-0 text-fg-tertiary" aria-hidden="true" />
            <span className="truncate">{triggerText}</span>
            <ChevronDown className="size-3.5 shrink-0 text-fg-tertiary" aria-hidden="true" />
          </button>
        </PopoverTrigger>

        <PopoverContent className="w-auto max-w-[calc(100vw-1.5rem)] p-0" align="start">
          <div className="flex max-h-[min(70vh,32rem)] flex-col overflow-auto sm:flex-row">
            {/* Presets: quick picks, applied and closed in one click */}
            <div className="shrink-0 border-b border-stroke-subtle p-2 sm:w-52 sm:border-b-0 sm:border-r">
              <p className="px-1.5 pb-1 text-overline uppercase text-fg-tertiary">{t('period.presets')}</p>
              <div className="grid grid-cols-2 gap-0.5 sm:grid-cols-1" role="group" aria-label={t('period.presets')}>
                {PERIOD_PRESETS.map((key) => {
                  const selected = active === key
                  return (
                    <button
                      key={key}
                      type="button"
                      onClick={() => applyPreset(key)}
                      aria-pressed={selected}
                      className={cn(
                        'flex h-8 items-center justify-between gap-1 rounded-xs px-1.5 text-left text-label',
                        'transition-colors duration-fast ease-out',
                        selected
                          ? 'bg-surface-2 font-medium text-fg-primary'
                          : 'text-fg-secondary hover:bg-surface-2 hover:text-fg-primary',
                      )}
                    >
                      <span className="truncate">{t(PERIOD_PRESET_LABELS[key])}</span>
                      {selected && <Check className="size-3.5 shrink-0 text-accent" aria-hidden="true" />}
                    </button>
                  )
                })}
              </div>
            </div>

            {/* Arbitrary range: the calendar, applied on "Apply" */}
            <div className="p-2">
              <p className="px-1.5 pb-1 text-overline uppercase text-fg-tertiary">{t('period.custom')}</p>
              <DayPicker
                mode="range"
                selected={draft}
                onSelect={setDraft}
                numberOfMonths={compact ? 1 : 2}
                defaultMonth={draft?.from ?? defaultMonth ?? range?.from ?? new Date()}
                locale={locale === 'ru' ? ru : enUS}
                weekStartsOn={1}
                showOutsideDays
                className="rdp-glass"
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-stroke-subtle p-2">
            <p className="min-w-0 text-caption text-fg-tertiary">{draftText}</p>
            <div className="flex gap-1.5">
              <Button variant="ghost" size="sm" onClick={reset}>
                {t('common.reset')}
              </Button>
              <Button size="sm" onClick={applyRange}>
                {t('period.apply')}
              </Button>
            </div>
          </div>
        </PopoverContent>
      </Popover>

      {onNext && (
        <Button variant="ghost" size="icon-sm" onClick={onNext} aria-label={t('dashboard.monthNext')}>
          <ChevronRight className="size-4" aria-hidden="true" />
        </Button>
      )}
    </div>
  )
}
