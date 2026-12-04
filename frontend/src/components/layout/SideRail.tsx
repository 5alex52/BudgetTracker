import { NavLink } from 'react-router-dom'
import { ArrowLeftRight, Bitcoin, CalendarClock, LayoutGrid, LineChart, Receipt, Settings2, ShieldCheck, Wallet, type LucideIcon } from 'lucide-react'
import { cn } from '@/__shared__/utils/cn'
import { useI18n, type TranslationKey } from '@/i18n'
import { useAuthStore } from '@/store/auth'
import { GlassSurface } from '@/components/glass/GlassSurface'
import { Logo } from '@/components/brand/Logo'
import { TabIndicator } from './TabIndicator'

export interface RailItem {
  to: string
  labelKey: TranslationKey
  icon: LucideIcon
}

export const RAIL_ITEMS: RailItem[] = [
  { to: '/', labelKey: 'nav.overview', icon: LayoutGrid },
  { to: '/accounts', labelKey: 'nav.accounts', icon: Wallet },
  { to: '/records', labelKey: 'nav.records', icon: ArrowLeftRight },
  { to: '/analytics', labelKey: 'nav.analytics', icon: LineChart },
  { to: '/subscriptions', labelKey: 'nav.subscriptions', icon: Receipt },
  { to: '/auto-rules', labelKey: 'nav.autoRules', icon: CalendarClock },
  { to: '/crypto', labelKey: 'nav.crypto', icon: Bitcoin },
]

/**
 * Vertical navigation rail on glass.
 *
 * A deliberate departure from the reference: there a horizontal menu bar spans
 * the whole screen — the most recognizable element of someone else's product. Here navigation
 * lives in a floating rail on the left, and the top bar handles only page context,
 * search and actions.
 *
 * The active item is marked by two shared elements: the surface behind it and
 * the 2px mark at its left edge. Both carry the same layoutId as the mobile tab
 * bar's pill (TabIndicator), so crossing md slides the marker between the two
 * navigations instead of drawing a fresh one on each side.
 */
export function SideRail() {
  const { t } = useI18n()
  const user = useAuthStore((state) => state.user)

  const itemClass = (isActive: boolean) =>
    cn(
      'relative flex w-full flex-col items-center gap-1 rounded-md px-1 py-2',
      'transition-[color,transform] duration-fast ease-out',
      'active:scale-[.98]',
      isActive ? 'text-accent' : 'text-fg-secondary hover:bg-surface-1/40 hover:text-fg-primary active:bg-surface-1/40',
    )

  return (
    <GlassSurface
      as="nav"
      level="md"
      glow
      aria-label={t('nav.menu')}
      className="fixed bottom-3 left-3 top-3 z-[var(--z-nav)] hidden w-[var(--rail-w)] flex-col items-center gap-1 rounded-xl p-1.5 md:flex"
    >
      <span className="my-1">
        <Logo size={36} />
      </span>

      {RAIL_ITEMS.map((item) => (
        <NavLink
          key={item.to}
          to={item.to}
          end={item.to === '/'}
          className={({ isActive }) => itemClass(isActive)}
        >
          {({ isActive }) => (
            <>
              <TabIndicator active={isActive} className="absolute inset-0 rounded-md bg-surface-1/85" />
              <TabIndicator active={isActive} className="absolute left-0 top-1/2 h-5 w-[2px] -translate-y-1/2 rounded-pill bg-accent" />
              <item.icon className="relative size-5" aria-hidden="true" strokeWidth={1.75} />
              <span className="relative text-center text-caption leading-tight tracking-normal">{t(item.labelKey)}</span>
            </>
          )}
        </NavLink>
      ))}

      <span className="my-1 h-px w-6 bg-stroke-subtle" aria-hidden="true" />

      {user?.is_superuser && (
        <NavLink to="/admin" className={({ isActive }) => itemClass(isActive)}>
          {({ isActive }) => (
            <>
              <TabIndicator active={isActive} className="absolute inset-0 rounded-md bg-surface-1/85" />
              <ShieldCheck className="relative size-5" aria-hidden="true" strokeWidth={1.75} />
              <span className="relative text-center text-caption leading-tight tracking-normal">{t('nav.admin')}</span>
            </>
          )}
        </NavLink>
      )}

      <NavLink to="/settings" className={({ isActive }) => itemClass(isActive)}>
        {({ isActive }) => (
          <>
            <TabIndicator active={isActive} className="absolute inset-0 rounded-md bg-surface-1/85" />
            <Settings2 className="relative size-5" aria-hidden="true" strokeWidth={1.75} />
            <span className="relative text-center text-caption leading-tight tracking-normal">{t('nav.settings')}</span>
          </>
        )}
      </NavLink>
    </GlassSurface>
  )
}
