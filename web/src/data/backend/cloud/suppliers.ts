import type { Backend } from '../types'
import { supabase } from '../../../lib/supabase'
import { isMissingRpc } from '../../rpc'
import type { Purchase, PurchaseItemRow, PurchasePayment, Supplier } from '../../suppliers'

/** True when the payments ledger table isn't created yet (migration 003 not run). */
function isMissingTable(error: { code?: string; message?: string } | null): boolean {
  if (!error) return false
  if (error.code === '42P01' || error.code === 'PGRST205') return true
  return /purchase_payments/.test(error.message ?? '') && /(does not exist|schema cache|not found)/i.test(error.message ?? '')
}

function missingTableError(): Error {
  // The message doubles as an i18n key - see translations.ts.
  return new Error(
    'Payments ledger missing - run web/supabase/003_purchase_payments.sql in the Supabase SQL editor.',
  )
}

export const suppliers: Backend['suppliers'] = {
  async list() {
    const { data, error } = await supabase
      .from('suppliers')
      .select('*')
      .order('name')
      .returns<Supplier[]>()
    if (error) throw error
    return data ?? []
  },

  async add(input) {
    const { data, error } = await supabase.from('suppliers').insert(input).select().single<Supplier>()
    if (error) throw error
    return data
  },

  async update({ id, patch }) {
    const { error } = await supabase.from('suppliers').update(patch).eq('id', id)
    if (error) throw error
  },

  async remove(id) {
    const { data: rows, error: fErr } = await supabase
      .from('purchases')
      .select('id')
      .eq('supplier_id', id)
      .returns<{ id: string }[]>()
    if (fErr) throw fErr
    const ids = (rows ?? []).map((r) => r.id)

    // Migration 013 revoked the direct DELETE on purchases, so the cascade
    // goes through delete_purchase(), which re-checks tenancy and the licence.
    for (const pid of ids) {
      const { error: dErr } = await supabase.rpc('delete_purchase', { p_purchase: pid })
      if (dErr && !isMissingRpc('delete_purchase', dErr)) throw dErr
    }

    const { error } = await supabase.from('suppliers').delete().eq('id', id)
    if (error) throw error
    return ids.length
  },

  async purchases(supplierId) {
    let q = supabase.from('purchases').select('*')
    if (supplierId) q = q.eq('supplier_id', supplierId)
    const { data, error } = await q.order('purchase_date', { ascending: false }).returns<Purchase[]>()
    if (error) throw error
    return data ?? []
  },

  async addPurchase(input) {
    const { data, error } = await supabase.from('purchases').insert(input).select().single<Purchase>()
    if (error) throw error
    return data
  },

  async items(purchaseId) {
    const { data, error } = await supabase
      .from('purchase_items')
      .select('*')
      .eq('purchase_id', purchaseId)
      .order('created_at', { ascending: true })
      .returns<PurchaseItemRow[]>()
    if (error) throw error
    return data ?? []
  },

  async receive(purchaseId) {
    const { data, error } = await supabase.rpc('receive_purchase', { p_purchase: purchaseId })
    if (error) {
      // A pre-018 database has no such function. Say so by name rather than
      // surfacing a raw "does not exist" — the operator needs to know which
      // file to paste.
      if (isMissingRpc('receive_purchase', error)) {
        throw new Error('Receiving stock needs migration 018_purchase_stock.sql.')
      }
      throw error
    }
    return typeof data === 'number' ? data : 0
  },

  async allPayments() {
    const { data, error } = await supabase
      .from('purchase_payments')
      .select('*')
      .order('paid_at', { ascending: false })
      .returns<PurchasePayment[]>()
    if (isMissingTable(error)) throw missingTableError()
    if (error) throw error
    return data ?? []
  },

  async payments(purchaseId) {
    const { data, error } = await supabase
      .from('purchase_payments')
      .select('*')
      .eq('purchase_id', purchaseId)
      .order('paid_at', { ascending: true })
      .order('created_at', { ascending: true })
      .returns<PurchasePayment[]>()
    if (isMissingTable(error)) throw missingTableError()
    if (error) throw error
    return data ?? []
  },

  async addPayment(input) {
    const { data, error } = await supabase
      .from('purchase_payments')
      .insert(input)
      .select()
      .single<PurchasePayment>()
    if (isMissingTable(error)) throw missingTableError()
    if (error) throw error
    return data
  },

  async deletePayment(id) {
    // Migration 013 revoked the direct DELETE on purchase_payments too.
    const { error } = await supabase.rpc('delete_purchase_payment', { p_payment: id })
    if (error) throw error
  },

  async addItems(rows) {
    const { error } = await supabase.from('purchase_items').insert(rows)
    if (error) throw error
  },
}
