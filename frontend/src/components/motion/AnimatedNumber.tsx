import { useEffect, useLayoutEffect, useRef } from 'react'
import { animate, useMotionValue, useReducedMotion } from 'framer-motion'
import { NUMBER_EPSILON, numberTransition } from '@/__shared__/motion'

export interface AnimatedNumberProps {
  /** Final value. The tween always runs towards the latest render's value. */
  value: number
  /** How the tweened number becomes text — pass the i18n formatter in. */
  format: (value: number) => string
  /**
   * Animate only on value *change* (default: MP-09 rule). `true` also counts up
   * once from zero on mount.
   */
  fromZero?: boolean
  className?: string
}

/**
 * AnimatedNumber — a number that glides to its new value.
 *
 * Rules it encodes:
 * - the text is written straight into the DOM node (no React state per
 *   frame, so nothing re-renders and nothing of the parent re-runs);
 * - a new value mid-tween retargets the same spring/tween instead of
 *   restarting from the old render value — no jump on fast updates;
 * - digits keep tabular figures: the width never changes mid-count;
 * - |Δ| < 0.01 does not animate;
 * - reduced motion renders the final value immediately;
 * - the node is aria-hidden — the caller owns the accessible text and it must
 *   show the final value at once, never a count-up.
 */
export function AnimatedNumber({ value, format, fromZero = false, className }: AnimatedNumberProps) {
  const node = useRef<HTMLSpanElement>(null)
  const motionValue = useMotionValue(fromZero ? 0 : value)
  const shown = useRef(fromZero ? 0 : value)
  const reduced = useReducedMotion()

  // Layout effect: the first painted frame already shows the right number.
  useLayoutEffect(() => {
    if (reduced) {
      // Reduced motion: jump, do not tween.
      motionValue.stop()
      motionValue.set(value)
      return
    }
    if (Math.abs(value - shown.current) < NUMBER_EPSILON) return
    const controls = animate(motionValue, value, numberTransition)
    return () => controls.stop()
  }, [motionValue, reduced, value])

  useEffect(
    () =>
      motionValue.on('change', (latest) => {
        shown.current = latest
        if (node.current) node.current.textContent = format(latest)
      }),
    [format, motionValue],
  )

  return (
    <span ref={node} className={className} aria-hidden="true">
      {format(motionValue.get())}
    </span>
  )
}
