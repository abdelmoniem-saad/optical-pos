import type { Backend } from '../types'
import type { CreateSaleInput } from '../../sales'
import type { Sale } from '../../../lib/database.types'
import { reserveInvoice } from '../../../lib/register/rules/invoice'
import { dayAt, storeTimeZone } from '../../../lib/register/rules/time'
import { eventNow } from '../../../lib/register/rules/clock'
import { matches, page, type Local } from './session'

export const pending = ['Not Started', 'In Lab', 'In Progress']
export async function zone({ db }: Local) {
  const store = await db.get('meta', 'store')
  return storeTimeZone(store.time_zone, (await db.getFromIndex('settings', 'key', 'time_zone'))?.value)
}

function checkout(input: CreateSaleInput) {
  return {
    customer_id: input.customerId, items: input.items, exams: input.examinations ?? [],
    net_amount: input.totals.net_amount, doctor_name: input.doctorName || null,
    delivery_date: input.deliveryDate || null, payment_method: input.paymentMethod ?? null,
    rx_image_path: input.rxImagePath ?? null, frame_image_path: input.frameImagePath ?? null,
    payments: input.payments ?? (input.totals.amount_paid ?
      [{ amount: input.totals.amount_paid, method: input.paymentMethod || 'cash' }] : []),
  }
}

export function orders(local: Local) {
  const { db, write, session } = local
  const now = async () => eventNow(await db.get('meta', 'clock'))
  const byDate = (a: Sale, b: Sale) => Date.parse(b.order_date!) - Date.parse(a.order_date!) || b.id.localeCompare(a.id)
  const all = async () => (await db.getAll('sales')).sort(byDate)
  const customerOrders = async (key: string) => (await db.getAllFromIndex('sales', 'customer_id', key)).sort(byDate)
  async function joined() {
    const people = new Map((await db.getAll('customers')).map(c => [c.id, { name: c.name }]))
    const users = new Map((await db.getAll('users')).map(({ id, username, full_name }) => [id, { id, username, full_name }]))
    return (await all()).map(s => ({ ...s, customers: people.get(s.customer_id) ?? null, users: users.get(s.user_id) ?? null }))
  }
  const exams = (key: string) => db.getAllFromIndex('order_examinations', 'sale_id', key)
  const items = (key: string) => db.getAllFromIndex('sale_items', 'sale_id', key)
  const sales: Backend['sales'] = {
    async today() {
      const tz = await zone(local)
      const today = dayAt(await now(), tz)
      return (await all()).filter(s => dayAt(Date.parse(s.order_date), tz) === today)
        .sort((a, b) => Date.parse(a.order_date) - Date.parse(b.order_date) || a.invoice_no.localeCompare(b.invoice_no))
        .map(({ id, invoice_no }) => ({ id, invoice_no }))
    },
    async summary() {
      const rows = await all()
      return { sales: rows.filter(s => !s.voided_at), voided: rows.filter(s => !!s.voided_at) }
    },
    async page(range, term, saleId, cursor, size) {
      const tz = await zone(local)
      const today = dayAt(await now(), tz)
      const since = range === 'today' ? today : today.slice(0, 8) + '01'
      const rows = (await joined()).filter(s => {
        if (cursor && (Date.parse(s.order_date) > Date.parse(cursor.order_date) ||
          (Date.parse(s.order_date) === Date.parse(cursor.order_date) && s.id >= cursor.id))) return false
        if (saleId) return s.id === saleId
        if (range !== 'all' && dayAt(Date.parse(s.order_date), tz) < since) return false
        return !term || matches(term, s.invoice_no, s.customers?.name)
      })
      return page(rows, 0, size)
    },
    async labPage(status, saleId, index, size) {
      return page((await joined()).filter(s => s.lab_status && !s.voided_at && (!saleId || s.id === saleId)
        && (status === 'Pending' ? pending.includes(s.lab_status) : status === 'All' || status === s.lab_status)), index, size)
    },
    async customerOrders(key) {
      return Promise.all((await customerOrders(key)).map(async sale => ({
        ...sale, sale_items: await items(sale.id), order_examinations: await exams(sale.id),
      })))
    },
    async reserveInvoice(uid, previous) {
      if (uid !== session().actor) throw new Error('Incorrect cashier')
      return reserveInvoice(db, uid, previous)
    },
    async load(key) {
      const tx = db.transaction(['sales', 'customers', 'sale_items', 'order_examinations', 'sale_payments', 'inventory'])
      const sale = await tx.objectStore('sales').get(key)
      if (!sale) throw new Error('Order not found')
      const [itemRows, examRows, payRows, cust] = await Promise.all([
        tx.objectStore('sale_items').index('sale_id').getAll(key),
        tx.objectStore('order_examinations').index('sale_id').getAll(key),
        tx.objectStore('sale_payments').index('sale_id').getAll(key),
        sale.customer_id ? tx.objectStore('customers').get(sale.customer_id) : null,
      ])
      const product = itemRows[0]?.product_id && await tx.objectStore('inventory').get(itemRows[0].product_id)
      return { sale, itemRows, examRows, payRows, cust, productCat: product?.category ?? null }
    },
    async create(input) {
      if (!input.idempotencyKey) throw new Error('Missing checkout key')
      const saved = await write('sale.create', { ...checkout(input), idempotency_key: input.idempotencyKey,
        invoice_no: input.invoiceNo ?? '', kind: input.kind })
      return db.get('sales', saved.replay ? saved.saleId : saved.op.p.id)
    },
    async recheckout(input) {
      if (input.expectedAmountPaid == null || !input.expectedTenders) throw new Error('Reopen the invoice before editing')
      const old = await db.get('sales', input.saleId)
      await write('sale.recheckout', { ...checkout(input), sale_id: input.saleId,
        lab_status: old.lab_status ?? undefined,
        expect: { paid: input.expectedAmountPaid, tenders: input.expectedTenders } })
      return db.get('sales', input.saleId)
    },
    async update({ id, patch }) {
      const fields = ['doctor_name', 'delivery_date', 'rx_image_path', 'frame_image_path', 'lab_status']
      const changes = Object.fromEntries(Object.entries(patch).filter(([k]) => fields.includes(k)))
      if (!Object.keys(changes).length) throw new Error('Use checkout to edit this invoice')
      await write('sale.header', { sale_id: id, ...changes })
    },
    async setLabStatus({ id, status }) { await write('sale.lab_status', { sale_id: id, status }) },
    async setImage({ saleId, slot, path }) {
      await write('sale.header', { sale_id: saleId, [slot + '_image_path']: path })
    },
    async labQueue(status) {
      const time = await now()
      const hours = (date: string) => Math.round((time - Date.parse(date)) / 360000) / 10
      return (await joined()).filter(s => !s.voided_at && s.lab_status && (!status || s.lab_status === status))
        .map(s => {
          const since = s.lab_status_changed_at ?? s.order_date ?? new Date(time).toISOString()
          return { sale_id: s.id, invoice_no: s.invoice_no, lab_status: s.lab_status, order_date: s.order_date,
            status_since: since, hours_in_status: hours(since), hours_total: hours(s.lab_started_at ?? s.order_date ?? since),
            customer_name: s.customers?.name ?? '' }
        }).sort((a, b) => Date.parse(a.status_since) - Date.parse(b.status_since)).slice(0, 200)
    },
    async voidSale({ id, reason, restock }) {
      await write('sale.void', { sale_id: id, reason, restock })
      return db.get('sales', id)
    },
  }
  const examinations: Backend['examinations'] = {
    list: exams,
    async replace(sale_id, exams) { await write('sale.exams', { sale_id, exams }) },
    async past(key) {
      const rows = (await customerOrders(key)).slice(0, 20)
      return (await Promise.all(rows.map(async sale => (await exams(sale.id)).map(e => ({ ...e, sale }))))).flat().slice(0, 10)
    },
  }
  const payments: Backend['payments'] = {
    async list(key) {
      return (await db.getAllFromIndex('sale_payments', 'sale_id', key))
        .sort((a, b) => Date.parse(a.paid_at) - Date.parse(b.paid_at) || Date.parse(a.created_at) - Date.parse(b.created_at))
    },
    async collect(rows) {
      if (!rows.length) return []
      const sale_id = rows[0].sale_id
      if (rows.some(r => r.sale_id !== sale_id)) throw new Error('Payments must belong to one invoice')
      const result = await write('payment.collect', { sale_id, lines: rows })
      const ids = new Set([result.op, ...result.followUps].flatMap(op => op.p.lines.map(p => p.id)))
      return (await payments.list(sale_id)).filter(r => ids.has(r.id))
    },
    async refund({ saleId, method, amount, reason }) {
      await write('sale.refund', { sale_id: saleId, method, amount, note: reason })
    },
    async range(from, to, exclusive) {
      return (await db.getAll('sale_payments')).filter(row => {
        const n = Date.parse(row.paid_at)
        return (!from || n >= Date.parse(from)) && (!to || (exclusive ? n < Date.parse(to) : n <= Date.parse(to)))
      }).sort((a, b) => Date.parse(a.paid_at) - Date.parse(b.paid_at))
    },
  }
  return { sales, payments, examinations }
}
