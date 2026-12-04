import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { AnimatePresence, motion, type Transition, type Variants } from 'framer-motion'
import {
  EASE_OUT,
  MAX_STAGGER_ITEMS,
  STAGGER_ROWS,
  durations,
  reducedDurations,
  spring,
} from '@/__shared__/motion'

/**
 * Record rows — the animated list of the Records page and of the account card.
 *
 * Two things a record list needs that framer-motion does not give for free:
 *
 * 1. A row that was deleted has to stay MOUNTED until its exit has played.
 *    The records store keeps the whole array and `load` replaces it wholesale,
 *    so React unmounts a deleted row on the very next commit — there is no row
 *    left for AnimatePresence to animate out. useLeavingList remembers the rows
 *    that disappeared and exposes them as extra entries until their exit ends.
 *
 * 2. A row that just arrived has to be findable in the DOM. A newly created
 *    record lands somewhere in the middle of a server-sorted page; the list
 *    only knows it by id, so the id is written to `data-row-id` and the row is
 *    scrolled to and highlighted after the store has reloaded.
 */

/** How long a deleted row stays on screen: the exit tween plus one frame. */
const EXIT_LIFETIME = Math.round((durations.fast + durations.instant) * 1000) + 40
/** The highlight itself is dimmer, so it can sit on the surface longer. */
const HIGHLIGHT_LIFETIME = 900

export interface LeavingRow<T> {
  item: T
  /** Position of the row in the list it was last part of. */
  index: number
}

/**
 * Keep rows that left the list mounted until their exit animation is over.
 *
 * `firstRender` is true on the very first commit: a page that just loaded
 * must not animate forty rows out, it simply shows what it has.
 *
 * The returned list is `live + leaving`, each deleted row slotted back at the
 * index it had. Keys stay unique because a row is either live or leaving.
 */
export function useLeavingList<T>(live: T[], keyOf: (item: T) => string) {
  const [leaving, setLeaving] = useState<Array<LeavingRow<T>>>([])
  const previous = useRef(live)
  const firstRender = useRef(true)
  const timers = useRef<number[]>([])

  useEffect(() => {
    const wasFirst = firstRender.current
    firstRender.current = false
    if (wasFirst) {
      previous.current = live
      return
    }
    const liveKeys = new Set(live.map(keyOf))
    const gone = previous.current
      .map((item, index) => ({ item, index }))
      .filter((entry) => !liveKeys.has(keyOf(entry.item)))
    previous.current = live
    if (gone.length === 0) return

    setLeaving((current) => {
      const known = new Set(current.map((entry) => keyOf(entry.item)))
      const added = gone.filter((entry) => !known.has(keyOf(entry.item)))
      return added.length > 0 ? [...current, ...added] : current
    })
    const timer = window.setTimeout(() => {
      const dropped = new Set(gone.map((entry) => keyOf(entry.item)))
      setLeaving((current) => current.filter((entry) => !dropped.has(keyOf(entry.item))))
    }, EXIT_LIFETIME)
    timers.current.push(timer)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [live])

  useEffect(
    () => () => {
      timers.current.forEach((timer) => window.clearTimeout(timer))
    },
    [],
  )

  const rows = useMemo(() => {
    if (leaving.length === 0) return live.map((item) => ({ item, leaving: false }))
    const result: Array<{ item: T; leaving: boolean }> = live.map((item) => ({ item, leaving: false }))
    leaving.forEach((entry) => {
      const at = Math.min(entry.index, result.length)
      result.splice(at, 0, { item: entry.item, leaving: true })
    })
    return result
    // rows are derived from these two lists only
  }, [live, leaving])

  return rows
}

/**
 * Row enter/exit/move for an ordered list inside an AnimatePresence.
 *
 *   <AnimatePresence initial={false}>
 *     {rows.map(({ item, leaving }) => (
 *       <motion.li key={item.id} layout="position" data-row-id={item.id}
 *                  variants={rowVariants} initial="enter" animate="center" exit="exit">
 *
 * `layout="position"` only moves the transform: the row's box height is not
 * animated, so the list does not thrash while the server re-sorts a page.
 * Without motion this is a plain fade on the same frame budget.
 */
export const rowVariants: Variants = {
  enter: { opacity: 0, y: -6, transition: { duration: durations.base, ease: EASE_OUT } },
  center: { opacity: 1, y: 0, transition: { duration: durations.base, ease: EASE_OUT } },
  exit: {
    opacity: 0,
    y: -6,
    transition: { duration: durations.fast, ease: EASE_OUT },
  },
  '@reduced': { opacity: 1, y: 0, transition: { duration: reducedDurations.base, ease: EASE_OUT } },
}

/** The row as it leaves (under reduced motion a plain fade). */
export const rowExitVariants: Variants = {
  enter: { opacity: 0, y: -6, transition: { duration: durations.base, ease: EASE_OUT } },
  center: { opacity: 1, y: 0, transition: { duration: durations.base, ease: EASE_OUT } },
  exit: { opacity: 0, transition: { duration: reducedDurations.base, ease: EASE_OUT } },
  '@reduced': { opacity: 1, transition: { duration: reducedDurations.base, ease: EASE_OUT } },
}

/** Delay of the nth row of a freshly loaded page: 15 ms apart, never past the budget. */
export function rowDelay(index: number) {
  return index < MAX_STAGGER_ITEMS ? index * STAGGER_ROWS : 0
}

/**
 * The brand-new row: a highlight wash that fades back to the surface.
 *
 * It is a layer INSIDE the row, not a background on it, so it never touches the
 * row's own background, its text colour or the contrast between them.
 */
export function RowSpotlight({ active, reduced }: { active: boolean; reduced: boolean }) {
  return (
    <AnimatePresence initial={false}>
      {active && (
        <motion.span
          aria-hidden="true"
          data-row-spotlight=""
          className="pointer-events-none absolute inset-0 -z-10"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: reduced ? reducedDurations.base : durations.slow, ease: EASE_OUT }}
        >
          <motion.span
            aria-hidden="true"
            className="absolute inset-0"
            style={{ backgroundColor: 'var(--accent-soft)' }}
            initial={{ opacity: 1 }}
            animate={{ opacity: 0 }}
            transition={{ duration: reduced ? reducedDurations.base : HIGHLIGHT_LIFETIME / 1000, ease: EASE_OUT }}
          />
          <motion.span
            aria-hidden="true"
            className="absolute inset-y-0 left-0 w-0.5 origin-top"
            style={{ backgroundColor: 'var(--accent)' }}
            initial={{ scaleY: 0 }}
            animate={{ scaleY: [0, 1, 1] }}
            transition={{ duration: reduced ? reducedDurations.base : durations.slow, ease: EASE_OUT }}
          />
        </motion.span>
      )}
    </AnimatePresence>
  )
}

/**
 * The id that just arrived through the dialog — subscribed as a store event,
 * not a prop, so clearing it costs no render of the page around the list.
 */
const arrived = new EventTarget()
let arrivedId: string | null = null

/** Announce a record the dialog has just created (called by the records store). */
export function announceArrival(id: string) {
  arrivedId = String(id)
  arrived.dispatchEvent(new Event('arrive'))
}

/** The id of the record that just arrived, or null. */
export function useArrivalHighlight(lifetime = HIGHLIGHT_LIFETIME): string | null {
  const [id, setId] = useState<string | null>(null)
  const timer = useRef<number | null>(null)

  useEffect(() => {
    const onArrive = () => {
      if (timer.current !== null) window.clearTimeout(timer.current)
      setId(arrivedId)
      timer.current = window.setTimeout(() => {
        timer.current = null
        setId(null)
      }, lifetime)
    }
    arrived.addEventListener('arrive', onArrive)
    return () => {
      arrived.removeEventListener('arrive', onArrive)
      if (timer.current !== null) window.clearTimeout(timer.current)
    }
  }, [lifetime])

  return id
}

/**
 * Bring a row into view and keep it clear of the floating bars.
 *
 * `scroll-margin` is set on the rows themselves (top bar above, tab bar
 * below), so `block: 'nearest'` is already correct here: a row that is fully
 * visible does not move, a row behind the tab bar is pulled into the clear area.
 */
export function useRevealRow(id: string | null, enabled: boolean) {
  useLayoutEffect(() => {
    if (!id || !enabled) return
    const node = document.querySelector<HTMLElement>(`[data-row-id="${CSS.escape(id)}"]`)
    if (!node) return
    const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    node.scrollIntoView({ block: 'nearest', behavior: still ? 'auto' : 'smooth' })
  }, [id, enabled])
}

/** Move transition of a re-ordered row: the layout spring of the house. */
export const rowLayoutTransition: Transition = spring.layout
