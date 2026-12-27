import type { Context } from '../db'
import type { Close } from '../ops'
import { fromMinor, minor, nonnegative, toMinor, type Money } from './money'
import { byTender, paid, type Tender } from './tender'
import { instant, reportEnd } from './time'

export type Window = { from: string; to: string }
export type TimedSale = {
  order_date: string; kind: string; voided_at?: string | null
  lab_status?: string | null; lab_status_changed_at?: string | null
}
type TimedPayment = Tender & { paid_at: string }

export function zReport(sales: TimedSale[], payments: TimedPayment[], w: Window) {
  const from = instant(w.from)
  const to = instant(w.to)
  const inWindow = (date?: string | null) => !!date && instant(date) >= from && instant(date) < to
  const rows = payments.filter(p => inWindow(p.paid_at))
  const orders = sales.filter(s => inWindow(s.order_date))
  const tenderTotals = [...byTender(rows, true)].map(([method, n]) => [method, fromMinor(n)])
  return {
    expected_cash: fromMinor(paid(rows.filter(r => r.method.toLowerCase() === 'cash'))),
    expected_by_tender: Object.fromEntries(tenderTotals) as Record<string, number>,
    expected_total: fromMinor(paid(rows)),
    refund_total: fromMinor(-paid(rows.filter(r => toMinor(r.amount) < 0))),
    order_count: orders.filter(s => s.kind === 'sale').length,
    prescription_count: orders.filter(s => s.kind === 'prescription').length,
    void_count: orders.filter(s => s.voided_at).length,
    lab_delivered: sales.filter(s => s.lab_status === 'Received' && inWindow(s.lab_status_changed_at)).length,
  }
}

export async function closeShift(ctx: Context, input: Window & { countedCash: Money; note?: string }): Promise<Close> {
  const from_at = new Date(instant(input.from)).toISOString()
  const to_at = new Date(instant(input.to)).toISOString()
  if (to_at <= from_at) throw new Error('Invalid shift window')
  const counted = nonnegative(input.countedCash)
  const closes = ctx.tx.objectStore('shift_closes')
  if (await closes.index('window').getKey([from_at, to_at])) throw new Error('Shift already closed')
  const window = { from: from_at, to: reportEnd(to_at, ctx.zone) }
  const [sales, payments] = await Promise.all([
    ctx.tx.objectStore('sales').getAll(), ctx.tx.objectStore('sale_payments').getAll(),
  ])
  const report = zReport(sales, payments, window)
  return {
    ...report, id: crypto.randomUUID(), from_at, to_at, counted_cash: fromMinor(counted),
    variance: fromMinor(minor(counted - toMinor(report.expected_cash))), note: input.note?.trim() || null,
  }
}
