import { useEffect, useMemo, useState } from 'react'
import { Eye, EyeOff, Plus, Trash2 } from 'lucide-react'
import { useI18n } from '@/i18n'
import { cn } from '@/__shared__/utils/cn'
import type { Category } from '@/__shared__/types/models'
import { ApiError } from '@/api'
import { useFinanceStore } from '@/store/finance'
import { SettingsLayout } from '@/components/settings/SettingsLayout'
import { readableOnTint } from '@/__shared__/utils/contrast'
import { useTheme } from '@/hooks/useTheme'
import { Card } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Field, Input } from '@/components/ui/field'
import { SegmentedControl, Switch } from '@/components/ui/toggles'
import { Dialog, DialogContent } from '@/components/ui/dialogs'
import { useToast } from '@/components/ui/toast'
import { CategoryIcon } from '@/__shared__/utils/category-icon'

/** Palette for picking a category color. */
const PALETTE = [
  '#e0913c',
  '#e06fa0',
  '#3aa76d',
  '#2ba7d6',
  '#d94b4b',
  '#8b6fd6',
  '#c26bd6',
  '#5b8fd6',
  // Extra shades: warm sand, lime, turquoise, graphite
  '#c9a227',
  '#7cb342',
  '#009688',
  '#607d8b',
]

/** Icons that `CategoryIcon` can render. */
const ICONS = [
  'utensils',
  'theater',
  'shopping-bag',
  'shopping-cart',
  'bus',
  'house',
  'book',
  'chef-hat',
  'gift',
  'landmark',
  'chart-line',
  'box',
  'wallet',
  'cash',
  'scale',
  'coffee',
  'car',
  'fuel',
  'shirt',
  'smartphone',
  'dumbbell',
  'plane',
  'heart',
  'baby',
  'paw-print',
  'graduation-cap',
  'music',
  'gamepad-2',
  'hospital',
  'pill',
  'hammer',
  'wrench',
  'briefcase',
  'laptop',
  'percent',
  'piggy-bank',
  'receipt',
  'credit-card',
  'banknote',
  'ticket',
  'sparkles',
  'leaf',
  // Second extended set: household, devices, legal, misc
  'wine',
  'smile',
  'pencil',
  'gem',
  'shield',
  'bell',
  'zap',
  'key',
  'square-parking',
  'tv',
  'palette',
  'stethoscope',
  'mail',
  'monitor',
  'wifi',
  'phone',
  'gavel',
  'building-2',
  'rotate-ccw',
  'tag',
]

/**
 * "Settings → Categories".
 *
 * Parent categories on the left, subcategories of the selected one on the right.
 * Everything is written to the server immediately: create, rename, color, icon, hide, delete.
 * "Spending character" from the mockup was dropped: the category data model
 * has no such field. "Hidden from picker" is a real flag: the category stays in
 * reports and old records but is no longer offered by the record form and templates.
 */
export function SettingsCategoriesPage() {
  const { t } = useI18n()
  const { isDark } = useTheme()
  const { toast } = useToast()

  const tree = useFinanceStore((state) => state.tree)
  const createCategory = useFinanceStore((state) => state.createCategory)
  const updateCategory = useFinanceStore((state) => state.updateCategory)
  const deleteCategory = useFinanceStore((state) => state.deleteCategory)

  const parents = tree
  const [activeParent, setActiveParent] = useState<number | null>(null)
  const [draft, setDraft] = useState<Category | null>(null)
  const [creating, setCreating] = useState(false)
  const [pending, setPending] = useState(false)
  const [togglingId, setTogglingId] = useState<number | null>(null)

  /* The tree arrives asynchronously: keep the selection valid on first load */
  useEffect(() => {
    if (activeParent === null && parents[0]) setActiveParent(parents[0].id)
  }, [parents, activeParent])

  const parent = useMemo(() => parents.find((item) => item.id === activeParent), [parents, activeParent])
  const rows = parent?.children ?? []
  const childCount = (category: Category) => category.children?.length ?? 0

  const openCreate = (parentId: number | null) => {
    setCreating(true)
    setDraft({
      id: 0,
      name: '',
      icon: parentId === null ? ICONS[0] : (parent?.icon ?? ICONS[0]),
      color: parentId === null ? PALETTE[0] : (parent?.color ?? PALETTE[0]),
      type: parentId === null ? 'expense' : (parent?.type ?? 'expense'),
      parentId,
      hidden: false,
      transactionsCount: 0,
      children: [],
    })
  }

  const openEdit = (category: Category) => {
    setCreating(false)
    setDraft({ ...category })
  }

  const save = async () => {
    if (!draft || !draft.name.trim()) return
    setPending(true)
    try {
      if (creating) {
        const created = await createCategory({
          name: draft.name.trim(),
          type: draft.type,
          parent_id: draft.parentId ?? null,
          icon: draft.icon,
          color: draft.color,
          is_hidden: Boolean(draft.hidden),
        })
        // Open the root right away so it can be filled with subcategories
        if (draft.parentId === null) setActiveParent(created.id)
        toast({ title: t('settings.categories.saved'), description: draft.name, tone: 'success' })
      } else {
        await updateCategory(draft.id, {
          name: draft.name.trim(),
          icon: draft.icon,
          color: draft.color,
          is_hidden: Boolean(draft.hidden),
        })
        toast({ title: t('state.saved'), description: draft.name, tone: 'success' })
      }
      setDraft(null)
      setCreating(false)
    } catch (caught) {
      toast({
        title: t('common.error'),
        description: caught instanceof ApiError ? caught.detail : String(caught),
        tone: 'error',
      })
    } finally {
      setPending(false)
    }
  }

  const destroy = async (category: Category) => {
    setPending(true)
    try {
      await deleteCategory(category.id)
      toast({ title: t('state.deleted'), description: category.name, tone: 'info' })
      setDraft(null)
    } catch (caught) {
      toast({
        title: t('common.error'),
        description: caught instanceof ApiError ? caught.detail : String(caught),
        tone: 'error',
      })
    } finally {
      setPending(false)
    }
  }

  /**
   * Flip "hidden from picker" straight from the list: the eye is always on the
   * row, so hiding no longer means opening the edit dialog first. The crossed
   * eye keeps its meaning — the category is out of the record form and templates.
   */
  const toggleHidden = async (category: Category) => {
    if (togglingId !== null) return
    setTogglingId(category.id)
    try {
      await updateCategory(category.id, { is_hidden: !category.hidden })
    } catch (caught) {
      toast({
        title: t('common.error'),
        description: caught instanceof ApiError ? caught.detail : String(caught),
        tone: 'error',
      })
    } finally {
      setTogglingId(null)
    }
  }

  /** The always-present eye button: quiet when visible, struck through when hidden. */
  const hiddenToggle = (category: Category) => {
    const hidden = Boolean(category.hidden)
    const label = hidden ? t('settings.categories.show') : t('settings.categories.hide')
    return (
      <Button
        variant="ghost"
        size="icon-sm"
        className={cn('shrink-0', hidden ? 'text-fg-secondary' : 'text-fg-tertiary')}
        aria-pressed={hidden}
        aria-label={label}
        title={label}
        disabled={togglingId !== null}
        onClick={() => void toggleHidden(category)}
      >
        {hidden ? (
          <EyeOff className="size-4" aria-hidden="true" />
        ) : (
          <Eye className="size-4" aria-hidden="true" />
        )}
      </Button>
    )
  }

  return (
    <SettingsLayout
      title={t('settings.categories')}
      subtitle={parent?.name ?? t('state.loading')}
      actions={
        <div className="flex flex-wrap gap-2">
          <Button variant="subtle" className="gap-1.5" onClick={() => openCreate(null)}>
            <Plus className="size-4" aria-hidden="true" />
            {t('settings.categories.addParent')}
          </Button>
          <Button className="gap-1.5" onClick={() => openCreate(parent?.id ?? null)} disabled={!parent}>
            <Plus className="size-4" aria-hidden="true" />
            {t('settings.categories.addSub')}
          </Button>
        </div>
      }
    >
      <div className="grid gap-4 md:grid-cols-[260px_1fr]">
        {/* Parent categories */}
        <Card className="h-fit p-2">
          {parents.length === 0 && (
            <p className="px-2 py-4 text-caption text-fg-tertiary">{t('state.empty')}</p>
          )}
          <ul>
            {parents.map((item) => (
              <li key={item.id}>
                <div
                  className={cn(
                    'flex items-center rounded-sm transition-colors duration-fast',
                    activeParent === item.id
                      ? 'bg-accent/12 text-accent'
                      : 'text-fg-secondary hover:bg-surface-2 hover:text-fg-primary',
                  )}
                >
                  <button
                    type="button"
                    onClick={() => setActiveParent(item.id)}
                    aria-pressed={activeParent === item.id}
                    className={cn(
                      'flex min-w-0 flex-1 items-center gap-2 py-1.5 pl-2 pr-1 text-left text-label',
                      activeParent === item.id && 'font-medium',
                    )}
                  >
                    <span
                      className="grid size-6 shrink-0 place-items-center rounded-pill"
                      style={{
                        backgroundColor: `${item.color}22`,
                        color: readableOnTint(item.color, { dark: isDark, threshold: 3 }),
                      }}
                    >
                      <CategoryIcon name={item.icon} className="size-3.5" />
                    </span>
                    <span className="min-w-0 flex-1 truncate">{item.name}</span>
                    <span className="text-caption text-fg-tertiary">
                      {childCount(item) || (item.transactionsCount ?? 0)}
                    </span>
                  </button>
                  {hiddenToggle(item)}
                </div>
              </li>
            ))}
          </ul>
        </Card>

        {/* Subcategories of the selected parent */}
        <Card className="overflow-hidden p-0">
          <div className="flex items-center justify-between gap-2 border-b border-stroke-subtle px-4 py-2.5">
            <h2 className="text-label font-semibold text-fg-primary">
              {t('settings.categories.subcategories')}
            </h2>
            {parent && (
              <Button variant="ghost" size="sm" className="text-caption" onClick={() => openEdit(parent)}>
                {t('common.edit')}
              </Button>
            )}
          </div>

          {parent?.hidden && (
            <p className="border-b border-stroke-subtle bg-surface-2/40 px-4 py-2 text-caption text-fg-tertiary">
              {t('settings.categories.parentHiddenHint')}
            </p>
          )}

          {rows.length === 0 && (
            <p className="px-4 py-8 text-center text-label text-fg-tertiary">
              {t('settings.categories.empty')}
            </p>
          )}

          <ul>
            {rows.map((item, index) => (
              <li
                key={item.id}
                className={cn(
                  'flex items-center gap-3 px-4 py-2.5 transition-colors duration-fast hover:bg-surface-2/70',
                  index > 0 && 'border-t border-stroke-subtle',
                )}
              >
                <span
                  className="grid size-8 shrink-0 place-items-center rounded-pill"
                  style={{
                    backgroundColor: `${item.color}22`,
                    color: readableOnTint(item.color, { dark: isDark, threshold: 3 }),
                  }}
                >
                  <CategoryIcon name={item.icon} className="size-4" />
                </span>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-label font-medium text-fg-primary">{item.name}</p>
                  <p className="truncate text-caption text-fg-tertiary">
                    {t('records.found', { count: item.transactionsCount ?? 0 })}
                  </p>
                </div>
                {hiddenToggle(item)}
                <Button
                  variant="ghost"
                  size="sm"
                  className="text-caption text-accent"
                  onClick={() => openEdit(item)}
                >
                  {t('common.edit')}
                </Button>
              </li>
            ))}
          </ul>
        </Card>
      </div>

      <Dialog open={Boolean(draft)} onOpenChange={(next) => !next && setDraft(null)}>
        <DialogContent
          title={
            creating
              ? draft?.parentId === null
                ? t('settings.categories.addParent')
                : t('settings.categories.addSub')
              : t('common.edit')
          }
          description={draft?.parentId === null ? undefined : parent?.name}
          footer={
            <div className="flex flex-wrap items-center justify-between gap-2">
              {!creating && draft ? (
                <Button
                  variant="ghost"
                  className="gap-1.5 text-[var(--negative)]"
                  disabled={pending}
                  onClick={() => void destroy(draft)}
                >
                  <Trash2 className="size-4" aria-hidden="true" />
                  {t('common.delete')}
                </Button>
              ) : (
                <span />
              )}
              <div className="flex gap-2">
                <Button variant="subtle" onClick={() => setDraft(null)}>
                  {t('common.cancel')}
                </Button>
                <Button onClick={() => void save()} disabled={!draft?.name.trim() || pending}>
                  {pending ? t('state.saving') : t('common.save')}
                </Button>
              </div>
            </div>
          }
        >
          {draft && (
            <div className="space-y-4">
              <Field label={t('settings.categories.name')}>
                <Input
                  value={draft.name}
                  onChange={(event) => setDraft({ ...draft, name: event.target.value })}
                  aria-label={t('settings.categories.name')}
                  autoFocus
                />
              </Field>

              {creating && (
                <Field label={t('recordForm.type')}>
                  <SegmentedControl
                    aria-label={t('recordForm.type')}
                    value={draft.type}
                    onValueChange={(value) => setDraft({ ...draft, type: value as Category['type'] })}
                    items={[
                      { value: 'expense', label: t('recordForm.expense') },
                      { value: 'income', label: t('recordForm.income') },
                    ]}
                  />
                </Field>
              )}

              <div className="rounded-md bg-surface-2/60 p-3">
                <Switch
                  checked={Boolean(draft.hidden)}
                  onCheckedChange={(next) => setDraft({ ...draft, hidden: next })}
                  label={
                    <span className="flex items-center gap-1.5">
                      <EyeOff className="size-3.5 text-fg-tertiary" aria-hidden="true" />
                      {t('settings.categories.hidden')}
                    </span>
                  }
                />
                <p className="mt-1.5 pl-10 text-caption text-fg-tertiary">
                  {t('settings.categories.hiddenHint')}
                </p>
              </div>

              <div>
                <p className="mb-2 text-label font-medium text-fg-primary">
                  {t('settings.categories.color')}
                </p>
                <div className="flex flex-wrap gap-2">
                  {PALETTE.map((color) => (
                    <button
                      key={color}
                      type="button"
                      onClick={() => setDraft({ ...draft, color })}
                      aria-label={color}
                      aria-pressed={draft.color === color}
                      className={cn(
                        'size-6 rounded-pill border-2 transition-transform',
                        draft.color === color
                          ? 'scale-110 border-fg-primary'
                          : 'border-transparent hover:scale-105',
                      )}
                      style={{ backgroundColor: color }}
                    />
                  ))}
                </div>
              </div>

              <div>
                <p className="mb-2 text-label font-medium text-fg-primary">
                  {t('settings.categories.icon')}
                </p>
                <div className="flex flex-wrap gap-1.5">
                  {ICONS.map((icon) => (
                    <button
                      key={icon}
                      type="button"
                      onClick={() => setDraft({ ...draft, icon })}
                      aria-label={icon}
                      aria-pressed={draft.icon === icon}
                      className={cn(
                        'grid size-8 place-items-center rounded-sm border transition-colors',
                        draft.icon === icon
                          ? 'border-accent bg-accent-soft text-accent-on-soft'
                          : 'border-stroke-subtle text-fg-secondary hover:border-stroke-strong',
                      )}
                    >
                      <CategoryIcon name={icon} className="size-4" />
                    </button>
                  ))}
                </div>
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </SettingsLayout>
  )
}
