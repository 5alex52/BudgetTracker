import { Children, isValidElement, useMemo, useRef, useState, type ReactNode } from 'react'
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion'
import { ChevronDown } from 'lucide-react'
import { useI18n } from '@/i18n'
import { cn } from '@/__shared__/utils/cn'
import { useFinanceStore } from '@/store/finance'
import type { TransactionTypeValue } from '@/api/types'
import { Checkbox } from '@/components/ui/toggles'
import { Button } from '@/components/ui/button'
import { AmountRangeFilter } from '@/components/filters/AmountRangeFilter'
import { FilterSelect } from '@/components/ui/overlays'
import { CategoryIcon } from '@/__shared__/utils/category-icon'
import { visibleCategories } from '@/__shared__/utils/categories'
import { duration, EASE_OUT, MAX_STAGGER_ITEMS, STAGGER_CHILDREN } from '@/__shared__/motion'

/** Filters in UI terms: the records page converts them to API parameters. */
export interface RecordFilters {
  accountIds: string[]
  categoryIds: number[]
  tagIds: number[]
  currencies: string[]
  types: TransactionTypeValue[]
  amountMin?: number
  amountMax?: number
}

export const EMPTY_FILTERS: RecordFilters = {
  accountIds: [],
  categoryIds: [],
  tagIds: [],
  currencies: [],
  types: [],
}

/**
 * Records filter panel.
 *
 * The group set is reduced to what the server actually filters: accounts,
 * categories, tags, currencies, record type and amount range. Groups like
 * "confirmation status" from the mockup would be decorative, so they're gone.
 */
export function FilterPanel({
  value,
  onChange,
  onReset,
  className,
}: {
  value: RecordFilters
  onChange: (next: RecordFilters) => void
  onReset?: () => void
  className?: string
}) {
  const { t } = useI18n()
  const accounts = useFinanceStore((state) => state.accounts)
  const categories = useFinanceStore((state) => state.categories)
  const tags = useFinanceStore((state) => state.tags)
  const currencyCodes = useFinanceStore((state) => state.currencyCodes)
  const [currency, setCurrency] = useState('all')
  const [recordType, setRecordType] = useState('all')

  /* Accounts that no longer take part in the usual flow — excluded from statistics
     and archived ones — stay selectable (their records are still there) but are
     listed after the active ones and under their own caption, so nobody reads them
     as part of the working set. */
  const accountGroups = useMemo(
    () =>
      [
        {
          key: 'active',
          label: '',
          items: accounts.filter((account) => !account.archived && !account.excluded),
        },
        {
          key: 'excluded',
          label: t('analytics.accountsGroupExcluded'),
          items: accounts.filter((account) => !account.archived && account.excluded),
        },
        {
          key: 'archived',
          label: t('analytics.accountsGroupArchived'),
          items: accounts.filter((account) => account.archived),
        },
      ].filter((group) => group.items.length > 0),
    [accounts, t],
  )

  /* The same rule the record form follows: a category hidden from the pickers is
     not offered here either, and hiding a parent hides its whole branch. Records
     already filed under a hidden category stay in reports — this list is only
     about what a person chooses to filter by. */
  const filterCategories = useMemo(() => visibleCategories(categories), [categories])

  const toggleAccount = (id: string) =>
    onChange({
      ...value,
      accountIds: value.accountIds.includes(id)
        ? value.accountIds.filter((item) => item !== id)
        : [...value.accountIds, id],
    })

  const toggleCategory = (id: number) =>
    onChange({
      ...value,
      categoryIds: value.categoryIds.includes(id)
        ? value.categoryIds.filter((item) => item !== id)
        : [...value.categoryIds, id],
    })

  const toggleTag = (id: number) =>
    onChange({
      ...value,
      tagIds: value.tagIds.includes(id)
        ? value.tagIds.filter((item) => item !== id)
        : [...value.tagIds, id],
    })

  const reset = () => {
    setCurrency('all')
    setRecordType('all')
    onChange(EMPTY_FILTERS)
    onReset?.()
  }

  const groups = [
    {
      id: 'accounts',
      title: t('filters.accounts'),
      content: (
        <div className="max-h-44 space-y-2.5 overflow-y-auto pr-1">
          {accounts.length === 0 && <p className="text-caption text-fg-tertiary">{t('state.empty')}</p>}
          {accountGroups.map((group) => (
            <div key={group.key} className="space-y-2.5">
              {group.label && (
                <p className="pt-1 text-overline uppercase tracking-wide text-fg-tertiary">{group.label}</p>
              )}
              {group.items.map((account) => (
                <Checkbox
                  key={account.id}
                  checked={value.accountIds.includes(account.id)}
                  onCheckedChange={() => toggleAccount(account.id)}
                  label={
                    <span className="flex items-center gap-1.5">
                      <span
                        className="size-1.5 rounded-full"
                        style={{ backgroundColor: account.tint }}
                        aria-hidden="true"
                      />
                      {account.name}
                    </span>
                  }
                />
              ))}
            </div>
          ))}
        </div>
      ),
    },
    {
      id: 'categories',
      title: t('filters.categories'),
      content: (
        <div className="max-h-44 space-y-2.5 overflow-y-auto pr-1">
          {filterCategories.length === 0 && <p className="text-caption text-fg-tertiary">{t('state.empty')}</p>}
          {filterCategories.map((category) => (
            <Checkbox
              key={category.id}
              checked={value.categoryIds.includes(category.id)}
              onCheckedChange={() => toggleCategory(category.id)}
              label={
                <span className="flex items-center gap-1.5">
                  <CategoryIcon name={category.icon} className="size-3.5" />
                  <span className={cn(category.parentId !== null && 'pl-2 text-fg-secondary')}>
                    {category.name}
                  </span>
                </span>
              }
            />
          ))}
        </div>
      ),
    },
    {
      id: 'tags',
      title: t('filters.tags'),
      content: (
        <div className="max-h-40 space-y-2.5 overflow-y-auto pr-1">
          {tags.length === 0 && <p className="text-caption text-fg-tertiary">{t('state.empty')}</p>}
          {tags.map((tag) => (
            <Checkbox
              key={tag.id}
              checked={value.tagIds.includes(tag.id)}
              onCheckedChange={() => toggleTag(tag.id)}
              label={
                <span className="flex items-center gap-1.5">
                  <span
                    className="size-2 rounded-full"
                    style={{ backgroundColor: tag.color }}
                    aria-hidden="true"
                  />
                  {tag.name}
                  <span className="text-fg-tertiary">{tag.transactions_count}</span>
                </span>
              }
            />
          ))}
        </div>
      ),
    },
    {
      id: 'currencies',
      title: t('filters.currencies'),
      content: (
        <FilterSelect
          ariaLabel={t('filters.currencies')}
          value={currency}
          onValueChange={(next) => {
            setCurrency(next)
            onChange({ ...value, currencies: next === 'all' ? [] : [next] })
          }}
          options={[
            { value: 'all', label: t('filters.allCurrencies') },
            ...currencyCodes().map((code) => ({ value: code, label: code })),
          ]}
        />
      ),
    },
    {
      id: 'types',
      title: t('filters.recordTypes'),
      content: (
        <FilterSelect
          ariaLabel={t('filters.recordTypes')}
          value={recordType}
          onValueChange={(next) => {
            setRecordType(next)
            onChange({
              ...value,
              types: next === 'all' ? [] : [next as TransactionTypeValue],
            })
          }}
          options={[
            { value: 'all', label: t('filters.allRecordTypes') },
            { value: 'income', label: t('recordForm.income') },
            { value: 'expense', label: t('recordForm.expense') },
            { value: 'transfer', label: t('recordForm.transfer') },
          ]}
        />
      ),
    },
    {
      id: 'amount',
      title: t('filters.amountRange'),
      content: (
        <AmountRangeFilter
          min={value.amountMin}
          max={value.amountMax}
          /* Narrowed to one currency — the fields can say which one they are in */
          currency={value.currencies.length === 1 ? value.currencies[0] : undefined}
          onChange={(amountMin, amountMax) => onChange({ ...value, amountMin, amountMax })}
        />
      ),
    },
  ]

  /* How much is chosen in each group: a collapsed group still tells what it holds,
     otherwise collapsing would hide the active filter. */
  const badges: Record<string, number> = {
    accounts: value.accountIds.length,
    categories: value.categoryIds.length,
    tags: value.tagIds.length,
    currencies: value.currencies.length,
    types: value.types.length,
    amount: value.amountMin !== undefined || value.amountMax !== undefined ? 1 : 0,
  }

  return (
    <div className={cn('content-card flex flex-col gap-4 p-4', className)}>
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-label font-semibold text-fg-primary">{t('filters.title')}</h2>
        <Button variant="ghost" size="sm" className="text-caption" onClick={reset}>
          {t('filters.reset')}
        </Button>
      </div>

      {groups.map((group) => (
        <FilterGroup
          key={group.id}
          title={group.title}
          badge={badges[group.id]}
          /* Accounts stay open — the most used filter. The rest start folded so
             the whole menu is on screen at once instead of ending below the fold. */
          defaultOpen={group.id === 'accounts'}
        >
          {group.content}
        </FilterGroup>
      ))}
    </div>
  )
}

/**
 * Filter group: collapsible, folded by default so the whole menu fits the screen.
 *
 * The body unfolds through AnimatePresence, and its rows enter in a cascade
 * (40 ms apart, at most MAX_STAGGER_ITEMS then in place) — so opening a group
 * reads as the list unrolling rather than snapping open. The chevron turns on
 * the same beat. The rows are a wrapper layer only: the checkbox context,
 * labels and hit areas are untouched, and the animation ends before any pointer
 * event can land on a half-transparent row.
 */
function FilterGroup({
  title,
  badge = 0,
  defaultOpen = false,
  children,
}: {
  title: string
  /** Selected options inside the group, shown while it is folded */
  badge?: number
  defaultOpen?: boolean
  children: ReactNode
}) {
  const [open, setOpen] = useState(defaultOpen)
  const reduced = useReducedMotion()
  const groupRef = useRef<HTMLDivElement>(null)

  const toggle = () => {
    const next = !open
    setOpen(next)
    if (!next) return
    /* The body is still collapsed at this instant, so the group has to be
       measured after it unfolds: a group at the bottom of the panel would
       otherwise open half under the fold — header visible, controls gone. */
    const wait = duration(reduced ? 'overlayIn' : 'base', Boolean(reduced)) * 1000
    window.setTimeout(
      () => groupRef.current?.scrollIntoView({ block: 'nearest', behavior: reduced ? 'auto' : 'smooth' }),
      wait,
    )
  }

  /* One wrapper per direct child that is not the "empty" caption: a group with
     no options renders its paragraph in place, it does not cascade. */
  const rows = Children.toArray(children).filter(isValidElement)

  return (
    <div ref={groupRef} className="border-t border-stroke-subtle pt-3 first-of-type:border-0 first-of-type:pt-0">
      <button
        type="button"
        onClick={toggle}
        aria-expanded={open}
        /* The header is a full-width button: it confirms the hover and the
           press, and the negative margin keeps the tinted hit area from
           shifting the label out of the group's left edge. */
        className={cn(
          'flex w-full items-center justify-between gap-2 rounded-sm -mx-1 px-1 py-1 text-left',
          'transition-[color,transform] duration-fast ease-out hover:text-fg-secondary',
          'active:scale-[.99] focus-visible:outline-none focus-visible:ring-2',
          'focus-visible:ring-[var(--accent-ring)] focus-visible:ring-offset-2',
          'focus-visible:ring-offset-[var(--surface-1)]',
        )}
      >
        <span className="flex min-w-0 items-center gap-1.5 text-caption font-medium uppercase tracking-wide text-fg-tertiary">
          {title}
          {badge > 0 && (
            <span className="rounded-full bg-accent-soft px-1.5 py-px text-caption text-accent-on-soft">{badge}</span>
          )}
        </span>
        <ChevronDown
          className={cn(
            'size-3.5 shrink-0 text-fg-tertiary transition-transform duration-fast',
            open && 'rotate-180',
          )}
          aria-hidden="true"
        />
      </button>
      <AnimatePresence initial={false}>
        {open && (
          <motion.div
            key="body"
            className="mt-2.5 overflow-hidden"
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: 'auto', opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={{ duration: duration(reduced ? 'overlayIn' : 'base', Boolean(reduced)), ease: EASE_OUT }}
          >
            {rows.map((row, index) => (
              <motion.div
                key={isValidElement(row) && row.key !== null ? row.key : index}
                initial={reduced ? false : { opacity: 0, y: 4 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{
                  duration: duration(reduced ? 'overlayIn' : 'base', Boolean(reduced)),
                  ease: EASE_OUT,
                  /* the whole block is already busy unfolding — a short
                     cascade inside it, capped, then the rest settle in place */
                  delay: reduced || index >= MAX_STAGGER_ITEMS ? 0 : index * STAGGER_CHILDREN,
                }}
              >
                {row}
              </motion.div>
            ))}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  )
}
