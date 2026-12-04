import { motion, type MotionProps } from 'framer-motion'
import type { ReactNode } from 'react'
import { cn } from '@/__shared__/utils/cn'
import { RISE, variants } from '@/__shared__/motion'
import { useVariantState } from '@/__shared__/motion'

export interface FadeInProps {
  children: ReactNode
  className?: string
  /**
   * Rise distance in px while fading in. 0 = pure cross-fade (the house style
   * for anything that must not move: captions, counters, overlays).
   */
  y?: number
  /** Delay before the fade starts, seconds. Only for one-off blocks — cascades use Stage. */
  delay?: number
  /** Animate every mount (default) or only the first one (`once`) */
  mode?: 'mount' | 'once'
  as?: 'div' | 'section' | 'article' | 'span' | 'li'
}

/**
 * FadeIn — one element fades in (optionally rising a few px).
 *
 * Under reduced motion it renders settled at once: motion instantiates the
 * '@reduced' variant (no transform, no delay) instead of animating to 'show'.
 */
export function FadeIn({
  children,
  className,
  y = RISE,
  delay = 0,
  mode = 'mount',
  as = 'div',
}: FadeInProps) {
  const { start, animate } = useVariantState()
  const Tag = motion[as]

  // `custom` feeds variants.rise (it reads the offset from the state argument)
  const props: MotionProps = {
    initial: start,
    animate: mode === 'once' ? undefined : animate,
    whileInView: mode === 'once' ? animate : undefined,
    viewport: mode === 'once' ? { once: true, amount: 0.2 } : undefined,
    variants: y === 0 ? variants.fade : variants.rise,
    custom: y,
    transition: delay > 0 ? { delay } : undefined,
  }

  return (
    <Tag className={cn(className)} {...props}>
      {children}
    </Tag>
  )
}

/**
 * PageEnter — the per-page content entry (MP-01 route transitions without
 * touching the router): opacity only, --dur-base in, so the URL change never
 * waits on an animation and blocks are what actually move.
 */
export function PageEnter({ children, className }: { children: ReactNode; className?: string }) {
  const { start, animate } = useVariantState()
  return (
    <motion.div className={cn(className)} initial={start} animate={animate} variants={variants.page}>
      {children}
    </motion.div>
  )
}
