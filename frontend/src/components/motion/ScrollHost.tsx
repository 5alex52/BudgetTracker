import { forwardRef, type ComponentPropsWithoutRef, type ReactNode } from 'react'
import { motion } from 'framer-motion'
import { cn } from '@/__shared__/utils/cn'

/**
 * ScrollHost — a scroll container that layout/shared animations understand.
 *
 * Why it exists. framer-motion projects every layout element into page space.
 * Its parent chain ends at the document — where the scroll offset is already
 * subtracted — and an intermediate scroller is invisible to it unless the
 * scroller is declared with `layoutScroll`. Inside an undeclared scroller a
 * shared `layoutId` element is therefore measured and rendered in the wrong
 * coordinate space: right after a mount (or when the old one unmounts) the
 * next projection frame puts the pill somewhere else for a frame, and a pill
 * that already animated its width gets that transform applied to its real
 * layout box — a one-frame jump.
 *
 * It also keeps the element itself a valid scroll anchor: `layoutScroll` is a
 * position:relative boundary (same block flow), so nothing about the scroll
 * behaviour changes, only the coordinate space motion uses.
 *
 * Rule for the pass: any element between a layout-animated component
 * (layoutId / layout) and the page that scrolls — a page root or a scrollable
 * card — is a ScrollHost, never a bare div.
 */
export type ScrollHostProps = {
  children: ReactNode
  className?: string
  as?: 'main' | 'div' | 'section'
} & Omit<ComponentPropsWithoutRef<'div'>, 'children' | 'className'>

export const ScrollHost = forwardRef<HTMLDivElement, ScrollHostProps>(function ScrollHost(
  { children, className, as = 'div', ...rest },
  ref,
) {
  const Tag = motion[as]
  return (
    // eslint-disable-next-line @typescript-eslint/no-explicit-any -- one tag, shared props
    <Tag ref={ref as any} layoutScroll className={cn(className)} {...(rest as ComponentPropsWithoutRef<typeof motion.div>)}>
      {children}
    </Tag>
  )
})
