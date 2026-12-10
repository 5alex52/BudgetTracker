import type { ReactNode } from 'react'
import { useRef } from 'react'
import { useLocation } from 'react-router-dom'
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion'
import { cn } from '@/__shared__/utils/cn'
import { useI18n } from '@/i18n'
import { durations, EASE_OUT, RISE } from '@/__shared__/motion'
import { GlassBackdrop } from '@/components/glass/GlassBackdrop'
import { TopBar } from './TopBar'
import { useRecordDialog } from '@/components/records/RecordDialogContext'
import { SideRail } from './SideRail'
import { TabBar } from './TabBar'

export interface AppShellProps {
  children: ReactNode
  /** Left panel (filters, settings navigation) — on glass */
  sidebar?: ReactNode
  /** Page header content (title + actions) */
  header?: ReactNode
  /** Page context in the top bar (breadcrumb) */
  context?: ReactNode
  onAddRecord?: () => void
}

/**
 * Shell for all working screens.
 *
 * Layers: blob background (fixed) → navbar/tab bar/sidebar (glass) → content (surface-1).
 * Rule: content never gets backdrop-filter, to avoid spending compositing
 * and "flattening" the stack effect.
 *
 * Route transitions (MP-01). Only the content column swaps: the shell, the top
 * bar, the rail, the tab bar and the shared nav marker stay mounted, so nothing
 * about the chrome blinks between two pages. The entering page fades in and
 * rises 8 px over --dur-base (220 ms); the leaving one fades out over --dur-fast
 * and never moves — exit is the shorter phase, and a page that slides away while
 * the next one arrives reads as two things happening instead of one.
 *
 * What this deliberately does not do:
 *   • it does not touch the router — the route table and SessionGate are
 *     unchanged, the key is just the pathname;
 *   • it does not reset the page scroll. The scroll container is the document
 *     (the shell has no fixed height), and framer-motion's popLayout projection
 *     would scroll it while the outgoing page is still in the flow. So the
 *     leaving page is taken out of the flow by CSS instead (absolute, top of
 *     the container, scrollbar gutter reserved) — the document keeps its
 *     scroll position and the shadowless incoming page arrives at the same
 *     place. Navigation does not reset scroll in this app either way;
 *   • it does not animate the page while a language or theme change re-renders
 *     it — only the pathname is a transition key.
 *
 * Reduced motion: opacity only, both phases on the shortened duration
 * (@reduced variant equivalent), no rise.
 */
export function AppShell({ children, sidebar, header, context, onAddRecord }: AppShellProps) {
  const recordDialog = useRecordDialog()
  const addRecord = onAddRecord ?? recordDialog.openCreate
  const { t } = useI18n()
  const { pathname } = useLocation()
  const reduced = useReducedMotion()
  /** Set once the first page has entered — later pages animate, the first one does not */
  const entered = useRef(false)

  const pageTransition = reduced
    ? { duration: durations.base * 0.4, ease: EASE_OUT }
    : { duration: durations.base, ease: EASE_OUT }

  return (
    <>
      <GlassBackdrop />
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-[var(--z-toast)] focus:rounded-sm focus:bg-surface-1 focus:px-3 focus:py-2 focus:text-label"
      >
        {t('nav.skipToContent')}
      </a>

      <SideRail />

      {/* scroll-edge-top: content passing under the sticky top bar fades out instead of being cut */}
      <div className="scroll-edge-top relative z-[1] flex min-h-dvh flex-col md:pl-[calc(var(--rail-w)+12px)]">
        <TopBar onAddRecord={addRecord} context={context} />

        {header && (
          <div className="mx-auto w-full max-w-container px-4 pt-1 md:px-6">{header}</div>
        )}

        <div
          className={cn(
            // mobile: clear the floating tab bar (64px) + its 10px offset + safe area
            'mx-auto flex w-full max-w-container flex-1 items-start gap-[var(--sidebar-gap)] px-4 pt-6 md:px-6 md:pb-10',
            'pb-[calc(var(--tabbar-h)+10px+env(safe-area-inset-bottom)+16px)]',
          )}
        >
          {/* The sidebar scrolls on its own: a tall filter panel used to be
              reachable only after the page below it was scrolled to its end. */}
          {sidebar && (
            <aside className="hidden w-[var(--sidebar-w)] shrink-0 md:sticky md:top-[calc(var(--nav-h)+16px)] md:block md:max-h-[calc(100dvh-var(--nav-h)-16px)] md:overflow-y-auto md:overscroll-contain md:pr-1">
              {sidebar}
            </aside>
          )}
          <main id="main" className="relative min-w-0 flex-1">
            <AnimatePresence initial={false} onExitComplete={() => { entered.current = true }}>
              <motion.div
                key={pathname}
                initial={entered.current ? { opacity: 0, y: reduced ? 0 : RISE } : false}
                animate={{ opacity: 1, y: 0 }}
                exit={{
                  opacity: 0,
                  // the leaving page is already out of the flow — see below
                  position: 'absolute',
                  top: 0,
                  left: 0,
                  width: '100%',
                  y: 0,
                  transition: { duration: reduced ? durations.fast * 0.4 : durations.fast, ease: EASE_OUT },
                }}
                transition={pageTransition}
                style={{ scrollbarGutter: 'stable' }}
              >
                {children}
              </motion.div>
            </AnimatePresence>
          </main>
        </div>
      </div>

      <TabBar />
    </>
  )
}
