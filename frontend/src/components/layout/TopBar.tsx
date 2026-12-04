import type { ReactNode } from 'react'
import { useEffect, useRef } from 'react'
import { Link } from 'react-router-dom'
import { motion, useReducedMotion, useScroll, useTransform } from 'framer-motion'
import { Plus } from 'lucide-react'
import { cn } from '@/__shared__/utils/cn'
import { useI18n } from '@/i18n'
import { GlassSurface } from '@/components/glass/GlassSurface'
import { Button } from '@/components/ui/button'
import { Wordmark } from '@/components/brand/Logo'
import { durations, EASE_OUT } from '@/__shared__/motion'
import { UserMenu } from './UserMenu'

/**
 * Floating top bar: not full-width but a "capsule" with insets,
 * in the spirit of macOS 26 panels. Brand on the left, then page context
 * (breadcrumb), on the right — record search, "+ Record" and the user menu.
 *
 * Difference from the reference: there the header is also the full-width main menu.
 * Here the menu moved to the left rail, and the bar handles context.
 *
 * Scroll shadow. The bar is `sticky top-3`, so it keeps its place in the flow:
 * motion only drives a child layer's opacity from the document scroll
 * (useScroll → useTransform), which composits on the GPU and never re-renders
 * React. The shadow starts appearing as soon as content goes under the bar and
 * is fully on by ~24 px. Positioning, height, glass material and z-index are
 * untouched, and the shadow is a separate layer, so a promoted surface does not
 * repaint on scroll.
 *
 * The layer is a real child rather than a ::after — a pseudo-element cannot
 * take its opacity from a motion value. It therefore has to sit *behind* the
 * material, which is a stacking-order question, not a z-index one: a transform
 * gives the layer its own stacking context, so `-z-10` on it puts it behind
 * nothing. Instead it is the first child of the header and the content after it
 * is lifted one level (`relative z-[1]`); position:absolute keeps it out of the
 * flex row, so the layout is unchanged. The effect moves it back to the front
 * of the child list on every render, so nothing can ever be painted under it.
 * Reduced motion keeps the fade (a shadow is not movement) and skips the
 * transition.
 */
export function TopBar({
  onAddRecord,
  context,
}: {
  onAddRecord?: () => void
  context?: ReactNode
}) {
  const { t } = useI18n()
  const reduced = useReducedMotion()
  const { scrollY } = useScroll()
  const shadowOpacity = useTransform(scrollY, [0, 24], [0, 1], { clamp: true })
  /** The layer is transform-animated, so it always has its own stacking context: -z-10 inside it stays inside it */
  const bar = useRef<HTMLDivElement>(null)

  /* Put the shadow layer back behind the material on every render — it is a
     direct child of the glass surface, so nothing else can be painted under it. */
  useEffect(() => {
    const layer = bar.current?.lastElementChild
    if (layer instanceof HTMLElement && layer.dataset.topbarShadow !== undefined) {
      bar.current?.insertBefore(layer, bar.current.firstElementChild)
    }
  })

  return (
    <GlassSurface
      ref={bar}
      as="header"
      level="md"
      glow
      className={cn(
        'sticky top-3 z-[var(--z-nav)] mx-3 mb-3 flex h-[var(--topbar-h)] items-center gap-3 rounded-xl px-3',
        'md:ml-[calc(var(--rail-w)+16px)] md:mr-4',
      )}
    >
      <motion.span
        aria-hidden="true"
        data-topbar-shadow=""
        style={{
          opacity: shadowOpacity,
          transition: reduced ? undefined : `opacity ${durations.base}s cubic-bezier(${EASE_OUT.join(',')})`,
        }}
        className="pointer-events-none absolute inset-0 rounded-[inherit] shadow-glass-md"
      />

      <Link
        to="/"
        aria-label={t('app.name')}
        className="relative z-[1] rounded-sm focus-visible:outline-none md:hidden"
      >
        <Wordmark size={24} />
      </Link>

      <div className="relative z-[1] hidden min-w-0 items-center gap-2 md:flex">
        <Wordmark size={24} />
        {context && (
          <>
            <span className="text-fg-tertiary" aria-hidden="true">
              /
            </span>
            <span className="truncate text-label font-medium text-fg-primary">{context}</span>
          </>
        )}
      </div>

      <div className="relative z-[1] ml-auto flex items-center gap-2">
        <Button size="sm" pill onClick={onAddRecord} className="gap-1.5">
          <Plus className="size-4" aria-hidden="true" />
          <span className="hidden sm:inline">{t('nav.addRecord')}</span>
        </Button>
        <UserMenu />
      </div>
    </GlassSurface>
  )
}
