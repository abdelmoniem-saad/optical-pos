import type { Backend } from '../types'
import { supabase } from '../../../lib/supabase'
import type { Product } from '../../../lib/database.types'
import { isMissingRpc } from '../../rpc'

/** True when the query failed because inventory.stock_qty doesn't exist yet
 *  (migration 012 unapplied - PostgREST answers PGRST204, plain SQL 42703). */
function isMissingStockColumn(
  error: { code?: string; message?: string } | null | undefined,
): boolean {
  if (!error) return false
  return error.code === 'PGRST204' || error.code === '42703'
}

/** Cached answer to "does inventory.stock_qty exist?" (migration 012).
 *  One tiny probe per session: 012+ databases read the column and never
 *  download the movement ledger again; pre-012 databases keep the old
 *  browser-side aggregation (with a console warning) instead of showing 0. */
let stockColumnProbe: boolean | null = null

async function hasStockQtyColumn(): Promise<boolean> {
  if (stockColumnProbe !== null) return stockColumnProbe
  const { error } = await supabase.from('inventory').select('stock_qty').limit(1)
  if (error && isMissingStockColumn(error)) {
    stockColumnProbe = false
    console.warn(
      'inventory.stock_qty missing (run 012_integrity.sql) - aggregating movements in the browser',
    )
    return false
  }
  if (error) throw error
  stockColumnProbe = true
  return true
}

export const inventory: Backend['inventory'] = {
  async list(category) {
    let q = supabase.from('inventory').select('*')
    if (category) q = q.eq('category', category)
    const { data: items, error } = await q.order('name').returns<Product[]>()
    if (error) throw error

    if (await hasStockQtyColumn()) return items ?? []

    const { data: movements, error: mErr } = await supabase
      .from('stock_movements')
      .select('product_id, qty')
      .returns<{ product_id: string; qty: number }[]>()
    if (mErr) throw mErr

    const stock = new Map<string, number>()
    for (const m of movements ?? []) {
      stock.set(m.product_id, (stock.get(m.product_id) ?? 0) + (m.qty ?? 0))
    }
    return (items ?? []).map((p) => ({ ...p, stock_qty: stock.get(p.id) ?? 0 }))
  },

  async stock(productId) {
    if (await hasStockQtyColumn()) {
      const { data, error } = await supabase
        .from('inventory')
        .select('stock_qty')
        .eq('id', productId)
        .maybeSingle<{ stock_qty: number | null }>()
      if (error) throw error
      return data?.stock_qty ?? 0
    }
    const { data, error } = await supabase
      .from('stock_movements')
      .select('qty')
      .eq('product_id', productId)
      .returns<{ qty: number }[]>()
    if (error) throw error
    return (data ?? []).reduce((sum, m) => sum + (m.qty ?? 0), 0)
  },

  async add(input) {
    const { stock_qty = 0, ...fields } = input

    // Preferred path (migration 012): product + opening stock in ONE
    // transaction, so a failure can never leave one without the other.
    const { data: created, error: rpcErr } = await supabase.rpc('add_inventory_item', {
      p_product: fields,
      p_initial_stock: stock_qty,
    })
    if (!rpcErr) {
      if (created) return created as Product
      throw new Error('add_inventory_item() returned nothing')
    }
    if (!isMissingRpc('add_inventory_item', rpcErr)) throw rpcErr

    // Legacy (pre-012): the historical two-step insert.
    const { data, error } = await supabase
      .from('inventory')
      .insert(fields)
      .select()
      .single<Product>()
    if (error) throw error
    if (stock_qty > 0) {
      await supabase.from('stock_movements').insert({
        product_id: data.id,
        qty: stock_qty,
        type: 'initial',
        note: 'Initial stock',
        created_at: new Date().toISOString(),
      })
    }
    return data
  },

  async update({ id, patch }) {
    const { error } = await supabase.from('inventory').update(patch).eq('id', id).select('id').single()
    if (error) throw error
  },

  async adjust({ productId, qtyChange, type = 'adjustment', note = '', refNo = '' }) {
    const { error } = await supabase.from('stock_movements').insert({
      product_id: productId,
      qty: qtyChange,
      type,
      ref_no: refNo,
      note,
      created_at: new Date().toISOString(),
    })
    if (error) throw error
  },

  async findOrCreateFrame(name, canCreate) {
    const raw = name.trim()
    if (!raw) return null
    // Strip trailing parenthetical details (e.g. "RayBan RB2140 (Black)" -> "RayBan RB2140")
    const clean = raw.split(' (')[0].trim() || raw
    try {
      const { data: existing } = await supabase
        .from('inventory')
        .select('*')
        .eq('category', 'Frame')
        .ilike('name', clean)
        .limit(1)
        .returns<Product[]>()
      if (existing && existing.length) return existing[0]

      // Check across any category before attempting creation
      const { data: anyExisting } = await supabase
        .from('inventory')
        .select('*')
        .ilike('name', clean)
        .limit(1)
        .returns<Product[]>()
      if (anyExisting && anyExisting.length) return anyExisting[0]

      if (!canCreate) return null
      const { data: created, error } = await supabase
        .from('inventory')
        .insert({ name: clean, category: 'Frame', sale_price: 0, cost_price: 0 })
        .select()
        .maybeSingle<Product>()
      if (error) {
        console.warn('Could not auto-create frame product in inventory:', error)
        return null
      }
      return created
    } catch (e) {
      console.warn('findOrCreateFrame error:', e)
      return null
    }
  },

  async quickFind(t) {
    // Exact SKU first, then name contains. Mirrors find_product_by_name_or_sku.
    let { data } = await supabase
      .from('inventory')
      .select('*')
      .ilike('sku', t)
      .limit(1)
      .returns<Product[]>()
    if (!data || !data.length) {
      const res = await supabase
        .from('inventory')
        .select('*')
        .ilike('name', `%${t}%`)
        .limit(1)
        .returns<Product[]>()
      data = res.data ?? []
    }
    return data[0] ?? null
  },
}
