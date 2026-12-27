import { applyOp } from './applyOp'
import { build, type Input, type Request, type WriteKind } from './build'
import { OversizedPayload, uuid, validateOperation } from './contract'
import { atomic, COMMIT_STORES, timeZone, type RegisterDB, type Tx } from './db'
import { finishDraft } from './drafts'
import { LOG_KINDS, OP_FORMAT, type Operation, type Session, type Store } from './ops'
import { eventNow, useInternetTime, type Clock } from './rules/clock'
import { evaluateLicense, type License } from './rules/license'
import { readAccess } from './rules/perms'

export type Committed<K extends WriteKind> = {
  replay: false; op: Operation<K>; followUps: Operation<K>[]; commitSeq: number
}
type Replay = { replay: true; saleId: string; invoiceNo: string }
type Result<K extends WriteKind> = Committed<K> | (K extends 'sale.create' ? Replay : never)
export type RegisterChange = {
  commitSeq: number; kind: WriteKind; idempotencyKey?: string; saleId?: string; endSessionsFor?: string
}

const listeners = new Set<(event: RegisterChange, name: string) => void>()
export function onCommit(listener: (event: RegisterChange) => void, database?: string) {
  const scoped = (event: RegisterChange, name?: string) => {
    if (!database || name === database) listener(event)
  }
  listeners.add(scoped)
  return () => { listeners.delete(scoped) }
}

function notify(db: RegisterDB, change: RegisterChange) {
  // A failed notification must never turn a durable sale into a failed checkout.
  for (const listener of listeners) {
    try { listener(change, db.name) } catch (e) { console.warn('Register listener failed', e) }
  }
  if (typeof BroadcastChannel === 'undefined') return
  try {
    const channel = new BroadcastChannel(db.name + ':changes')
    channel.postMessage(change)
    channel.close()
  } catch (e) { console.warn('Could not notify other register windows', e) }
}

async function orderPhotos(tx: Tx, saleId: string) {
  const sale = await tx.objectStore('sales').get(saleId)
  const exams = await tx.objectStore('order_examinations').index('sale_id').getAll(saleId)
  return new Set<string>([sale.rx_image_path, sale.frame_image_path, ...exams.map(row => row.image_path)].filter(Boolean))
}

async function applyWithPhotos(tx: Tx, op: Operation) {
  if (op.k !== 'sale.create' && op.k !== 'sale.recheckout' && op.k !== 'sale.header' && op.k !== 'sale.exams') {
    return applyOp(tx, op)
  }
  // Compare the entire order so an unchanged slot or exam keeps its image.
  const before = op.k === 'sale.create' ? new Set<string>() : await orderPhotos(tx, op.p.sale_id)
  await applyOp(tx, op)
  const paths = await orderPhotos(tx, op.k === 'sale.create' ? op.p.id : op.p.sale_id)
  const images = tx.objectStore('images')
  for (const path of before) {
    if (paths.has(path)) continue
    const image = await images.get(path)
    if (image?.status === 'pending') await images.put({ ...image, replacedAtSeq: op.s })
  }
  for (const path of paths) {
    if (before.has(path)) continue
    const image = await images.get(path)
    if (image?.status === 'draft' || (image?.status === 'pending' && image.replacedAtSeq)) {
      await images.put({ ...image, status: 'pending', ref_seq: op.s, replacedAtSeq: undefined })
    }
  }
}

function counter(n: number, minimum: number) {
  if (!Number.isSafeInteger(n) || n < minimum || n === Number.MAX_SAFE_INTEGER) throw new Error('Invalid register counter')
  return n
}

/** The only write entry point for business operations. The caller supplies
 * intent, never computed balances, stock movements or an outbox sequence. */
export async function commit<K extends WriteKind>(
  db: RegisterDB, session: Session, kind: K, input: Input<K>,
  local?: (tx: Tx) => Promise<void>,
): Promise<Result<K>> {
  const req = structuredClone({ k: kind, p: input }) as Request
  // Regular writes share the lock (IDB still serializes them). Applying a
  // waiting service worker takes it exclusively across all register windows.
  const run = () => transact(db, session, kind, req, local)
  return typeof window !== 'undefined' && navigator.locks
    ? navigator.locks.request(db.name + ':commits', { mode: 'shared' }, run)
    : run()
}

async function transact<K extends WriteKind>(db: RegisterDB, session: Session, kind: K, req: Request,
  local?: (tx: Tx) => Promise<void>): Promise<Result<K>> {
  const { actor, sid } = session
  const stores = local ? [...COMMIT_STORES, 'credentials'] : COMMIT_STORES
  const result = await atomic<Committed<WriteKind> | Replay>(db, stores, async tx => {
    const meta = tx.objectStore('meta')
    const store: Store = await meta.get('store')
    if (!store?.id) throw new Error('Register setup required')
    if (await meta.get('pendingActivation')) throw new Error('Finish register setup first')
    // A reset or deactivation invalidates every live window in the same
    // transaction, even if BroadcastChannel delivery is delayed.
    if (session.managed && kind !== 'session.end') {
      const current = await meta.get('session:' + sid)
      if (current?.actor !== actor || current.revoked) throw new Error('Register locked')
    }
    // A second Finish by another window for a completed checkout has no
    // side effects, even if access or the licence changed in the meantime.
    if (req.k === 'sale.create') {
      const key = uuid(req.p.idempotency_key)
      const existing = await tx.objectStore('sales').index('idempotency_key').get(key)
      if (existing && existing.store_id === store.id) {
        return { replay: true, saleId: existing.id, invoiceNo: existing.invoice_no }
      }
    }
    const [sync, license, clock, register, next, committed] = await Promise.all([
      meta.get('sync'), meta.get('license') as Promise<License | null>, meta.get('clock') as Promise<Clock>,
      meta.get('register'), meta.get('nextSeq'), meta.get('commitSeq'),
    ])
    const now = Date.now()
    const command = req.k === 'staff.set_access' && req.p.via_command
    if (!LOG_KINDS.has(kind) && !command) {
      if ((sync?.state ?? sync) === 'stranded') throw new Error('This register is stranded')
      if (evaluateLicense(license, clock, now).state !== 'active') throw new Error('An active licence is required')
    }
    if (command && req.k === 'staff.set_access') {
      const pending = await meta.get('pendingCommand:' + uuid(command))
      if (pending?.kind !== 'staff.deactivate' || pending.user_id !== req.p.user_id ||
          (pending.store_id != null && pending.store_id !== store.id) || (pending.id != null && pending.id !== command)) {
        throw new Error('Unrecognised owner command')
      }
    } else if (kind !== 'auth.lockout' && !sid) throw new Error('A register session is required')
    const access = await readAccess(tx, store.id, actor)
    const corrected = req.k === 'clock.reset' && req.p.source === 'internet'
      ? useInternetTime(clock, access.admin, now) : clock
    const at = new Date(eventNow(corrected, now)).toISOString()
    const ctx = { tx, store, license, clock, actor, at, zone: await timeZone(tx, store) }
    const outbox = tx.objectStore('outbox')
    const ops: Operation<WriteKind>[] = []
    // Only append operations can be split. A second sale.create would
    // duplicate a receipt, and replacements would overwrite the first part.
    // Rebuild each part against the preceding part's balances and costs.
    async function append(request: Request): Promise<void> {
      const p = await build(ctx, request, access, sid)
      const op = {
        s: counter(next + ops.length, 1), i: crypto.randomUUID(), k: kind, v: OP_FORMAT[kind],
        a: actor, ...(sid ? { sid } : {}), t: at, e: counter(register?.epoch ?? register?.auditEpoch, 1), p,
      } as Operation<WriteKind>
      try {
        validateOperation(op)
      } catch (error) {
        if (!(error instanceof OversizedPayload)) throw error
        if (request.k === 'payment.collect' && request.p.lines.length > 1) {
          const { sale_id, lines } = request.p
          const half = Math.floor(lines.length / 2)
          for (const part of [lines.slice(0, half), lines.slice(half)]) {
            await append({ k: 'payment.collect', p: { sale_id, lines: part } })
          }
          return
        }
        if (op.k === 'purchase.receive' && op.p.lines.length > 1) {
          const { purchase_id, lines } = op.p
          const half = Math.floor(lines.length / 2)
          for (const part of [lines.slice(0, half), lines.slice(half)]) {
            await append({ k: 'purchase.receive', p: { purchase_id, item_ids: part.map(row => row.item_id) } })
          }
          return
        }
        throw error
      }
      if (await meta.get('flagTimeZone')) {
        op.f = ['tz_mismatch']
        await meta.delete('flagTimeZone')
      }
      await applyWithPhotos(tx, op)
      await outbox.add(op)
      ops.push(op)
    }
    const empty = !(await outbox.count())
    await append(req)
    const [op, ...followUps] = ops
    // Device-only identity state is atomic with its audit record. Never
    // spread a verifier into a request, notification or recovery operation.
    if (local) await local(tx)
    if (op.k === 'staff.create' && local) {
      const user_id = op.p.id
      const p = { user_id, by: actor, kind: 'initial' }
      const audit: Operation<'credential.set'> = {
        ...op, k: 'credential.set', v: OP_FORMAT['credential.set'], i: crypto.randomUUID(),
        s: counter(next + ops.length, 1), p,
      }
      validateOperation(audit)
      await outbox.add(audit)
      ops.push(audit)
    }
    if (op.k === 'session.start') await meta.put({ actor }, 'session:' + sid)
    if (op.k === 'session.end') await meta.delete('session:' + sid)
    if (op.k === 'credential.set' || op.k === 'staff.set_access') {
      const range = IDBKeyRange.bound('session:', 'session:~')
      for (let cursor = await meta.openCursor(range); cursor; cursor = await cursor.continue()) {
        if (cursor.value.actor === op.p.user_id) await cursor.update({ ...cursor.value, revoked: true })
      }
    }
    if (op.k === 'sale.create') await finishDraft(tx, actor, { idempotencyKey: op.p.idempotency_key })
    if (op.k === 'sale.recheckout') await finishDraft(tx, actor, { saleId: op.p.sale_id })
    if (command) await meta.delete('pendingCommand:' + command)
    const commitSeq = counter(counter(committed, 0) + ops.length, 1)
    if (empty) await meta.put(at, 'oldestUnsentAt')
    await meta.put(next + ops.length, 'nextSeq')
    await meta.put(commitSeq, 'commitSeq')
    const time = eventNow(corrected, now)
    await meta.put({
      ...corrected, high: kind === 'clock.reset' ? time : Math.max(corrected.high, time),
      closesSinceContact: clock.closesSinceContact + (kind === 'shift.close' ? 1 : 0),
    }, 'clock')
    return { replay: false, op, followUps, commitSeq }
  })
  if (!result.replay) {
    const { op, commitSeq } = result
    const change: RegisterChange = { kind, commitSeq }
    if (op.k === 'sale.create') {
      change.saleId = op.p.id
      change.idempotencyKey = op.p.idempotency_key
    }
    if (op.k === 'sale.recheckout') change.saleId = op.p.sale_id
    if (op.k === 'staff.set_access' || op.k === 'credential.set') change.endSessionsFor = op.p.user_id
    notify(db, change)
  }
  return result as Result<K>
}
