import { invalidateSales } from './refresh'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { backend } from '@backend'

// ---- payment ledger (migration 011) ----
// One row per money received against an invoice: split tenders at checkout
// AND payments collected later for the remaining balance. The DB trigger
// (sale_payments_sync) keeps sales.amount_paid == SUM(its rows), so this
// ledger is the single source of truth.

const KEY = ['sale_payments'] as const

export function useRefundSale() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: backend.payments.refund,
    onSuccess: () => invalidateSales(qc),
  })
}

/** Payments of ONE invoice, oldest first (reads like a running ledger). */
export function useSalePayments(saleId: string | null | undefined) {
  return useQuery({
    queryKey: [...KEY, saleId ?? 'none'],
    enabled: !!saleId,
    queryFn: () => backend.payments.list(saleId!),
  })
}

/** Append payment line(s) - "Record payment" on an existing invoice. */
export function useAddSalePayments() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: backend.payments.collect,
    onSuccess: () => {
      void invalidateSales(qc)
      qc.invalidateQueries({ queryKey: KEY })
      // History badges (paid / due) read sales.amount_paid, which the DB
      // trigger just recomputed behind our back.
      qc.invalidateQueries({ queryKey: ['sales'] })
    },
  })
}

/**
 * Ledger rows in a window, for the Reports cash-up view (money actually
 * RECEIVED, by `paid_at`). from/to = null → unbounded on that side.
 *
 * `exclusiveEnd` says how to read `to`, and the two modes are genuinely
 * different, which is exactly how this panel was wrong:
 *
 *   * a store-day bound from `store_day_range` is the NEXT local midnight, so
 *     the comparison must be `<` - using `<=` would pull in the first instant
 *     of tomorrow;
 *   * a bare 'YYYY-MM-DD' (the pre-016 fallback) means that whole day, and
 *     `lte` is the only way to include it - `lt` silently drops the entire day,
 *     which is what "lte('2026-09-28') is midnight at the START of the day, so
 *     every payment after midnight was dropped" describes.
 *
 * Passing a bare date in the exclusive mode is the one combination that is
 * meaningless; the callers never do it, and this flag makes that visible at the
 * call site instead of hiding it in the query.
 */
export function usePaymentsRange(from: string | null, to: string | null, exclusiveEnd = false) {
  return useQuery({
    queryKey: [...KEY, 'range', from ?? '', to ?? '', exclusiveEnd ? 'x' : 'i'],
    queryFn: () => backend.payments.range(from, to, exclusiveEnd),
  })
}
