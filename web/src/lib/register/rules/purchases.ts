import { requireRow, type Context } from '../db'
import type { Payloads, PurchaseLine } from '../ops'
import { fromMinor, minor, nonnegative, weightedCost } from './money'
import { dayAt, instant } from './time'

export function quantity(n: number, signed = false) {
  if (!Number.isSafeInteger(n) || Math.abs(n) > 2147483647 || !n || (!signed && n < 0)) throw new Error('Invalid quantity')
  return n
}

export async function purchase(ctx: Context, input: Payloads['purchase.upsert']) {
  await requireRow(ctx.tx, 'suppliers', input.supplier_id)
  const items: PurchaseLine[] = []
  const seen = new Set<string>()
  for (const item of input.items) {
    if (seen.has(item.id)) throw new Error('Duplicate purchase item')
    seen.add(item.id)
    await requireRow(ctx.tx, 'inventory', item.product_id)
    const old = await ctx.tx.objectStore('purchase_items').get(item.id)
    if (old && (old.received_at || old.purchase_id !== input.id)) throw new Error('Cannot edit received or unrelated item')
    const qty = quantity(item.qty)
    const unit = nonnegative(item.unit_cost)
    items.push({ id: item.id, product_id: item.product_id, qty, unit_cost: fromMinor(unit), total_cost: fromMinor(qty * unit) })
  }
  const existing = await ctx.tx.objectStore('purchases').get(input.id)
  const purchase_date = new Date(instant(input.purchase_date ?? existing?.purchase_date ?? ctx.at)).toISOString()
  const total = nonnegative(input.total_amount)
  const down = nonnegative(input.amount_paid)
  if (down > total) throw new Error('Payment exceeds purchase total')
  return { id: input.id, supplier_id: input.supplier_id, purchase_date, items,
    total_amount: fromMinor(total), amount_paid: fromMinor(down) }
}

export async function purchasePayment(ctx: Context, input: Payloads['purchase.payment.add']) {
  const header = await requireRow(ctx.tx, 'purchases', input.purchase_id)
  const ledger = await ctx.tx.objectStore('purchase_payments').index('purchase_id').getAll(input.purchase_id)
  const paid = ledger.reduce((n, row) => minor(n + nonnegative(row.amount)), 0)
  const amount = nonnegative(input.amount)
  if (!amount || paid + amount > nonnegative(header.total_amount)) throw new Error('Invalid purchase payment')
  const date = input.paid_at ?? dayAt(instant(ctx.at), ctx.zone)
  if (new Date(instant(date)).toISOString().slice(0, 10) !== date) throw new Error('Invalid payment date')
  return { ...input, amount: fromMinor(amount), paid_at: date }
}

/** The order of these lines is significant for repeated products and rounding. */
export async function receivePurchase(ctx: Context, purchase_id: string, ids?: string[]) {
  await requireRow(ctx.tx, 'purchases', purchase_id)
  const current = await ctx.tx.objectStore('purchase_items').index('purchase_id').getAll(purchase_id)
  const outstanding = new Map(current.filter(row => !row.received_at).map(row => [row.id, row]))
  const lines: Payloads['purchase.receive']['lines'] = []
  const costs = new Map<string, { qty: number; cost: number }>()
  for (const item_id of ids ?? outstanding.keys()) {
    const item = outstanding.get(item_id)
    if (!item) throw new Error('Purchase item is missing or already received')
    outstanding.delete(item_id)
    const product = await requireRow(ctx.tx, 'inventory', item.product_id)
    const old = costs.get(product.id) ?? { qty: product.stock_qty ?? 0, cost: nonnegative(product.cost_price ?? 0) }
    const qty = quantity(item.qty)
    const cost = weightedCost(old.qty, old.cost, qty, nonnegative(item.unit_cost))
    costs.set(product.id, { qty: old.qty + qty, cost })
    lines.push({ item_id, movement_id: crypto.randomUUID() })
  }
  if (!lines.length) throw new Error('No outstanding purchase items')
  return { purchase_id, lines, cost_after: Object.fromEntries([...costs].map(([id, v]) => [id, fromMinor(v.cost)])) }
}
