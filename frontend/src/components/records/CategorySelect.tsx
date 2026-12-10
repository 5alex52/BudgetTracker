import { useEffect, useMemo, useState } from 'react'
import { Check, ChevronRight, ChevronsUpDown, LayoutGrid } from 'lucide-react'
import { useI18n, type TranslationKey } from '@/i18n'
import { cn } from '@/__shared__/utils/cn'
import type { Category } from '@/__shared__/types/models'
import { CategoryIcon } from '@/__shared__/utils/category-icon'
import { readableOnTint } from '@/__shared__/utils/contrast'
import { useTheme } from '@/hooks/useTheme'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/overlays'

export interface CategorySelectProps {
  /** Categories the picker may offer: record type and visibility already resolved */
  categories: Category[]
  /** Selected category id as a string ('' when nothing is chosen yet) */
  value: string
  onValueChange: (value: string) => void
  ariaLabel: string
  invalid?: boolean
}

/** Russian needs three plural forms, English one — five keys, one word. */
function pluralForm(locale: string, count: number): 'one' | 'few' | 'many' {
  if (locale !== 'ru') return count === 1 ? 'one' : 'many'
  const mod10 = count % 10
  const mod100 = count % 100
  if (mod10 === 1 && mod100 !== 11) return 'one'
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) return 'few'
  return 'many'
}

/**
 * Category field: a compact control the height of the inputs around it, the
 * tree itself in a popover.
 *
 * The popup lists parents only and every parent says how many subcategories it
 * holds. An older version put the parent name in a group header *and* in the
 * first row of that group, so a parent was indistinguishable from its children;
 * here the parent is a row like the others, but it is the only one with a chevron
 * and a count under its name.
 */
export function CategorySelect({
  categories,
  value,
  onValueChange,
  ariaLabel,
  invalid = false,
}: CategorySelectProps) {
  const { t, locale } = useI18n()
  const { isDark } = useTheme()
  const [open, setOpen] = useState(false)
  const [expanded, setExpanded] = useState<Set<number>>(() => new Set())

  const byId = useMemo(() => new Map(categories.map((category) => [category.id, category])), [categories])

  /* The list is built from parents only. A category whose parent is missing is
     shown as a root of its own rather than silently dropped. */
  const groups = useMemo(
    () =>
      categories
        .filter((category) => category.parentId === null || !byId.has(category.parentId))
        .map((parent) => ({
          parent,
          children: categories.filter((category) => category.parentId === parent.id),
        })),
    [categories, byId],
  )

  const selectedId = Number(value) || null
  const selected = selectedId === null ? undefined : byId.get(selectedId)
  const selectedParent = selected?.parentId != null ? byId.get(selected.parentId) : undefined

  /* An edited record may sit on a subcategory: open the branch that holds it so
     the checked row is on screen the moment the popup appears. */
  useEffect(() => {
    if (!open || selectedId === null) return
    const parentId = byId.get(selectedId)?.parentId
    if (parentId == null) return
    setExpanded((prev) => (prev.has(parentId) ? prev : new Set(prev).add(parentId)))
  }, [open, selectedId, byId])

  const toggleBranch = (parentId: number) =>
    setExpanded((prev) => {
      const next = new Set(prev)
      if (next.has(parentId)) next.delete(parentId)
      else next.add(parentId)
      return next
    })

  const pick = (id: number) => {
    onValueChange(String(id))
    setOpen(false)
  }

  const tint = (category: Category, size: 'sm' | 'md') => (
    <span
      className={cn('grid shrink-0 place-items-center rounded-pill', size === 'sm' ? 'size-[18px]' : 'size-6')}
      style={{
        backgroundColor: `${category.color}22`,
        color: readableOnTint(category.color, { dark: isDark, threshold: 3 }),
      }}
      aria-hidden="true"
    >
      <CategoryIcon name={category.icon} className={size === 'sm' ? 'size-2.5' : 'size-3.5'} />
    </span>
  )

  const subcategoryCount = (count: number) =>
    t(`recordForm.subcategories_${pluralForm(locale, count)}` as TranslationKey, { n: count })

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          type="button"
          aria-label={ariaLabel}
          aria-expanded={open}
          className={cn(
            // the same control height as the selects and inputs around it
            'flex h-[34px] w-full items-center justify-between gap-2 rounded-sm border border-stroke-control bg-surface-2 px-2.5 text-label',
            'transition-colors duration-fast ease-out hover:bg-surface-3/60',
            invalid && 'border-negative',
          )}
        >
          <span className="flex min-w-0 items-center gap-2">
            {selected ? (
              tint(selected, 'sm')
            ) : (
              <LayoutGrid className="size-3.5 shrink-0 text-fg-tertiary" aria-hidden="true" />
            )}
            {selected ? (
              // a subcategory named alone would hide the branch it belongs to
              selectedParent ? (
                <span className="flex min-w-0 items-center gap-1">
                  <span className="max-w-[45%] shrink truncate text-fg-tertiary">
                    {selectedParent.name}
                  </span>
                  <span className="shrink-0 text-fg-tertiary" aria-hidden="true">
                    ·
                  </span>
                  <span className="truncate">{selected.name}</span>
                </span>
              ) : (
                <span className="truncate">{selected.name}</span>
              )
            ) : (
              <span className="truncate text-fg-tertiary">{t('recordForm.choose')}</span>
            )}
          </span>
          <ChevronsUpDown className="size-3.5 shrink-0 text-fg-tertiary" aria-hidden="true" />
        </button>
      </PopoverTrigger>

      <PopoverContent
        align="start"
        sideOffset={6}
        // the dialog behind is glass already: a second translucent layer over it
        // would let the form text read through the list, so this panel is opaque
        className="glass--opaque max-h-[min(22rem,55vh)] w-[var(--radix-popover-trigger-width)] min-w-56 overflow-y-auto p-1"
      >
        {groups.length === 0 && (
          <p className="px-2 py-3 text-caption text-fg-tertiary">{t('state.empty')}</p>
        )}

        <ul className="grid gap-0.5">
          {groups.map(({ parent, children }) => {
            const branchOpen = expanded.has(parent.id)
            const parentSelected = selectedId === parent.id
            /* Collapsed branch: keep saying which subcategory is chosen, otherwise
               the selection would be invisible the moment the arrow is pressed. */
            const chosenChild =
              branchOpen || parentSelected ? undefined : children.find((child) => child.id === selectedId)
            const branchId = `category-branch-${parent.id}`

            return (
              <li key={parent.id}>
                <div className={cn('flex items-stretch rounded-xs', parentSelected && 'bg-accent/12')}>
                  <button
                    type="button"
                    onClick={() => pick(parent.id)}
                    aria-pressed={parentSelected}
                    className={cn(
                      'flex min-w-0 flex-1 items-center gap-2 rounded-xs px-2 py-1.5 text-left text-label transition-colors duration-fast ease-out',
                      parentSelected
                        ? 'font-medium text-accent'
                        : 'text-fg-primary hover:bg-surface-2',
                    )}
                  >
                    {tint(parent, 'md')}
                    <span className="min-w-0 flex-1">
                      <span className="flex items-center gap-1.5">
                        <span className="truncate">{parent.name}</span>
                        {parentSelected && (
                          <Check className="size-3.5 shrink-0" aria-hidden="true" />
                        )}
                      </span>
                      {(chosenChild || children.length > 0) && (
                        <span className="block truncate text-caption font-normal text-fg-tertiary">
                          {chosenChild ? chosenChild.name : subcategoryCount(children.length)}
                        </span>
                      )}
                    </span>
                  </button>

                  {children.length > 0 && (
                    <button
                      type="button"
                      onClick={() => toggleBranch(parent.id)}
                      aria-expanded={branchOpen}
                      aria-controls={branchId}
                      aria-label={t('recordForm.subcategoriesToggle', { name: parent.name })}
                      title={t('recordForm.subcategoriesToggle', { name: parent.name })}
                      className="my-1 mr-0.5 flex w-7 shrink-0 items-center justify-center rounded-xs text-fg-tertiary transition-colors duration-fast ease-out hover:bg-surface-2 hover:text-fg-primary"
                    >
                      <ChevronRight
                        className={cn(
                          'size-3.5 transition-transform duration-fast ease-out motion-reduce:transition-none',
                          branchOpen && 'rotate-90',
                        )}
                        aria-hidden="true"
                      />
                    </button>
                  )}
                </div>

                {branchOpen && children.length > 0 && (
                  <ul
                    id={branchId}
                    className="mb-1 ml-3 mt-0.5 grid gap-0.5 border-l border-stroke-subtle pl-2"
                  >
                    {children.map((child) => {
                      const childSelected = selectedId === child.id
                      return (
                        <li key={child.id}>
                          <button
                            type="button"
                            onClick={() => pick(child.id)}
                            aria-pressed={childSelected}
                            className={cn(
                              'flex w-full items-center gap-2 rounded-xs px-2 py-1.5 text-left text-label transition-colors duration-fast ease-out',
                              childSelected
                                ? 'bg-accent/12 font-medium text-accent'
                                : 'text-fg-secondary hover:bg-surface-2 hover:text-fg-primary',
                            )}
                          >
                            <span
                              className="size-1.5 shrink-0 rounded-pill"
                              style={{ backgroundColor: child.color }}
                              aria-hidden="true"
                            />
                            <span className="min-w-0 flex-1 truncate">{child.name}</span>
                            {childSelected && (
                              <Check className="size-3.5 shrink-0" aria-hidden="true" />
                            )}
                          </button>
                        </li>
                      )
                    })}
                  </ul>
                )}
              </li>
            )
          })}
        </ul>
      </PopoverContent>
    </Popover>
  )
}
