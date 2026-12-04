import type { ReactNode } from 'react'
import { useState } from 'react'
import { NavLink, useNavigate } from 'react-router-dom'
import { Settings, ShieldCheck } from 'lucide-react'
import { cn } from '@/__shared__/utils/cn'
import { useI18n } from '@/i18n'
import { useAuthStore } from '@/store/auth'
import { Sheet, SheetContent } from '@/components/ui/dialogs'
import { Stage, StageItem } from '@/components/motion'
import { MORE_ITEMS } from './nav-items'
import { LanguageSwitcher } from './Switchers'

/**
 * Bottom glass Sheet for "More" on mobile: the sections that don't fit in the
 * tab bar.
 *
 * The rows open in a cascade (Stage: 40 ms apart, at most 8 items, then the rest
 * render in place) every time the sheet opens, so the list reads as unfolding
 * from the sheet's top edge rather than appearing at once. Under reduced motion
 * the rows are settled on the first frame — no stagger, no rise.
 *
 * The key on <Stage> is the open counter: the sheet content stays mounted while
 * it animates out, and a fresh key per opening restarts the cascade instead of
 * showing rows that already arrived.
 */
export function MoreSheet({ children }: { children: ReactNode }) {
  const [open, setOpen] = useState(false)
  /** Bumped on every open so the cascade replays on each visit */
  const [opening, setOpening] = useState(0)
  const { t } = useI18n()
  const navigate = useNavigate()
  const user = useAuthStore((state) => state.user)

  const go = (to: string) => {
    setOpen(false)
    navigate(to)
  }

  const rowClass = (active = false) =>
    cn(
      'flex h-12 w-full items-center gap-3 rounded-md px-3 text-left text-body text-fg-primary',
      'transition-[background-color,transform] duration-fast ease-out',
      'active:scale-[.98] active:bg-surface-2',
      active && 'text-accent',
    )

  return (
    <Sheet
      open={open}
      onOpenChange={(next) => {
        setOpen(next)
        if (next) setOpening((count) => count + 1)
      }}
    >
      <button
        type="button"
        onClick={() => setOpen(true)}
        className={cn(
          'flex min-w-0 flex-1 flex-col items-center justify-center gap-1 rounded-md text-[11px] leading-4 text-fg-secondary',
          'transition-[color,background-color,transform] duration-fast ease-out',
          'active:scale-[.98] active:bg-surface-2',
        )}
      >
        {children}
      </button>
      <SheetContent side="bottom" title={t('common.more')} draggable>
        <Stage key={opening} className="flex flex-col gap-1">
          {MORE_ITEMS.map((item) => (
            <StageItem key={item.to}>
              <NavLink to={item.to} onClick={() => setOpen(false)} className={({ isActive }) => rowClass(isActive)}>
                {({ isActive }) => (
                  <>
                    <item.icon
                      className={cn('size-5', isActive ? 'text-accent' : 'text-fg-tertiary')}
                      aria-hidden="true"
                    />
                    {t(item.labelKey)}
                  </>
                )}
              </NavLink>
            </StageItem>
          ))}

          {user?.is_superuser && (
            <StageItem>
              <button type="button" onClick={() => go('/admin')} className={rowClass()}>
                <ShieldCheck className="size-5 text-fg-tertiary" aria-hidden="true" />
                {t('nav.admin')}
              </button>
            </StageItem>
          )}
          <StageItem>
            <button type="button" onClick={() => go('/settings')} className={rowClass()}>
              <Settings className="size-5 text-fg-tertiary" aria-hidden="true" />
              {t('nav.settings')}
            </button>
          </StageItem>

          <StageItem className="mt-4 border-t border-stroke-subtle pt-4">
            <LanguageSwitcher />
          </StageItem>
        </Stage>
      </SheetContent>
    </Sheet>
  )
}
