import type { Backend } from '../types'
import type { Sale } from '../../../lib/database.types'
import type { Close } from '../../../lib/register/ops'
import { fromMinor, toMinor } from '../../../lib/register/rules/money'
import { paid } from '../../../lib/register/rules/tender'
import { reportEnd, storeDayRange } from '../../../lib/register/rules/time'
import { zReport } from '../../../lib/register/rules/zreport'
import { zone, pending } from './orders'
import type { Local } from './session'

function totals(rows: Sale[]) {
  let net = 0, received = 0
  for (const sale of rows) {
    net += toMinor(sale.net_amount ?? 0)
    received += toMinor(sale.amount_paid ?? 0)
  }
  return { revenue: fromMinor(net), paid: fromMinor(received), balanceDue: fromMinor(net - received) }
}

function summary(r: ReturnType<typeof zReport>) {
  return { expectedCash: r.expected_cash, expectedByTender: r.expected_by_tender, expectedTotal: r.expected_total,
    orderCount: r.order_count, prescriptionCount: r.prescription_count, voidCount: r.void_count,
    refundTotal: r.refund_total, labDelivered: r.lab_delivered }
}

function shift(r: Close & { closed_at: string }) {
  return { ...summary(r), id: r.id, closedAt: r.closed_at, fromAt: r.from_at, toAt: r.to_at,
    countedCash: r.counted_cash, variance: r.variance, note: r.note }
}

export function reporting(local: Local) {
  const { db, write } = local
  async function orders(from: string | null, to: string | null, voided = false): Promise<Sale[]> {
    const end = to ? Date.parse(reportEnd(to, await zone(local))) : Infinity
    const start = from ? Date.parse(from) : -Infinity
    return (await db.getAll('sales')).filter(s => !!s.voided_at === voided && Date.parse(s.order_date) >= start && Date.parse(s.order_date) < end)
  }
  async function byCustomer(rows: Sale[]) {
    const grouped = new Map<string, Sale[]>()
    for (const sale of rows) {
      if (!sale.customer_id) continue
      const group = grouped.get(sale.customer_id) ?? []
      group.push(sale)
      grouped.set(sale.customer_id, group)
    }
    const people = new Map((await db.getAll('customers')).map(c => [c.id, c]))
    return Array.from(grouped, ([customer_id, sales]) => {
      const c = people.get(customer_id)
      const latest = sales.reduce((a, b) => Date.parse(a.order_date!) > Date.parse(b.order_date!) ? a : b)
      return { customer_id, name: c?.name ?? '', phone: c?.phone ?? '', ...totals(sales), last_activity: latest.order_date }
    })
  }
  return {
    reports: {
      async totals(from, to) {
        const rows = await orders(from, to)
        return { ...totals(rows), orderCount: rows.filter(s => s.kind === 'sale').length,
          pendingLab: rows.filter(s => pending.includes(s.lab_status ?? '')).length,
          readyLab: rows.filter(s => s.lab_status === 'Ready').length }
      },
      async topCustomers(from, to, limit = 5) {
        return (await byCustomer(await orders(from, to))).map(r => ({ name: r.name, total: r.revenue }))
          .sort((a, b) => b.total - a.total || a.name.localeCompare(b.name)).slice(0, Math.max(1, Math.min(50, limit)))
      },
      async voidSummary(from, to) {
        const rows = await orders(from, to, true)
        return { voidedCount: rows.length, voidedNet: totals(rows).revenue }
      },
      async storeDay(day) { return storeDayRange(day, await zone(local)) },
    },
    customerLedger: {
      async balance(customer_id) {
        const tx = db.transaction(['customers', 'sales', 'sale_payments'])
        if (!await tx.objectStore('customers').getKey(customer_id)) return null
        const rows = (await tx.objectStore('sales').index('customer_id').getAll(customer_id))
          .filter(s => !s.voided_at).sort((a, b) => Date.parse(b.order_date) - Date.parse(a.order_date))
        const ledger = tx.objectStore('sale_payments').index('sale_id')
        const payments = (await Promise.all(rows.map(s => ledger.getAll(s.id)))).flat()
        const lifetime = totals(rows).revenue
        return { customer_id, lifetime, invoice_count: rows.length, last_activity: rows[0]?.order_date ?? null,
          balance_due: fromMinor(Math.max(0, toMinor(lifetime) - paid(payments))) }
      },
      async debtors() {
        // 018 uses all live invoices even when a report date is supplied.
        return (await byCustomer(await orders(null, null))).filter(c => c.balanceDue > 0.01)
          .sort((a, b) => b.balanceDue - a.balanceDue).slice(0, 50)
          .map(({ customer_id, name, phone, last_activity, balanceDue }) => ({ customer_id, name, phone, last_activity, balance_due: balanceDue }))
      },
    },
    closing: {
      async report(bounds) {
        if (!bounds) return { status: 'no-bounds' }
        const to = reportEnd(bounds.to, await zone(local))
        const tx = db.transaction(['sales', 'sale_payments'])
        const rows = await tx.objectStore('sales').getAll()
        const ledger = await tx.objectStore('sale_payments').getAll()
        return { status: 'ready', bounds, report: summary(zReport(rows, ledger, { from: bounds.from, to })) }
      },
      async list(limit) {
        return (await db.getAll('shift_closes')).sort((a, b) => Date.parse(b.closed_at) - Date.parse(a.closed_at)).slice(0, limit).map(shift)
      },
      async close(input) {
        const { op } = await write('shift.close', { ...input, note: input.note ?? undefined })
        return shift({ ...op.p, closed_at: op.t })
      },
    },
  } satisfies Pick<Backend, 'customerLedger' | 'reports' | 'closing'>
}
