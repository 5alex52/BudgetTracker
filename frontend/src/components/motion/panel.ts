import { useReducedMotion } from 'framer-motion'
import type { MotionProps } from 'framer-motion'
import { popoverTransition, sheetTransition } from '@/__shared__/motion'

/*
 * Enter/exit of the portalled glass panels (select, popover, tooltip, dropdown,
 * dialog, sheet). Used through `elementProps(usePanelMotion())` so the props
 * merge with the caller's own motion props instead of being spread blind.
 */

/**
 * Merge what a hook returns with props a caller passed: the caller wins on a
 * key it sets explicitly (a `layout` prop, its own `animate` target, …).
 */
export function elementProps<T extends object>(props: T | undefined, hook: T): T {
  return { ...hook, ...(props ?? {}) }
}

/**
 * Popover-like panel: fade + a 4% scale out of the transform origin Radix
 * already computes (the origin class stays on the element). Reduced motion
 * keeps the fade and drops the scale.
 *
 * Never animated: backdrop-filter and box-shadow — both repaint the glass.
 */
export function usePanelMotion(): MotionProps {
  const reduced = useReducedMotion()
  return {
    initial: { opacity: 0, scale: reduced ? 1 : 0.96 },
    animate: { opacity: 1, scale: 1, transition: popoverTransition.enter },
    exit: { opacity: 0, scale: reduced ? 1 : 0.98, transition: popoverTransition.exit },
  }
}

export type SheetSide = 'left' | 'right' | 'bottom'

/**
 * Sheet panel: offset by its own size along the axis it comes from, so no
 * measurement is needed; exit is the shorter drawer phase.
 */
export function useSheetPanelMotion(side: SheetSide, reducedMotion: boolean): MotionProps {
  if (reducedMotion) {
    // No movement: the sheet is already in place, opacity is handled by the overlay.
    return { initial: false, animate: { transition: { duration: 0 } }, exit: { transition: { duration: 0 } } }
  }
  const axis = side === 'bottom' ? 'y' : 'x'
  const offset = side === 'left' ? '-100%' : '100%'
  return {
    initial: { [axis]: offset },
    animate: { [axis]: 0, transition: sheetTransition.enter },
    exit: { [axis]: offset, transition: sheetTransition.exit },
  }
}
