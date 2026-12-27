import { expect, it, vi } from 'vitest'
import { commit, onCommit } from './commit'
import { openRegister } from './db'
import { cart, cashier, connect, fixture, id, owner, product } from './fixtures.test-support'
import { LOG_KINDS, OP_FORMAT, type Payloads } from './ops'
import { contact, initialClock } from './rules/clock'
import { MAX_PAYLOAD_BYTES } from './contract'

it('splits a large collection inside one transaction and carries each prior ledger forward', async () => {
  const db = await fixture()
  const result = await commit(db, owner, 'sale.create', { ...cart(), payments: [] })
  if (result.replay) throw new Error('Expected a new sale')
  const sale_id = result.op.p.id
  const lines = Array.from({ length: 1800 }, () => ({ method: 'cash', amount: 0.01 }))
  const { op, followUps } = await commit(db, owner, 'payment.collect', { sale_id, lines })
  expect(followUps).toHaveLength(1)
  expect(followUps[0].p.expect.paid).toBe(9)
  for (const item of [op, ...followUps]) {
    expect(new TextEncoder().encode(JSON.stringify(item.p)).length).toBeLessThanOrEqual(MAX_PAYLOAD_BYTES)
  }
  expect((await db.get('sales', sale_id)).amount_paid).toBe(18)
  expect(await db.getAllKeys('outbox')).toEqual([1, 2, 3])
})

it('serializes two windows, uses strict durability, notifies after completion and leaves no holes on abort', async () => {
  const db = await fixture()
  const second = await connect(db.name)
  const transactions = vi.spyOn(IDBDatabase.prototype, 'transaction')
  const notices: number[] = []
  const stop = onCommit(change => notices.push(change.commitSeq))
  try {
    const results = await Promise.allSettled(Array.from({ length: 24 }, (_, i) =>
      commit(i % 2 ? db : second, owner, 'stock.adjust', {
        movement_id: id(), product_id: product, qty: i % 6 ? 1 : -999, type: 'adjustment',
      })))
    expect(results.filter(r => r.status === 'rejected')).toHaveLength(4)
    const writes = transactions.mock.calls.filter(([, mode]) => mode === 'readwrite')
    expect(writes).toHaveLength(24)
    for (const [, , options] of writes) expect(options?.durability).toBe('strict')
    const sequence = Array.from({ length: 20 }, (_, i) => i + 1)
    expect(await db.getAllKeys('outbox')).toEqual(sequence)
    expect(await db.get('meta', 'commitSeq')).toBe(20)
    expect(await db.get('meta', 'nextSeq')).toBe(21)
    expect(notices).toEqual(sequence)
    expect((await db.get('inventory', product)).stock_qty).toBe(30)
  } finally {
    stop()
    transactions.mockRestore()
  }
})

it('rolls back a late outbox key failure, including the mirror, sequence, invoice and drafts', async () => {
  const db = await fixture()
  const input = cart('000015')
  const draft = { userId: owner.actor, idempotencyKey: input.idempotency_key }
  await db.put('drafts', draft)
  await db.add('outbox', { s: 1, i: id() })
  const listener = vi.fn()
  const stop = onCommit(listener)
  try {
    await expect(commit(db, owner, 'sale.create', input)).rejects.toThrow()
    expect(listener).not.toHaveBeenCalled()
    for (const table of ['sales', 'sale_payments', 'sale_items', 'stock_movements']) expect(await db.count(table)).toBe(0)
    expect((await db.get('inventory', product)).stock_qty).toBe(10)
    expect(await db.get('drafts', owner.actor)).toEqual(draft)
    expect(await db.get('meta', 'nextSeq')).toBe(1)
    expect(await db.get('meta', 'invoiceNext')).toBe(1)
  } finally { stop() }
})

it('upgrades v1 without losing the outbox and refuses newer data', async () => {
  const db = await connect(undefined, 1)
  const op = { s: 52, i: id() }
  await db.add('outbox', op)
  await db.put('meta', 53, 'nextSeq')
  const name = db.name
  db.close()
  const upgraded = await connect(name)
  expect(await upgraded.get('outbox', 52)).toEqual(op)
  expect(await upgraded.get('meta', 'nextSeq')).toBe(53)
  expect(upgraded.transaction('sales').store.index('invoice_no').unique).toBe(true)
  await expect(openRegister(name, 1)).rejects.toThrow(/newer/)
  expect(await upgraded.count('outbox')).toBe(1)
})

it('allows all five log kinds and a validated owner deactivation even on a stranded, expired register', async () => {
  const db = await fixture()
  await db.put('meta', 'stranded', 'sync')
  const command = id()
  const logs = {
    'session.start': { sid: owner.sid, user_id: owner.actor },
    'session.end': { sid: owner.sid, user_id: owner.actor, reason: 'idle' },
    'credential.set': { user_id: cashier.actor, by: owner.actor, kind: 'reset' },
    'auth.lockout': { user_id: owner.actor, failures: 5, until: new Date().toISOString() },
    'clock.reset': { source: 'pc' },
  } as const
  expect(new Set(Object.keys(logs))).toEqual(LOG_KINDS)
  for (const state of ['active', 'pending', 'grace', 'expired', 'none', 'revoked']) {
    await db.put('meta', { state }, 'license')
    for (const k of Object.keys(logs) as (keyof typeof logs)[]) {
      await commit(db, k === 'auth.lockout' ? { ...owner, sid: null } : owner, k, logs[k])
    }
    await expect(commit(db, owner, 'sale.create', cart())).rejects.toThrow('stranded')
  }
  const apply = () => commit(db, { actor: owner.actor, sid: null }, 'staff.set_access',
    { user_id: cashier.actor, active: false, via_command: command })
  await expect(apply()).rejects.toThrow(/command/)
  await db.put('meta', { id: command, kind: 'staff.deactivate', user_id: cashier.actor }, 'pendingCommand:' + command)
  const { op } = await apply()
  expect(op.sid).toBeUndefined()
  expect((await db.get('users', cashier.actor)).is_active).toBe(false)
  expect(await db.get('meta', 'command:' + command)).toBe(31)
  await expect(apply()).rejects.toThrow(/command/)
})

it('blocks only non-active licences or stranded state, even 400 days after last contact', async () => {
  const db = await fixture()
  for (const state of ['pending', 'grace', 'expired', 'none', 'revoked']) {
    await db.put('meta', { state }, 'license')
    await expect(commit(db, owner, 'sale.create', cart())).rejects.toThrow(/licence/)
  }
  await db.put('meta', { state: 'active', expires_at: new Date(Date.now() + 86400000).toISOString() }, 'license')
  const past = Date.now() - 400 * 86400000
  await db.put('meta', contact(initialClock, past, past), 'clock')
  for (const state of ['held', 'diverged', 'reclaim_required', 'backoff', 'needs_update']) {
    await db.put('meta', { state }, 'sync')
    await commit(db, owner, 'sale.create', cart())
  }
  expect(await db.count('sales')).toBe(5)
  expect(await db.get('meta', 'nextSeq')).toBe(6)
})

it('refuses secrets, oversized payloads and invalid ids before storing a log entry', async () => {
  const db = await fixture()
  const secret = { user_id: owner.actor, by: owner.actor, kind: 'reset', pin: '1234' }
  await expect(commit(db, owner, 'credential.set', secret)).rejects.toThrow(/Unexpected field/)
  const big: Payloads['note.upsert'] = { id: id(), body: 'أ'.repeat(66000), user_id: null }
  await expect(commit(db, owner, 'note.upsert', big)).rejects.toThrow(/128 KB/)
  await expect(commit(db, owner, 'role.create', { id: 'bad', name: 'Whatever' })).rejects.toThrow(/identifier/)
  expect(await db.count('outbox')).toBe(0)
  expect(Object.keys(OP_FORMAT)).toHaveLength(39)
})
