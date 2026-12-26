import { afterEach, expect, it, vi } from 'vitest'
import { createLocal } from './index'
import { fixture, cashier, owner, sellerId, adminId, store, product, id } from '../../../lib/register/fixtures.test-support'
import { newCredential } from '../../../lib/register/pins'
import { backend as cloud } from '../cloud'
import type { CreateSaleInput } from '../../sales'

vi.mock('../../../lib/supabase', () => ({ supabase: {} }))
const windows: ReturnType<typeof createLocal>[] = []
afterEach(() => {
  for (const app of windows.splice(0)) app.dispose()
  vi.unstubAllGlobals()
})
async function setup() {
  const db = await fixture()
  const app = createLocal(db)
  windows.push(app)
  await db.put('credentials', await newCredential(owner.actor, '580642', true))
  await app.auth.signIn(owner.actor, '580642')
  await app.refreshClock()
  return app
}

it('has exactly the cloud API keys including each method', async () => {
  const local = (await setup()).backend
  const keys = (api: typeof cloud) => Object.entries(api).flatMap(([k, v]) => Object.keys(v).map(m => k + '.' + m)).sort()
  expect(keys(local)).toEqual(keys(cloud))
})

it('reads an offline photo or its retained thumbnail and stops on lock', async () => {
  const { db, backend: b, auth } = await setup()
  const path = 'store/' + store.id + '/orders/test.jpg'
  const full = new Blob(['full'], { type: 'image/jpeg' })
  const thumb = new Blob(['small'], { type: 'image/jpeg' })
  await db.put('images', { path, full, thumb })
  expect(await (await b.storage.readPhoto(path)).text()).toBe('full')
  await db.put('images', { path, thumb })
  expect(await (await b.storage.readPhoto(path)).text()).toBe('small')
  await expect(b.storage.readPhoto('missing')).rejects.toThrow('Photo unavailable')
  await auth.signOut()
  await expect(b.storage.readPhoto(path)).rejects.toThrow('Register locked')
})

it('keeps reports accessible and removes write controls when the licence expires or another PC takes over', async () => {
  const { backend: b, db } = await setup()
  await db.put('meta', { state: 'expired' }, 'license')
  for (const state of ['idle', 'stranded']) {
    await db.put('meta', state, 'sync')
    if (state === 'stranded') await db.put('meta', { state: 'active' }, 'license')
    const access = await b.permissions.current()
    expect(access.is_admin).toBe(false)
    expect(access.codes).toContain('reports.view')
    expect(access.codes).toContain('history.view')
    expect(access.codes).not.toContain('pos.view')
    expect(access.codes.every(code => code.endsWith('.view'))).toBe(true)
    await expect(b.sales.reserveInvoice(cashier.actor, '')).rejects.toThrow('Incorrect cashier')
    await expect(b.settings.save({ key: 'shop_name', value: 'Test' })).rejects.toThrow()
  }
})

it('runs the complete trading script without network or remote storage and reopens stored totals', async () => {
  const fetch = vi.fn(() => { throw new Error('Network unavailable') })
  vi.stubGlobal('fetch', fetch)
  const app = await setup()
  const { db, backend: b } = app
  const remove = vi.spyOn(b.storage, 'removeOrderImage')
  const customer = await b.customers.add({ name: 'Sam', phone: '555', city: null, email: null })
  expect(await b.inventory.quickFind('Frame')).toMatchObject({ id: product })
  await db.put('meta', { ...store, allow_negative_stock: true }, 'store')
  const frame = (await b.inventory.findOrCreateFrame('Steel (black)', true))!
  const invoiceNo = await b.sales.reserveInvoice(owner.actor, '')
  const exams = [{ exam_type: 'Distance', frame_status: 'New', frame_info: 'Steel', frame_color: 'Black',
    sphere_od: '1.50', lens_info: 'Clear' }] as CreateSaleInput['examinations']
  await b.metadata.addMissingOrderMetadata(exams!)
  const path = 'store/' + store.id + '/orders/' + invoiceNo + '-rx-sample.jpg'
  await db.add('images', { path, status: 'draft', blob: new Blob(['photo']) })
  const input: CreateSaleInput = {
    customerId: customer.id, invoiceNo, idempotencyKey: id(), doctorName: 'Dr Foo', rxImagePath: path,
    items: [{ name: 'Frame', product_id: product, unit_price: 100, qty: 1, total_price: 100 },
      { name: 'Steel', product_id: frame.id, unit_price: 0, qty: 1, total_price: 0 }],
    examinations: exams, payments: [{ method: 'cash', amount: 60 }, { method: 'card', amount: 20 }],
    totals: { total_amount: 100, net_amount: 95, discount: 5, amount_paid: 80 },
  }
  const first = await b.sales.create(input)
  expect(await b.sales.create(input)).toEqual(first)
  const receipt = await b.sales.load(first.id)
  expect(receipt.sale).toMatchObject({ net_amount: 95, total_amount: 100, discount: 5, amount_paid: 80, invoice_no: '000001' })
  expect(receipt.examRows[0].frame_info).toBe('Steel')
  expect(receipt.payRows).toHaveLength(2)
  expect((await b.examinations.past(customer.id))[0].sale.id).toBe(first.id)
  expect((await b.customers.searchExtended('Foo'))[0].matchedDoctors).toEqual(['Dr Foo'])
  expect((await b.sales.customerOrders(customer.id))[0].sale_items).toHaveLength(2)
  expect(await b.customerLedger.balance(customer.id)).toMatchObject({ balance_due: 15, lifetime: 95 })
  expect(await b.customerLedger.debtors(null)).toMatchObject([{ name: 'Sam', balance_due: 15 }])
  expect(await b.reports.totals(null, null)).toMatchObject({ revenue: 95, pendingLab: 1, orderCount: 1 })
  expect(await b.reports.topCustomers(null, null)).toEqual([{ name: 'Sam', total: 95 }])
  expect((await b.sales.labPage('Pending', null, 0, 1)).count).toBe(1)
  await b.sales.setLabStatus({ id: first.id, status: 'Ready' })
  expect((await b.sales.labQueue('Ready'))[0].customer_name).toBe('Sam')
  const edit = { ...input, invoiceNo, saleId: first.id, previousHadExams: true,
    expectedAmountPaid: 80, expectedTenders: input.payments, payments: [{ method: 'card', amount: 80 }] }
  expect((await b.sales.recheckout(edit)).lab_status).toBe('Ready')
  await expect(b.sales.recheckout(edit)).rejects.toThrow('Payment split changed')
  await b.payments.collect([{ sale_id: first.id, method: 'cash', amount: 15 }])
  await b.payments.refund({ saleId: first.id, method: 'card', amount: 5, reason: 'partial' })
  expect(await b.customerLedger.balance(customer.id)).toMatchObject({ balance_due: 5 })
  await b.metadata.syncExamReferences({ invoiceNo, oldRows: exams!, newRows: [] })
  expect(await b.inventory.stock(frame.id)).toBe(-1)
  await b.sales.voidSale({ id: first.id, reason: 'cancelled', restock: true })
  expect(remove).not.toHaveBeenCalled()
  expect((await db.get('images', path)).status).toBe('pending')
  expect(await b.inventory.stock(product)).toBe(10)
  expect(await b.inventory.stock(frame.id)).toBe(0)
  expect((await b.sales.summary()).voided).toHaveLength(1)
  expect(await b.reports.voidSummary(null, null)).toEqual({ voidedCount: 1, voidedNet: 95 })
  expect(await b.reports.totals(null, null)).toMatchObject({ revenue: 0, pendingLab: 0, orderCount: 0 })
  const bounds = (await b.reports.storeDay(app.today()))!
  const report = await b.closing.report(bounds)
  expect(report).toMatchObject({ status: 'ready', report: { voidCount: 1, expectedTotal: 0, expectedCash: 0 } })
  const shift = await b.closing.close({ ...bounds, countedCash: 0 })
  expect(shift.variance).toBe(0)
  expect(await b.closing.list(5)).toEqual([shift])
  expect((await db.getAll('outbox')).every(op => op.sid === app.session().sid && op.a === owner.actor)).toBe(true)
  expect(fetch).not.toHaveBeenCalled()
})

it('treats percent and underscore literally, pages equal timestamps and joins names', async () => {
  const { backend: b, db } = await setup()
  for (const name of ['a%_b', 'a123xb', 'a%xc']) await b.customers.add({ name, phone: null, email: null, city: null })
  const matches = await b.customers.search('%_')
  expect(matches.map(c => c.name)).toEqual(['a%_b'])
  expect((await b.customers.page(1, 2)).rows).toHaveLength(1)
  expect((await b.search.global('%_')).customers).toEqual(matches)
  for (const invoice_no of ['000050', '000051', '000052']) {
    await db.add('sales', { id: id(), customer_id: matches[0].id, invoice_no, order_date: '2025-04-18T16:35:00Z' })
  }
  const first = await b.sales.page('all', '%_', null, null, 2)
  expect(first.count).toBe(3)
  expect(first.rows[0].customers?.name).toBe('a%_b')
  const last = first.rows[1]
  const second = await b.sales.page('all', '', null, { order_date: last.order_date!, id: last.id }, 2)
  expect(new Set([...first.rows, ...second.rows].map(s => s.id)).size).toBe(3)
  await expect(b.customers.remove(matches[0].id)).rejects.toMatchObject({ orderCount: 3 })
})

it('writes shipments, receipt costs, notes, settings and access changes through the local API', async () => {
  const { backend: b } = await setup()
  const s = await b.suppliers.add({ name: 'Lab', phone: null, address: null, email: null })
  const purchase = await b.suppliers.addPurchase({ supplier_id: s.id, amount_paid: 0, total_amount: 60, purchase_date: null },
    [{ product_id: product, qty: 10, unit_cost: 6, total_cost: 60 }])
  expect(await b.suppliers.receive(purchase.id)).toBe(1)
  expect((await b.inventory.list())[0]).toMatchObject({ stock_qty: 20, cost_price: 5 })
  const payment = await b.suppliers.addPayment({ purchase_id: purchase.id, amount: 10, paid_at: null, note: null })
  expect(await b.suppliers.payments(purchase.id)).toEqual([payment])
  await b.suppliers.deletePayment(payment.id)
  expect(await b.suppliers.allPayments()).toEqual([])
  await b.notes.add({ body: 'Sample', userId: null })
  const note = (await b.notes.everyone())[0]
  await b.notes.markSeen({ userId: owner.actor, noteId: note.id })
  expect(await b.notes.seen([note.id])).toHaveLength(1)
  await b.notes.remove(note.id)
  await b.settings.save({ key: 'idle_lock_minutes', value: '3' })
  expect(await b.settings.list()).toEqual({ idle_lock_minutes: '3' })
  await b.permissions.toggleRoleGrant({ roleId: sellerId, permCode: 'pos.view', granted: true })
  expect(await b.permissions.roleGrants(sellerId)).toEqual(['pos.view'])
  await b.permissions.setUserOverride({ userId: cashier.actor, permCode: 'pos.view', allow: false })
  expect(await b.permissions.userOverrides(cashier.actor)).toEqual({ 'pos.view': false })
  expect((await b.staff.get(owner.actor))?.role_id).toBe(adminId)
})
