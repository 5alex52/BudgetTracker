import { NavLink } from 'react-router-dom'
import { MoreHorizontal } from 'lucide-react'
import { cn } from '@/__shared__/utils/cn'
import { useI18n } from '@/i18n'
import { GlassSurface } from '@/components/glass/GlassSurface'
import { NAV_ITEMS } from './nav-items'
import { MoreSheet } from './MoreSheet'
import { TabIndicator } from './TabIndicator'

/**
 * Mobile navigation: a glass tab bar with safe-area, floating 10px above the
 * bottom edge like the other panels.
 *
 * Four sections + "More": no horizontal scrolling — every item fits on a 390px
 * screen. The remaining sections (subscriptions, auto-rules, crypto, settings,
 * admin, language) live in the "More" sheet.
 *
 * The active section is marked by one shared pill (TabIndicator) that springs
 * from the previous tab to the new one — and to the rail when the window crosses
 * md. The icon and label still carry the colour; the pill only slides under
 * them, so nothing about the hit area, the label or aria-current changed.
 */
export function TabBar() {
  const { t } = useI18n()

  return (
    <GlassSurface
      as="nav"
      level="md"
      variant="regular"
      className={cn(
        'fixed inset-x-3 bottom-[calc(10px+env(safe-area-inset-bottom))] z-[var(--z-tabbar)]',
        'flex h-[var(--tabbar-h)] items-stretch gap-0.5 rounded-[22px] px-2',
        'md:hidden',
      )}
      aria-label={t('nav.menu')}
    >
      {NAV_ITEMS.map((item) => (
        <NavLink
          key={item.to}
          to={item.to}
          end={item.to === '/'}
          className={({ isActive }) =>
            cn(
              'relative flex min-w-0 flex-1 flex-col items-center justify-center gap-1 rounded-md text-[11px] leading-4',
              'transition-[color,transform] duration-fast ease-out',
              'active:scale-[.98]',
              isActive ? 'text-accent' : 'text-fg-secondary active:bg-surface-2',
            )
          }
        >
          {({ isActive }) => (
            <>
              <TabIndicator
                active={isActive}
                className="absolute inset-x-1 inset-y-1.5 rounded-md bg-accent-soft"
              />
              <item.icon className="relative size-5" aria-hidden="true" />
              <span className="relative max-w-full truncate px-0.5">{t(item.labelKey)}</span>
            </>
          )}
        </NavLink>
      ))}

      <MoreSheet>
        <MoreHorizontal className="size-5" aria-hidden="true" />
        <span>{t('common.more')}</span>
      </MoreSheet>
    </GlassSurface>
  )
}
