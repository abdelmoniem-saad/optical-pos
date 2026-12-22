import type { Backend } from '../types'
import { supabase } from '../../../lib/supabase'
import { isMissingRpc, type RpcErrorLike } from '../../rpc'
import { oneRow, toBalance, asNumber } from '../../balance'

/** True when the balance functions are not installed yet (018 unapplied). */
function isMissingLedger(error: RpcErrorLike): boolean {
  return isMissingRpc('customer_balance', error)
}

export const customerLedger: Backend['customerLedger'] = {
  async balance(customerId) {
    const { data, error } = await supabase.rpc('customer_balance', {
      p_customer: customerId,
    })
    // A database without 018 has no function. That is a schema state, not a
    // customer with no debt, so it surfaces as an error and the screen shows
    // "not available" rather than a confident zero.
    if (isMissingLedger(error)) throw new Error('Balances need migration 018_purchase_stock.sql.')
    if (error) throw error
    return toBalance(oneRow<Record<string, unknown>>(data))
  },

  async debtors(to) {
    const { data, error } = await supabase.rpc('customer_debtors', {
      p_from: null,
      p_to: to,
      p_limit: 50,
    })
    if (isMissingLedger(error)) throw new Error('Balances need migration 018_purchase_stock.sql.')
    if (error) throw error
    const rows = (data as Record<string, unknown>[] | null) ?? []
    return rows.map((r) => ({
      customer_id: String(r.customer_id ?? ''),
      name: String(r.name ?? ''),
      phone: String(r.phone ?? ''),
      balance_due: asNumber(r.balance_due),
      last_activity: (r.last_activity as string | null) ?? null,
    }))
  },
}
