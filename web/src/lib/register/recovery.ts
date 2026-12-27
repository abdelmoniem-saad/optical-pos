import { isBypassRoleName } from '../../data/permissionModel'
import { applyOp } from './applyOp'
import { evidence, type Archive } from './backup'
import { validateOperation } from './contract'
import { atomic, COMMIT_STORES, MIRROR, type RegisterDB, type Tx } from './db'
import type { Operation, Session } from './ops'
import { newCredential } from './pins'
import type { Plan } from './provision'
import type { Credential } from './registerClient'
import { contact, eventNow } from './rules/clock'
import { readAccess } from './rules/perms'
import { storeTimeZone } from './rules/time'
import { transferLock } from './worker'

const stores = [...COMMIT_STORES, 'credentials', 'skipped']
type Change = { from: string; to: string }
type Pins = Record<string, string>
type Guard = { expected: number; session?: Session; discard?: string }
export function staffForPins(archive: Archive) {
  const roles = new Map(archive.mirror.roles.map(role => [role.id, role]))
  const people = archive.mirror.users.filter(user => user.is_active && roles.has(String(user.role_id))).map(user => ({
    id: user.id, name: String(user.username), owner: user.id === archive.store.owner_uid,
    admin: isBypassRoleName(String(roles.get(String(user.role_id))?.name)),
  }))
  const owner = people.find(p => p.owner)
  if (!owner?.admin) throw new Error('The shop needs an active owner')
  return [owner, ...people.filter(p => !p.owner)]
}

// The transfer lock excludes the network worker. The exclusive commits lock
// is needed only while switching databases, never while asking for PINs.
export function exclusive<T>(db: RegisterDB, run: () => Promise<T>) {
  return navigator.locks.request(transferLock(db), () => navigator.locks.request(db.name + ':commits', run))
}

async function verifyGuard(tx: Tx, guard: Guard, replace: boolean) {
  const meta = tx.objectStore('meta')
  const store = await meta.get('store')
  const session = guard.session
  if (await meta.getKey('pendingActivation')) throw new Error('Finish register setup first')
  if (await meta.get('commitSeq') !== guard.expected) throw new Error('Register changed during import')
  if (store) {
    const binding = session?.sid && await meta.get('session:' + session.sid)
    if (!session || !binding || binding.revoked || binding.actor !== session.actor ||
        session.actor !== store.owner_uid || !(await readAccess(tx, store.id, session.actor)).admin) {
      throw new Error('Owner sign-in required')
    }
    const sessions = await meta.getAllKeys(IDBKeyRange.bound('session:', 'session:~'))
    if (sessions.some(key => key !== 'session:' + session.sid)) throw new Error('Lock all other register windows first')
  }
  if (replace) {
    const queue: Operation[] = await tx.objectStore('outbox').getAll()
    const skipped: Operation[] = await tx.objectStore('skipped').getAll()
    if (queue.length || skipped.length || await tx.objectStore('images').index('status').count('pending') ||
        await tx.objectStore('images').index('status').count('set_aside')) {
      if (guard.discard !== 'DISCARD' || await meta.get('exportEvidence') !== evidence(guard.expected, skipped, queue)) {
        throw new Error('Export this PC first and confirm DISCARD')
      }
    } else if (store && guard.discard !== 'DISCARD') throw new Error('Confirm DISCARD')
  }
  return store
}

export function preflight(db: RegisterDB, guard: Guard, replace: boolean) {
  return atomic(db, stores, tx => verifyGuard(tx, guard, replace))
}

function validFloor(n: number) {
  if (!Number.isSafeInteger(n) || n < 1 || n >= Number.MAX_SAFE_INTEGER) throw new Error('Invalid invoice counter')
  return n
}

async function replaceMirror(tx: Tx, source: Archive) {
  const meta = tx.objectStore('meta')
  await meta.put(source.store, 'store')
  storeTimeZone(source.store.time_zone, source.mirror.settings.find(s => s.key === 'time_zone')?.value as string)
  let next = validFloor(source.invoiceNext)
  for (const key of MIRROR) {
    const table = tx.objectStore(key)
    await table.clear()
    const rows = source.mirror[key]
    for (const row of rows) {
      if (row.store_id && row.store_id !== source.store.id) throw new Error('Wrong shop in snapshot')
      if (key === 'sales' && /^\d+$/.test(String(row.invoice_no))) next = Math.max(next, Number(row.invoice_no) + 1)
    }
    // Keep a bounded number of IndexedDB requests in flight. One browser
    // round trip per row can take minutes on a full shop. The outer import
    // transaction still rolls back every table if a later batch fails.
    const batchSize = 250
    for (let start = 0; start < rows.length; start += batchSize) {
      await Promise.all(rows.slice(start, start + batchSize).map(async row => table.add(row)))
    }
  }
  if (!(await readAccess(tx, source.store.id, source.store.owner_uid)).admin) throw new Error('The shop needs an active owner')
  return validFloor(next)
}

async function auditPins(tx: Tx, archive: Archive, pins: Awaited<ReturnType<typeof newCredential>>[], first: number) {
  const actor = archive.store.owner_uid
  const sid = crypto.randomUUID()
  const t = new Date(eventNow(archive.clock)).toISOString()
  let s = first
  const common = { t, sid, a: actor, v: 1, e: archive.epoch }
  const add = async (op: Operation) => {
    validateOperation(op)
    await tx.objectStore('outbox').add(op)
  }
  await add({ ...common, s: s++, i: crypto.randomUUID(), k: 'session.start', p: { user_id: actor, sid } })
  for (const pin of pins) {
    await tx.objectStore('credentials').put(pin)
    await add({ ...common, s: s++, i: crypto.randomUUID(), k: 'credential.set',
      p: { user_id: pin.userId, by: actor, kind: 'initial' } })
  }
  await add({ ...common, s: s++, i: crypto.randomUUID(), k: 'session.end', p: { user_id: actor, sid, reason: 'signout' } })
  return s
}

function remapPaths(op: Operation, paths: Map<string, string>) {
  if (op.k === 'sale.create' || op.k === 'sale.header' || op.k === 'sale.recheckout') {
    for (const field of ['rx_image_path','frame_image_path'] as const) {
      const path = op.p[field]
      if (path && paths.has(path)) op.p[field] = paths.get(path)
    }
  }
  if (op.k === 'sale.create' || op.k === 'sale.exams' || op.k === 'sale.recheckout') {
    for (const exam of op.p.exams) if (exam.image_path && paths.has(exam.image_path)) exam.image_path = paths.get(exam.image_path)
  }
}

async function rebase(tx: Tx, plan: Plan, old: Operation[], changes: Change[]) {
  const images = tx.objectStore('images')
  const queue = tx.objectStore('outbox')
  const meta = tx.objectStore('meta')
  const numbers = new Map<number, number>()
  const paths = new Map<string, string>()
  const pending = []
  let next = plan.lastSeq + 1
  for (const op of old) {
    const seen = plan.accepted!.get(op.i)
    numbers.set(op.s, seen ?? next)
    if (seen) continue
    op.s = next++
    op.e = plan.credential!.epoch
    pending.push(op)
  }
  const renames = new Map<string, string>()
  for (const op of pending) {
    if (op.k !== 'sale.create' || !await tx.objectStore('sales').index('invoice_no').getKey(op.p.invoice_no)) continue
    const from = op.p.invoice_no
    const floor = validFloor(await meta.get('invoiceNext'))
    const to = String(floor).padStart(6, '0')
    await meta.put(validFloor(floor + 1), 'invoiceNext')
    op.p.invoice_no = to
    op.p.renumbered_from = from
    renames.set(from, to)
    changes.push({ from, to })
  }
  // A later header or exam can reference an earlier photo. Build the entire
  // path map before folding any operation into the clean server snapshot.
  for (const path of await images.getAllKeys()) {
    const photo = await images.get(path)
    if (photo.status === 'draft' || photo.status === 'uploaded') continue
    const ref = numbers.get(photo.ref_seq)
    if (ref) photo.ref_seq = ref
    if (photo.replacedAtSeq) photo.replacedAtSeq = numbers.get(photo.replacedAtSeq) ?? photo.replacedAtSeq
    const from = photo.path.match(/\/(\d+)-(?=rx-|frame-)/)?.[1]
    if (from && renames.has(from) && ref && ref > plan.lastSeq) {
      photo.path = photo.path.replace('/' + from + '-', '/' + renames.get(from) + '-')
      paths.set(String(path), photo.path)
      await images.delete(path)
      await images.add(photo)
    } else await images.put(photo)
  }
  const skipped = tx.objectStore('skipped')
  const originals = await skipped.getAll()
  await skipped.clear()
  for (const item of originals) await skipped.add({ ...item, s: numbers.get(item.s) ?? item.s })
  await queue.clear()
  for (const op of pending) {
    remapPaths(op, paths)
    validateOperation(op)
    await applyOp(tx, op)
    await queue.add(op)
  }
  return next
}

export async function importPlan(db: RegisterDB, plan: Plan, guard: Guard, values: Pins = {}) {
  if (guard.expected !== plan.expected) throw new Error('Register changed during import')
  const source = plan.archive
  const replace = ['setup','takeover','file'].includes(plan.mode)
  const pins: Awaited<ReturnType<typeof newCredential>>[] = []
  if (replace) {
    for (const person of staffForPins(source!)) {
      if (person.owner || values[person.id]) pins.push(await newCredential(person.id, values[person.id] ?? '', person.admin))
    }
  }
  return atomic(db, stores, async tx => {
    const local = await verifyGuard(tx, guard, replace)
    const meta = tx.objectStore('meta')
    const queue = tx.objectStore('outbox')
    const original: Operation[] = await queue.getAll()
    if (plan.mode !== 'file' && (!plan.reviewId || (await meta.get('claimAttempt'))?.reviewId !== plan.reviewId)) {
      throw new Error('Register changed during import')
    }
    const store = source?.store ?? local
    if (!store || (local && (local.id !== store.id || local.owner_uid !== store.owner_uid)) ||
      (plan.credential && plan.credential.storeId !== store.id)) throw new Error('Incorrect owner account')
    const changes: Change[] = []
    const oldFloor = validFloor(await meta.get('invoiceNext'))
    const folder = await meta.get('backupFolder')
    const oldClock = await meta.get('clock')
    if (replace) {
      for (const key of ['meta','credentials','skipped','images','drafts','outbox']) await tx.objectStore(key).clear()
      if (folder) await meta.put(folder, 'backupFolder')
      for (const op of source!.outbox) await queue.add(op)
      for (const op of source!.skipped) await tx.objectStore('skipped').add(op)
      for (const photo of source!.images) await tx.objectStore('images').add(photo)
    } else {
      for (const key of await meta.getAllKeys()) {
        if (/^(auth:|session:|pendingCommand:|draftRevision:)/.test(String(key))) await meta.delete(key)
      }
      await meta.delete('registerCredential')
      await meta.delete('progress')
      await meta.delete('exportEvidence')
      await meta.delete('claimAttempt')
    }
    const floor = source ? await replaceMirror(tx, source) : oldFloor
    const base = Math.max(oldFloor, floor, plan.maxInvoice + 1)
    await meta.put(validFloor(base + (plan.mode === 'file' || plan.mode === 'takeover' ? 1000 : 0)), 'invoiceNext')
    let ack = source?.ackedSeq ?? await meta.get('ackedSeq')
    let next = source?.nextSeq ?? await meta.get('nextSeq')
    if (plan.mode === 'restore') {
      next = await rebase(tx, plan, original, changes)
      ack = plan.lastSeq
    } else if (replace) next = await auditPins(tx, source!, pins, next)
    if (await queue.count() !== next - ack - 1) throw new Error('Missing register history')
    if (plan.mode === 'file') {
      await meta.put({ epoch: null, auditEpoch: source!.epoch }, 'register')
      await meta.put({ state: 'reclaim_required' }, 'sync')
      await meta.put(source!.clock, 'clock')
      await meta.put(source!.license, 'license')
    } else {
      const credential = plan.credential!
      await meta.put({ epoch: credential.epoch, schemaVersion: 34 }, 'register')
      await meta.put(credential, 'pendingActivation')
      await meta.put({ state: 'reclaim_required' }, 'sync')
      await meta.put(contact(source?.clock ?? oldClock, Date.parse(plan.envelope!.server_now)), 'clock')
      await meta.put(plan.envelope!.license, 'license')
    }
    if (changes.length) await meta.put(changes, 'renumbered')
    const first = (await queue.openCursor())?.value
    if (first) await meta.put(first.t, 'oldestUnsentAt')
    else await meta.delete('oldestUnsentAt')
    await meta.put(ack, 'ackedSeq')
    await meta.put(next, 'nextSeq')
    await meta.put(guard.expected + 1, 'commitSeq')
    return changes
  })
}

export async function activate(db: RegisterDB, finish: (credential: Credential) => Promise<void>) {
  const pending: Credential | undefined = await db.get('meta', 'pendingActivation')
  if (!pending) throw new Error('Register setup required')
  await finish(pending)
  await atomic(db, ['meta'], async tx => {
    const meta = tx.objectStore('meta')
    if ((await meta.get('pendingActivation'))?.uid !== pending.uid) throw new Error('Register changed during import')
    await meta.put(pending, 'registerCredential')
    await meta.delete('pendingActivation')
    await meta.put({ state: 'idle' }, 'sync')
  })
}
