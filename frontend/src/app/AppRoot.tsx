import type { ReactNode } from 'react'
import { MotionConfig } from 'framer-motion'
import { GlassFilters } from '@/components/glass/GlassBackdrop'
import { LayoutProbe } from '@/__shared__/utils/LayoutProbe'
import { ToastProvider } from '@/components/ui/toast'
import { TooltipProvider } from '@/components/ui/overlays'

/**
 * App root: overlay providers and SVG filters for refraction.
 * Rendered once, outside the routes, so glass popovers/toasts
 * have access to portals and filters.
 *
 * <MotionConfig reducedMotion="user"> is the single place where the system
 * preference reaches framer-motion: with it on, every motion component drops
 * transform and layout animations and keeps opacity only. The primitives in
 * components/motion go one step further and also remove delays/stagger
 * (see __shared__/motion/use-motion-safe.ts).
 */
export function AppRoot({ children }: { children: ReactNode }) {
  return (
    <MotionConfig reducedMotion="user">
      <TooltipProvider delayDuration={300} skipDelayDuration={120}>
        <ToastProvider>
          <GlassFilters />
          {children}
          {typeof window !== 'undefined' &&
            new URLSearchParams(window.location.search).get('debug') === 'layout' && <LayoutProbe />}
        </ToastProvider>
      </TooltipProvider>
    </MotionConfig>
  )
}
