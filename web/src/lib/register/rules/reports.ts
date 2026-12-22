import { divRoundHalfAway, fromMinor, minor, toMinor, type Money } from './money'
import { instant } from './time'
import type { TimedSale, Window } from './zreport'
import type { Tender } from './tender'

type Sale = TimedSale & {
  id: string; customer_id: string | null; invoice_no: string; net_amount: Money
  amount_paid: Money; lab_started_at?: string | null
}
type Customer = { id: string; name: string; phone?: string | null; created_at?: string }
type Product = { id: string; name: string; sku?: string | null; created_at?: string }

export function reportSalesWindow(sales: Sale[], window: Partial<Window> = {}) {
  const from = window.from ? instant(window.from) : -Infinity
  const to = window.to ? instant(window.to) : Infinity
  let revenue = 0, paid = 0, orderCount = 0, pendingLab = 0, readyLab = 0
  for (const s of sales) {
    if (s.voided_at || instant(s.order_date) < from || instant(s.order_date) >= to) continue
    revenue = minor(revenue + toMinor(s.net_amount))
    paid = minor(paid + toMinor(s.amount_paid))
    if (s.kind === 'sale') orderCount++
    if (['Not Started', 'In Lab', 'In Progress'].includes(s.lab_status ?? '')) pendingLab++
    if (s.lab_status === 'Ready') readyLab++
  }
  return { revenue: fromMinor(revenue), paid: fromMinor(paid), balanceDue: fromMinor(revenue - paid), orderCount, pendingLab, readyLab }
}

export function customerBalance(customer: Customer, sales: Sale[], payments: (Tender & { sale_id: string })[]) {
  const live = sales.filter(s => !s.voided_at && s.customer_id === customer.id)
  const ids = new Set(live.map(s => s.id))
  const lifetime = live.reduce((n, s) => minor(n + toMinor(s.net_amount)), 0)
  let due = lifetime
  for (const p of payments) if (ids.has(p.sale_id)) due = minor(due - toMinor(p.amount))
  return {
    customer_id: customer.id, balance_due: fromMinor(Math.max(due, 0)), lifetime: fromMinor(lifetime),
    invoice_count: live.length, last_activity: latest(live),
  }
}

function latest(rows: Sale[]) {
  return rows.reduce<string | null>((date, s) =>
    !date || instant(s.order_date) > instant(date) ? s.order_date : date, null)
}

// 018 uses the full live ledger balance regardless of the report date.
export function customerDebtors(customers: Customer[], sales: Sale[], limit = 50) {
  const groups = new Map<string, Sale[]>()
  for (const s of sales) {
    if (!s.customer_id || s.voided_at) continue
    if (!groups.has(s.customer_id)) groups.set(s.customer_id, [])
    groups.get(s.customer_id)!.push(s)
  }
  return customers.flatMap(c => {
    const rows = groups.get(c.id) ?? []
    const due = rows.reduce((n, s) => minor(n + toMinor(s.net_amount) - toMinor(s.amount_paid)), 0)
    return due > 1 ? [{ customer_id: c.id, name: c.name, phone: c.phone ?? '',
      balance_due: fromMinor(due), last_activity: latest(rows) }] : []
  }).sort((a, b) => b.balance_due - a.balance_due).slice(0, Math.min(200, Math.max(1, limit)))
}

export function labQueue(sales: Sale[], customers: Customer[], status: string | null, now: number) {
  const names = new Map(customers.map(c => [c.id, c.name]))
  const hours = (date: string) => Number(divRoundHalfAway(BigInt(now - instant(date)), 360000n)) / 10
  return sales.filter(s => !s.voided_at && s.lab_status != null && (status == null || s.lab_status === status))
    .map(s => ({
      sale_id: s.id, invoice_no: s.invoice_no, lab_status: s.lab_status!, order_date: s.order_date,
      status_since: s.lab_status_changed_at ?? s.order_date,
      hours_in_status: hours(s.lab_status_changed_at ?? s.order_date), hours_total: hours(s.lab_started_at ?? s.order_date),
      customer_name: names.get(s.customer_id ?? '') ?? '',
    }))
    .sort((a, b) => instant(a.status_since) - instant(b.status_since)).slice(0, 200)
}

export function searchText(term: string, customers: Customer[], inventory: Product[], sales: Sale[], limit = 6) {
  const q = term.trim().toLowerCase()
  if (Array.from(q).length < 2) return []
  return [
    ...customers.map(c => ({ kind: 'customer', id: c.id, label: c.name, detail: c.phone ?? '', date: c.created_at })),
    ...inventory.map(p => ({ kind: 'product', id: p.id, label: p.name, detail: p.sku ?? '', date: p.created_at })),
    ...sales.map(s => ({ kind: 'sale', id: s.id, label: s.invoice_no, detail: '', date: s.order_date })),
  ].filter(r => r.label.toLowerCase().includes(q) || r.detail.toLowerCase().includes(q))
    .sort((a, b) => (b.date ? instant(b.date) : 0) - (a.date ? instant(a.date) : 0))
    .slice(0, Math.min(25, Math.max(1, limit)))
}
