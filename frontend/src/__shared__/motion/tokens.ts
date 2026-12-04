import type { BezierDefinition, Variants } from 'framer-motion'

/** The subset of a tween transition motion's `animate()` accepts for motion values. */
export interface TweenOptions {
  duration: number
  ease: BezierDefinition
}

/* =============================================================================
   Motion — the single JS mirror of the motion tokens in styles/theme.css (§5).
   Values are copied 1:1 from the token block (L339–369); the reduced-motion
   values are copied from the media query at L409–427. The CSS variables stay
   the source of truth for CSS animations; this module is the source of truth
   for everything driven by framer-motion. No other file may carry a duration,
   an easing curve or a spring of its own.

   Library: framer-motion v10 (already a dependency). Import surface stays
   'framer-motion' — the v11 'motion/react' rename is not adopted.
   ============================================================================= */

/** --ease-out: cubic-bezier(.22, 1, .36, 1) */
export const EASE_OUT: BezierDefinition = [0.22, 1, 0.36, 1]
/** --ease-in-out: cubic-bezier(.65, 0, .35, 1) */
export const EASE_IN_OUT: BezierDefinition = [0.65, 0, 0.35, 1]
/** --ease-standard: cubic-bezier(.2, 0, 0, 1) */
export const EASE_STANDARD: BezierDefinition = [0.2, 0, 0, 1]
/** --ease-drawer: cubic-bezier(.32, .72, 0, 1) — drawers and bottom sheets */
export const EASE_DRAWER: BezierDefinition = [0.32, 0.72, 0, 1]
/** The one curve of the reduced-motion block: every --ease-* becomes linear */
export const EASE_LINEAR: BezierDefinition = [0, 0, 0, 1]

/**
 * Durations in seconds (motion's unit; the CSS tokens are in ms).
 * Under reduced motion the shortened table from theme.css L409–427 applies.
 */
export const durations = {
  /** --dur-instant */
  instant: 0.09,
  /** --dur-fast */
  fast: 0.15,
  /** --dur-base */
  base: 0.22,
  /** --dur-slow */
  slow: 0.32,
  /** --dur-overlay-in / --dur-overlay-out */
  overlayIn: 0.22,
  overlayOut: 0.15,
  /** --dur-sheet-in / --dur-sheet-out */
  sheetIn: 0.32,
  sheetOut: 0.2,
  /** --dur-toast-in / --dur-toast-out */
  toastIn: 0.25,
  toastOut: 0.15,
  /** --dur-popover */
  popover: 0.15,
} as const

/** The same table as theme.css renders inside @media (prefers-reduced-motion: reduce). */
export const reducedDurations = {
  instant: 0.04,
  fast: 0.06,
  base: 0.09,
  slow: 0.12,
  overlayIn: 0.09,
  overlayOut: 0.09,
  sheetIn: 0.12,
  sheetOut: 0.1,
  toastIn: 0.09,
  toastOut: 0.09,
  popover: 0.09,
} as const

export type DurationToken = keyof typeof durations

/** Resolve a duration token; under reduced motion the shortened table is used. */
export function duration(token: DurationToken, reducedMotion = false): number {
  return (reducedMotion ? reducedDurations : durations)[token]
}

/** Resolve an easing token; every curve is linear under reduced motion. */
export function ease(curve: BezierDefinition, reducedMotion = false) {
  return reducedMotion ? EASE_LINEAR : curve
}

/* --------------------------------- Springs --------------------------------- */
/* No CSS token: springs are owned here (theme.css L359 points at this module).
   One family, used by everything that moves by gesture or by layout. */

export const spring = {
  /**
   * Shared layout: the segmented control pill, the rail marker, FLIP moves.
   * stiffness 380 / damping 32 / mass 1 — no overshoot, no wobble on glass.
   */
  layout: { type: 'spring', stiffness: 380, damping: 32, mass: 1 },
  /** Press: fast in, immediate out. Never lingers under the finger. */
  press: { type: 'spring', stiffness: 900, damping: 40, mass: 0.45 },
  /** Sheets settling after a drag: follows the release velocity. */
  sheet: { type: 'spring', stiffness: 420, damping: 40, mass: 1 },
  /** Elements that appear/move with a touch of life (row enter, chip pop). */
  soft: { type: 'spring', stiffness: 300, damping: 30, mass: 1 },
} as const

/* -------------------------------- Tween pairs ------------------------------ */
/* Exit is always the shorter phase — the CSS classes already run this way. */

/** Overlay veil: --dur-overlay-in / --dur-overlay-out. */
export const overlayTransition = {
  enter: { duration: durations.overlayIn, ease: EASE_OUT },
  exit: { duration: durations.overlayOut, ease: EASE_OUT },
} as const

/** Popovers, menus, selects: open at --dur-popover, close at --dur-fast. */
export const popoverTransition = {
  enter: { duration: durations.popover, ease: EASE_OUT },
  exit: { duration: durations.fast, ease: EASE_OUT },
} as const

/** Toasts: enter --dur-toast-in, exit --dur-toast-out. */
export const toastTransition = {
  enter: { duration: durations.toastIn, ease: EASE_OUT },
  exit: { duration: durations.toastOut, ease: EASE_OUT },
} as const

/** Bottom sheets and side panels: the drawer curve, in is slower than out. */
export const sheetTransition = {
  enter: { duration: durations.sheetIn, ease: EASE_DRAWER },
  exit: { duration: durations.sheetOut, ease: EASE_DRAWER },
} as const

/** Page-level enter: --dur-base. Exit is opacity only, --dur-fast. */
export const pageTransition = {
  enter: { duration: durations.base, ease: EASE_OUT },
  exit: { duration: durations.fast, ease: EASE_OUT },
} as const

/** Numeric tween (Amount, counters): 640 ms — --dur-slow × 2, ease-out. */
export const numberTransition: TweenOptions = { duration: durations.slow * 2, ease: EASE_OUT }

/**
 * Drawing something along its own length: a chart stroke, a check mark, a ring.
 * The standard curve (fast start, long settle) reads better on a path than
 * ease-out, which spends most of its time at the very beginning of the sweep.
 * Same duration family as a number tween, so a chart and its summary number
 * arrive together.
 */
export const EASE_DRAW: BezierDefinition = EASE_STANDARD
export const drawTransition: TweenOptions = { duration: durations.slow * 2, ease: EASE_DRAW }

/* -------------------------------- Cascades --------------------------------- */

/**
 * Cascade limits (acceptance a2): stagger ≤ 40 ms and at most 8 animated
 * elements. Past MAX_STAGGER_ITEMS the content renders in place instead of
 * continuing the stagger — a 40-element list must not take 1.6 s to appear.
 */
export const STAGGER_CHILDREN = 0.04
export const STAGGER_DELAY_CHILDREN = 0.02
export const MAX_STAGGER_ITEMS = 8
/** Rows inside one day group: tighter than a card cascade (MP-04). */
export const STAGGER_ROWS = 0.015
/** Toasts thrown in together arrive in order: one step per stack slot, same budget. */
export const STAGGER_TOASTS = 0.06
/** An action that follows its own block: one --dur-slow behind, so it lands after. */
export const STAGGER_ACTION = 0.12
/**
 * Ambient loops — a soft bloom drifting behind the glass, the empty-state icon
 * breathing. Both are decorative and sit far below the eye; the duty cycle is
 * what makes them feel alive rather than animated.
 */
export const AMBIENT = {
  /** Login/Register aura: one full breath. */
  auraDuration: 9,
  auraRepeatDelay: 1.2,
  /** Empty-state icon: 0.97 → 1.03 and back, ends on the same curve. */
  breatheDuration: 2.4,
  breatheRepeatDelay: 0.6,
} as const
/** How far an element rises while fading in. */
export const RISE = 8
/** Reduced-motion fades keep the same curve; only their duration collapses. */
export const REDUCED_FADE = 0.09

/* --------------------------------- Variants -------------------------------- */

export type MotionVariantName = 'stage' | 'stageItem' | 'fade' | 'rise' | 'page'

/**
 * Variants of the cascade primitives.
 *
 * '@reduced' is a custom state: when it is active motion instantiates those
 * values instead of the animated ones (see useVariantState). That is how the
 * primitives finish instantly under reduced motion — no transform, no stagger,
 * no delay, a ≤ 90 ms fade.
 */
export const variants: Record<MotionVariantName, Variants> = {
  /** Container: stagger children up to MAX_STAGGER_ITEMS, 40 ms apart. */
  stage: {
    hidden: {},
    show: {
      transition: { staggerChildren: STAGGER_CHILDREN, delayChildren: STAGGER_DELAY_CHILDREN },
    },
    '@reduced': { transition: { staggerChildren: 0, delayChildren: 0 } },
  },
  /** Child of a Stage (or of StageItem): rise + fade. */
  stageItem: {
    hidden: { opacity: 0, y: RISE },
    show: { opacity: 1, y: 0, transition: { duration: durations.base, ease: EASE_OUT } },
    '@reduced': { opacity: 1, y: 0, transition: { duration: REDUCED_FADE, ease: EASE_OUT } },
  },
  /** Plain fade (FadeIn). */
  fade: {
    hidden: { opacity: 0 },
    show: { opacity: 1, transition: { duration: durations.base, ease: EASE_OUT } },
    '@reduced': { opacity: 1, transition: { duration: REDUCED_FADE, ease: EASE_OUT } },
  },
  /** Rise from a configurable offset — the offset arrives through `custom`. */
  rise: {
    hidden: (custom: number) => ({ opacity: 0, y: custom }),
    show: () => ({ opacity: 1, y: 0, transition: { duration: durations.base, ease: EASE_OUT } }),
    '@reduced': { opacity: 1, y: 0, transition: { duration: REDUCED_FADE, ease: EASE_OUT } },
  },
  /** Page enter: fade only — movement belongs to the blocks, not the page. */
  page: {
    hidden: { opacity: 0 },
    show: { opacity: 1, transition: pageTransition.enter },
    '@reduced': { opacity: 1, transition: { duration: REDUCED_FADE, ease: EASE_OUT } },
  },
}

/* ------------------------------- Constants --------------------------------- */

/** Sheet drag closes past this distance (px) — the dialogs.tsx contract. */
export const DRAG_CLOSE_DISTANCE = 110
/** …or at this downward speed (px per ms). */
export const DRAG_CLOSE_VELOCITY = 0.11
/** Rubber band when pulled up: the sheet already sits at the bottom edge. */
export const DRAG_UP_LIMIT = 48
/** Press feedback: transform scale while the pointer is down. */
export const PRESS_SCALE = 0.97
/** No number tween for a smaller change (MP-09). */
export const NUMBER_EPSILON = 0.01
