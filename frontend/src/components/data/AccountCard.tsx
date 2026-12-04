import { memo } from 'react'
import { motion, useReducedMotion } from 'framer-motion'
import { Bitcoin, EyeOff } from 'lucide-react'
import type { Account } from '@/__shared__/types/models'
import { cn } from '@/__shared__/utils/cn'
import { useI18n } from '@/i18n'
import { spring, variants } from '@/__shared__/motion'
import { useVariantState } from '@/__shared__/motion'
import { useTapMotion } from '@/components/motion'
import { Amount } from './Amount'

/**
 * Account tile on the dashboard. In the reference these are colored 268×50 cards.
 * Here the color stays an account marker (recognizability) but muted: a saturated
 * fill would clash with the glass and hurt amount contrast.
 *
 * Shared layout (MP-02). The tile owns the id `account-hero-<id>` and the
 * account page wears the same one on its headline: the tile is projected into
 * the page (it shrinks to nothing there) while the headline grows out of the
 * place the tile occupied, and back on the way home. That is the documented
 * "shared element transition to another page" motion recipe — the element
 * leaving the screen drives the enter, the arriving element cross-fades.
 * Projecting full `layout` (transform + size + radius), not
 * `layout="position"`: the two shapes differ, and a position-only projection
 * would snap the tile to its new size instead of growing it.
 *
 * The pair is opt-in and router-state driven: the dashboard marks the card it
 * is opening, the page marks its own headline only for that account. So the
 * projection runs for the pair the user actually tapped — not for every card
 * that happens to share a page with an account headline.
 *
 * Everything motion animates here is transform and opacity; colour, padding
 * and text of the tile stay CSS, and the press spring (0.98, its old value)
 * comes from the motion layer. Under reduced motion the tile renders settled
 * and no projection runs.
 */
export interface AccountCardProps {
  account: Account
  className?: string
  /** Open account details: the card becomes a link to /accounts/:id */
  onOpen?: () => void
  /** This card is the one being opened: it drives the shared-layout projection */
  shared?: boolean
}

/** The dashboard side of the account-hero pair. Also read by pages/AccountDetail. */
export const accountHeroId = (id: number | string) => `account-hero-${id}`

function AccountCardImpl({ account, className, onOpen, shared = false }: AccountCardProps) {
  const { t } = useI18n()
  const reduced = useReducedMotion()
  const tap = useTapMotion()
  const { start, animate } = useVariantState()

  /* Inside a Stage the tile already animates as variants.stageItem (fade +
     8 px); passing initial/animate on the same element is how motion hands it
     to the cascade instead of starting it on its own. */
  const sharedProps = shared
    ? { layoutId: accountHeroId(account.id), transition: reduced ? { duration: 0 } : spring.layout }
    : {}

  return (
    <motion.button
      type="button"
      onClick={onOpen}
      {...tap}
      initial={start}
      animate={animate}
      variants={variants.stageItem}
      {...sharedProps}
      className={cn(
        'group relative flex h-[50px] w-full flex-col justify-center overflow-hidden rounded-md border border-stroke-subtle px-3 text-left',
        'bg-surface-1 transition-colors duration-fast ease-out',
        'hover:border-stroke-strong',
        className,
      )}
      aria-label={`${account.name}: ${account.balance} ${account.currency}`}
    >
      <span
        className="absolute inset-y-0 left-0 w-[3px]"
        style={{ backgroundColor: account.tint }}
        aria-hidden="true"
      />
      <span className="flex items-center gap-1.5">
        <span className="truncate text-caption text-fg-secondary">{account.name}</span>
        {account.crypto && (
          <Bitcoin className="size-3 shrink-0 text-fg-tertiary" aria-label={t('accounts.cryptoBadge')} />
        )}
        {account.excluded && (
          <EyeOff className="size-3 shrink-0 text-fg-tertiary" aria-label={t('accounts.excluded')} />
        )}
      </span>
      <Amount value={account.balance} currency={account.currency} tone="neutral" size="sm" className="mt-0.5" />
    </motion.button>
  )
}

/** Account card: re-renders only when the account data changes. */
export const AccountCard = memo(AccountCardImpl)
