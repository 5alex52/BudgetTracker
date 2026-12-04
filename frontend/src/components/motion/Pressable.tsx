import { forwardRef } from 'react'
import { motion, useReducedMotion, type HTMLMotionProps } from 'framer-motion'
import { cn } from '@/__shared__/utils/cn'
import { PRESS_SCALE, spring } from '@/__shared__/motion'

/*
 * Press feedback of the house.
 *
 * Press:   scale 0.97 on pointer down, spring back on release.
 * Hover:   the motion layer never adds a hover transform of its own. Hover
 *          styling stays CSS (`hover:` in Tailwind), and the Tailwind config
 *          already limits it to `(hover: hover) and (pointer: fine)` through
 *          `future.hoverOnlyWhenSupported` — a touch screen never keeps a
 *          hovered look, a mouse gets the lift.
 * Reduced: no transform at all (the spring is not attached).
 */
export const pressTransition = spring.press

/**
 * whileTap for hand-written motion elements:
 *
 *   <motion.button {...useTapMotion()} onClick={open} />
 *
 * Returns an empty object under reduced motion, so no transform is attached.
 */
export function useTapMotion() {
  const reduced = useReducedMotion()
  if (reduced) return {}
  return { whileTap: { scale: PRESS_SCALE }, transition: pressTransition } as const
}

/**
 * Plain button props, with motion's own callbacks removed: motion re-declares
 * `onDrag`, `onAnimationStart` and `onAnimationComplete` with other signatures,
 * and the public prop surface of a UI component must not change.
 */
export interface PressableProps extends HTMLMotionProps<'button'> {
  /** Press scale; a full-width row that should barely move uses 0.99 */
  pressScale?: number
}

/**
 * Pressable — a <button> with the house press spring.
 *
 * Contract: every attribute the caller passes (type, aria-*, disabled,
 * data-*, onClick, ref) lands on the same DOM button as before; only
 * `transform` is animated, never background, text or shadow, so a press on
 * glass does not trigger a paint of the material.
 */
export const Pressable = forwardRef<HTMLButtonElement, PressableProps>(function Pressable(
  { pressScale = PRESS_SCALE, className, transition, ...rest },
  ref,
) {
  const reduced = useReducedMotion()
  return (
    <motion.button
      ref={ref}
      className={cn(className)}
      whileTap={reduced ? undefined : { scale: pressScale }}
      transition={transition ?? pressTransition}
      {...rest}
    />
  )
})
