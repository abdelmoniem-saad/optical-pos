import type { Backend } from '../types'
import type { PurchaseInsert, PurchaseItem } from '../../suppliers'
import { byName, id, type Local } from './session'

export function shop({ db, session, write }: Local) {
  async function notesFor(user: string | null) {
    return (await db.getAll('notes')).filter(n => n.user_id === user).sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at))
  }
  function purchase(key: string, input: PurchaseInsert, lines: PurchaseItem[]) {
    if (!input.supplier_id) throw new Error('Choose a supplier')
    return write('purchase.upsert', { id: key, supplier_id: input.supplier_id, total_amount: input.total_amount ?? 0,
      amount_paid: input.amount_paid ?? 0, purchase_date: input.purchase_date ?? undefined,
      items: lines.map(({ product_id, qty, unit_cost, total_cost }) => ({ id: id(), product_id, qty, unit_cost, total_cost })) })
  }
  return {
    notes: {
      everyone: () => notesFor(null),
      async mine(uid) { return uid === session().actor ? notesFor(uid) : [] },
      async add({ userId, body }) { await write('note.upsert', { id: id(), user_id: userId, body: body.trim() }) },
      async update({ id, body }) {
        const old = await db.get('notes', id)
        if (!old) throw new Error('Missing note')
        await write('note.upsert', { id, user_id: old.user_id, body: body.trim() })
      },
      async seen(ids) { return (await db.getAll('note_seen')).filter(n => ids.includes(n.note_id)) },
      async markSeen({ noteId, userId }) {
        if (userId !== session().actor) throw new Error('Access denied')
        // Seen receipts stay on this PC. 034 has no note.seen operation.
        await db.put('note_seen', { id: noteId + ':' + userId, note_id: noteId, user_id: userId, seen_at: new Date().toISOString() })
      },
      async remove(id) { await write('note.delete', { id }) },
    },
    settings: {
      async list() { return Object.fromEntries((await db.getAll('settings')).map(s => [s.key, s.value ?? ''])) },
      async save(input) { await write('setting.set', { ...input, id: id() }) },
    },
    suppliers: {
      async list() { return (await db.getAll('suppliers')).sort(byName) },
      async add(input) {
        const key = id()
        await write('supplier.upsert', { ...input, id: key })
        return db.get('suppliers', key)
      },
      async update({ id, patch }) {
        const old = await db.get('suppliers', id)
        if (!old) throw new Error('Missing supplier')
        const { name, phone, email, address } = { ...old, ...patch }
        await write('supplier.upsert', { id, name, phone, email, address })
      },
      async remove(id) {
        const keys = await db.getAllKeysFromIndex('purchases', 'supplier_id', id)
        for (const key of keys) await write('purchase.delete', { id: String(key) })
        await write('supplier.delete', { id })
        return keys.length
      },
      async purchases(supplierId) {
        const rows = supplierId ? await db.getAllFromIndex('purchases', 'supplier_id', supplierId) : await db.getAll('purchases')
        return rows.sort((a, b) => Date.parse(b.purchase_date) - Date.parse(a.purchase_date))
      },
      async addPurchase(input, items = []) {
        const key = id()
        await purchase(key, input, items)
        return db.get('purchases', key)
      },
      async items(key) { return db.getAllFromIndex('purchase_items', 'purchase_id', key) },
      async addItems(rows) {
        if (!rows.length) return
        const key = rows[0].purchase_id
        if (rows.some(r => r.purchase_id !== key)) throw new Error('Choose one shipment')
        const header = await db.get('purchases', key)
        if (!header || await db.countFromIndex('purchase_items', 'purchase_id', key)) throw new Error('Shipment changed')
        await purchase(key, header, rows)
      },
      async receive(purchase_id) {
        const result = await write('purchase.receive', { purchase_id })
        return [result.op, ...result.followUps].reduce((n, op) => n + op.p.lines.length, 0)
      },
      async allPayments() {
        return (await db.getAll('purchase_payments')).sort((a, b) => Date.parse(b.paid_at) - Date.parse(a.paid_at))
      },
      async payments(key) {
        return (await db.getAllFromIndex('purchase_payments', 'purchase_id', key))
          .sort((a, b) => Date.parse(a.paid_at) - Date.parse(b.paid_at) || Date.parse(a.created_at) - Date.parse(b.created_at))
      },
      async addPayment({ purchase_id, amount, paid_at, note }) {
        const key = id()
        await write('purchase.payment.add', { id: key, purchase_id, amount: amount ?? 0, paid_at: paid_at ?? undefined, note })
        return db.get('purchase_payments', key)
      },
      async deletePayment(id) { await write('purchase.payment.delete', { id }) },
    },
  } satisfies Pick<Backend, 'suppliers' | 'notes' | 'settings'>
}
