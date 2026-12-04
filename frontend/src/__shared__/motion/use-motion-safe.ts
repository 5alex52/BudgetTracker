import { useReducedMotion } from 'framer-motion'
import { REDUCED_FADE } from './tokens'

/** State a motion primitive starts from when movement is allowed. */
export const MOTION_START = 'hidden' as const
/** State a motion primitive animates to. */
export const MOTION_ANIMATE = 'show' as const
/** State instantiated instead of the animated one under reduced motion. */
export const REDUCED_VARIANT = '@reduced' as const

export type VariantRole = 'hidden' | 'show' | '@reduced'

/**
 * Which variant state a motion primitive should start from.
 *
 * Motion allowed:   initial="hidden" → animate="show" (the normal enter).
 * Reduced motion:   initial="@reduced" — motion instantiates those values
 * instantly: no transform, no delay, no stagger, only a ≤ 90 ms opacity fade.
 *
 * <MotionConfig reducedMotion="user"> (AppRoot, app/AppRoot.tsx) already
 * drops transform animations, but it keeps durations and staggerChildren — a
 * reduced-motion user would still wait for a cascade to walk through. This
 * hook is what makes the primitives actually finish in no time.
 */
export function useVariantState(reducedMotion?: boolean): { start: VariantRole; animate: VariantRole } {
  const systemReduced = useReducedMotion()
  const reduced = reducedMotion ?? Boolean(systemReduced)
  return reduced ? { start: REDUCED_VARIANT, animate: REDUCED_VARIANT } : { start: MOTION_START, animate: MOTION_ANIMATE }
}

/**
 * True when movement must not be animated: the system setting, or a parent
 * that already paid for the preference (callers pass `reduced` down to avoid
 * one matchMedia subscription per row).
 */
export function useMotionSafe(reducedMotion?: boolean): boolean {
  const systemReduced = useReducedMotion()
  return reducedMotion ?? Boolean(systemReduced)
}

/** A transition that renders instantly: zero duration, no stagger. */
export const instantTransition = { duration: 0 } as const

/**
 * Opacity-only fade used where a plain CSS animation exists today: same visual
 * language as the CSS classes (enter at --ease-out, exit shorter), collapsed to
 * the reduced-motion duration when movement is off.
 */
export function fadeTransition(ms: number, reducedMotion?: boolean) {
  return { duration: (reducedMotion ? REDUCED_FADE : ms / 1000) }
}
