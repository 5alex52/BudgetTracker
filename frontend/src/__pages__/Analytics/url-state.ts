/**
 * Analytics page state lives in the URL.
 *
 * A report is something people send to each other: the tab, the period and the
 * chosen accounts have to survive a reload, a bookmark and a pasted link. So
 * the page keeps no filter state of its own — it reads the search params and
 * writes them back. Only values that actually mean something are written:
 * an unset filter stays out of the URL instead of leaving `period=` noise.
 */
import type { DateRange } from 'react-day-picker'
import {
  PERIOD_PRESETS,
  presetRange,
  type PeriodPreset,
  type PeriodPresetKey,
} from '@/components/data/PeriodPicker'
import { toLocalDateISO } from '@/__shared__/utils/format'

/**
 * Two tabs: the overview with every chart, and the income/expense report.
 * "balance", "cashflow" and "advanced" used to be tabs of their own; they are
 * sections of the overview now, and old links to them open it.
 */
export type AnalyticsTab = 'overview' | 'report'

export const ANALYTICS_TABS: readonly AnalyticsTab[] = ['overview', 'report']

/** Old links and bookmarks keep working: a former tab is the overview. */
const LEGACY_TABS: Record<string, AnalyticsTab> = {
  balance: 'overview',
  cashflow: 'overview',
  advanced: 'overview',
  report: 'report',
} as const

/**
 * The period an analytics report opens with.
 *
 * The last 30 days, not "this month": a report that opens on a month which has
 * barely started shows two records and a dead page, while the same data over
 * the last 30 days is a report. The default stays out of the URL, so a link
 * without `period` and an explicit `?period=last30Days` are the same thing.
 */
export const DEFAULT_PERIOD: PeriodPreset = 'last30Days'

export function parseTab(value: string | null): AnalyticsTab {
  if (!value) return 'overview'
  const legacy = LEGACY_TABS[value]
  if (legacy) return legacy
  return ANALYTICS_TABS.find((tab) => tab === value) ?? 'overview'
}

/**
 * The period the page opens with: the URL wins, then the user's base period from
 * Settings, then the app-wide default. The base period stays out of the URL, so a
 * bare link opens with whatever the reader chose in Settings.
 */
export function parsePeriod(value: string | null, fallback: PeriodPreset = DEFAULT_PERIOD): PeriodPresetKey {
  if (value === 'custom') return 'custom'
  return PERIOD_PRESETS.find((preset) => preset === value) ?? fallback
}

/** `2026-12-03` → local midnight of that day. Anything else → undefined. */
export function parseDate(value: string | null): Date | undefined {
  if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return undefined
  const [year, month, day] = value.split('-').map(Number)
  const date = new Date(year, month - 1, day)
  if (date.getFullYear() !== year || date.getMonth() !== month - 1 || date.getDate() !== day) return undefined
  return date
}

export const formatDateValue = (date: Date): string => toLocalDateISO(date)

/** `?accounts=1,2,3` → [1, 2, 3]; anything that isn't a positive integer is dropped. */
export function parseAccounts(value: string | null): number[] {
  if (!value) return []
  const ids = value
    .split(',')
    .map((part) => Number(part.trim()))
    .filter((id) => Number.isInteger(id) && id > 0)
  return [...new Set(ids)]
}

export const formatAccounts = (ids: number[]): string | null => (ids.length ? ids.join(',') : null)

/** The period dates the page queries with: preset dates or the stored custom range. */
export function resolveRange(preset: PeriodPresetKey, from?: Date, to?: Date): DateRange | undefined {
  if (preset !== 'custom') return presetRange(preset)
  if (!from) return undefined
  return { from, to }
}

/** Short date for a range: "1 — 31 дек. 2026" / "Dec 1 — 31, 2026". */
export function rangeLabel(range: DateRange | undefined, locale: 'ru' | 'en'): string {
  if (!range?.from) return ''
  const tag = locale === 'ru' ? 'ru-RU' : 'en-US'
  const date = (value: Date) => value.toLocaleDateString(tag)
  if (!range.to) return date(range.from)
  return `${date(range.from)} — ${date(range.to)}`
}
