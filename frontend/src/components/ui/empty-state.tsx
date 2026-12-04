import type { ComponentType, ReactNode } from 'react'
import { motion, useReducedMotion } from 'framer-motion'
import { cn } from '@/__shared__/utils/cn'
import { AMBIENT, duration, EASE_OUT, STAGGER_ACTION, STAGGER_TOASTS } from '@/__shared__/motion'

export interface EmptyStateProps {
  /** Lucide icon (or any component taking a className) */
  icon?: ComponentType<{ className?: string }>
  title: string
  /** One line of "what to do about it" */
  hint?: ReactNode
  /** Optional action (usually a Button) */
  action?: ReactNode
  /** Compact: inside a list or a small card */
  size?: 'sm' | 'md'
  className?: string
  /** Live-region role for loading/no-data announcements inside lists */
  role?: 'status'
}

/**
 * One empty state for the whole app: a soft circle with an icon, a title,
 * an optional hint and an action. Replaces the bare "Nothing here yet" lines —
 * an empty card should say what belongs in it, not just that it is empty.
 *
 * No glass inside content: the circle is a plain --surface-2 fill.
 */
export function EmptyState({ icon: Icon, title, hint, action, size = 'md', className, role }: EmptyStateProps) {
  const reduced = useReducedMotion()

  /* The icon breathes: a slow scale on its own loop, NOT a perpetual motion
     that competes with the page. 0.97 → 1.03 over 2.4 s, both ends on the same
     curve so the loop has no seam. Under reduced motion there is no loop at
     all — the circle simply sits still. */
  const breathing = reduced
    ? undefined
    : {
        scale: [1, 1.045, 1],
        transition: {
          duration: AMBIENT.breatheDuration,
          ease: EASE_OUT,
          repeat: Infinity,
          repeatDelay: AMBIENT.breatheRepeatDelay,
        },
      }

  /* Title and hint arrive in order — 60 ms apart, inside one --dur-base fade,
     so the block reads as one thing settling rather than three elements
     appearing at once. */
  const text = (index: number) => ({
    initial: reduced ? false : { opacity: 0, y: 4 },
    animate: { opacity: 1, y: 0 },
    transition: {
      duration: duration(reduced ? 'overlayIn' : 'base', Boolean(reduced)),
      ease: EASE_OUT,
      delay: reduced ? 0 : index * STAGGER_TOASTS,
    },
  })

  return (
    <div
      role={role}
      className={cn(
        'flex flex-col items-center justify-center text-center',
        /* The block owns the card's reserved height, so empty → loading → filled
           cannot change the card's height: the EmptyState fills the slot the
           skeleton and the real content also occupy. */
        'min-h-[var(--card-min-h)]',
        size === 'sm' ? 'gap-2 py-6' : 'gap-3 px-4 py-8',
        className,
      )}
    >
      {Icon && (
        <motion.span
          className={cn(
            'grid shrink-0 place-items-center rounded-pill bg-surface-2 text-fg-tertiary',
            size === 'sm' ? 'size-9' : 'size-10',
          )}
          aria-hidden="true"
          initial={false}
          animate={breathing}
        >
          <Icon className={size === 'sm' ? 'size-4' : 'size-5'} />
        </motion.span>
      )}
      <div className="flex max-w-[42ch] flex-col gap-1">
        <motion.p
          className={cn('font-medium text-fg-secondary', size === 'sm' ? 'text-caption' : 'text-label')}
          {...text(0)}
        >
          {title}
        </motion.p>
        {hint && (
          <motion.p className="text-caption text-fg-tertiary" {...text(1)}>
            {hint}
          </motion.p>
        )}
      </div>
      {action && (
        <motion.div
          className={size === 'sm' ? 'mt-1' : 'mt-2'}
          initial={reduced ? false : { opacity: 0 }}
          animate={{ opacity: 1 }}
          transition={{
            duration: duration(reduced ? 'overlayIn' : 'base', Boolean(reduced)),
            ease: EASE_OUT,
            delay: reduced ? 0 : STAGGER_ACTION,
          }}
        >
          {action}
        </motion.div>
      )}
    </div>
  )
}

/**
 * Loading skeleton line(s) for lists and cards.
 * Rendered where the real content will be, so the layout doesn't jump.
 */
export function SkeletonLine({ className }: { className?: string }) {
  return <span className={cn('skeleton h-3 rounded-pill', className)} aria-hidden="true" />
}

/** A block placeholder: chart areas, media, table bodies. */
export function SkeletonBlock({ className }: { className?: string }) {
  return <span className={cn('skeleton block rounded-md', className)} aria-hidden="true" />
}

/** A few text rows: list items, KPI tiles. */
export function SkeletonRows({ rows = 3, className }: { rows?: number; className?: string }) {
  return (
    <div className={cn('flex flex-col gap-2.5', className)} aria-hidden="true">
      {Array.from({ length: rows }).map((_, index) => (
        <div key={index} className="flex items-center gap-3">
          <span className="skeleton size-8 shrink-0 rounded-pill" />
          <span className="skeleton h-3 flex-1 rounded-pill" style={{ maxWidth: `${86 - index * 14}%` }} />
          <span className="skeleton h-3 w-12 shrink-0 rounded-pill" />
        </div>
      ))}
    </div>
  )
}
