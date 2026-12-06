/**
 * The "hidden from picker" category flag.
 *
 * A hidden category stays in reports and in the records already filed under it,
 * but the record form and the templates no longer offer it. Visibility is
 * inherited: a subcategory of a hidden parent is hidden too, otherwise the
 * parent would disappear while its children stayed selectable.
 */
import type { Category } from '@/__shared__/types/models'

/**
 * True when the category itself or any of its ancestors is hidden.
 *
 * `byId` is the flat lookup of the same tree: callers render dozens of rows and
 * build the Map once instead of per category.
 */
export function isCategoryHidden(category: Category, byId: Map<number, Category>): boolean {
  let current: Category | undefined = category
  // The walk is bounded by the lookup size: a malformed tree (a category that is
  // its own ancestor) returns instead of freezing the picker.
  for (let step = 0; current && step <= byId.size; step += 1) {
    if (current.hidden) return true
    current = current.parentId === null ? undefined : byId.get(current.parentId)
  }
  return false
}

/**
 * Categories a picker may offer: the visible ones only.
 *
 * Reports keep every category — money already spent in a hidden category still
 * counts. The lookup is built once and every answer is memoized by id inside
 * the call, so filtering a full tree stays a single pass.
 */
export function visibleCategories(categories: Category[]): Category[] {
  const byId = new Map<number, Category>(categories.map((category) => [category.id, category]))
  const answered = new Map<number, boolean>()
  return categories.filter((category) => {
    const hidden = answered.get(category.id) ?? isCategoryHidden(category, byId)
    answered.set(category.id, hidden)
    return !hidden
  })
}
