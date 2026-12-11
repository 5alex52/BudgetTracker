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

/** The item itself: label under the icon, the mark on the left edge when active. */
function itemClass(isActive: boolean) {
  return cn(
    'relative flex w-full flex-col items-center gap-1 rounded-md px-0.5 py-2',
    'transition-[color,transform] duration-fast ease-out',
    'active:scale-[.98]',
    isActive ? 'text-accent' : 'text-fg-secondary hover:bg-surface-hover hover:text-fg-primary active:bg-surface-hover',
  )
}

/**
 * One rail entry.
 *
 * Every entry draws the same two markers — the surface behind it and the 2px
 * mark at its left edge — because they share a layoutId with the mobile tab
 * bar's pill (TabIndicator), so crossing md slides the marker between the two
 * navigations instead of drawing a fresh one on each side. Admin and Settings
 * used to be written out by hand without the mark, which read as "this item is
 * special" for no reason; one component is what keeps them honest.
 */
function RailLink({ to, label, icon: Icon, end }: { to: string; label: string; icon: LucideIcon; end?: boolean }) {
  return (
    <NavLink to={to} end={end} className={({ isActive }) => itemClass(isActive)}>
      {({ isActive }) => (
        <>
          <TabIndicator active={isActive} className="absolute inset-0 rounded-md bg-accent-soft" />
          <TabIndicator active={isActive} className="absolute left-0 top-1/2 h-5 w-[2px] -translate-y-1/2 rounded-pill bg-accent" />
          <Icon className="relative size-5" aria-hidden="true" strokeWidth={1.75} />
          {/* A longer translation wraps instead of spilling over the glass */}
          <span className="relative w-full break-words text-center text-caption leading-tight tracking-normal">
            {label}
          </span>
        </>
      )}
    </NavLink>
  )
}

/**
 * Vertical navigation rail on glass.
 *
 * A deliberate departure from the reference: there a horizontal menu bar spans
 * the whole screen — the most recognizable element of someone else's product. Here navigation
 * lives in a floating rail on the left, and the top bar handles only page context,
 * search and actions.
 */
export function SideRail() {
  const { t } = useI18n()
  const user = useAuthStore((state) => state.user)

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
        <RailLink
          key={item.to}
          to={item.to}
          end={item.to === '/'}
          label={t(item.labelKey)}
          icon={item.icon}
        />
      ))}

      <span className="my-1 h-px w-6 bg-stroke-subtle" aria-hidden="true" />

      {user?.is_superuser && <RailLink to="/admin" label={t('nav.admin')} icon={ShieldCheck} />}

      <RailLink to="/settings" label={t('nav.settings')} icon={Settings2} />
    </GlassSurface>
  )
}
