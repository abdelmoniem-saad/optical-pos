import { commit } from './commit'
import { uuid, validateOperation } from './contract'
import { atomic, timeZone, type RegisterDB, type Tx } from './db'
import type { Operation, Session } from './ops'
import {
  backoff, batch, BUILD, bytes, CATALOG, DAY, nextAttempt, PROTOCOL, skippable, statusOf,
  type Command, type Envelope, type Reply, type Request, type Sync, type Transport,
} from './protocol'
import { contact, eventNow, type Clock } from './rules/clock'
import { readAccess } from './rules/perms'
import { dayAt, storeDayRange } from './rules/time'

interface Progress {
  batchOps: number
  successes: number
  skipped: number
  parked: number
  flags: number
  lastRefusal?: number
  lastPushAt?: number
}
const initial: Progress = { batchOps: 100, successes: 0, skipped: 0, parked: 0, flags: 0 }

export async function snapshot(db: RegisterDB) {
  const tx = db.transaction(['meta', 'outbox'])
  const meta = tx.objectStore('meta')
  const [register, raw, progress, clock, license, ack, next, pending, first, store] = await Promise.all([
    meta.get('register'), meta.get('sync'), meta.get('progress'), meta.get('clock') as Promise<Clock>,
    meta.get('license'), meta.get('ackedSeq'), meta.get('nextSeq'), tx.objectStore('outbox').count(),
    tx.objectStore('outbox').openCursor(), meta.get('store'),
  ])
  const head = first?.value as Operation | undefined
  const oldest = head ? Date.parse(head.t) - clock.offsetMs : 0
  return { register, store, sync: statusOf(raw), progress: { ...initial, ...progress } as Progress, clock, ack, next, pending,
    head, oldest, starts: Date.parse(license?.starts_at) - clock.offsetMs }
}
type Snapshot = Awaited<ReturnType<typeof snapshot>>

// Acknowledging the order can precede both image uploads. An empty
// outbox alone is also possible before setup or after a refused change.
export function deliveryStatus(s: Snapshot & { configured: boolean; pendingPhotos: number; aside: number }) {
  if (!s.configured || !s.register?.epoch) return 'local'
  if (s.sync.state !== 'idle' || s.sync.hold) return 'busy'
  if (s.aside || s.progress.flags || s.progress.skipped || s.progress.parked || s.progress.lastRefusal) return 'review'
  if (s.pending || s.pendingPhotos) return 'waiting'
  return s.ack > 0 && s.ack + 1 === s.next && s.clock.serverSeenAt ? 'synced' : 'local'
}

export function due(s: Snapshot, now: number, urgent = false) {
  return nextAttempt(s.sync, s.pending, s.oldest, s.clock.serverSeenAt, now, s.starts, urgent)
}

async function admin(tx: Tx, session: Session) {
  const meta = tx.objectStore('meta')
  const binding = await meta.get('session:' + session.sid)
  const store = await meta.get('store')
  if (!session.sid || binding?.actor !== session.actor || binding.revoked ||
      !(await readAccess(tx, store.id, session.actor)).admin) throw new Error('Administrator access required')
}

// The UI passes the exact head it displayed. Recheck identity, permissions,
// dependencies and the hold under the same write transaction as the rewrite.
export async function resolveHold(db: RegisterDB, session: Session, expected: Operation, skipReason?: string) {
  await atomic(db, ['meta', 'users', 'roles', 'role_permissions', 'permissions', 'user_permissions', 'outbox', 'skipped'], async tx => {
    await admin(tx, session)
    const meta = tx.objectStore('meta')
    const queue = tx.objectStore('outbox')
    const sync = statusOf(await meta.get('sync'))
    const head = (await queue.openCursor())?.value as Operation | undefined
    if (!head || head.i !== expected.i || expected.k !== head.k || expected.s !== head.s ||
      sync.hold?.s !== head.s || !['held', 'backoff'].includes(sync.state) ||
      head.s !== (await meta.get('ackedSeq')) + 1) throw new Error('Held operation changed')
    if (skipReason !== undefined) {
      const reason = skipReason.trim()
      if (!skippable(head.k) || !reason || reason.length > 500) throw new Error('Cannot skip this operation')
      if ('id' in head.p) {
        const id = head.p.id
        for (let c = await queue.openCursor(IDBKeyRange.lowerBound(head.s, true)); c; c = await c.continue()) {
          if (c.value.a === id || JSON.stringify(c.value.p).includes(id)) throw new Error('A later operation depends on this one')
        }
      }
      const noop: Operation<'noop'> = { ...head, k: 'noop', v: 1,
        p: { skipped: { k: head.k }, reason, by: session.actor } }
      validateOperation(noop)
      await tx.objectStore('skipped').add({ ...head, reason, by: session.actor })
      await queue.put(noop)
    }
    await meta.put({ state: 'idle' }, 'sync')
  })
}

async function countBytes(tx: Tx, amount: number, photo: boolean) {
  const meta = tx.objectStore('meta')
  const key = photo ? 'photoBytes' : 'bytes'
  const month = new Date().toISOString().slice(0, 7)
  const totals = await meta.get(key) ?? {}
  totals[month] = (totals[month] ?? 0) + amount + 1536
  await meta.put(totals, key)
}

function terminal(error: { code?: string }): Sync | undefined {
  if (error.code === 'user_banned') return { state: 'stranded' }
  if (error.code === 'invalid_credentials') return { state: 'reclaim_required' }
}

interface Failure { code?: string; retryAfter?: number; status?: number }
function failed(sync: Sync, progress: Progress, error: Failure): Sync {
  const stop = terminal(error)
  if (stop) return stop
  if (error.status === 413 || ['timeout', '57014', 'batch_too_large'].includes(error.code ?? '')) {
    progress.batchOps = Math.max(1, Math.floor(progress.batchOps / 2))
  }
  progress.successes = 0
  const n = sync.n ?? 0
  return { state: 'backoff', n: n + 1, code: error.code, hold: sync.hold,
    nextAttemptAt: Date.now() + backoff(n, error.retryAfter) }
}

async function applyCommands(db: RegisterDB, actor: string) {
  const pending: Command[] = await db.getAll('meta', IDBKeyRange.bound('pendingCommand:', 'pendingCommand:~'))
  for (const command of pending) {
    if (command.kind !== 'staff.deactivate') continue
    await commit(db, { actor, sid: null }, 'staff.set_access', {
      user_id: command.user_id, active: false, via_command: command.id,
    })
  }
  return pending.length
}

function advance(progress: Progress, reply: Envelope, count: number) {
  if (reply.more) {
    progress.batchOps = Math.max(1, Math.min(100, count))
    progress.successes = 0
  } else if (count && ++progress.successes >= 3) {
    progress.successes = 0
    progress.batchOps = Math.min(100, progress.batchOps * 2)
  }
}

// A lost response can leave the server ahead by more than today's (smaller)
// batch. Replay the remaining ids to let 034 detect conflicts. A ping alone
// cannot prove ownership of those ids. The exception is a vendor-parked hold.
async function accept(tx: Tx, s: Snapshot, body: Request, reply: Envelope): Promise<Sync> {
  const meta = tx.objectStore('meta')
  const queue = tx.objectStore('outbox')
  const { acked_seq: remote } = reply
  const sent = body.p_ops ?? []
  const gap = reply.results.find(r => r.st === 'gap')
  const parked = s.sync.hold?.s === s.ack + 1 && reply.parked_total > s.progress.parked && remote >= s.ack + 1
  if (!Number.isSafeInteger(remote) || remote < s.ack || remote >= s.next || gap ||
      (remote > s.ack && !sent.length && !parked)) return { state: 'diverged', s: gap?.s ?? s.ack + 1 }
  const now = Date.now()
  const server = Date.parse(reply.server_now)
  const clock = contact(await meta.get('clock'), server, now)
  await meta.put(clock, 'clock')
  await meta.put(reply.license, 'license')
  const zone = await timeZone(tx, await meta.get('store'))
  const local = storeDayRange(dayAt(server, zone), zone)
  const mismatch = !reply.store_day || Date.parse(local.from) !== Date.parse(reply.store_day.from)
    || Date.parse(local.to) !== Date.parse(reply.store_day.to)
  await meta.put(mismatch, 'timeZoneMismatch')
  await meta.put(mismatch, 'flagTimeZone')
  for (const cmd of reply.commands) {
    if (cmd.kind === 'staff.deactivate' && !await meta.get('command:' + uuid(cmd.id))) {
      await meta.put({ ...cmd, store_id: s.store.id }, 'pendingCommand:' + cmd.id)
    }
  }
  const progress = s.progress
  Object.assign(progress, { flags: reply.flags_total, skipped: reply.skipped_total, parked: reply.parked_total })
  if (reply.upgrade_required || reply.min_protocol > PROTOCOL) return { state: 'needs_update', build: BUILD }
  // Oversize requests never enter the SQL id checks. A time-limited replay
  // can also stop partway through the duplicate prefix. In that case only
  // retire the confirmed duplicates and let the rest be checked next time.
  if (reply.reason === 'batch_too_large') return failed(s.sync, progress, { code: reply.reason })
  const verified = reply.more && reply.dup ? Math.min(reply.dup, sent.length) : sent.length
  const ack = Math.min(remote, s.ack + Math.max(verified, Number(parked)))
  if (ack > s.ack) {
    progress.lastPushAt = now
    for (const result of reply.results) {
      if (result.st === 'refused' && result.s <= ack) progress.lastRefusal = result.s
    }
    // 034 can advance the sequence past a refused or vendor-parked edit.
    // Keep both sides for review, since the cloud may still use the old one.
    const exceptions = new Set(reply.results.filter(r => r.st === 'refused' || r.st === 'parked').map(r => r.s))
    if (parked) exceptions.add(s.ack + 1)
    if (exceptions.size) {
      const pending = tx.objectStore('images').index('status')
      for (let c = await pending.openCursor('pending'); c; c = await c.continue()) {
        if (exceptions.has(c.value.ref_seq) || exceptions.has(c.value.replacedAtSeq)) {
          await c.update({ ...c.value, status: 'set_aside' })
        }
      }
    }
    await queue.delete(IDBKeyRange.upperBound(ack))
    await meta.put(ack, 'ackedSeq')
    const next = (await queue.openCursor())?.value
    if (next) await meta.put(next.t, 'oldestUnsentAt')
    else await meta.delete('oldestUnsentAt')
    if ((next?.s ?? await meta.get('nextSeq')) !== ack + 1) return { state: 'diverged', s: ack + 1 }
  }
  if (reply.catalog !== CATALOG) return { state: 'needs_update', build: BUILD }
  if (reply.server_upgrade_required) return failed(s.sync, progress, { code: 'server_upgrade_required' })
  if (reply.retry) return failed(s.sync, progress, { code: reply.reason ?? 'retry' })
  if (reply.held?.s === ack + 1) {
    const prior = !sent.length && s.sync.hold?.s === reply.held.s ? s.sync.hold : null
    return { state: 'held', hold: { ...reply.held, heldAt: prior?.heldAt ?? now, build: BUILD }, code: reply.held.code }
  }
  if (sent.length && ack === s.ack) return failed(s.sync, progress, { code: 'no_progress' })
  advance(progress, reply, ack - s.ack)
  return { state: 'idle' }
}

async function exchange(db: RegisterDB, client: Transport, s: Snapshot, body: Request) {
  await db.put('meta', { ...s.sync, state: 'sending' }, 'sync')
  let reply: Reply | undefined
  let error: Failure | undefined
  try {
    reply = await client.send(body)
  } catch (e) { error = (e as Failure) ?? {} }
  return atomic(db, ['meta', 'settings', 'outbox', 'images'], async tx => {
    const meta = tx.objectStore('meta')
    if ((await meta.get('register')).epoch !== s.register.epoch || await meta.get('ackedSeq') !== s.ack ||
        (s.head && (await tx.objectStore('outbox').get(s.ack + 1))?.i !== s.head.i)) throw new Error('Register changed during sync')
    await countBytes(tx, bytes(body) + (reply ? bytes(reply) : 0), false)
    let sync: Sync
    if (reply?.current === false && reply.reason === 'replaced') sync = { state: 'stranded' }
    else if (reply?.current === false && reply.reason === 'revoked') sync = { state: 'reclaim_required' }
    else if (reply?.current === false && reply.reason === 'quarantined') sync = { state: 'diverged', s: reply.conflict?.s }
    else if (reply?.current === true && reply.epoch === body.p_epoch && Array.isArray(reply.results) &&
      Array.isArray(reply.commands) && Number.isFinite(Date.parse(reply.server_now)) && 'license' in reply &&
      Number.isSafeInteger(reply.min_protocol) && typeof reply.catalog === 'string' &&
      typeof reply.more === 'boolean' && typeof reply.retry === 'boolean' &&
      (reply.dup === undefined || (Number.isSafeInteger(reply.dup) && reply.dup >= 0))) {
      sync = await accept(tx, s, body, reply)
    } else sync = failed(s.sync, s.progress, error ?? { code: 'invalid_response' })
    await meta.put(sync, 'sync')
    await meta.put(s.progress, 'progress')
    return sync
  })
}

// Run under the transfer lock. A request holds no IDB transaction open.
export async function drain(db: RegisterDB, client: Transport, urgent = false, online = () => true) {
  let again = urgent
  while (online()) {
    const s = await snapshot(db)
    const now = Date.now()
    if (!s.register?.epoch || due(s, now, again) > now) return
    if (s.ack + 1 + s.pending !== s.next || (s.head && s.head.s !== s.ack + 1)) {
      await db.put('meta', { state: 'diverged', s: s.ack + 1 }, 'sync')
      return
    }
    const held = s.sync.hold
    const pingOnly = held && held.build === BUILD && now < held.heldAt + DAY
    const rows = pingOnly || !s.pending ? [] : await db.getAll('outbox', undefined, Math.min(s.pending, s.progress.batchOps))
    const ops = batch(rows, s.ack + 1, s.progress.batchOps)
    if (!ops) {
      await db.put('meta', { state: 'diverged', s: s.ack + 1 }, 'sync')
      return
    }
    const body: Request = {
      p_epoch: s.register.epoch, p_pending: s.pending, p_oldest_pending_at: s.head?.t ?? null,
      ...(ops.length ? { p_protocol: PROTOCOL, p_ops: ops } : {}),
    }
    const sync = await exchange(db, client, s, body)
    if (['stranded', 'reclaim_required', 'diverged'].includes(sync.state)) return
    const applied = await applyCommands(db, s.store.owner_uid)
    if (sync.state !== 'idle') return
    const remaining = await db.count('outbox')
    // Publish the accurate post-drain count after a push (including lost-reply
    // recovery). No recurring empty requests between scheduled heartbeats.
    again = !!(remaining || applied || ops.length)
    if (!again) return
  }
}

export function ageOf(s: Snapshot) {
  return s.head ? Math.max(0, eventNow(s.clock) - Date.parse(s.head.t)) : 0
}

export async function uploadOne(db: RegisterDB, client: Transport) {
  const { sync, ack, store } = await snapshot(db)
  if (!['idle', 'held'].includes(sync.state)) return Infinity
  const now = Date.now()
  let next = Infinity
  // Walk one blob at a time, yielding to sales between uploads.
  const index = db.transaction('images').store.index('status')
  for (let c = await index.openCursor('pending'); c; c = await c.continue()) {
    const image = c.value
    if (image.status !== 'pending' || !(image.ref_seq > 0 && image.ref_seq <= ack)) continue
    if (image.replacedAtSeq) {
      if (image.replacedAtSeq > ack) continue
      // Another local edit may reattach it after the cursor read.
      await atomic(db, ['images'], async tx => {
        const images = tx.objectStore('images')
        const current = await images.get(image.path)
        if (current?.status === 'pending' && current.replacedAtSeq === image.replacedAtSeq) await images.delete(image.path)
      })
      return now
    }
    if (image.retryAt > now) { next = Math.min(next, image.retryAt); continue }
    let failure: Failure | undefined
    try {
      if (!image.path.startsWith('store/' + store.id + '/orders/')) throw { status: 400 }
      await client.upload(image.path, image.full)
    } catch (e) { failure = (e as Failure) ?? {} }
    await atomic(db, ['images', 'meta'], async tx => {
      await countBytes(tx, image.full.size, true)
      const images = tx.objectStore('images')
      const row = await images.get(image.path)
      if (row?.status !== 'pending' || row.ref_seq !== image.ref_seq) return
      if (!failure) await images.put({ ...row, status: 'uploaded', uploadedAt: Date.now() })
      else {
        const stop = terminal(failure)
        if (stop) { await tx.objectStore('meta').put(stop, 'sync'); return }
        const refused = [400, 403, 413, 415].includes(failure.status ?? 0)
        const refusals = (row.refusals ?? 0) + Number(refused)
        const n = row.failures ?? 0
        await images.put({ ...row, status: refusals >= 3 ? 'set_aside' : 'pending',
          refusals, failures: n + 1, retryAt: Date.now() + backoff(n, failure.retryAfter) })
      }
    })
    return now
  }
  return next
}
