import { useMemo, useState } from 'react'
import { DayPicker } from 'react-day-picker'
import { format, isValid, parseISO } from 'date-fns'
import { enUS, ru } from 'date-fns/locale'
import { CalendarDays, ChevronDown } from 'lucide-react'
import { cn } from '@/__shared__/utils/cn'
import { useI18n } from '@/i18n'
import { Button } from '@/components/ui/button'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/overlays'

/**
 * One date, picked from a calendar instead of the browser's own widget.
 *
 * The trigger copies the field control (same height, border, focus ring), so a
 * form can mix it with inputs without a seam. The calendar is the same
 * react-day-picker + .rdp-glass pair the period range already uses, which keeps
 * one calendar in the product rather than two that drift apart.
 *
 * The value stays an ISO date string ("YYYY-MM-DD") — that is what the API and
 * the local forms pass around — so the component owns date-fns parsing and
 * formatting and nothing else.
 */

const isoFormat = 'yyyy-MM-dd'

const sizeMap = {
  sm: 'h-[var(--control-h-sm)] px-2.5 text-label',
  md: 'h-[var(--control-h-md)] px-3 text-body',
} as const

export interface DatePickerProps {
  /** ISO date, "YYYY-MM-DD" (empty when nothing is chosen yet) */
  value: string
  onChange: (value: string) => void
  /** Accessible name; the visible date is announced as the value */
  ariaLabel: string
  className?: string
  inputSize?: keyof typeof sizeMap
  disabled?: boolean
}

export function DatePicker({ value, onChange, ariaLabel, className, inputSize = 'md', disabled }: DatePickerProps) {
  const { locale, t } = useI18n()
  const [open, setOpen] = useState(false)
  const dfLocale = locale === 'ru' ? ru : enUS

  const selected = useMemo(() => {
    if (!value) return undefined
    const parsed = parseISO(value)
    return isValid(parsed) ? parsed : undefined
  }, [value])

  const today = new Date()
  const label = selected ? format(selected, 'd MMM yyyy', { locale: dfLocale }) : '—'

  const pick = (day: Date | undefined) => {
    if (!day) return
    onChange(format(day, isoFormat))
    setOpen(false)
  }

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          type="button"
          disabled={disabled}
          aria-label={`${ariaLabel}: ${label}`}
          aria-haspopup="dialog"
          className={cn(
            'flex w-full items-center gap-2 rounded-sm border border-stroke-control bg-surface-2 text-left text-fg-primary',
            'transition-[background-color,border-color,box-shadow] duration-fast ease-out hover:bg-surface-3/60',
            'focus-visible:border-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-ring)]',
            'disabled:cursor-not-allowed disabled:opacity-50',
            sizeMap[inputSize],
            className,
          )}
        >
          <CalendarDays className="size-4 shrink-0 text-fg-tertiary" aria-hidden="true" />
          <span className="min-w-0 flex-1 truncate">{label}</span>
          <ChevronDown className="size-3.5 shrink-0 text-fg-tertiary" aria-hidden="true" />
        </button>
      </PopoverTrigger>

      <PopoverContent className="w-auto p-2" align="start">
        <DayPicker
          mode="single"
          selected={selected}
          onSelect={pick}
          defaultMonth={selected ?? today}
          locale={dfLocale}
          weekStartsOn={1}
          showOutsideDays
          captionLayout="dropdown"
          startMonth={new Date(today.getFullYear() - 8, 0)}
          endMonth={new Date(today.getFullYear() + 5, 11)}
          className="rdp-glass"
        />
        <div className="mt-1 flex items-center justify-end border-t border-stroke-subtle pt-1.5">
          <Button variant="ghost" size="sm" onClick={() => pick(today)}>
            {t('period.today')}
          </Button>
        </div>
      </PopoverContent>
    </Popover>
  )
}
