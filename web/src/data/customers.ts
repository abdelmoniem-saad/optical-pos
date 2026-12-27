import { invalidateSales } from './refresh'
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { backend } from '@backend'
import type { Customer } from '../lib/database.types'
export { CustomerHasRelatedRecordsError } from './customerErrors'

const KEY = ['customers'] as const

/** All customers. Mirrors repo.get_customers(). */
export function useCustomers() {
  return useQuery({
    queryKey: KEY,
    queryFn: backend.customers.list,
  })
}

/** A single customer by id. */
export function useCustomer(id: string | null) {
  return useQuery({
    queryKey: [...KEY, id],
    enabled: !!id,
    queryFn: () => backend.customers.get(id!),
  })
}

/** Server-side name search. Mirrors repo.search_customers(). Pass a >=2 char term. */
export function useCustomerSearch(term: string) {
  const trimmed = term.trim()
  return useQuery({
    queryKey: [...KEY, 'search', trimmed],
    enabled: trimmed.length >= 2,
    queryFn: () => backend.customers.search(trimmed),
  })
}

/**
 * Extended search: customers matching name / city / phone, PLUS customers
 * whose SALES carry a matching doctor name. Everything runs server-side with
 * hard limits (50) so it stays fast no matter how large the tables grow - it
 * never downloads the full customers/sales tables.
 */
export type CustomerSearchHit = Customer & { matchedDoctors: string[] }

export function useCustomerSearchExtended(term: string) {
  const q = term.replace(/[,()]/g, ' ').trim()
  return useQuery({
    queryKey: [...KEY, 'search-ext', q],
    enabled: q.length >= 2,
    queryFn: () => backend.customers.searchExtended(q),
  })
}

/** Paged, name-ordered customer list - grows gracefully via "load more". */
export function useInfiniteCustomers(pageSize = 60) {
  return useInfiniteQuery({
    queryKey: [...KEY, 'paged'],
    initialPageParam: 0,
    queryFn: ({ pageParam }) => backend.customers.page(pageParam, pageSize),
    getNextPageParam: (last, all) => {
      const loaded = all.reduce((sum, p) => sum + p.rows.length, 0)
      return loaded < last.count ? all.length : undefined
    },
  })
}

export function useAddCustomer() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: backend.customers.add,
    onSuccess: () => Promise.all([invalidateSales(qc), qc.invalidateQueries({queryKey: KEY})]),
  })
}

export function useUpdateCustomer() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: backend.customers.update,
    onSuccess: () => invalidateSales(qc),
  })
}

export type DeleteCustomerInput = { id: string }

export function useDeleteCustomer() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: backend.customers.remove,
    onSuccess: () => {
      void invalidateSales(qc)
      qc.invalidateQueries({ queryKey: KEY })
      qc.invalidateQueries({ queryKey: ['customer-orders'] })
    },
  })
}
