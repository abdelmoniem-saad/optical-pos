import { expect, it, vi } from 'vitest'
import { commit } from '../commit'
import { draftWriter, editRevision, pruneDrafts, readDraft, saveDraft, type Draft } from '../drafts'
import { expectation } from './tender'
import { cart, connect, fixture, id, owner } from '../fixtures.test-support'
import { reserveInvoice, seedInvoices } from './invoice'

it('discards a late re-checkout draft but allows the next edit of that same invoice', async () => {
  const db = await fixture()
  const order = cart()
  const created = await commit(db, owner, 'sale.create', order)
  if (created.replay) throw new Error('Unexpected replay')
  const saleId = created.op.p.id
  const draft: Draft = {
    userId: owner.actor, saleId, invoiceNo: order.invoice_no, draftVersion: 1, idempotencyKey: null,
    state: order, updatedAt: Date.now(), photoPaths: [], editRevision: await editRevision(db, owner.actor),
  }
  await saveDraft(db, draft)
  await commit(db, owner, 'sale.recheckout', { ...order, sale_id: saleId, expect: expectation(order.payments) })
  await saveDraft(db, draft)
  expect(await readDraft(db, owner.actor)).toBeUndefined()
  await saveDraft(db, { ...draft, editRevision: await editRevision(db, owner.actor) })
  expect((await readDraft(db, owner.actor))?.draft.saleId).toBe(saleId)
})

it('reserves fifty distinct numbers across two windows and never lowers the high-water mark', async () => {
  const db = await fixture()
  const other = await connect(db.name)
  const users = Array.from({ length: 50 }, id)
  const numbers = await Promise.all(users.map((uid, i) => reserveInvoice(i % 2 ? db : other, uid)))
  expect(new Set(numbers).size).toBe(50)
  expect(await reserveInvoice(db, users[0], numbers[0])).toBe(numbers[0])
  const name = db.name
  db.close()
  other.close()
  const reopened = await connect(name)
  expect((await readDraft(reopened, users[0]))?.draft.invoiceNo).toBe(numbers[0])
  expect(await seedInvoices(reopened, 3)).toBe(51)
  await reopened.put('sales', { id: id(), invoice_no: '999999' })
  expect(await seedInvoices(reopened, 6)).toBe(1000000)
  expect(await reserveInvoice(reopened, users[0])).toBe('1000000')
  expect(await seedInvoices(reopened, 9, true)).toBe(1001001)
})

it('renumbers colliding checkouts and moves only their draft photos in the same transaction', async () => {
  const db = await fixture()
  const first = await reserveInvoice(db, owner.actor)
  const order = cart(first)
  const path = '/orders/000001-rx-test.jpg'
  await db.put('images', { path, status: 'draft', full: 'image' })
  await commit(db, owner, 'sale.create', cart(first))
  const draft = { ...await db.get('drafts', owner.actor), idempotencyKey: order.idempotency_key }
  await saveDraft(db, draft)
  const result = await commit(db, owner, 'sale.create', { ...order, rx_image_path: path })
  if (result.replay) throw new Error('unexpected replay')
  const next = '/orders/000002-rx-test.jpg'
  expect(result.op.p).toMatchObject({ invoice_no: '000002', renumbered_from: first, rx_image_path: next })
  expect(await db.get('images', path)).toBeUndefined()
  expect(await db.get('images', next)).toMatchObject({ status: 'pending', ref_seq: 2, full: 'image' })
  expect(await readDraft(db, owner.actor)).toBeUndefined()
  await saveDraft(db, draft)
  expect(await readDraft(db, owner.actor)).toBeUndefined()
})

it('debounces drafts, keeps incompatible versions read-only and prunes only abandoned draft images', async () => {
  const db = await fixture()
  await reserveInvoice(db, owner.actor)
  const draft: Draft = await db.get('drafts', owner.actor)
  const writer = draftWriter(db, e => { throw e })
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
  try {
    writer.schedule({ ...draft, state: 'first' })
    writer.schedule({ ...draft, state: 'second', photoPaths: ['a', 'b'] })
    await vi.advanceTimersByTimeAsync(299)
    expect((await readDraft(db, owner.actor))?.draft.state).toBeNull()
    await vi.advanceTimersByTimeAsync(1)
    expect((await readDraft(db, owner.actor))?.draft.state).toBe('second')
  } finally { vi.useRealTimers() }
  const other = id()
  await db.put('drafts', { ...draft, userId: other, draftVersion: 2, updatedAt: draft.updatedAt + 31 * 86400000 })
  expect((await readDraft(db, other))?.readOnly).toBe(true)
  await expect(reserveInvoice(db, other)).rejects.toThrow(/Update required/)
  await db.put('images', { path: 'a', status: 'draft' })
  await db.put('images', { path: 'b', status: 'pending' })
  await pruneDrafts(db, draft.updatedAt + 31 * 86400000)
  expect(await db.getAllKeys('images')).toEqual(['b'])
  expect(await db.getAllKeys('drafts')).toEqual([other])
})
