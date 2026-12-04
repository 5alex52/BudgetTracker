import type { ReactNode } from 'react'
import { cn } from '@/__shared__/utils/cn'
import { FadeIn } from '@/components/motion'

/**
 * Content card. IMPORTANT: no glass — content doesn't get backdrop-filter.
 * Outer radius 18, inner blocks use --radius-nest-3.
 *
 * Motion: by default a card is a static surface. Page blocks animate through
 * Stage / FadeIn / PageEnter, and layout is measured while the page is already
 * laid out — a per-card own animation would move the grid for half a second
 * (and a shared-layout pill in that grid would chase it, see MP-06).
 * Opt in with animateEnter only for a card that must announce itself.
 */
export type CardProps = {
  children: ReactNode
  className?: string
  as?: 'section' | 'div' | 'article'
  /** Fade + 8 px rise on mount. Off by default: page blocks own the motion. */
  animateEnter?: boolean
} & Omit<React.ComponentPropsWithoutRef<'section'>, 'children' | 'className'>

export function Card({ children, className, as: Tag = 'section', animateEnter = false, ...rest }: CardProps) {
  const classes = cn('content-card p-5', className)
  if (!animateEnter) {
    return (
      <Tag {...rest} className={classes}>
        {children}
      </Tag>
    )
  }

  return (
    <FadeIn
      as={Tag === 'div' ? 'div' : Tag === 'article' ? 'article' : 'section'}
      className={classes}
      {...rest}
    >
      {children}
    </FadeIn>
  )
}

export function CardHeader({
  title,
  subtitle,
  actions,
  className,
}: {
  title: ReactNode
  subtitle?: ReactNode
  actions?: ReactNode
  className?: string
}) {
  return (
    <div className={cn('flex flex-wrap items-start justify-between gap-3', className)}>
      <div className="min-w-0">
        <h2 className="text-headline font-semibold tracking-snug text-fg-primary">{title}</h2>
        {subtitle && <p className="mt-0.5 text-caption text-fg-tertiary">{subtitle}</p>}
      </div>
      {actions && <div className="flex shrink-0 items-center gap-1">{actions}</div>}
    </div>
  )
}

export function CardMetric({
  label,
  children,
  className,
}: {
  label?: ReactNode
  children: ReactNode
  className?: string
}) {
  return (
    <div className={cn('flex flex-col gap-1', className)}>
      {label && <span className="text-caption text-fg-tertiary">{label}</span>}
      {children}
    </div>
  )
}
