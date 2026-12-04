import { Children, createContext, isValidElement, useContext, useLayoutEffect, useMemo, useRef, type ReactNode } from 'react'
import { motion } from 'framer-motion'
import { cn } from '@/__shared__/utils/cn'
import {
  MAX_STAGGER_ITEMS,
  STAGGER_CHILDREN,
  variants,
  REDUCED_VARIANT,
} from '@/__shared__/motion'
import { useVariantState } from '@/__shared__/motion'

/**
 * Stage — the cascade container.
 *
 * Children animate in one after another, 40 ms apart, and only the first
 * MAX_STAGGER_ITEMS (8) of the CASCADE take part: element 9 and later render in
 * place. A 30-card grid therefore settles in ~0.55 s instead of dragging for
 * 1.2 s.
 *
 * Both spellings work:
 *   <Stage><StageItem/><StageItem/></Stage>               — composed
 *   <Stage><motion.div variants={variants.stageItem}/></Stage> — hand-written child
 * A plain element between two StageItems is rendered as-is and is not animated;
 * the Stage does not depend on a hand-written index.
 *
 * StageItem outside a Stage is allowed and renders exactly what the cascade
 * would give it (fade + rise over --dur-base): a component must never depend on
 * where its caller put it. Without a Stage it simply does not take a slot — the
 * stagger belongs to the cascade, the element's own entry does not.
 */

interface StageContextValue {
  /** Start index of this Stage's items in the page cascade budget */
  offset: number
  /** The preference was already read for this cascade — items do not re-read it */
  reduced: boolean
}

const StageContext = createContext<StageContextValue | null>(null)

/**
 * Pages are often cascaded per SECTION — a Stage per block, each with its own
 * wrapper in a grid. The budget has to count across those siblings, otherwise a
 * page with four stages would animate 4 × 8 elements and take far longer than
 * the acceptance limit. A shared counter makes the second Stage continue where
 * the first stopped, and every item past the budget renders in place.
 *
 * MotionBoundary starts a fresh budget for its subtree: it is an ancestor of
 * every Stage on a page, so its layout effect runs after all of theirs — the
 * counter is cleared once the page has claimed its slots.
 */
let cascadeCursor = 0

export interface MotionBoundaryProps {
  children: ReactNode
}

/**
 * Starts a fresh cascade budget for one page. Wrap the page root once;
 * nesting is fine — an inner boundary resets the budget for its own subtree.
 * It renders nothing of its own, only a context.
 */
export function MotionBoundary({ children }: MotionBoundaryProps) {
  const reduced = useVariantState().start === REDUCED_VARIANT
  useLayoutEffect(() => {
    // Every child Stage has already placed its items by the time this runs.
    cascadeCursor = 0
  })
  return <StageContext.Provider value={{ offset: 0, reduced }}>{children}</StageContext.Provider>
}

export interface StageProps {
  children: ReactNode
  className?: string
  as?: 'div' | 'ul' | 'section'
  /** Animate on mount (default) or when the block first enters the viewport */
  when?: 'mount' | 'inView'
  /** Accessible name when the wrapper carries semantics (a list, a region) */
  'aria-label'?: string
}

/** True for a <StageItem>, so a Stage can count the slots it will need. */
function isStageItemType(type: unknown) {
  return (type as { displayName?: string } | null)?.displayName === 'StageItem'
}

export function Stage({ children, className, as = 'div', when = 'mount', 'aria-label': ariaLabel }: StageProps) {
  const registry = useContext(StageContext)
  const { start, animate } = useVariantState(registry?.reduced)
  const Tag = motion[as]

  const count = Children.toArray(children).filter(
    (child) => isValidElement(child) && isStageItemType(child.type),
  ).length

  /* The slots are claimed through a ref in a layout effect (the documented
     pattern): children render, then their own layout effects read this value,
     then the parent's effect advances the shared cursor. */
  const offset = useRef(registry?.offset ?? 0)
  const claimed = useRef(false)
  if (!claimed.current && count > 0) {
    claimed.current = true
  }
  useLayoutEffect(() => {
    if (count > 0) {
      offset.current = cascadeCursor
      cascadeCursor += count
    }
  })

  const value = useMemo<StageContextValue>(
    () => ({ offset: offset.current, reduced: Boolean(registry?.reduced) }),
    // a new Stage instance re-reads the cursor; `count` keeps the memo honest
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [count, registry?.reduced],
  )

  return (
    <StageContext.Provider value={value}>
      <Tag
        className={cn(className)}
        aria-label={ariaLabel}
        initial={start}
        animate={when === 'inView' ? undefined : animate}
        whileInView={when === 'inView' ? animate : undefined}
        viewport={when === 'inView' ? { once: true, amount: 0.2 } : undefined}
        variants={variants.stage}
      >
        {children}
      </Tag>
    </StageContext.Provider>
  )
}

export interface StageItemProps {
  children: ReactNode
  className?: string
  as?: 'div' | 'li' | 'article' | 'span'
}

/**
 * One element of a cascade: fade + rise, delayed by its slot — and only if the
 * slot is within the budget. Outside any Stage the item still fades and rises,
 * it just carries no delay.
 */
export function StageItem({ children, className, as = 'div' }: StageItemProps) {
  const parent = useContext(StageContext)
  const { start, animate } = useVariantState(parent?.reduced)
  const Tag = motion[as]

  /* The slot is read in a layout effect — that is where a child of a Stage knows
     its position, because the Stage's own effect has not advanced the cursor
     yet. Until then the item animates as the first one, which is invisible: the
     first style commit happens right after this effect. */
  const slot = useRef(parent?.offset ?? 0)
  const committed = useRef(false)
  useLayoutEffect(() => {
    if (committed.current) return
    committed.current = true
    slot.current = parent?.offset ?? 0
  }, [parent?.offset])

  const index = slot.current
  const delayed = start !== REDUCED_VARIANT && parent !== null && index < MAX_STAGGER_ITEMS
  const delay = delayed ? index * STAGGER_CHILDREN : 0

  return (
    <Tag
      className={cn(className)}
      initial={start}
      animate={animate}
      variants={variants.stageItem}
      transition={delay > 0 ? { delay } : undefined}
    >
      {children}
    </Tag>
  )
}

StageItem.displayName = 'StageItem'

/**
 * Root of a cascade that is composed by the caller (e.g. plain <li> elements
 * of a grid that put `variants={variants.stageItem}` on a motion element).
 * Kept tiny on purpose: it only supplies the reduced-motion decision.
 */
export function useStageRoot() {
  const parent = useContext(StageContext)
  return useVariantState(parent?.reduced)
}
