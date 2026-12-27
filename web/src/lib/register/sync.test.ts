import { createHash } from 'node:crypto'
import { afterEach, expect, it, vi } from 'vitest'
import { ALL_CODES } from '../../data/permissionModel'
import { commit } from './commit'
import { cashier, cart, connect, fixture, id, owner, store } from './fixtures.test-support'
import { MONEY_KINDS, type Operation } from './ops'
import {
  backoff, badge, batch, BUILD, bytes, CATALOG, DAY, MINUTE, nextAttempt, skippable,
  type Envelope, type Reply, type Request, type Transport,
} from './protocol'
import { dayAt, storeDayRange } from './rules/time'
import { deliveryStatus, drain, resolveHold, snapshot, uploadOne } from './sync'

afterEach(() => vi.restoreAllMocks())

function ok(acked_seq: number, extras: Partial<Envelope> = {}): Envelope {
  return { current: true, acked_seq, epoch: 3, catalog: CATALOG, server_now: new Date(Date.now()).toISOString(),
    min_protocol: 1, more: false, retry: false, license: { state: 'active' }, commands: [], held: null,
    store_day: storeDayRange(dayAt(Date.now(), 'Africa/Cairo'), 'Africa/Cairo'),
    flags_total: 0, parked_total: 0, skipped_total: 0, results: [], ...extras }
}

function server(fn: (body: Request) => Reply | Promise<Reply>) {
  return { send: vi.fn(async (req: Request) => fn(req)), upload: vi.fn(async () => {}) } satisfies Transport
}

async function notes(n: number) {
  const db = await fixture()
  for (let i = 0; i < n; i++) await commit(db, owner, 'note.upsert', { id: id(), user_id: null, body: 'hello' })
  return db
}

it('recognises the current ordered permission catalog and exact age, traffic and heartbeat thresholds', () => {
  expect(createHash('md5').update(ALL_CODES.join(',')).digest('hex')).toBe(CATALOG)
  const sync = { state: 'idle' } as const
  const now = DAY
  expect(nextAttempt(sync, 0, 0, now, now)).toBe(now + 30 * MINUTE)
  expect(nextAttempt(sync, 0, 0, now, now, now + MINUTE)).toBe(now + MINUTE)
  expect(nextAttempt(sync, 1, now, now, now)).toBe(now + 90_000)
  expect(nextAttempt(sync, 50, now, now, now)).toBe(now)
  expect(nextAttempt(sync, 0, now, now, now, undefined, true)).toBe(now)
  expect(badge(sync, DAY - 1, 0)).toBe('grey')
  expect(badge(sync, DAY, 0)).toBe('amber')
  expect(badge(sync, DAY * 3, 0)).toBe('red')
  expect(badge(sync, 0, 200_000_001)).toBe('amber')
  expect(backoff(0, 0, 0)).toBe(24000)
  expect(backoff(0, 0, 1)).toBe(36000)
  expect(backoff(1, 180000, 0.5)).toBe(180000)
  expect(backoff(8, 0, 0.5)).toBe(1800000)
})

it('distinguishes a clean acknowledgement from a heartbeat, queued images and exceptions', async () => {
  const db = await fixture()
  const summary = async () => ({ ...await snapshot(db), configured: true, pendingPhotos: 0, aside: 0 })
  await drain(db, server(() => ok(0)), true)
  expect(deliveryStatus(await summary())).toBe('local')
  await commit(db, owner, 'sale.create', cart())
  expect(deliveryStatus(await summary())).toBe('waiting')
  const now = vi.spyOn(Date, 'now').mockReturnValue(Date.now())
  const pushedAt = Date.now()
  await drain(db, server(() => ok(1)), true)
  now.mockReturnValue(pushedAt + MINUTE)
  await drain(db, server(() => ok(1)), true)
  const s = await summary()
  expect(s.progress.lastPushAt).toBe(pushedAt)
  expect(s.clock.serverSeenAt).toBe(pushedAt + MINUTE)
  expect(deliveryStatus(s)).toBe('synced')
  expect(deliveryStatus({ ...s, pendingPhotos: 1 })).toBe('waiting')
  expect(deliveryStatus({ ...s, aside: 1 })).toBe('review')
  expect(deliveryStatus({ ...s, progress: { ...s.progress, skipped: 1 } })).toBe('review')
  expect(deliveryStatus({ ...s, configured: false })).toBe('local')
  expect(deliveryStatus({ ...s, next: 3 })).toBe('local')
  expect(deliveryStatus({ ...s, sync: { state: 'backoff' } })).toBe('busy')
  await commit(db, owner, 'note.upsert', { id: id(), body: 'sample', user_id: null })
  await drain(db, server(() => ok(2, { results: [{ s: 2, st: 'refused' }] })), true)
  expect((await summary()).progress.lastRefusal).toBe(2)
  expect(deliveryStatus(await summary())).toBe('review')
})

it('does not poll while offline or ahead of schedule, and counts request, reply and overhead', async () => {
  const db = await fixture()
  const reply = ok(0)
  const client = server(() => reply)
  await drain(db, client, true, () => false)
  expect((await snapshot(db)).sync.state).toBe('idle')
  expect(client.send).not.toHaveBeenCalled()
  await drain(db, client)
  await drain(db, client)
  expect(client.send).toHaveBeenCalledTimes(1)
  const req = client.send.mock.calls[0][0]
  expect(req).toEqual({ p_epoch: 3, p_pending: 0, p_oldest_pending_at: null })
  expect(Object.values(await db.get('meta', 'bytes'))).toEqual([bytes(req) + bytes(reply) + 1536])
})

it('resends the same ids after a lost reply and preserves a sale committed by another window in flight', async () => {
  const now = vi.spyOn(Date, 'now').mockReturnValue(Date.now())
  const db = await notes(2)
  const other = await connect(db.name)
  const original = await db.getAll('outbox')
  const client = server(() => { throw { code: 'timeout', retryAfter: 45000 } })
  await drain(db, client, true)
  const { progress, sync } = await snapshot(db)
  expect(progress.batchOps).toBe(50)
  expect(sync.nextAttemptAt).toBe(Date.now() + 45000)
  await drain(db, client, true)
  expect(client.send).toHaveBeenCalledTimes(1)
  now.mockReturnValue(sync.nextAttemptAt!)
  const retry = server(async body => {
    if (body.p_ops?.[0].s === 1) {
      expect(body.p_ops).toEqual(original)
      await commit(other, owner, 'sale.create', cart())
      return ok(2)
    }
    if (body.p_ops) expect(body.p_ops.map(op => op.k)).toEqual(['sale.create'])
    return ok(3)
  })
  await drain(db, retry)
  expect(retry.send.mock.calls.map(([r]) => r.p_pending)).toEqual([2, 1, 0])
  expect(await snapshot(db)).toMatchObject({ ack: 3, pending: 0, next: 4, sync: { state: 'idle' } })
  expect(await db.count('sales')).toBe(1)
})

it('bounds a replay to ids actually submitted and treats a conflict as unacknowledged', async () => {
  const db = await notes(3)
  await db.put('meta', { ...(await snapshot(db)).progress, batchOps: 1 }, 'progress')
  const client = server(body => body.p_ops?.[0].s === 1 ? ok(3) :
    { current: false, reason: 'quarantined', conflict: { s: 2 } })
  await drain(db, client, true)
  expect(await snapshot(db)).toMatchObject({ pending: 2, ack: 1, sync: { state: 'diverged', s: 2 } })
})

it('only removes the verified prefix on a time-limited duplicate replay', async () => {
  const db = await notes(3)
  const client = server(body => body.p_ops?.[0].s === 1 ? ok(3, { more: true, dup: 1 }) :
    { current: false, reason: 'quarantined', conflict: { s: 2 } })
  await drain(db, client, true)
  expect(await db.getAllKeys('outbox')).toEqual([2, 3])
  expect(client.send.mock.calls[1][0].p_ops?.[0].s).toBe(2)
})

it('releases only the held item on a vendor park and sends the remainder', async () => {
  const db = await notes(2)
  await drain(db, server(() => ok(0, { held: { s: 1, code: 'INT', msg: '' } })), true)
  let ack = 1
  const client = server(body => {
    ack = body.p_ops?.at(-1)?.s ?? ack
    return ok(ack, { parked_total: 1 })
  })
  await drain(db, client, true)
  expect(client.send.mock.calls.flatMap(([r]) => r.p_ops?.map(op => op.s) ?? [])).toEqual([2])
  expect(await snapshot(db)).toMatchObject({ ack: 2, progress: { parked: 1 }, sync: { state: 'idle' } })
})

it.each(['gap', 'ahead', 'missing', 'wrong epoch', 'upgrade', 'catalog', 'retry'] as const)(
  'protects the queue on %s', async scenario => {
    const db = await notes(2)
    if (scenario === 'missing') await db.delete('outbox', 1)
    const client = server(() => {
      switch (scenario) {
        case 'gap': return ok(0, { results: [{ s: 1, st: 'gap' }] })
        case 'ahead': return ok(3)
        case 'wrong epoch': return ok(2, { epoch: 9 })
        case 'upgrade': return ok(0, { min_protocol: 2, upgrade_required: true })
        case 'catalog': return ok(0, { catalog: 'different' })
        case 'retry': return ok(1, { retry: true })
        default: throw new Error('must not send a gap')
      }
    })
    await drain(db, client, true)
    const s = await snapshot(db)
    expect(s.sync.state).toBe(['wrong epoch', 'retry'].includes(scenario) ? 'backoff' :
      ['upgrade', 'catalog'].includes(scenario) ? 'needs_update' : 'diverged')
    expect(s.ack).toBe(scenario === 'retry' ? 1 : 0)
    expect(await db.get('outbox', 2)).toBeDefined()
    if (scenario === 'missing') expect(client.send).not.toHaveBeenCalled()
  })

it.each([
  ['replaced', 'stranded'], ['quarantined', 'diverged'], ['revoked', 'reclaim_required'],
  ['user_banned', 'stranded'], ['invalid_credentials', 'reclaim_required'],
] as const)('stops sending on %s and only blocks sales on takeover', async (reason, state) => {
  const db = await notes(1)
  const client = server(() => {
    if (reason === 'invalid_credentials' || reason === 'user_banned') throw { code: reason }
    return { current: false, reason }
  })
  await drain(db, client, true)
  expect((await snapshot(db)).sync.state).toBe(state)
  const write = commit(db, owner, 'sale.create', cart())
  if (state === 'stranded') await expect(write).rejects.toThrow(/stranded/)
  else await expect(write).resolves.toMatchObject({ replay: false })
  await drain(db, client, true)
  expect(client.send).toHaveBeenCalledTimes(1)
  expect(await db.get('outbox', 1)).toBeDefined()
})

it.each([{ status: 413 }, { code: '57014' }, { code: 'PGRST202' }, { code: '42883' }, { code: 'batch_too_large' }])(
  'backs off without acknowledging %j', async failure => {
    const db = await notes(1)
    const client = server(() => {
      if (failure.code === 'batch_too_large') return ok(0, { retry: true, reason: failure.code })
      throw failure
    })
    await drain(db, client, true)
    const s = await snapshot(db)
    expect(s.sync.state).toBe('backoff')
    expect(s.pending).toBe(1)
    expect(s.progress.batchOps).toBe(['PGRST202', '42883'].includes(failure.code ?? '') ? 100 : 50)
  })

it('adapts to more, then doubles after three successful batches', async () => {
  const db = await notes(7)
  const client = server(body => body.p_ops?.[0].s === 1 ? ok(1, { more: true }) : ok(body.p_ops?.at(-1)?.s ?? 7))
  await drain(db, client, true)
  expect(client.send.mock.calls.map(([r]) => r.p_ops?.length)).toEqual([7, 1, 1, 1, 2, 1, undefined])
})

it('uses UTF-8 bytes, carries a large single op intact and refuses gaps', async () => {
  const db = await notes(2)
  const [a, b] = await db.getAll('outbox')
  a.p.body = 'ش'.repeat(32570)
  expect(batch([a, b], 1, 100)).toEqual([a])
  a.p.body = 'ش'.repeat(36000)
  expect(batch([a, b], 1, 100)).toEqual([a])
  expect(batch([b], 1, 100)).toBeNull()
})

it('applies owner commands once, revokes existing sessions, and flags the next op on a timezone mismatch', async () => {
  const db = await fixture()
  await db.put('meta', { actor: cashier.actor }, 'session:' + cashier.sid)
  const command = { id: id(), user_id: cashier.actor, kind: 'staff.deactivate' } as const
  let ack = 0
  const client = server(body => {
    ack = body.p_ops?.at(-1)?.s ?? ack
    return ok(ack, { commands: [command], store_day: ack ? ok(ack).store_day : null })
  })
  await drain(db, client, true)
  const sent = client.send.mock.calls.flatMap(([r]) => r.p_ops ?? [])
  expect(sent).toHaveLength(1)
  expect(sent[0]).toMatchObject({ k: 'staff.set_access', a: owner.actor, f: ['tz_mismatch'],
    p: { user_id: cashier.actor, active: false, via_command: command.id } })
  expect(await db.get('meta', 'session:' + cashier.sid)).toMatchObject({ revoked: true })
  expect(await db.get('meta', 'command:' + command.id)).toBe(1)
  expect((await db.get('users', cashier.actor)).is_active).toBe(false)
  expect(await db.get('meta', 'timeZoneMismatch')).toBe(false)
})

it('preserves held head through pings, permits sales and retries only after 24h or build change', async () => {
  const now = vi.spyOn(Date, 'now').mockReturnValue(Date.now())
  const db = await notes(1)
  const held = { s: 1, code: 'INT', msg: 'constraint' }
  const client = server(() => ok(0, { held }))
  await drain(db, client, true)
  await commit(db, owner, 'sale.create', cart())
  now.mockReturnValue(Date.now() + DAY - 1)
  await drain(db, client, true)
  expect(client.send.mock.calls[1][0].p_ops).toBeUndefined()
  now.mockReturnValue(Date.now() + 1)
  await drain(db, client)
  expect(client.send.mock.calls[2][0].p_ops).toHaveLength(2)
  const sync = (await snapshot(db)).sync
  await db.put('meta', { ...sync, hold: { ...sync.hold, build: BUILD + '-old' } }, 'sync')
  await drain(db, client)
  expect(client.send.mock.calls[3][0].p_ops).toHaveLength(2)
})

it('requires a live admin, an unchanged held leaf and no dependants before preserving and rewriting it', async () => {
  const db = await notes(1)
  const head: Operation = await db.get('outbox', 1)
  for (const kind of MONEY_KINDS) expect(skippable(kind)).toBe(false)
  for (const kind of ['customer.upsert', 'supplier.upsert', 'staff.create', 'role.create', 'product.upsert', 'purchase.upsert'] as const) {
    expect(skippable(kind)).toBe(false)
  }
  await drain(db, server(() => ok(0, { held: { s: 1, code: 'MAL', msg: '' } })), true)
  await db.put('meta', { actor: cashier.actor }, 'session:' + cashier.sid)
  await expect(resolveHold(db, cashier, head, 'skip')).rejects.toThrow(/Administrator/)
  await db.put('meta', { actor: owner.actor }, 'session:' + owner.sid)
  await expect(resolveHold(db, owner, { ...head, i: id() }, 'skip')).rejects.toThrow(/changed/)
  if (head.k !== 'note.upsert') throw new Error('missing fixture')
  await commit(db, owner, 'note.delete', { id: head.p.id })
  await expect(resolveHold(db, owner, head, 'skip')).rejects.toThrow(/depends/)
  await resolveHold(db, owner, head)
  expect(await db.get('outbox', 1)).toEqual(head)
  expect((await snapshot(db)).sync.state).toBe('idle')
  const other = await notes(1)
  await other.put('meta', { actor: owner.actor }, 'session:' + owner.sid)
  const op = await other.get('outbox', 1)
  await drain(other, server(() => ok(0, { held: { s: 1, code: 'MAL', msg: '' } })), true)
  await resolveHold(other, owner, op, 'Obsolete')
  expect(await other.get('outbox', 1)).toMatchObject({ s: op.s, i: op.i, k: 'noop', p: { skipped: { k: op.k } } })
  expect(await other.get('skipped', 1)).toMatchObject(op)
})

it('retains replaced pending images until the replacing operation is acknowledged, without uploading them', async () => {
  const db = await fixture()
  const paths = ['first', 'next'].map(name => 'store/' + store.id + '/orders/000001-rx-' + name + '.jpg')
  for (const path of paths) await db.add('images', { path, status: 'draft', full: new Blob([path]) })
  const result = await commit(db, owner, 'sale.create', { ...cart(), rx_image_path: paths[0] })
  if (result.replay) throw new Error('Unexpected replay')
  const client = server(() => ok(1))
  await drain(db, client, true)
  await commit(db, owner, 'sale.header', { sale_id: result.op.p.id, rx_image_path: paths[1] })
  await uploadOne(db, client)
  expect(client.upload).not.toHaveBeenCalled()
  expect(await db.count('images')).toBe(2)
  await drain(db, server(() => ok(2)), true)
  await uploadOne(db, client)
  await uploadOne(db, client)
  expect(await db.get('images', paths[0])).toBeUndefined()
  expect(await db.get('images', paths[1])).toMatchObject({ status: 'uploaded' })
  expect(client.upload).toHaveBeenCalledTimes(1)
})

it('sets both images aside for review when the replacement is refused despite a sequence acknowledgement', async () => {
  const db = await fixture()
  const paths = ['a', 'b'].map(name => 'store/' + store.id + '/orders/000001-rx-' + name + '.jpg')
  for (const path of paths) await db.add('images', { path, status: 'draft', full: new Blob([path]) })
  const result = await commit(db, owner, 'sale.create', { ...cart(), rx_image_path: paths[0] })
  if (result.replay) throw new Error('Unexpected replay')
  await commit(db, owner, 'sale.header', { sale_id: result.op.p.id, rx_image_path: paths[1] })
  const client = server(() => ok(2, { results: [{ s: 2, st: 'refused' }] }))
  await drain(db, client, true)
  await uploadOne(db, client)
  expect(client.upload).not.toHaveBeenCalled()
  expect(await db.countFromIndex('images', 'status', 'set_aside')).toBe(2)
})

it('only uploads acknowledged images, counts bytes separately and sets repeated refusals aside', async () => {
  const db = await notes(1)
  const now = vi.spyOn(Date, 'now').mockReturnValue(Date.now())
  const path = 'store/' + store.id + '/orders/000001-rx-abc.jpg'
  await db.put('images', { path, full: new Blob(['photo']), status: 'pending', ref_seq: 1 })
  const client = server(() => ok(1))
  await uploadOne(db, client)
  expect(client.upload).not.toHaveBeenCalled()
  await drain(db, client, true)
  client.upload.mockRejectedValue({ status: 403 })
  for (let n = 0; n < 3; n++) {
    await uploadOne(db, client)
    await uploadOne(db, client)
    now.mockReturnValue(Date.now() + 10 * MINUTE)
  }
  expect(client.upload).toHaveBeenCalledTimes(3)
  expect((await db.get('images', path)).status).toBe('set_aside')
  expect(Object.values(await db.get('meta', 'photoBytes')).reduce<number>((a, b) => a + Number(b), 0)).toBe(3 * (1536 + 5))
  await commit(db, owner, 'sale.create', cart())
  await drain(db, server(() => ok(2)), true)
  expect(await db.count('outbox')).toBe(0)
})
