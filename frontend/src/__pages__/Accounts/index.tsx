import { useMemo, useState } from 'react'
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion'
import { Archive, Bitcoin, ChevronDown, ChevronUp, EyeOff, MoreHorizontal, Plus, Wallet } from 'lucide-react'
import { useI18n, type TranslationKey } from '@/i18n'
import { cn } from '@/__shared__/utils/cn'
import { useNavigate } from 'react-router-dom'
import { spring } from '@/__shared__/motion'
import { Pressable } from '@/components/motion'
import { rowVariants } from '@/components/records/list-motion'
import type { Account, AccountKind } from '@/__shared__/types/models'
import { useFinanceStore } from '@/store/finance'
import { chipColors } from '@/__shared__/utils/contrast'
import { AccountDialog } from '@/components/accounts/AccountDialog'
import { AppShell } from '@/components/layout/AppShell'
import { Amount } from '@/components/data/Amount'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { EmptyState, SkeletonRows } from '@/components/ui/empty-state'
import { Switch } from '@/components/ui/toggles'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/overlays'

const KIND_ORDER: AccountKind[] = ['checking', 'savings', 'cash', 'credit_card', 'investment']

const KIND_LABEL: Record<AccountKind, TranslationKey> = {
  checking: 'accounts.type.checking',
  savings: 'accounts.type.savings',
  cash: 'accounts.type.cash',
  credit_card: 'accounts.type.credit_card',
  investment: 'accounts.type.investment',
}

/**
 * "Accounts": groups by account type, as in the reference, plus a group total.
 *
 * The group total is converted to the base currency at current rates:
 * balances in different currencies can't be added directly.
 */
export function AccountsPage() {
  const { t } = useI18n()
  const navigate = useNavigate()
  const reduced = Boolean(useReducedMotion())
  const accounts = useFinanceStore((state) => state.accounts)
  const baseCurrency = useFinanceStore((state) => state.baseCurrency)
  const rates = useFinanceStore((state) => state.rates)
  const loading = useFinanceStore((state) => state.loading)
  const reorderAccounts = useFinanceStore((state) => state.reorderAccounts)
  const [showArchived, setShowArchived] = useState(false)
  const [dialogOpen, setDialogOpen] = useState(false)
  const [editing, setEditing] = useState<Account | null>(null)

  // The catalog rate is "how many currency units per 1 base unit", so
  // an account balance is converted to base by dividing by the rate.
  const ratesByCode = useMemo(
    () => new Map(rates.map((rate) => [rate.code, rate.base ? 1 : rate.rate])),
    [rates],
  )
  const toBase = (account: Account) => {
    const rate = ratesByCode.get(account.currency)
    return rate && rate > 0 ? account.balance / rate : 0
  }

  const openCreate = () => {
    setEditing(null)
    setDialogOpen(true)
  }
  const openEdit = (account: Account) => {
    setEditing(account)
    setDialogOpen(true)
  }

  const active = accounts.filter((account) => !account.archived)
  // Edges of the full active list: ↑/↓ are disabled only there, since moves cross groups
  const firstActiveId = active[0]?.id
  const lastActiveId = active[active.length - 1]?.id
  const groups = KIND_ORDER.map((kind) => ({
    kind,
    items: active.filter((account) => account.kind === kind),
  })).filter((group) => group.items.length > 0)
  // The archive is shown only in the main list (the "Archived" toggle), as a separate dimmed section
  const archivedList = showArchived ? accounts.filter((account) => account.archived) : []

  /** Swap the account with its neighbour in the full active list — the order is shared
   * with the dashboard, so moves may cross group boundaries. */
  const move = (account: Account, dir: -1 | 1) => {
    const siblings = accounts.filter((item) => !item.archived)
    const neighbour = siblings[siblings.findIndex((item) => item.id === account.id) + dir]
    if (!neighbour) return
    const ids = accounts.map((item) => item.id)
    const from = ids.indexOf(account.id)
    const to = ids.indexOf(neighbour.id)
    ;[ids[from], ids[to]] = [ids[to], ids[from]]
    void reorderAccounts(ids)
  }

  /** Account row: dimmed — a muted row in the archive section. */
  const renderRow = (account: Account, dimmed: boolean, first: boolean, last = false) => (
    <motion.li
      key={account.id}
      layout="position"
      data-row-id={account.id}
      variants={rowVariants}
      initial="enter"
      animate="center"
      exit="exit"
      transition={{ layout: reduced ? { duration: 0 } : spring.layout }}
      className="[&+li]:border-t [&+li]:border-stroke-subtle"
    >
      {/* The row body is a Pressable: on a touch screen it answers the finger
          with the house press spring, hover stays CSS. The row's own buttons
          (↑/↓/menu) are siblings of it, not children — a press on a button must
          never count as a press on the row, and a button inside a button is
          invalid markup. The body therefore carries no role of its own: it
          opens the account for a mouse, while a screen reader and keyboard keep
          the same entry in the menu ("Open details") as before. */}
      <div
        className={cn(
          'group flex items-center gap-3 rounded-md px-2 py-2.5 transition-colors duration-fast hover:bg-surface-2/70',
          !first && 'border-t border-stroke-subtle',
          dimmed && 'opacity-55',
        )}
      >
        {/* The press target of the row: the leading block is one Pressable — on
            a touch screen it takes the house press spring, a mouse click opens
            the account. It is not in the tab order: the menu keeps the same
            entry ("Open details") for the keyboard and the screen reader. */}
        <Pressable
          type="button"
          pressScale={0.98}
          aria-label={account.name}
          tabIndex={-1}
          onClick={() => navigate(`/accounts/${account.id}`)}
          className="flex min-w-0 flex-1 items-center gap-3 rounded-sm text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-ring)]"
        >
        <span
          className="grid size-8 shrink-0 place-items-center rounded-pill text-caption font-semibold"
          style={(() => {
            const chip = chipColors(account.tint)
            return { backgroundColor: chip.backgroundColor, color: chip.color }
          })()}
          aria-hidden="true"
        >
          {account.name.slice(0, 1)}
        </span>

        <div className="min-w-0 flex-1">
          <p className="flex items-center gap-1.5 truncate text-label font-medium text-fg-primary">
            {account.name}
            {account.crypto && (
              <Bitcoin className="size-3.5 shrink-0 text-fg-tertiary" aria-label={t('accounts.cryptoBadge')} />
            )}
          </p>
          <p className="flex flex-wrap items-center gap-1.5 text-caption text-fg-tertiary">
            {t(KIND_LABEL[account.kind])}
            {account.excluded && (
              <span className="inline-flex items-center gap-1 rounded-xs bg-surface-2 px-1.5 py-0.5">
                <EyeOff className="size-3" aria-hidden="true" />
                {t('accounts.excluded')}
              </span>
            )}
            {account.archived && (
              <span className="inline-flex items-center gap-1 rounded-xs bg-surface-2 px-1.5 py-0.5">
                <Archive className="size-3" aria-hidden="true" />
                {t('accounts.archived')}
              </span>
            )}
          </p>
        </div>

        <Amount value={account.balance} currency={account.currency} size="sm" tone="neutral" />
        </Pressable>

        {!dimmed && (
          <span className="relative hidden items-center sm:flex">
            <Button
              variant="ghost"
              size="icon-sm"
              disabled={first}
              aria-label={t('accounts.moveUp')}
              onClick={() => move(account, -1)}
            >
              <ChevronUp className="size-4" aria-hidden="true" />
            </Button>
            <Button
              variant="ghost"
              size="icon-sm"
              disabled={last}
              aria-label={t('accounts.moveDown')}
              onClick={() => move(account, 1)}
            >
              <ChevronDown className="size-4" aria-hidden="true" />
            </Button>
          </span>
        )}

        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="ghost" size="icon-sm" aria-label={t('accounts.rowMenu')}>
              <MoreHorizontal className="size-4" aria-hidden="true" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="relative">
            <DropdownMenuItem onSelect={() => navigate(`/accounts/${account.id}`)}>
              {t('accounts.openDetails')}
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={() => openEdit(account)}>
              {t('common.edit')}
            </DropdownMenuItem>
            {!dimmed && (
              <>
                <DropdownMenuItem className="sm:hidden" disabled={first} onSelect={() => move(account, -1)}>
                  {t('accounts.moveUp')}
                </DropdownMenuItem>
                <DropdownMenuItem className="sm:hidden" disabled={last} onSelect={() => move(account, 1)}>
                  {t('accounts.moveDown')}
                </DropdownMenuItem>
              </>
            )}
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    </motion.li>
  )

  return (
    <AppShell
      header={
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h1 className="text-title font-semibold tracking-snug text-fg-primary">{t('accounts.title')}</h1>
          <Button
            size="sm"
            className="gap-1.5"
            onClick={openCreate}
          >
            <Plus className="size-4" aria-hidden="true" />
            {t('accounts.add')}
          </Button>
        </div>
      }
    >
      <div className="mb-3 flex flex-wrap items-center gap-3">
        <Switch checked={showArchived} onCheckedChange={setShowArchived} label={t('accounts.showArchived')} />
      </div>


      {/* Loading and empty occupy the same reserved slot as a filled card, so
          switching between them cannot move the page under the card. */}
      {loading && accounts.length === 0 && (
        <Card className="content-card--reserved">
          <p className="sr-only" role="status">
            {t('state.loading')}
          </p>
          <SkeletonRows rows={4} />
        </Card>
      )}

      {!loading && groups.length === 0 && archivedList.length === 0 && (
        <Card className="content-card--reserved">
          <EmptyState
            icon={Wallet}
            title={t('accounts.emptyTitle')}
            hint={t('accounts.emptyHint')}
            role="status"
            action={
              <Button size="sm" className="gap-1.5" onClick={openCreate}>
                <Plus className="size-4" aria-hidden="true" />
                {t('accounts.add')}
              </Button>
            }
          />
        </Card>
      )}

      <div className="space-y-4">
        {groups.map((group) => {
          // Group total in the base currency: balances in different currencies
          // can't be added directly, so each is converted at its rate.
          // Excluded-from-statistics accounts don't contribute to the total.
          const total = group.items.reduce((sum, account) => (account.excluded ? sum : sum + toBase(account)), 0)
          return (
            <Card key={group.kind} className="p-4">
              <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
                <h2 className="text-overline uppercase tracking-wide text-fg-tertiary">
                  {t(KIND_LABEL[group.kind])}
                  <span className="ml-1.5 text-fg-tertiary/70">{group.items.length}</span>
                </h2>
                <Amount value={total} currency={baseCurrency} size="sm" tone="neutral" className="text-fg-secondary" />
              </div>

              <ul className="-mx-2">
                <AnimatePresence initial={false}>
                  {group.items.map((account) =>
                    renderRow(account, false, account.id === firstActiveId, account.id === lastActiveId),
                  )}
                </AnimatePresence>
              </ul>
            </Card>
          )
        })}
      </div>

      {archivedList.length > 0 && (
        <Card className="mt-4">
          <h2 className="mb-3 text-overline uppercase tracking-wide text-fg-tertiary">
            {t('accounts.archived')}
            <span className="ml-1.5 text-fg-tertiary/70">{archivedList.length}</span>
          </h2>
          <ul className="-mx-2">
            <AnimatePresence initial={false}>
              {archivedList.map((account, index) => renderRow(account, true, index === 0))}
            </AnimatePresence>
          </ul>
        </Card>
      )}

      <AccountDialog
        open={dialogOpen}
        onOpenChange={setDialogOpen}
        account={editing}
        onDeleted={() => navigate('/accounts')}
      />
    </AppShell>
  )
}
