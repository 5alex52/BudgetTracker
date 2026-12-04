import {
  ArrowLeftRight,
  Bitcoin,
  CalendarClock,
  LayoutGrid,
  LineChart,
  Receipt,
  Wallet,
  type LucideIcon,
} from 'lucide-react'
import type { TranslationKey } from '@/i18n'

export interface NavItem {
  to: string
  labelKey: TranslationKey
  icon: LucideIcon
}

/**
 * Mobile tab bar: the four working screens plus "More".
 * Signed out of the bar, these would push the last tabs off a 390px screen.
 */
export const NAV_ITEMS: NavItem[] = [
  { to: '/', labelKey: 'nav.overview', icon: LayoutGrid },
  { to: '/accounts', labelKey: 'nav.accounts', icon: Wallet },
  { to: '/records', labelKey: 'nav.records', icon: ArrowLeftRight },
  { to: '/analytics', labelKey: 'nav.analytics', icon: LineChart },
]

/** The rest live in the "More" bottom sheet. */
export const MORE_ITEMS: NavItem[] = [
  { to: '/subscriptions', labelKey: 'nav.subscriptions', icon: Receipt },
  { to: '/auto-rules', labelKey: 'nav.autoRules', icon: CalendarClock },
  { to: '/crypto', labelKey: 'nav.crypto', icon: Bitcoin },
]
