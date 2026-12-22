import { requireRow, type Context } from '../db'
import type { Exam, Header, Identified, Movement, Payloads } from '../ops'
import { checkoutNumber } from './invoice'
import { fromMinor, toMinor, type Money } from './money'
import { requireAccess, type Access } from './perms'
import { priceCart, type Line, type Product } from './pricing'
import { byTender, deltas, expectation, paid, takePayments, verifySnapshot, type Tender } from './tender'
import { instant } from './time'

export type Checkout = Header & {
  customer_id: string | null
  net_amount: Money
  items: Line[]
  exams?: Exam[]
  payments: Tender[]
  payment_method?: string | null
}
export type Create = Checkout & { invoice_no: string; idempotency_key: string; kind?: 'sale' | 'prescription' }
export type Recheckout = Checkout & { sale_id: string; expect: ReturnType<typeof expectation> }

function status(value: string) {
  if (!['Not Started', 'In Lab', 'Ready', 'Received'].includes(value)) throw new Error('Invalid lab status')
  return value
}

const examFields = [
  'exam_type', 'sphere_od', 'cylinder_od', 'axis_od', 'sphere_os', 'cylinder_os', 'axis_os', 'ipd',
  'lens_info', 'frame_info', 'frame_color', 'frame_status', 'doctor_name', 'image_path',
] as const

export function exams(rows: Exam[]): (Exam & Identified)[] {
  return rows.map(row => ({
    ...Object.fromEntries(examFields.map(key => [key, row[key] ?? null])), id: crypto.randomUUID(),
  }))
}

function checkHeader(old: Header, patch: Header, access: Access) {
  for (const key of ['rx_image_path', 'frame_image_path'] as const) {
    if (!access.admin && key in patch && old[key] != null && patch[key] !== old[key]) throw new Error('Replace requires admin')
  }
  if ('lab_status' in patch && patch.lab_status !== old.lab_status) {
    requireAccess(access, 'lab.edit')
    if (patch.lab_status != null) status(patch.lab_status)
  }
  if (patch.delivery_date != null) patch.delivery_date = new Date(instant(patch.delivery_date)).toISOString()
}

export async function liveSale(ctx: Context, id: string) {
  const sale = await requireRow(ctx.tx, 'sales', id)
  if (sale.store_id !== ctx.store.id || sale.voided_at) throw new Error('Inactive or voided sale')
  return sale
}

async function ledger(ctx: Context, id: string): Promise<Tender[]> {
  return ctx.tx.objectStore('sale_payments').index('sale_id').getAll(id)
}

async function cart(ctx: Context, input: Checkout, previous?: Map<string, number>) {
  if (input.customer_id) await requireRow(ctx.tx, 'customers', input.customer_id)
  const products = new Map<string, Product>()
  for (const line of input.items) {
    if (!line.product_id) throw new Error('Unknown product')
    if (!products.has(line.product_id)) {
      const product = await ctx.tx.objectStore('inventory').get(line.product_id)
      if (!product || product.store_id !== ctx.store.id) throw new Error('Unknown product')
      products.set(product.id, product)
    }
  }
  const priced = priceCart(input.items, products, input.net_amount, ctx.store.allow_negative_stock !== false, previous)
  if (paid(input.payments) > toMinor(priced.net_amount)) throw new Error('Payment exceeds net amount')
  const rows = exams(input.exams ?? [])
  return {
    ...priced, exams: rows, customer_id: input.customer_id, payment_method: input.payment_method ?? null,
    doctor_name: input.doctor_name ?? null,
    delivery_date: input.delivery_date == null ? null : new Date(instant(input.delivery_date)).toISOString(),
    lab_status: rows.length ? status(input.lab_status ?? 'Not Started') : null,
    rx_image_path: input.rx_image_path ?? null, frame_image_path: input.frame_image_path ?? null,
  }
}

export async function createSale(ctx: Context, input: Create): Promise<Payloads['sale.create']> {
  const payments = takePayments(input.payments)
  const { quantities: _qty, items, ...data } = await cart(ctx, input)
  const { invoice, renamed, renumbered_from } = await checkoutNumber(ctx.tx, input.invoice_no.trim(),
    [data.rx_image_path, data.frame_image_path, ...data.exams.map(e => e.image_path ?? null)])
  const rename = (path: string | null) => path ? renamed.get(path) ?? path : null
  return {
    ...data, id: crypto.randomUUID(), invoice_no: invoice, idempotency_key: input.idempotency_key,
    ...(renumbered_from ? { renumbered_from } : {}),
    kind: input.kind === 'prescription' && !payments.length && !items.length && !data.total_amount ? 'prescription' : 'sale',
    rx_image_path: rename(data.rx_image_path), frame_image_path: rename(data.frame_image_path),
    exams: data.exams.map(e => ({ ...e, image_path: rename(e.image_path ?? null) })),
    payments, amount_paid: fromMinor(paid(payments)),
    items: items.map(line => ({ ...line, movement_id: crypto.randomUUID() })),
  }
}

export async function recheckout(ctx: Context, input: Recheckout, access: Access): Promise<Payloads['sale.recheckout']> {
  const old = await liveSale(ctx, input.sale_id)
  const rows = await ledger(ctx, old.id)
  verifySnapshot(rows, input.expect)
  const previous = new Map<string, number>()
  const movements = await ctx.tx.objectStore('stock_movements').index('ref_no').getAll(old.invoice_no)
  for (const row of movements) {
    if (row.type === 'sale') previous.set(row.product_id, (previous.get(row.product_id) ?? 0) - row.qty)
  }
  const { quantities, ...data } = await cart(ctx, input, previous)
  checkHeader(old, data, access)
  const changes: Movement[] = []
  for (const product_id of new Set([...quantities.keys(), ...previous.keys()])) {
    const qty = (previous.get(product_id) ?? 0) - (quantities.get(product_id) ?? 0)
    if (qty) changes.push({ id: crypto.randomUUID(), product_id, qty })
  }
  return {
    ...data, sale_id: old.id, expect: expectation(rows), movements: changes,
    payments: deltas(rows, input.payments, access.can('history.refund')),
  }
}

export async function collectPayment(ctx: Context, sale_id: string, input: Tender[]) {
  const sale = await liveSale(ctx, sale_id)
  const rows = await ledger(ctx, sale_id)
  const lines = takePayments(input)
  if (!lines.length || paid(lines) > toMinor(sale.net_amount) - paid(rows)) throw new Error('Invalid payment or exceeds balance')
  return { sale_id, expect: expectation(rows), lines }
}

export async function refundSale(ctx: Context, sale_id: string, input: Tender, note: string) {
  await liveSale(ctx, sale_id)
  const rows = await ledger(ctx, sale_id)
  const n = toMinor(input.amount)
  if (n <= 0 || n > (byTender(rows, true).get(input.method) ?? 0)) throw new Error('Refund exceeds tender')
  return { sale_id, expect: expectation(rows), note, row: { id: crypto.randomUUID(), method: input.method, amount: fromMinor(n) } }
}

export async function voidSale(ctx: Context, sale_id: string, reason: string | null, restock = true) {
  await liveSale(ctx, sale_id)
  const rows = await ledger(ctx, sale_id)
  const refunds = [...byTender(rows, true)].flatMap(([method, n]) =>
    n > 0 ? [{ method, amount: fromMinor(-n), id: crypto.randomUUID() }] : [])
  if (paid(refunds) + paid(rows) !== 0) throw new Error('Unbalanced tender ledger')
  const items = restock ? await ctx.tx.objectStore('sale_items').index('sale_id').getAll(sale_id) : []
  return {
    sale_id, reason: reason?.trim() || null, expect: expectation(rows), refunds,
    restock: items.filter(i => i.product_id && i.qty > 0)
      .map(i => ({ id: crypto.randomUUID(), product_id: i.product_id, qty: i.qty })),
  }
}

export async function updateHeader(ctx: Context, patch: Payloads['sale.header'], access: Access) {
  const old = await liveSale(ctx, patch.sale_id)
  checkHeader(old, patch, access)
  return patch
}

export async function setLabStatus(ctx: Context, input: Payloads['sale.lab_status']) {
  const sale = await liveSale(ctx, input.sale_id)
  if (!sale.lab_status || ctx.license?.features?.lab === false) throw new Error('Active lab order required')
  return { sale_id: input.sale_id, status: status(input.status) }
}

export async function replaceExams(ctx: Context, sale_id: string, rows: Exam[]) {
  await liveSale(ctx, sale_id)
  return { sale_id, exams: exams(rows) }
}
