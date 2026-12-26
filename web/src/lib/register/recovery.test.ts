import { afterEach, expect, it, vi } from 'vitest'
import { authorize, convertStaff, type Claim } from '../../../../supabase/functions/create-register/authz'
import { accessFolder, makeBackup, readBackup, writeBackup, type Archive, type Folder, type Row } from './backup'
import { commit } from './commit'
import { cart, cashier, connect, fixture, id, owner, product, store } from './fixtures.test-support'
import { startSession, verifyPin } from './pins'
import { CATALOG, DAY } from './protocol'
import { checkDevice, history, prepare, protectStorage, type Gateway, type Plan, type Rpc } from './provision'
import { activate, importPlan, preflight, staffForPins } from './recovery'

afterEach(() => vi.unstubAllGlobals())
const pins = { [owner.actor]: '839172' }
const credential = { storeId: store.id, epoch: 4, email: 'pc@example.test', uid: id(), password: 'secret-pc' }
const review = async () => {}
const file = (archive: Archive): Plan => ({ archive, mode: 'file', expected: 0, maxInvoice: 0, lastSeq: archive.ackedSeq })

function server(archive: Archive, lastSeq = 0, accepted: string[] = []) {
  const tables: Record<string, Array<Record<string, unknown>>> = {
    ...archive.mirror, stores: [{ ...store, register_only: true }], store_licenses: [], invoice_counter: [{ next_val: 8 }],
  }
  delete tables.prescriptions
  delete tables.note_seen
  const calls: string[] = []
  const rpc = async (name: string, args: Record<string, unknown> = {}) => {
    calls.push(name)
    if (name === 'register_ping') return { current: true, epoch: credential.epoch, acked_seq: lastSeq, min_protocol: 1,
      catalog: CATALOG, server_now: new Date().toISOString(), license: { state: 'active' } }
    if (name === 'register_export_heads') return Object.entries(tables).map(([table_name, rows]) =>
      ({ table_name, row_count: rows.length, bytes: 100 }))
    if (name === 'register_export') {
      const table = String(args.p_table)
      const start = Number(args.p_after)
      const rows = tables[table].slice(start, start + 500)
      return { table, rows, after: String(start + rows.length), more: start + rows.length < tables[table].length }
    }
    if (name === 'register_export_ops') return Array.from({ length: Number(args.p_limit) }, (_, index) => {
      const seq = Number(args.p_from_seq) + index
      return { seq, status: 'ok', op_id: accepted[seq - 1] ?? id() }
    })
    throw new Error(name)
  }
  const claim = vi.fn(async (_request: Claim) => {
    calls.push('claim')
    return { credential, lastSeq, maxInvoice: lastSeq, until: new Date(Date.now() + DAY).toISOString() }
  })
  const gateway: Gateway = { owner: owner.actor, storeId: store.id, epoch: 3, ownerRpc: rpc as Rpc,
    register: (_c, run) => run(rpc as Rpc), claim }
  return { gateway, claim, calls, tables }
}

it('rechecks storage protection without re-registering the PC or trusting the request alone', async () => {
  const persisted = vi.fn().mockResolvedValue(false)
  const persist = vi.fn().mockResolvedValue(true)
  vi.stubGlobal('navigator', { storage: { persisted, persist } })
  await expect(protectStorage()).rejects.toThrow(/not protected/)
  persisted.mockResolvedValueOnce(false).mockResolvedValue(true)
  await protectStorage()
  await protectStorage()
  expect(persist).toHaveBeenCalledTimes(2)
  persisted.mockRejectedValue(new Error('unavailable'))
  await expect(protectStorage()).rejects.toThrow(/not protected/)
})

it('requires a fixed origin, Chrome installation, a dedicated profile and actual persistent storage', async () => {
  const origin = 'https://pc.example.test'
  const items = new Map()
  const persisted = vi.fn(async () => false)
  vi.stubGlobal('window', { isSecureContext: true })
  vi.stubGlobal('location', { origin })
  vi.stubGlobal('navigator', { locks: {}, userAgent: 'Chrome/140', storage: { persisted, persist: vi.fn(async () => true) } })
  vi.stubGlobal('matchMedia', () => ({ matches: false }))
  vi.stubGlobal('localStorage', { getItem: (k: string) => items.get(k), setItem: (k: string, v: string) => items.set(k, v) })
  await expect(checkDevice('https://wrong.example.test')).rejects.toThrow(/permanent/)
  await expect(checkDevice(origin)).rejects.toThrow(/Install/)
  vi.stubGlobal('matchMedia', () => ({ matches: true }))
  await expect(checkDevice(origin)).rejects.toThrow(/protected/)
  persisted.mockResolvedValue(true)
  items.set('lensy-query-cache', 'old')
  await expect(checkDevice(origin)).rejects.toThrow(/dedicated/)
  items.clear()
  await checkDevice(origin)
  expect(items.get('lensypos-device')).toBe('register')
})

it('requires a verified owner and 034, ignores client identity fields and never marks a partial staff conversion done', async () => {
  const facts = { owner: true, platform: false, licensed: true, uid: owner.actor, store: store.id, schema: 34 }
  const request: Claim = { storeId: store.id, mode: 'reclaim', attempt: id(), expected: 3, acked: 0, ids: [id()] }
  for (const patch of [{ owner: false }, { platform: true }, { licensed: false }, { store: id() }, { schema: 33 }]) {
    expect(() => authorize({ ...facts, ...patch }, request)).toThrow()
  }
  expect(() => authorize(facts, { ...request, ids: undefined })).toThrow(/outbox/)
  expect(authorize(facts, request)).toMatchObject({ p_store: store.id, p_owner: owner.actor, p_ids: request.ids })
  const mark = vi.fn()
  await expect(convertStaff([cashier.actor], owner.actor, async () => { throw new Error('offline') }, mark)).rejects.toThrow()
  expect(mark).not.toHaveBeenCalled()
  await expect(convertStaff([owner.actor], owner.actor, vi.fn(), mark)).rejects.toThrow()
  await convertStaff([], owner.actor, vi.fn(), mark)
  expect(mark).toHaveBeenCalledWith([])
})

it('claims before the size estimate and paged export, sets PINs atomically and resumes a failed snapshot close', async () => {
  const sample = await fixture()
  const archive = await readBackup((await makeBackup(sample)).json)
  const db = await connect()
  const { gateway, calls, tables } = server(archive, 5)
  tables.sales.push({ id: id(), invoice_no: '000071', store_id: store.id })
  const plan = await prepare(db, gateway, 'setup', 0, async bytes => {
    expect(bytes).toBe(2500)
    expect(calls).toEqual(['claim','register_ping','register_export_heads'])
  })
  expect(staffForPins(plan.archive!)[0]).toMatchObject({ id: owner.actor, owner: true })
  expect(await db.count('sales')).toBe(0)
  await expect(importPlan(db, plan, { expected: 0 }, { [owner.actor]: '111111' })).rejects.toThrow()
  expect(await db.count('users')).toBe(0)
  await importPlan(db, plan, { expected: 0 }, pins)
  expect(await db.get('meta','invoiceNext')).toBe(72)
  expect(await db.get('meta','ackedSeq')).toBe(5)
  expect((await db.getAll('outbox')).map(op => op.k)).toEqual(['session.start','credential.set','session.end'])
  expect(await db.get('meta','registerCredential')).toBeUndefined()
  await expect(activate(db, async () => { throw new Error('connection') })).rejects.toThrow(/connection/)
  await expect(commit(db, owner, 'sale.create', cart())).rejects.toThrow(/Finish/)
  await activate(db, async c => { expect(c).toEqual(credential) })
  expect(await db.get('meta','registerCredential')).toEqual(credential)
  await expect(verifyPin(db, owner.actor, pins[owner.actor])).resolves.toBeDefined()
  expect(await db.count('credentials')).toBe(1)
  expect(JSON.stringify(await db.getAll('outbox'))).not.toContain(pins[owner.actor])
})

it('keeps a resumable attempt on interrupted setup, validates shop scope and uses a takeover invoice gap', async () => {
  const sample = await fixture()
  const db = await connect()
  const { gateway, tables, claim } = server(await readBackup((await makeBackup(sample)).json))
  tables.customers.push({ id: id(), store_id: id() })
  await expect(prepare(db, gateway, 'takeover', 0, review)).rejects.toThrow(/Wrong shop/)
  expect(await db.get('meta','store')).toBeUndefined()
  tables.customers = []
  const stale = await prepare(db, gateway, 'takeover', 0, review)
  const plan = await prepare(db, gateway, 'takeover', 0, review)
  await expect(importPlan(db, stale, { expected: 0 }, pins)).rejects.toThrow(/changed/)
  expect(claim.mock.calls[1][0]).toMatchObject({ resume: true, attempt: claim.mock.calls[0][0].attempt })
  await importPlan(db, plan, { expected: 0 }, pins)
  expect(await db.get('meta','invoiceNext')).toBe(1008)
})

it('backs up one consistent view, omits credentials and drafts, checks integrity and retains only recent thumbnails', async () => {
  const db = await fixture()
  await db.put('meta', credential, 'registerCredential')
  await db.put('meta', 'secret-refresh', 'auth:test')
  await db.put('meta', 'secret-handle', 'backupFolder')
  await db.put('credentials', { userId: owner.actor, hash: 'secret-hash' })
  await db.put('users', { ...await db.get('users', cashier.actor), password_hash: 'secret-legacy' })
  await db.put('drafts', { userId: owner.actor, state: 'secret-draft' })
  await commit(db, owner, 'sale.create', cart())
  for (const [i, status] of ['pending','uploaded','uploaded','draft','set_aside'].entries()) {
    const path = 'store/' + store.id + '/orders/' + i + '.jpg'
    await db.add('images', { path, status, ref_seq: 1, createdAt: Date.now() - (i === 2 ? 31 : 1) * DAY,
      full: new Blob(['large']), thumb: new Blob(['small']) })
  }
  const backup = await makeBackup(db)
  expect(backup.json).not.toMatch(/secret-|credentials|password_hash|session:|backupFolder/)
  expect(backup.name).toMatch(/^lensy-.{8}-\d{8}-\d{4}-s2.json$/)
  const archive = await readBackup(backup.json)
  expect(archive.images).toHaveLength(3)
  expect(await archive.images[0].full?.text()).toBe('large')
  expect(archive.images[1].full).toBeUndefined()
  expect(await archive.images[1].thumb?.text()).toBe('small')
  expect((await readBackup((await makeBackup(db,'archive')).json)).images).toHaveLength(4)
  await expect(readBackup(backup.json.replace('"nextSeq":2','"nextSeq":9'))).rejects.toThrow(/Invalid backup/)
  const ops = await makeBackup(db, 'ops')
  expect(ops.json).not.toContain('"mirror"')
  await expect(readBackup(ops.json)).rejects.toThrow()
})

it('protects unsent or skipped changes, rejects stale previews and rolls back a failed replacement', async () => {
  const db = await fixture()
  await commit(db, owner, 'session.start', { sid: owner.sid, user_id: owner.actor })
  const guard = { expected: 1, session: owner, discard: 'DISCARD' }
  await expect(preflight(db, guard, true)).rejects.toThrow(/Export/)
  const copy = await makeBackup(db)
  await db.put('meta', copy.evidence, 'exportEvidence')
  await expect(preflight(db, { ...guard, discard: '' }, true)).rejects.toThrow(/DISCARD/)
  await preflight(db, guard, true)
  const archive = await readBackup(copy.json)
  // A duplicate in a later batch must undo earlier batches and the clear.
  archive.mirror.inventory = Array.from({ length: 600 }, (_, n) => ({
    id: id(), store_id: store.id, name: 'Replacement ' + n, sku: 'SKU' + n,
  }))
  archive.mirror.inventory.push({ ...archive.mirror.inventory[0], id: id() })
  await expect(importPlan(db, { ...file(archive), expected: 1 }, guard, pins)).rejects.toThrow()
  expect(await db.count('inventory')).toBe(1)
  expect(await db.get('inventory', product)).toMatchObject({ name: 'Frame', stock_qty: 10 })
  expect(await db.count('outbox')).toBe(1)
  expect(await db.get('meta','commitSeq')).toBe(1)
  await commit(db, owner, 'sale.create', cart())
  await expect(preflight(db, guard, true)).rejects.toThrow(/changed/)
  await expect(preflight(db, { ...guard, expected: 2 }, true)).rejects.toThrow(/Export/)
  expect(await db.count('sales')).toBe(1)
})

it('restores offline, trades, then rebases after 1200 newer invoices and rewrites the photo and movement', async () => {
  const original = await fixture()
  const archive = await readBackup((await makeBackup(original)).json)
  const db = await connect()
  await importPlan(db, file(archive), { expected: 0 }, pins)
  expect(await db.get('meta','register')).toEqual({ epoch: null, auditEpoch: 3 })
  expect(await db.get('meta','invoiceNext')).toBe(1001)
  expect(await db.get('meta','sync')).toEqual({ state: 'reclaim_required' })
  const session = await startSession(db, owner.actor, pins[owner.actor])
  const path = 'store/' + store.id + '/orders/001001-rx-example.jpg'
  await db.add('images', { path, status: 'draft', full: new Blob(['rx']), createdAt: Date.now() })
  const result = await commit(db, session, 'sale.create', { ...cart('001001'), rx_image_path: path })
  if (result.replay) throw new Error('Unexpected replay')
  const { gateway, tables, calls } = server(archive, 1200)
  tables.sales = Array.from({ length: 1200 }, (_, n): Row =>
    ({ id: id(), invoice_no: String(n + 1).padStart(6,'0'), store_id: store.id }))
  const expected = await db.get('meta','commitSeq')
  const plan = await prepare(db, gateway, 'restore', expected, review)
  expect(calls.filter(call => call === 'register_export_ops')).toHaveLength(3)
  const changes = await importPlan(db, plan, { session, expected })
  expect(changes).toEqual([{ from: '001001', to: '001201' }])
  expect(await db.get('meta','invoiceNext')).toBe(1202)
  expect(await db.count('sales')).toBe(1201)
  expect(await db.get('sales', result.op.p.id)).toMatchObject({ invoice_no: '001201', rx_image_path: path.replace('001001','001201') })
  const op = (await db.getAll('outbox')).at(-1)
  expect(op).toMatchObject({ i: result.op.i, s: 1205, e: 4, p: { invoice_no: '001201', renumbered_from: '001001' } })
  expect((await db.getAll('images'))[0]).toMatchObject({ ref_seq: op.s, path: op.p.rx_image_path })
  expect((await db.getAll('stock_movements'))[0].ref_no).toBe('001201')
  expect((await db.get('inventory', product)).stock_qty).toBe(9)
  await activate(db, review)
  expect((await db.get('meta','sync')).state).toBe('idle')
})

it('recognises lost acknowledgements including dup_import, and rejects missing pages', async () => {
  const db = await fixture()
  await commit(db, owner, 'session.start', { sid: owner.sid, user_id: owner.actor })
  await commit(db, owner, 'sale.create', cart())
  const archive = await readBackup((await makeBackup(db)).json)
  const ids = archive.outbox.map(o => o.i)
  const { gateway } = server(archive, 2, ids)
  const plan = await prepare(db, gateway, 'restore', 2, review)
  await importPlan(db, plan, { expected: 2, session: owner })
  expect(await db.count('outbox')).toBe(0)
  expect(await db.count('sale_payments')).toBe(2)
  expect((await db.get('inventory', product)).stock_qty).toBe(9)
  const log = async () => [{ seq: 1, status: 'dup_import', detail: { op_id: ids[0] } }]
  expect((await history(log as Rpc, 0, 1)).get(ids[0])).toBe(1)
  await expect(history(log as Rpc, 1, 2)).rejects.toThrow(/Missing/)
})

it('attests every outbox id, refuses foreign history and keeps genuine operation ids on reclaim', async () => {
  const db = await fixture()
  await commit(db, owner, 'session.start', { sid: owner.sid, user_id: owner.actor })
  await commit(db, owner, 'sale.create', cart())
  const archive = await readBackup((await makeBackup(db)).json)
  const { gateway, claim } = server(archive, 1)
  claim.mockRejectedValueOnce(new Error('foreign_ops'))
  await expect(prepare(db, gateway, 'reclaim', 2, review)).rejects.toThrow('foreign_ops')
  expect(claim.mock.calls[0][0]).toMatchObject({ mode: 'reclaim', acked: 0, ids: archive.outbox.map(o => o.i) })
  expect((await db.get('meta','register')).epoch).toBe(3)
  const plan = await prepare(db, gateway, 'reclaim', 2, review)
  await importPlan(db, plan, { expected: 2, session: owner })
  expect(await db.getAll('outbox')).toEqual(archive.outbox)
  expect(await db.get('meta','register')).toMatchObject({ epoch: 4 })
})

it('requests folder permission, writes before pruning and leaves unrelated files untouched', async () => {
  const db = await fixture()
  const file = await makeBackup(db)
  const events: string[] = []
  const folder = {
    requestPermission: vi.fn().mockResolvedValueOnce('denied').mockResolvedValue('granted'),
    getFileHandle: async () => ({ createWritable: async () => ({
      write: async () => events.push('write'), close: async () => events.push('close'),
    }) }),
    async *keys() {
      for (let n = 1; n <= 32; n++) yield file.prefix + '20250101-1300-s' + n + '.json'
      yield 'unrelated.json'
      yield file.prefix + 'notes.json'
    },
    removeEntry: async (name: string) => events.push(name),
  } as unknown as Folder
  expect(await accessFolder(folder)).toBeUndefined()
  expect(await accessFolder(folder)).toBe(folder)
  await writeBackup(folder, file)
  expect(events).toEqual(['write','close',...[3,2,1].map(n => file.prefix + '20250101-1300-s' + n + '.json')])
})
