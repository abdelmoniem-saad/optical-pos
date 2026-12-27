import { expect, it } from 'vitest'
import { commit } from '../commit'
import { cart, cashier, fixture, id, owner, product, sellerId, store } from '../fixtures.test-support'
import { byTender, deltas, expectation } from './tender'
import type { RegisterDB } from '../db'
import type { Create } from './sale'

async function checkout(db: RegisterDB, input = cart()) {
  const result = await commit(db, owner, 'sale.create', input)
  if (result.replay) throw new Error('Expected a new sale')
  return result.op.p
}

it('consumes no sequence on bad prices, aggregate stock, discounts, tenders or payment ceilings', async () => {
  const db = await fixture()
  const order = cart()
  const line = order.items[0]
  const bad: Partial<Create>[] = [
    { items: [{ ...line, unit_price: 99.99 }] }, { items: [{ ...line, product_id: id() }] },
    { items: [{ ...line, discount: 100.01 }] }, { items: [{ ...line, qty: 0 }] },
    { items: [{ ...line, qty: 6 }, { ...line, qty: 5 }] },
    { payments: [{ method: 'visa', amount: 10 }] }, { payments: [{ method: 'cash', amount: 100.01 }] },
  ]
  for (const patch of bad) await expect(checkout(db, { ...order, ...patch })).rejects.toThrow()
  expect(await db.get('meta', 'nextSeq')).toBe(1)
  expect((await db.get('inventory', product)).stock_qty).toBe(10)
  expect(await db.count('sales')).toBe(0)
})

it('returns the original invoice on replay after losing access, without another movement or payment', async () => {
  const db = await fixture()
  const order = cart()
  const first = await checkout(db, order)
  await db.put('users', { ...await db.get('users', owner.actor), is_active: false })
  await db.put('meta', { state: 'expired' }, 'license')
  await expect(commit(db, owner, 'sale.create', order)).resolves.toEqual({
    replay: true, saleId: first.id, invoiceNo: first.invoice_no,
  })
  await expect(commit(db, owner, 'sale.create', cart())).rejects.toThrow()
  expect(await db.count('stock_movements')).toBe(1)
  expect(await db.count('sale_payments')).toBe(2)
  expect(await db.count('outbox')).toBe(1)
})

it('edits a sold-out line in place, checks the original tender split and appends only the difference', async () => {
  const db = await fixture()
  const order = cart()
  order.items[0].qty = 10
  order.net_amount = 1000
  const { id: sale_id, payments } = await checkout(db, order)
  const edit = { ...order, sale_id, expect: expectation(payments) }
  await expect(commit(db, owner, 'sale.recheckout', { ...edit, items: [{ ...order.items[0], qty: 11 }] }))
    .rejects.toThrow(/Insufficient stock/)
  await expect(commit(db, owner, 'sale.recheckout', { ...edit, payments: [] })).rejects.toThrow(/Refund first/)
  const split = [{ method: 'card', amount: 100 }]
  await db.put('roles', { id: sellerId, name: 'Seller', store_id: store.id })
  for (const code of ['pos.view', 'pos.edit']) {
    await commit(db, owner, 'role.set_permission', { id: id(), role_id: sellerId, code, granted: true })
  }
  await expect(commit(db, cashier, 'sale.recheckout', { ...edit, payments: split })).rejects.toThrow(/history.refund/)
  const { op } = await commit(db, owner, 'sale.recheckout', { ...edit, payments: split })
  expect(op.p.movements).toEqual([])
  expect(op.p.payments.map(p => [p.method, p.amount])).toEqual([['card', 60], ['cash', -60]])
  await expect(commit(db, owner, 'sale.recheckout', edit)).rejects.toThrow(/split changed/)
  expect(await db.count('sale_payments')).toBe(4)
  expect(await db.count('stock_movements')).toBe(1)
  expect((await db.get('sales', sale_id)).amount_paid).toBe(100)
})

it('keeps exact legacy methods for a partial refund, then voids just the remaining balances', async () => {
  const db = await fixture()
  const sale = await checkout(db)
  for (const p of sale.payments) {
    const old = await db.get('sale_payments', p.id)
    await db.put('sale_payments', { ...old, method: p.method === 'cash' ? 'Cash' : 'cash + instapay' })
  }
  const sale_id = sale.id
  const refund = { sale_id, method: 'cash', amount: 15, note: 'Change' }
  await expect(commit(db, owner, 'sale.refund', refund)).rejects.toThrow(/exceeds/)
  await expect(commit(db, owner, 'sale.refund', { ...refund, method: 'Cash', amount: 60.01 })).rejects.toThrow(/exceeds/)
  await commit(db, owner, 'sale.refund', { ...refund, method: 'Cash' })
  const { op } = await commit(db, owner, 'sale.void', { sale_id, reason: 'Cancelled' })
  expect(byTender(op.p.refunds, true)).toEqual(new Map([['Cash', -4500], ['cash + instapay', -4000]]))
  expect((await db.get('sales', sale_id)).amount_paid).toBe(0)
  expect((await db.get('inventory', product)).stock_qty).toBe(10)
  const ledger = await db.getAll('sale_payments')
  expect(ledger.find(r => r.amount === -15).note).toBe('Refund 000001: Change')
  expect(ledger.filter(r => r.note === 'Void 000001')).toHaveLength(2)
  await expect(commit(db, owner, 'sale.refund', refund)).rejects.toThrow(/voided/)
  await expect(commit(db, owner, 'sale.void', { sale_id, reason: null })).rejects.toThrow(/voided/)
})

it('keeps legacy tenders unchanged or takes money off the original method, never adds to one', () => {
  const legacy = [{ method: 'Cash + InstaPay', amount: 60 }]
  expect(deltas(legacy, legacy, false)).toEqual([])
  expect(() => deltas(legacy, [{ method: 'cash + instapay', amount: 61 }], true)).toThrow(/Invalid payment/)
  const swap = deltas(legacy, [{ method: 'Card', amount: 60 }], true)
  expect(swap[1]).toMatchObject({ method: 'Cash + InstaPay', amount: -60 })
})

it('checks collection against the live balance and supports a void without restocking', async () => {
  const db = await fixture()
  const { id: sale_id } = await checkout(db, { ...cart(), payments: [] })
  const pay = (amount: number) => commit(db, owner, 'payment.collect', { sale_id, lines: [{ method: 'wallet', amount }] })
  await pay(70)
  await expect(pay(30.01)).rejects.toThrow(/balance/)
  await pay(30)
  await commit(db, owner, 'sale.void', { sale_id, reason: null, restock: false })
  expect((await db.get('inventory', product)).stock_qty).toBe(9)
})

it('does not let a header patch change money or a cashier replace an existing photo', async () => {
  const db = await fixture()
  const { id: sale_id } = await checkout(db, { ...cart(), rx_image_path: 'a.jpg' })
  const patch = { sale_id, net_amount: 0 }
  await expect(commit(db, owner, 'sale.header', patch)).rejects.toThrow(/Unexpected field/)
  for (const code of ['history.view', 'history.edit']) {
    await commit(db, owner, 'role.set_permission', { id: id(), role_id: sellerId, code, granted: true })
  }
  await expect(commit(db, cashier, 'sale.header', { sale_id, rx_image_path: null })).rejects.toThrow(/admin/)
  await expect(commit(db, owner, 'sale.lab_status', { sale_id, status: 'Ready' })).rejects.toThrow(/lab order/)
  expect((await db.get('sales', sale_id)).net_amount).toBe(100)
})
