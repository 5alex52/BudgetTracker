import { useEffect, useRef, useState } from 'react'
import { useI18n } from '@/i18n'
import { useDebounced } from '@/hooks/useApi'
import { Input } from '@/components/ui/field'

/**
 * "1 200,50" → 1200.5. Empty text is "no bound" (undefined); a half-typed
 * number ("12,") still parses as 12, so pausing mid-number never drops the
 * bound the reader is in the middle of entering.
 */
function parseAmount(text: string): number | undefined {
  const cleaned = text.replace(/[\s\u00a0]/g, '').replace(',', '.')
  if (!cleaned || cleaned === '.') return undefined
  const value = Number(cleaned)
  return Number.isFinite(value) && value >= 0 ? value : undefined
}

/** Only these characters mean anything in a bound field. */
const TYPABLE = /^[\d\s\u00a0.,]*$/

/**
 * Amount bounds: "от" and "до", typed.
 *
 * A slider used to be the only way in, on a fixed 0…5000 track: the numbers
 * existed only in a tooltip, and every real amount (tens, hundreds) crowded
 * into the first centimetre of the scale — the control said nothing about what
 * it was filtering. Two fields say it outright, take the number exactly, and an
 * empty field means "no bound on this side".
 */
export function AmountRangeFilter({
  min,
  max,
  currency,
  onChange,
}: {
  /** Lower bound in the record's own currency; undefined — unbounded */
  min?: number
  /** Upper bound; undefined — unbounded */
  max?: number
  /** Shown beside the field when the filter is narrowed to one currency */
  currency?: string
  onChange: (min?: number, max?: number) => void
}) {
  const { t } = useI18n()
  const [minText, setMinText] = useState(min === undefined ? '' : String(min))
  const [maxText, setMaxText] = useState(max === undefined ? '' : String(max))

  /** The pair the parent already knows, so an echo is not sent back to it. */
  const lastSent = useRef<[number | undefined, number | undefined]>([min, max])
  const notify = useRef(onChange)
  notify.current = onChange

  /* A bound that changed from outside — Reset, or filters restored with the
     page — is adopted by the fields. A change this component made matches what
     was typed, so it never rewrites half-typed text under the cursor. */
  useEffect(() => {
    lastSent.current = [min, max]
    setMinText((text) => (parseAmount(text) === min ? text : min === undefined ? '' : String(min)))
    setMaxText((text) => (parseAmount(text) === max ? text : max === undefined ? '' : String(max)))
  }, [min, max])

  /** Sends a pair the parent does not know yet; an echo is dropped. */
  const commit = (fromText: string, toText: string) => {
    const nextMin = parseAmount(fromText)
    const nextMax = parseAmount(toText)
    const [sentMin, sentMax] = lastSent.current
    if (nextMin === sentMin && nextMax === sentMax) return
    lastSent.current = [nextMin, nextMax]
    notify.current(nextMin, nextMax)
  }

  /* Typed values commit once the typing pauses: one request for "1", "12", "120" */
  const settledMin = useDebounced(minText, 400)
  const settledMax = useDebounced(maxText, 400)
  useEffect(() => {
    commit(settledMin, settledMax)
  }, [settledMin, settledMax])

  const inverted = min !== undefined && max !== undefined && min > max

  /** One bound: its caption, the number, the currency, and a numeric-only field. */
  const bound = (
    kind: 'from' | 'to',
    text: string,
    setText: (next: string) => void,
    placeholder: string,
  ) => {
    const label = t(kind === 'from' ? 'filters.amountFrom' : 'filters.amountTo')
    return (
      <label className="flex min-w-0 flex-col gap-1">
        <span className="text-overline uppercase tracking-wide text-fg-tertiary">{label}</span>
        <Input
          inputSize="sm"
          inputMode="decimal"
          autoComplete="off"
          value={text}
          placeholder={placeholder}
          aria-label={label}
          invalid={inverted}
          slotRight={currency ? <span className="text-caption text-fg-tertiary">{currency}</span> : undefined}
          onChange={(event) => {
            const next = event.target.value
            /* Letters and minus signs would only be discarded later: keep the
               field numeric so what is on screen is what is searched for. */
            if (TYPABLE.test(next)) setText(next)
          }}
          onBlur={(event) => {
            const parsed = parseAmount(event.target.value)
            const clean = parsed === undefined ? '' : String(parsed)
            setText(clean)
            /* Leaving the field commits at once: the panel can be closed before
               the pause would have elapsed, and a typed bound must not be lost. */
            commit(kind === 'from' ? clean : minText, kind === 'to' ? clean : maxText)
          }}
        />
      </label>
    )
  }

  return (
    <div className="space-y-2 px-2 pt-1">
      <div className="grid grid-cols-2 gap-2">
        {bound('from', minText, setMinText, '0')}
        {bound('to', maxText, setMaxText, '∞')}
      </div>
      <p className={inverted ? 'text-caption text-negative' : 'text-caption text-fg-tertiary'}>
        {inverted ? t('filters.amountInverted') : t('filters.amountHint')}
      </p>
    </div>
  )
}
