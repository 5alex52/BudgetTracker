import { useMemo, useState } from 'react'
import { Check, ChevronDown, Search, Wallet, X } from 'lucide-react'
import { useI18n } from '@/i18n'
import { cn } from '@/__shared__/utils/cn'
import type { Account } from '@/__shared__/types/models'
import type { TranslationKey } from '@/i18n'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/toggles'
import { Input } from '@/components/ui/field'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/overlays'

/**
 * Account filter of the analytics page.
 *
 * Accounts are shown in three groups, because they are three different things to
 * the reader of a report: active accounts, archived ones (kept for history) and
 * accounts excluded from statistics. The last two are still selectable on
 * purpose — a report about an excluded account is exactly what the explicit
 * selection is for, and the server counts it once it is named.
 *
 * The trigger keeps the page header compact: no chips while nothing is chosen
 * ("All accounts" = the default scope, an empty `account_ids`).
 */

type GroupKey = 'active' | 'archived' | 'excluded'

const GROUP_LABELS: Record<GroupKey, TranslationKey> = {
  active: 'analytics.accountsGroupActive',
  archived: 'analytics.accountsGroupArchived',
  excluded: 'analytics.accountsGroupExcluded',
}

const triggerClass = cn(
  'flex h-[34px] max-w-[15rem] items-center gap-2 rounded-sm border border-stroke-control bg-surface-2 px-2.5',
  'text-label font-medium text-fg-primary transition-colors duration-fast',
  'hover:bg-surface-3 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-ring)]',
)

export interface AccountFilterProps {
  accounts: Account[]
  selectedIds: number[]
  onChange: (ids: number[]) => void
  className?: string
}

export function AccountFilter({ accounts, selectedIds, onChange, className }: AccountFilterProps) {
  const { t } = useI18n()
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')

  const groups = useMemo(() => {
    const needle = query.trim().toLowerCase()
    const matches = (account: Account) =>
      !needle ||
      account.name.toLowerCase().includes(needle) ||
      account.currency.toLowerCase().includes(needle)
    const byName = (left: Account, right: Account) => left.name.localeCompare(right.name)
    const visible = accounts.filter(matches)
    const result: Record<GroupKey, Account[]> = {
      active: visible.filter((account) => !account.archived && !account.excluded).sort(byName),
      archived: visible.filter((account) => account.archived).sort(byName),
      excluded: visible.filter((account) => !account.archived && account.excluded).sort(byName),
    }
    return result
  }, [accounts, query])

  const visibleCount = groups.active.length + groups.archived.length + groups.excluded.length

  const toggle = (id: number) =>
    onChange(
      selectedIds.includes(id) ? selectedIds.filter((item) => item !== id) : [...selectedIds, id],
    )

  /** Chips follow the account list: an id that no longer exists is not shown. */
  const selected = useMemo(
    () =>
      selectedIds
        .map((id) => accounts.find((account) => Number(account.id) === id))
        .filter((account): account is Account => Boolean(account)),
    [accounts, selectedIds],
  )

  return (
    <div className={cn('flex flex-wrap items-center gap-1.5', className)}>
      <Popover
        open={open}
        onOpenChange={(next) => {
          setOpen(next)
          if (!next) setQuery('')
        }}
      >
        <PopoverTrigger asChild>
          <button type="button" className={triggerClass}>
            <Wallet className="size-4 shrink-0 text-fg-tertiary" aria-hidden="true" />
            {/* The visible text is the scope; the hidden prefix says what the control is */}
            <span className="truncate">
              <span className="sr-only">{t('analytics.accountsFilter')}: </span>
              {selectedIds.length === 0
                ? t('analytics.accountsAll')
                : t('analytics.accountsSelected', { count: selectedIds.length })}
            </span>
            <ChevronDown className="size-3.5 shrink-0 text-fg-tertiary" aria-hidden="true" />
          </button>
        </PopoverTrigger>

        <PopoverContent className="w-[min(22rem,calc(100vw-1.5rem))] p-2" align="start">
          <Input
            inputSize="sm"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder={t('analytics.accountSearch')}
            aria-label={t('analytics.accountSearch')}
            iconLeft={<Search className="size-4" aria-hidden="true" />}
          />

          <div className="mt-2 max-h-64 overflow-y-auto">
            {/* The default scope: no explicit selection at all */}
            <button
              type="button"
              onClick={() => onChange([])}
              aria-pressed={selectedIds.length === 0}
              className={cn(
                'flex w-full items-center gap-2 rounded-xs px-1.5 py-1.5 text-left text-label transition-colors duration-fast',
                selectedIds.length === 0 ? 'bg-surface-2 text-fg-primary' : 'text-fg-secondary hover:bg-surface-2',
              )}
            >
              <span
                aria-hidden="true"
                className={cn(
                  'grid size-[18px] shrink-0 place-items-center rounded-xs border',
                  selectedIds.length === 0
                    ? 'border-accent bg-accent text-accent-fg'
                    : 'border-stroke-strong bg-surface-2',
                )}
              >
                {selectedIds.length === 0 && <Check className="size-3" strokeWidth={3} />}
              </span>
              <span className="min-w-0 flex-1 truncate">{t('analytics.accountsAll')}</span>
              <span className="shrink-0 text-caption text-fg-tertiary">{accounts.length}</span>
            </button>

            {(['active', 'archived', 'excluded'] as const).map((key) =>
              groups[key].length === 0 ? null : (
                <div key={key} className="mt-1.5">
                  <p className="px-1.5 py-1 text-overline uppercase text-fg-tertiary">
                    {t(GROUP_LABELS[key])}
                    <span className="ml-1.5 text-fg-tertiary">{groups[key].length}</span>
                  </p>
                  {groups[key].map((account) => (
                    <Checkbox
                      key={account.id}
                      checked={selectedIds.includes(Number(account.id))}
                      onCheckedChange={() => toggle(Number(account.id))}
                      className="rounded-xs px-1.5 py-1 hover:bg-surface-2"
                      label={
                        <span className="flex w-full items-center gap-1.5">
                          <span
                            className="size-1.5 shrink-0 rounded-pill"
                            style={{ backgroundColor: account.tint }}
                            aria-hidden="true"
                          />
                          <span className="truncate text-fg-primary">{account.name}</span>
                          <span className="shrink-0 text-caption text-fg-tertiary">{account.currency}</span>
                        </span>
                      }
                    />
                  ))}
                </div>
              ),
            )}

            {visibleCount === 0 && (
              <p className="px-1.5 py-3 text-caption text-fg-tertiary">{t('analytics.accountsNotFound')}</p>
            )}
          </div>

          <div className="mt-2 flex items-start justify-between gap-2 border-t border-stroke-subtle pt-2">
            <p className="min-w-0 text-caption leading-snug text-fg-tertiary">{t('analytics.accountsHint')}</p>
            {selectedIds.length > 0 && (
              <Button variant="ghost" size="sm" className="shrink-0" onClick={() => onChange([])}>
                {t('common.reset')}
              </Button>
            )}
          </div>
        </PopoverContent>
      </Popover>

      {/* Chosen accounts as chips: the header shows the scope without opening the popover */}
      {selected.map((account) => (
        <span
          key={account.id}
          className={cn(
            'inline-flex h-7 max-w-[13rem] items-center gap-1 rounded-pill border border-stroke-subtle bg-surface-2',
            'pl-2 pr-0.5 text-caption text-fg-secondary',
          )}
        >
          <span
            className="size-1.5 shrink-0 rounded-pill"
            style={{ backgroundColor: account.tint }}
            aria-hidden="true"
          />
          <span className="truncate">{account.name}</span>
          <button
            type="button"
            onClick={() => toggle(Number(account.id))}
            aria-label={t('analytics.removeAccount', { name: account.name })}
            className="grid size-5 shrink-0 place-items-center rounded-pill text-fg-tertiary transition-colors duration-fast hover:bg-surface-3 hover:text-fg-primary"
          >
            <X className="size-3" aria-hidden="true" />
          </button>
        </span>
      ))}
    </div>
  )
}
