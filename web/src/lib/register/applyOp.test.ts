import { expect, it } from 'vitest'
import { applyOp } from './applyOp'
import { commit } from './commit'
import { atomic, COMMIT_STORES, MIRROR, type RegisterDB } from './db'
import { fixture, id, owner, store } from './fixtures.test-support'
import { OP_FORMAT, type Operation } from './ops'
import { expectation } from './rules/tender'
import { dayAt, storeDayRange } from './rules/time'

async function exerciseRegister(db: RegisterDB) {
  const customer = id(), frame = id(), supplier = id(), purchase = id(), role = id(), employee = id()
  await commit(db, owner, 'session.start', { user_id: owner.actor, sid: owner.sid })
  await commit(db, owner, 'setting.set', { id: id(), key: 'time_zone', value: 'Africa/Cairo' })
  await commit(db, owner, 'store.update', { time_zone: 'Africa/Cairo', allow_negative_stock: false })
  await commit(db, owner, 'customer.upsert', { id: customer, name: 'Test' })
  await commit(db, owner, 'customer.delete', { id: customer })
  const lens = id()
  await commit(db, owner, 'metadata.upsert', { table: 'lens_types', id: lens, name: 'Blue' })
  await commit(db, owner, 'metadata.reorder', { table: 'lens_types', ids: [lens] })
  expect((await db.get('lens_types', lens)).sort_order).toBe(1)
  await commit(db, owner, 'metadata.delete', { table: 'lens_types', id: lens })
  await commit(db, owner, 'role.create', { id: role, name: '  Reception  ' })
  await commit(db, owner, 'role.set_permission', { id: id(), role_id: role, code: 'pos.view', granted: true })
  await commit(db, owner, 'staff.create', { id: employee, username: 'employee', is_active: true, role_id: role })
  await commit(db, owner, 'staff.update_profile', { user_id: employee, full_name: 'New name' })
  await commit(db, owner, 'user.set_permission', { id: id(), user_id: employee, code: 'pos.create', allow: true })
  await commit(db, owner, 'credential.set', { user_id: employee, by: owner.actor, kind: 'reset' })
  await commit(db, owner, 'staff.set_access', { user_id: employee, active: false })
  await commit(db, owner, 'product.upsert', {
    id: frame, sku: '', name: 'Frame', sale_price: 100, cost_price: 4, initial: { qty: 10, movement_id: id() },
  })
  await commit(db, owner, 'supplier.upsert', { id: supplier, name: 'Frames' })
  await commit(db, owner, 'purchase.upsert', {
    id: purchase, supplier_id: supplier, amount_paid: 0, total_amount: 60,
    items: [{ id: id(), product_id: frame, qty: 10, unit_cost: 6, total_cost: 60 }],
  })
  await expect(commit(db, owner, 'supplier.delete', { id: supplier })).rejects.toThrow(/purchases/)
  const payment = id()
  await commit(db, owner, 'purchase.payment.add', { id: payment, purchase_id: purchase, amount: 30 })
  await commit(db, owner, 'purchase.payment.delete', { id: payment })
  await commit(db, owner, 'purchase.receive', { purchase_id: purchase })
  await expect(commit(db, owner, 'purchase.receive', { purchase_id: purchase })).rejects.toThrow(/outstanding/)
  expect(await db.get('inventory', frame)).toMatchObject({ stock_qty: 20, cost_price: 5, sku: null })
  await commit(db, owner, 'purchase.delete', { id: purchase })
  await commit(db, owner, 'supplier.delete', { id: supplier })
  await commit(db, owner, 'stock.adjust', { movement_id: id(), product_id: frame, qty: -1, type: 'adjustment' })
  const order = {
    customer_id: null, net_amount: 100, items: [{ product_id: frame, qty: 1, unit_price: 100 }],
    payments: [{ method: 'cash', amount: 50 }], exams: [{ exam_type: 'distance' }],
  }
  const result = await commit(db, owner, 'sale.create', { ...order, invoice_no: '000080', idempotency_key: id() })
  if (result.replay) throw new Error('Unexpected replay')
  const sale_id = result.op.p.id
  await commit(db, owner, 'sale.recheckout', {
    ...order, sale_id, expect: expectation(order.payments), items: [{ ...order.items[0], qty: 2 }],
    net_amount: 190, payments: [{ method: 'cash', amount: 60 }],
  })
  await commit(db, owner, 'sale.header', { sale_id, doctor_name: 'Doctor' })
  await commit(db, owner, 'sale.exams', { sale_id, exams: [{ exam_type: 'near' }] })
  const lab = await commit(db, owner, 'sale.lab_status', { sale_id, status: 'Received' })
  expect(await db.get('sales', sale_id)).toMatchObject({ lab_ready_at: lab.op.t, lab_started_at: lab.op.t })
  await commit(db, owner, 'payment.collect', { sale_id, lines: [{ method: 'card', amount: 30 }] })
  await commit(db, owner, 'sale.refund', { sale_id, note: 'Partial', amount: 10, method: 'cash' })
  await commit(db, owner, 'sale.void', { sale_id, reason: 'Cancelled' })
  const note = id()
  await commit(db, owner, 'note.upsert', { id: note, body: 'Memo', user_id: null })
  await commit(db, owner, 'note.delete', { id: note })
  const day = storeDayRange(dayAt(Date.parse(result.op.t), store.time_zone), store.time_zone)
  const close = await commit(db, owner, 'shift.close', { ...day, countedCash: 5 })
  expect(close.op.p).toMatchObject({
    order_count: 1, void_count: 1, lab_delivered: 1, refund_total: 90, expected_total: 0, variance: 5,
  })
  await expect(commit(db, owner, 'shift.close', { ...day, countedCash: 5 })).rejects.toThrow(/closed/)
  await commit(db, owner, 'clock.reset', { source: 'pc' })
  await commit(db, { ...owner, sid: null }, 'auth.lockout', { user_id: owner.actor, until: close.op.t, failures: 5 })
  await commit(db, owner, 'session.end', { user_id: owner.actor, sid: owner.sid, reason: 'signout' })
}

it('rehydrates every operation from JSON into an identical mirror without re-running any rules', async () => {
  const live = await fixture()
  await exerciseRegister(live)
  const ops: Operation[] = JSON.parse(JSON.stringify(await live.getAll('outbox')))
  // Only the sync panel can replace a held op with a noop. It has no mirror writes.
  const skipped = ops.find(o => o.k === 'note.delete')!
  ops.push({
    k: 'noop', s: ops.length + 1, i: id(), a: owner.actor, t: skipped.t, e: 3, v: 1,
    p: { skipped, reason: 'Test', by: owner.actor },
  })
  expect(ops.map(op => op.k).sort()).toEqual(Object.keys(OP_FORMAT).sort())
  const restored = await fixture()
  await atomic(restored, COMMIT_STORES, async tx => {
    for (const op of ops) await applyOp(tx, op)
  })
  for (const table of MIRROR) expect(await restored.getAll(table), table).toEqual(await live.getAll(table))
  expect(await restored.get('meta', 'store')).toEqual(await live.get('meta', 'store'))
  expect(await restored.get('meta', 'invoiceNext')).toBe(81)
  expect(await restored.count('outbox')).toBe(0)
  const products = await live.getAll('inventory')
  const movements = await live.getAll('stock_movements')
  const local = products.find(p => p.name === 'Frame' && p.sku === null)
  expect(local.stock_qty).toBe(movements.filter(m => m.product_id === local.id).reduce((n, m) => n + m.qty, 0))
})
