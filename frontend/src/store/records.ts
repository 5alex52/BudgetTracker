import { create } from 'zustand'
import { ApiError } from '@/api'
import * as transactionsApi from '@/api/transactions'
import { toRecordItem } from '@/api/mappers'
import type { TransactionCreate, TransactionFilters, TransactionUpdate } from '@/api/types'
import type { RecordItem } from '@/__shared__/types/models'
import { announceArrival } from '@/components/records/list-motion'
import { useFinanceStore } from './finance'

/**
 * Records: the backend is the source of truth.
 *
 * The list used to live in a localStorage store and was filtered on the client. Now
 * filters go to the server (it handles search, amount ranges and tags), and the
 * store keeps the current page, the total and loading state.
 */
interface RecordsState {
  items: RecordItem[]
  total: number
  loading: boolean
  error: string | null
  filters: TransactionFilters

  /** Load a page with the current filters; `append` — "show more" loading */
  load: (filters?: TransactionFilters, options?: { append?: boolean }) => Promise<void>
  setFilters: (filters: TransactionFilters) => void
  reset: () => void

  create: (payload: TransactionCreate) => Promise<void>
  update: (id: string | number, payload: TransactionUpdate) => Promise<void>
  remove: (id: string | number) => Promise<void>
  bulkRemove: (ids: Array<string | number>) => Promise<number>
}

const PAGE_SIZE = 100

export const useRecordsStore = create<RecordsState>((set, get) => ({
  items: [],
  total: 0,
  loading: false,
  error: null,
  filters: { sort: 'date_desc', limit: PAGE_SIZE },

  load: async (filters, options) => {
    const merged = { ...get().filters, ...(filters ?? {}) }
    const append = options?.append ?? false
    set({ loading: true, error: null, filters: merged })
    try {
      const result = await transactionsApi.listTransactions({
        ...merged,
        offset: append ? get().items.length : 0,
        limit: merged.limit ?? PAGE_SIZE,
      })
      const lookup = { accounts: accountIndex() }
      const mapped = result.items.map((dto) => toRecordItem(dto, lookup))
      set({
        items: append ? [...get().items, ...mapped] : mapped,
        total: result.total,
        loading: false,
      })
    } catch (caught) {
      set({
        loading: false,
        error: caught instanceof ApiError ? caught.detail : String(caught),
      })
    }
  },

  setFilters: (filters) => set({ filters: { ...get().filters, ...filters } }),
  reset: () => set({ items: [], total: 0, filters: { sort: 'date_desc', limit: PAGE_SIZE } }),

  create: async (payload) => {
    const created = await transactionsApi.createTransaction(payload)
    await useFinanceStore.getState().reloadAccounts()
    // The server owns the order: a new record may belong anywhere in the list
    await get().load()
    // The list has been reloaded, so the row exists somewhere in it: tell the
    // list which one to highlight (it also scrolls it into view). The store does
    // not know the id otherwise — the reload returns the whole page, not the row.
    if (created && created.id !== undefined && created.id !== null) {
      announceArrival(String(created.id))
    }
  },

  update: async (id, payload) => {
    await transactionsApi.updateTransaction(id, payload)
    await useFinanceStore.getState().reloadAccounts()
    await get().load()
  },

  remove: async (id) => {
    await transactionsApi.deleteTransaction(id)
    await useFinanceStore.getState().reloadAccounts()
    set((state) => ({
      items: state.items.filter((row) => row.id !== String(id)),
      total: Math.max(0, state.total - 1),
    }))
  },

  bulkRemove: async (ids) => {
    const result = await transactionsApi.bulkDeleteTransactions(ids)
    await useFinanceStore.getState().reloadAccounts()
    const removed = new Set(ids.map(String))
    set((state) => ({
      items: state.items.filter((row) => !removed.has(row.id)),
      total: Math.max(0, state.total - result.deleted),
    }))
    return result.deleted
  },
}))

/** Accounts indexed by numeric id: the mapper uses it to get the color marker. */
function accountIndex() {
  const accounts = useFinanceStore.getState().accounts
  const byId = new Map<number, (typeof accounts)[number]>()
  accounts.forEach((account) => byId.set(Number(account.id), account))
  return byId
}
