import type { ReactNode } from 'react'
import { NavLink } from 'react-router-dom'
import { AnimatePresence, LayoutGroup, motion, useReducedMotion } from 'framer-motion'
import { Coins, Shield, SlidersHorizontal, Tag, Tags, User } from 'lucide-react'
import { cn } from '@/__shared__/utils/cn'
import { useI18n, type TranslationKey } from '@/i18n'
import { spring } from '@/__shared__/motion'
import { AppShell } from '@/components/layout/AppShell'

const GROUPS: Array<{
  id: string
  title: TranslationKey
  items: Array<{ to: string; labelKey: TranslationKey; icon: typeof Coins; }>
}> = [
  {
    id: 'wallet',
    title: 'settings.group.wallet',
    items: [
      { to: '/settings/currencies', labelKey: 'settings.currencies', icon: Coins },
      { to: '/settings/categories', labelKey: 'settings.categories', icon: Tag },
      { to: '/settings/templates', labelKey: 'settings.templates', icon: SlidersHorizontal },
      { to: '/settings/tags', labelKey: 'settings.tags', icon: Tags },
    ],
  },
  {
    id: 'general',
    title: 'settings.group.general',
    items: [
      { to: '/settings', labelKey: 'settings.general', icon: User },
      { to: '/settings/privacy', labelKey: 'settings.privacy', icon: Shield },
    ],
  },
]

/**
 * Shared settings section shell: subsection navigation on the left,
 * content on the right. The same structure for all settings pages so transitions
 * don't "jump" and the navigation stays in one place.
 */
export function SettingsLayout({
  title,
  subtitle,
  actions,
  children,
}: {
  title: string
  subtitle?: string
  actions?: ReactNode
  children: ReactNode
}) {
  const { t } = useI18n()
  const reduced = useReducedMotion()
  /**
   * One mark per navigation — and one LayoutGroup per navigation.
   *
   * The shared-layout group is NOT global: two groups are mounted here at all
   * times (the desktop sidebar list and the mobile chip row also exist at the
   * other breakpoint — the sidebar is hidden with display:none and the chips
   * with md:hidden). With one global group the pill would hand its box over
   * from the wide list item to the narrow chip on the md edge and fly across
   * the page. Separate groups keep each pill where it belongs; only the group
   * of the navigation the user can actually see animates.
   */
  const pillTransition = reduced ? { duration: 0 } : spring.layout

  return (
    <AppShell
      context={t('settings.title')}
      sidebar={
        <LayoutGroup id="settings-nav">
        <nav aria-label={t('settings.title')} className="content-card p-3">
          {GROUPS.map((group) => (
            <div key={group.id} className="mb-3 last:mb-0">
              <p className="px-2 py-1 text-overline uppercase tracking-wide text-fg-tertiary">{t(group.title)}</p>
              <ul>
                {group.items.map((item) => (
                  <li key={item.to}>
                    <NavLink
                      to={item.to}
                      end={item.to === '/settings'}
                      className={({ isActive }) =>
                        cn(
                          'relative flex items-center gap-2 rounded-sm px-2 py-1.5 text-label transition-colors duration-fast',
                          isActive
                            ? 'font-medium text-accent'
                            : 'text-fg-secondary hover:bg-surface-2 hover:text-fg-primary',
                        )
                      }
                    >
                      {({ isActive }) => (
                        <>
                          <AnimatePresence initial={false}>
                            {isActive && (
                              <motion.span
                                aria-hidden="true"
                                layoutId="pill"
                                className="absolute inset-0 rounded-sm bg-accent/12"
                                style={{ pointerEvents: 'none' }}
                                transition={pillTransition}
                              />
                            )}
                          </AnimatePresence>
                          <item.icon className="relative size-4 shrink-0" aria-hidden="true" strokeWidth={1.75} />
                          <span className="relative truncate">{t(item.labelKey)}</span>
                        </>
                      )}
                    </NavLink>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </nav>
        </LayoutGroup>
      }
      header={
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h1 className="text-title font-semibold tracking-snug text-fg-primary">{title}</h1>
            {subtitle && <p className="mt-1 text-label text-fg-secondary">{subtitle}</p>}
          </div>
          {actions}
        </div>
      }
    >
      {/* On a phone the settings side navigation is hidden — show it as chips.
          Its own LayoutGroup: a pill here must never fly in from the sidebar
          list, which is still mounted (only display:none) on this width. */}
      <LayoutGroup id="settings-chips">
      <nav aria-label={t('settings.title')} className="-mx-1 mb-4 flex gap-1 overflow-x-auto px-1 pb-1 md:hidden">
        {GROUPS.flatMap((group) => group.items).map((item) => {
          const chipClass =
            'relative flex shrink-0 items-center gap-1.5 rounded-pill border border-stroke-subtle px-3 py-1.5 text-caption text-fg-secondary transition-colors duration-fast hover:bg-surface-2 hover:text-fg-primary'
          return (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.to === '/settings'}
              className={({ isActive }) =>
                cn(
                  chipClass,
                  isActive && 'border-accent/30 font-medium text-accent',
                )
              }
            >
              {({ isActive }) => (
                <>
                  <AnimatePresence initial={false}>
                    {isActive && (
                      <motion.span
                        aria-hidden="true"
                        layoutId="pill"
                        className="absolute inset-0 rounded-pill bg-accent/12"
                        style={{ pointerEvents: 'none' }}
                        transition={pillTransition}
                      />
                    )}
                  </AnimatePresence>
                  <item.icon className="relative size-3.5" aria-hidden="true" strokeWidth={1.75} />
                  <span className="relative whitespace-nowrap">{t(item.labelKey)}</span>
                </>
              )}
            </NavLink>
          )
        })}
      </nav>
      </LayoutGroup>
      {children}
    </AppShell>
  )
}
