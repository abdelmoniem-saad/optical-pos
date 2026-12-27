import { useQuery } from '@tanstack/react-query'
import { backend } from '@backend'
export { oneRow, toBalance } from './balance'

/** Customer balances and the debtor list (migration 018).
 *
 *  `sale_payments` has been the authoritative record of money since 011, and
 *  nothing aggregated it: the README claimed customers had balances and there
 *  was no way to ask. These read the aggregate from Postgres for the same
 *  reason 016 moved reporting there — the answer is scoped, fixed-size and
 *  cannot be computed differently by two screens. */

/** What one customer owes. `balance_due` is the debt; `lifetime` is everything
 *  ever sold to them. They are not interchangeable, so both are returned. */
export type CustomerBalance = {
  customer_id: string
  balance_due: number
  lifetime: number
  invoice_count: number
  last_activity: string | null
}

export type Debtor = {
  customer_id: string
  name: string
  phone: string
  balance_due: number
  last_activity: string | null
}

/** What ONE customer owes. `null` rather than zeros when unknown, because a
 *  stale id must be visibly absent instead of looking like a settled account. */
export function useCustomerBalance(customerId: string | null) {
  return useQuery({
    queryKey: ['customer-balance', customerId],
    enabled: !!customerId,
    queryFn: () => backend.customerLedger.balance(customerId!),
  })
}

/** Customers who owe money, largest first.
 *
 *  `to` is an EXCLUSIVE bound, the same convention `usePaymentsRange` and the
 *  016 report functions use. Passing a bare date here means "up to midnight at
 *  the START of that day" against a timestamptz, which silently drops the rest
 *  of the day — the exact mistake Phase 4 had to undo in Reports. */
export function useCustomerDebtors(to: string | null) {
  return useQuery({
    queryKey: ['customer-debtors', to],
    queryFn: () => backend.customerLedger.debtors(to),
  })
}
