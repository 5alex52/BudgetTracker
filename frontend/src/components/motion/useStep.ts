import { useCallback, useEffect, useRef, useState } from 'react'
import { animate, useMotionValue, useReducedMotion } from 'framer-motion'
import { DRAG_UP_LIMIT, durations, EASE_DRAWER, spring } from '@/__shared__/motion'

/**
 * useStep — a vertical step (bottom sheet, pull handle) that follows the
 * finger and then decides: go or come back.
 *
 * The gesture belongs to the caller (a grab area, a Radix dialog, a pointer
 * capture); this hook owns the value and the move:
 *
 *   const step = useStep({ stepHeight })
 *   case 'move': step.follow(deltaY)   // a negative delta is resisted by sqrt
 *   case 'up':   step.stepBack()       // animate back to 0
 *   case 'gone': step.open((close) => onOpenChange(false))
 *   // Apply: y = step.y.get() + step.shift  (both numbers, read in a motion frame)
 *
 * Why not motion's `drag="y"`: a Radix Dialog content is a fixed, centred
 * element whose transform position — and focus trap — must not change; this
 * hook moves only the given `y`, so nothing about the overlay contract moves.
 */
export interface UseStepOptions {
  /** Distance that counts as a full step away (px) */
  stepHeight: number
  /** Rubber-band limit when moving the other way (px) */
  limit?: number
}

export function useStep({ stepHeight, limit = DRAG_UP_LIMIT }: UseStepOptions) {
  const reduced = useReducedMotion()
  const y = useMotionValue(0)
  /** Offset of the open state (the "resting" position of the element) */
  const [shift, setShift] = useState(0)
  const controls = useRef<ReturnType<typeof animate> | null>(null)
  const origin = useRef(0)

  const stop = useCallback(() => {
    controls.current?.stop()
    controls.current = null
  }, [])

  useEffect(() => stop, [stop])

  /** Follow the finger. Only motion values are written — no React render per move. */
  const follow = useCallback(
    (delta: number) => {
      stop()
      if (reduced) return
      const next = delta < 0 ? -Math.min(Math.sqrt(-delta) * 3, limit) : delta
      y.set(shift + next)
    },
    [limit, reduced, shift, stop, y],
  )

  /** Release without closing: glide back to the resting position. */
  const stepBack = useCallback(() => {
    stop()
    origin.current = y.get()
    if (reduced) {
      y.set(shift)
      return
    }
    controls.current = animate(y, shift, spring.sheet)
  }, [reduced, shift, stop, y])

  /**
   * Release past the threshold: the element leaves in a tween, the caller
   * closes the overlay, and the resting position is reset for the next open.
   */
  const open = useCallback(
    (commit: (close: () => void) => void) => {
      stop()
      const close = () => {
        setShift(0)
        y.set(0)
      }
      if (reduced) {
        commit(close)
        return
      }
      origin.current = y.get()
      controls.current = animate(y, origin.current + stepHeight, {
        duration: durations.sheetOut,
        ease: EASE_DRAWER,
        onComplete: () => commit(close),
      })
    },
    [reduced, stepHeight, stop, y],
  )

  /** Put the element at its open position (called when the overlay opens). */
  const settleIn = useCallback(
    (nextShift: number) => {
      stop()
      setShift(nextShift)
      y.set(nextShift)
    },
    [stop, y],
  )

  return { y, shift, follow, stepBack, open, settleIn, reduced: Boolean(reduced) }
}
