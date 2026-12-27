import type { Backend } from '../types'
import { supabase } from '../../../lib/supabase'
import type { SalePayment, SalePaymentInsert } from '../../../lib/database.types'

/** True when the ledger table isn't created yet (011_sale_payments.sql not run). */
export function isMissingPaymentLedger(
  error: { code?: string; message?: string } | null | undefined,
): boolean {
  if (!error) return false
  if (error.code === '42P01' || error.code === 'PGRST205') return true
  return (
    /sale_payments/.test(error.message ?? '') &&
    /(does not exist|schema cache|not found)/i.test(error.message ?? '')
  )
}

/** The message doubles as an i18n key - see translations.ts. */
export function paymentLedgerMissingError(): Error {
  return new Error(
    'Payment ledger missing - run web/supabase/011_sale_payments.sql in the Supabase SQL editor.',
  )
}

/**
 * Replace an invoice's whole ledger (re-checkout rewrites the tenders).
 * Legacy databases without the ledger table silently no-op - the header's
 * amount_paid (patched separately) keeps behaving exactly as before, and
 * running 011 later backfills the rows.
 */
export async function replaceSalePayments(
  saleId: string,
  rows: SalePaymentInsert[],
): Promise<void> {
  const { error: delErr } = await supabase.from('sale_payments').delete().eq('sale_id', saleId)
  if (delErr) {
    if (isMissingPaymentLedger(delErr)) return
    throw delErr
  }
  if (!rows.length) return
  const { error: insErr } = await supabase.from('sale_payments').insert(rows)
  if (insErr) {
    if (isMissingPaymentLedger(insErr)) return
    throw insErr
  }
}

export const payments: Backend['payments'] = {
  async refund({ saleId, amount, method, reason }) {
    const { error } = await supabase.rpc('refund_sale', { p_sale_id: saleId, p_amount: amount, p_method: method, p_reason: reason })
    if (error) throw error
  },

  async list(saleId) {
    const { data, error } = await supabase
      .from('sale_payments')
      .select('*')
      .eq('sale_id', saleId)
      .order('paid_at', { ascending: true })
      .order('created_at', { ascending: true })
      .returns<SalePayment[]>()
    if (isMissingPaymentLedger(error)) throw paymentLedgerMissingError()
    if (error) throw error
    return data ?? []
  },

  async collect(rows) {
    if (!rows.length) return []
    // Migration 013: kind separates money IN from money OUT, and paid_at is
    // a timestamptz, so stamp both explicitly rather than relying on
    // defaults that no longer mean the same thing.
    const now = new Date().toISOString()
    const stamped = rows.map((r) => ({
      ...r,
      kind: r.kind ?? 'payment',
      paid_at: r.paid_at ?? now,
    }))
    if (rows.some(r => r.sale_id !== rows[0].sale_id)) throw new Error('Payments must belong to one invoice')
    const { error } = await supabase.rpc('collect_sale_payment', {
      p_sale: rows[0].sale_id, p_lines: stamped.map(r => ({ amount: r.amount, method: r.method })),
    })
    if (isMissingPaymentLedger(error)) throw paymentLedgerMissingError()
    if (error) throw error
    return []
  },

  async range(from, to, exclusiveEnd) {
    let q = supabase
      .from('sale_payments')
      .select('id, method, amount, paid_at')
      .order('paid_at', { ascending: true })
    if (from) q = q.gte('paid_at', from)
    if (to) q = exclusiveEnd ? q.lt('paid_at', to) : q.lte('paid_at', to)
    const { data, error } = await q.returns<SalePayment[]>()
    if (isMissingPaymentLedger(error)) throw paymentLedgerMissingError()
    if (error) throw error
    return data ?? []
  },
}
