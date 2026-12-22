import { afterEach, expect, it, vi } from 'vitest'
import { createLocal } from '../../data/backend/local'
import { connect, fixture, owner, cashier, adminId, sellerId, store } from './fixtures.test-support'
import { changePin, checkPin, lockSeconds, newCredential, verifyPin } from './pins'
import { commit } from './commit'
import { idleLock } from './idle'

const windows: ReturnType<typeof createLocal>[] = []
afterEach(() => {
  for (const app of windows.splice(0)) app.dispose()
  vi.restoreAllMocks()
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

async function pair() {
  const db = await fixture()
  const a = createLocal(db)
  const b = createLocal(await connect(db.name))
  windows.push(a, b)
  await db.put('credentials', await newCredential(owner.actor, '745390', true))
  await db.put('credentials', await newCredential(cashier.actor, '4802', false))
  return { db, a, b }
}

it('applies PIN length, sequences, repeating blocks and the lockout ceiling', () => {
  for (const pin of ['0000', '111111', '1212', '1234', '654321', '7890', '123', 'a432', '12345 ']) {
    expect(() => checkPin(pin, false)).toThrow()
  }
  expect(() => checkPin('4802', true)).toThrow()
  expect(() => checkPin('4802', false)).not.toThrow()
  expect([4, 5, 6, 7, 8, 9, 10, 11, 50].map(lockSeconds)).toEqual([0, 60, 120, 240, 480, 960, 1800, 1800, 1800])
})

it('persists failed attempts across windows, logs the lock atomically and clears it after successful unlock', async () => {
  const { db, a, b } = await pair()
  const uid = cashier.actor
  const now = vi.spyOn(Date, 'now').mockReturnValue(Date.parse('2026-08-12T12:00Z'))
  for (let n = 0; n < 3; n++) await expect(verifyPin(db, uid, '9897')).rejects.toThrow('Incorrect')
  await Promise.all([a, b].map(w => expect(w.auth.signIn(uid, '9897')).rejects.toThrow()))
  expect((await db.get('credentials', uid)).failures).toBe(5)
  expect((await db.get('outbox', 1)).p).toMatchObject({ user_id: uid, failures: 5, until: '2026-08-12T12:01:00.000Z' })
  await expect(b.auth.signIn(uid, '4802')).rejects.toThrow('locked')
  now.mockReturnValue(Date.now() + 61000)
  await expect(b.auth.signIn(uid, '7897')).rejects.toThrow('120 s')
  now.mockReturnValue(Date.now() + 121000)
  await b.auth.signIn(uid, '4802')
  expect((await db.get('credentials', uid)).failures).toBe(0)
  expect(await a.auth.session()).toBeNull()
}, 15000)

it('keeps two actors independent, fences stale sessions at commit and never logs a PIN', async () => {
  const { db, a, b } = await pair()
  await a.auth.signIn(owner.actor, '745390')
  expect(await b.auth.session()).toBeNull()
  await b.auth.signIn(cashier.actor, '4802')
  expect(a.session().actor).toBe(owner.actor)
  const old = b.session()
  await expect(b.changePin(owner.actor, '745980', '')).rejects.toThrow('Owner')
  await expect(b.changePin(cashier.actor, '2536', '9841')).rejects.toThrow('Incorrect')
  await a.changePin(cashier.actor, '2536', '')
  await expect(commit(db, old, 'clock.reset', { source: 'pc' })).rejects.toThrow('locked')
  await b.refresh()
  expect(await b.auth.session()).toBeNull()
  await b.auth.signIn(cashier.actor, '2536')
  await b.changePin(cashier.actor, '3580', '2536')
  await b.refresh()
  expect(await b.auth.session()).toBeNull()
  const reject = vi.fn().mockRejectedValue(new Error('Offline'))
  await expect(changePin(db, a.session(), owner.actor, '962742', 'secret', reject)).rejects.toThrow('Offline')
  expect(reject).toHaveBeenCalledOnce()
  await a.backend.staff.create({ username: 'Dana', role_id: sellerId, full_name: 'D', password: '8742', store_id: store.id })
  expect((await db.getAll('outbox')).slice(-2).map(op => op.k)).toEqual(['staff.create', 'credential.set'])
  const record = await db.get('credentials', cashier.actor)
  expect(record.iterations).toBe(600000)
  expect(record.salt.byteLength).toBe(16)
  expect(JSON.stringify(await db.getAll('outbox'))).not.toMatch(/password|hash|salt|verifier|credentials|"8742"|"2536"|"3580"/)
  const reloaded = createLocal(await connect(db.name))
  windows.push(reloaded)
  expect(await reloaded.auth.session()).toBeNull()
}, 15000)

it('requires the owner for administrator resets and releases an inactive cashier on every connection', async () => {
  const { a, b } = await pair()
  await a.auth.signIn(owner.actor, '745390')
  await a.backend.staff.create({ username: 'second', role_id: adminId, full_name: 'B', password: '837958', store_id: store.id })
  const admin = (await a.backend.staff.list()).find(u => u.username === 'second')!
  await b.auth.signIn(cashier.actor, '4802')
  await expect(b.changePin(admin.id, '974832', '')).rejects.toThrow('Cannot reset')
  await a.changePin(admin.id, '974832', '')
  await a.backend.staff.setAccess({ id: cashier.actor, is_active: false, role_id: sellerId })
  await b.refresh()
  expect(await b.auth.session()).toBeNull()
  await expect(b.auth.signIn(cashier.actor, '4802')).rejects.toThrow('Invalid session')
}, 15000)

it('locks after inactivity even if the next input arrives before the timer wakes', () => {
  vi.useFakeTimers()
  vi.stubGlobal('window', new EventTarget())
  const lock = vi.fn()
  const stop = idleLock(5, lock)
  vi.advanceTimersByTime(290000)
  window.dispatchEvent(new Event('keydown'))
  vi.advanceTimersByTime(20000)
  expect(lock).not.toHaveBeenCalled()
  vi.setSystemTime(Date.now() + 300000)
  window.dispatchEvent(new Event('focus'))
  expect(lock).toHaveBeenCalledOnce()
  stop()
})

it('rolls back a failed administrator PIN setup together with the staff creation and sequence', async () => {
  const { a, db } = await pair()
  await a.auth.signIn(owner.actor, '745390')
  const before = await db.get('meta', 'nextSeq')
  await expect(a.backend.staff.create({
    username: 'test', role_id: adminId, full_name: 'User', password: '3829', store_id: store.id,
  })).rejects.toThrow('6 digits')
  expect(await db.count('credentials')).toBe(2)
  expect(await db.count('users')).toBe(2)
  expect(await db.get('meta', 'nextSeq')).toBe(before)
})

it('upgrades a prior iteration count and permits a verified owner reset only for the same user', async () => {
  const { a, db } = await pair()
  const uid = owner.actor
  const old = await db.get('credentials', uid)
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode('745390'), 'PBKDF2', false, ['deriveBits'])
  const hash = new Uint8Array(await crypto.subtle.deriveBits({ name: 'PBKDF2', iterations: 150000,
    hash: 'SHA-256', salt: old.salt }, key, 256))
  await db.put('credentials', { ...old, iterations: 150000, hash })
  await a.auth.signIn(uid, '745390')
  expect((await db.get('credentials', uid)).iterations).toBe(600000)
  const online = vi.fn().mockResolvedValue(undefined)
  await changePin(db, a.session(), uid, '357968', 'owner password', online)
  expect(online).toHaveBeenCalledWith(uid, 'owner password')
  await a.refresh()
  expect(await a.auth.session()).toBeNull()
  await a.auth.signIn(uid, '357968')
  expect(a.session().actor).toBe(uid)
}, 15000)
