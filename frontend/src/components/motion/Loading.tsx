import { motion, useReducedMotion } from 'framer-motion'
import { cn } from '@/__shared__/utils/cn'
import { EASE_IN_OUT, durations } from '@/__shared__/motion'

export interface LoadingDotsProps {
  /** Accessible label; without it the block is decorative */
  label?: string
  className?: string
  size?: 'sm' | 'md'
}

/** Three dots breathing in sequence — the "working" state of a control. */
export function LoadingDots({ label, className, size = 'sm' }: LoadingDotsProps) {
  const reduced = useReducedMotion()
  return (
    <span
      className={cn('inline-flex items-center gap-1', className)}
      role={label ? 'status' : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
    >
      {[0, 1, 2].map((index) => (
        <motion.span
          key={index}
          className={cn('rounded-pill bg-current', size === 'sm' ? 'size-1' : 'size-1.5')}
          initial={{ opacity: 0.35, y: 0 }}
          animate={reduced ? { opacity: 0.7 } : { opacity: [0.35, 1, 0.35], y: [0, -2, 0] }}
          transition={
            reduced
              ? { duration: 0 }
              : {
                  duration: durations.base * 4,
                  ease: EASE_IN_OUT,
                  repeat: Infinity,
                  delay: index * durations.fast,
                }
          }
        />
      ))}
    </span>
  )
}

export interface ShimmerProps {
  className?: string
  /** Border radius preset; `block` follows the element's own classes */
  shape?: 'line' | 'block' | 'pill' | 'circle'
}

/**
 * Shimmer — a loading placeholder. Wraps the existing `.skeleton` class, so
 * the sheen stays the CSS keyframe that globals.css already stops under
 * reduced motion; no JS animation is layered on top of it.
 */
export function Shimmer({ className, shape = 'block' }: ShimmerProps) {
  return (
    <span
      className={cn(
        'skeleton',
        shape === 'line' && 'h-3 rounded-pill',
        shape === 'block' && 'block rounded-md',
        shape === 'pill' && 'skeleton--pill h-5',
        shape === 'circle' && 'skeleton--circle size-8',
        className,
      )}
      aria-hidden="true"
    />
  )
}
