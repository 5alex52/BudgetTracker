/**
 * A query that only runs while its tab is open.
 *
 * The analytics page has four tabs and one period; the charts of a tab that is
 * not on screen would otherwise be fetched on every filter change of the tab
 * that is. `useApiQuery` has no `enabled` flag, so the switch lives here: while
 * disabled the factory resolves to `null` and nothing is requested, and turning
 * the tab on re-runs it like any other dependency.
 *
 * Data of a tab that was left behind is dropped on purpose — the period or the
 * accounts may have changed in the meantime, and a chart that is one edit old is
 * worse than a skeleton.
 */
import { useApiQuery, type QueryState } from '@/hooks/useApi'

export function useTabQuery<T>(
  factory: () => Promise<T>,
  deps: unknown[],
  enabled: boolean,
): QueryState<T | null> {
  return useApiQuery<T | null>(
    () => (enabled ? factory() : Promise.resolve(null)),
    [...deps, enabled],
  )
}
