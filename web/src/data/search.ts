import { useQuery } from '@tanstack/react-query'
import { backend } from '@backend'
import type { Customer, Product, Sale } from '../lib/database.types'

export type SearchResults = {
  customers: Customer[]
  products: Product[]
  sales: Sale[]
}

/**
 * Cross-entity search (customers, products, invoices) - the "giga search"
 * from the top bar. Runs once the term is >= 2 chars.
 *
 * The term is passed to the database as an ARGUMENT (migration 016). It used
 * to be pasted into a PostgREST `or(name.ilike.%term%,...)` string, which
 * cannot be escaped safely - so `,()` were stripped first, and a customer
 * called "Ahmed (Cairo)" simply could not be found, with no error shown. The
 * sanitiser is gone: there is no string to escape, and the trigram index the
 * function uses also stops every keystroke from being a sequential scan.
 *
 * Falls back to the old client path while 016 is unapplied.
 */
export function useGlobalSearch(term: string) {
  const q = term.trim()
  return useQuery({
    queryKey: ['global-search', q],
    enabled: q.length >= 2,
    queryFn: () => backend.search.global(q),
  })
}
