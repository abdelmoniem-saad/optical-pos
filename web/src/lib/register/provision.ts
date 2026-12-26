import { MIRROR, type RegisterDB } from './db'
import type { Archive, Mirror, Row } from './backup'
import { DEVICE_MARKER_KEY } from '../cloudBoot'
import type { Credential } from './registerClient'
import { contact, initialClock } from './rules/clock'
import { CATALOG, PROTOCOL, type Envelope } from './protocol'
import { uuid } from './contract'
import type { Operation } from './ops'
import type { Claim, Mode } from '../../../../supabase/functions/create-register/authz'

export type Rpc = <T>(name: string, args?: Record<string, unknown>) => Promise<T>
export type Installation = { credential: Credential; lastSeq: number; maxInvoice: number; until: string }
export type Gateway = {
  owner: string; storeId: string; epoch: number
  claim(request: Claim): Promise<Installation>
  ownerRpc: Rpc
  register<T>(credential: Credential, use: (rpc: Rpc) => Promise<T>): Promise<T>
}
export type Plan = {
  mode: Mode | 'file'; credential?: Credential; archive?: Archive; maxInvoice: number; lastSeq: number
  accepted?: Map<string, number>; envelope?: Envelope; expected: number; reviewId?: string
}
type Head = { table_name: string; bytes: number; row_count: number }
type Page = { table: string; rows: Row[]; more: boolean; after: string | null }
type Logged = { seq: number; op_id: string | null; status: string; detail?: { op_id?: string } }
const tables: string[] = [...MIRROR.filter(name => name !== 'note_seen' && name !== 'prescriptions'),
  'stores', 'store_licenses', 'invoice_counter']

export function installedChrome() {
  return /Chrome\//.test(navigator.userAgent) && !/Edg\/|OPR\//.test(navigator.userAgent) &&
    matchMedia('(display-mode: standalone)').matches && !!navigator.locks
}

// Ask only during setup or when the user explicitly retries protection.
// A previous grant is not evidence that this profile is still protected.
export async function protectStorage() {
  try {
    if (!await navigator.storage.persisted()) await navigator.storage.persist()
    if (await navigator.storage.persisted()) return
  } catch { /* Keep the warning visible if Chrome cannot confirm the grant. */ }
  throw new Error('Chrome has not protected this storage')
}

export async function checkDevice(origin = import.meta.env.VITE_REGISTER_ORIGIN) {
  if (!origin || !origin.startsWith('https://') || location.origin !== origin || !window.isSecureContext) {
    throw new Error('Open the permanent register address')
  }
  if (!installedChrome()) throw new Error('Install and open this app in Chrome')
  await protectStorage()
  const marker = localStorage.getItem(DEVICE_MARKER_KEY)
  if ((marker && marker !== 'register' && marker !== 'local') ||
      localStorage.getItem('lensy-query-cache') || localStorage.getItem('lensy-checkout-journal')) {
    throw new Error('Use a dedicated register profile')
  }
  // Verify that the marker is writable before the irreversible cloud claim.
  localStorage.setItem(DEVICE_MARKER_KEY, 'register')
  if (localStorage.getItem(DEVICE_MARKER_KEY) !== 'register') throw new Error('Device marker unavailable')
}

async function download(rpc: Rpc, install: Installation, owner: string, envelope: Envelope,
  review: (bytes: number) => Promise<void>): Promise<Archive> {
  const heads = await rpc<Head[]>('register_export_heads')
  if (heads.length !== tables.length || tables.some(key => !heads.some(h => h.table_name === key))) {
    throw new Error('Unexpected snapshot tables')
  }
  const total = heads.reduce((sum, h) => sum + h.bytes, 0)
  if (!Number.isSafeInteger(total) || total < 0) throw new Error('Invalid snapshot size')
  await review(total)
  const rows: Record<string, Row[]> = { note_seen: [], prescriptions: [] }
  for (const { table_name: table, row_count: count } of heads) {
    const list: Row[] = []
    let after: string | null = null
    for (;;) {
      const page: Page = await rpc<Page>('register_export', { p_table: table, p_after: after, p_limit: 500 })
      if (page.table !== table || !Array.isArray(page.rows) || page.rows.some(row =>
        row.store_id && row.store_id !== install.credential.storeId)) throw new Error('Wrong shop in snapshot')
      list.push(...page.rows)
      if (list.length > count) throw new Error('Snapshot changed during import')
      if (!page.more) break
      if (!page.after || page.after === after || !page.rows.length) throw new Error('Invalid snapshot cursor')
      after = page.after
    }
    if (list.length !== count) throw new Error('Incomplete snapshot')
    rows[table] = list
  }
  const store = rows.stores[0]
  if (rows.stores.length !== 1 || store.id !== install.credential.storeId || store.owner_uid !== owner ||
      store.register_only !== true) throw new Error('Wrong shop in snapshot')
  const counter = Math.max(1, install.maxInvoice + 1, ...rows.invoice_counter.map(c => Number(c.next_val)))
  const mirror = Object.fromEntries(MIRROR.map(key => [key, rows[key]])) as Mirror
  return { format: 'lensy-register-backup', version: 3, createdAt: Date.now(), store: { ...store, owner_uid: owner },
    epoch: install.credential.epoch, nextSeq: install.lastSeq + 1, ackedSeq: install.lastSeq, invoiceNext: counter,
    mirror, license: envelope.license, clock: contact(initialClock, Date.parse(envelope.server_now)),
    outbox: [], skipped: [], images: [] }
}

export async function history(rpc: Rpc, ack: number, last: number) {
  const accepted = new Map<string, number>()
  if (last < ack) throw new Error('Backup is ahead of the server')
  while (ack < last) {
    const page = await rpc<Logged[]>('register_export_ops', { p_from_seq: ack + 1, p_limit: Math.min(500, last - ack) })
    if (!page.length) throw new Error('Missing register history')
    for (const row of page) {
      if (row.seq !== ++ack || ack > last) throw new Error('Missing register history')
      const id = row.status === 'dup_import' ? row.detail?.op_id : row.op_id
      if (id) accepted.set(uuid(id), row.seq)
      else if (!['lost', 'parked'].includes(row.status)) throw new Error('Invalid register history')
    }
  }
  return accepted
}

export async function prepare(db: RegisterDB, gateway: Gateway, mode: Mode, expected: number,
  review: (size: number) => Promise<void>, force = false, reason = ''): Promise<Plan> {
  const { storeId, owner, epoch } = gateway
  const local = await db.get('meta', 'store')
  const prior = await db.get('meta', 'claimAttempt')
  const register = await db.get('meta', 'register')
  if (local && (local.id !== storeId || local.owner_uid !== owner)) throw new Error('Incorrect owner account')
  if (await db.get('meta', 'commitSeq') !== expected) throw new Error('Register changed during import')
  const recovering = mode === 'restore' || mode === 'reclaim'
  if (recovering && !local) throw new Error('Missing local shop')
  if (mode === 'reclaim' && register.epoch !== epoch && prior?.mode !== mode) throw new Error('Register epoch changed')
  const acked = await db.get('meta', 'ackedSeq')
  const ops: Operation[] = await db.getAll('outbox')
  const resume = prior?.mode === mode && prior.storeId === storeId &&
    (epoch === prior.expected || epoch === prior.expected + 1) && prior.expiresAt > Date.now()
  const attempt = resume ? prior.attempt : crypto.randomUUID()
  const request: Claim = { storeId, mode, attempt, expected: resume ? prior.expected : epoch, force, reason, resume,
    ...(recovering ? { acked } : {}), ...(mode === 'reclaim' ? { ids: ops.map(op => op.i) } : {}) }
  const reviewId = crypto.randomUUID()
  // Retrying rotates the unfinished register password. Invalidate a PIN
  // form still open in another window before issuing the new request.
  const intent = { storeId, mode, attempt, reviewId, expected: request.expected,
    expiresAt: resume ? prior.expiresAt : Date.now() + 86400000 }
  await db.put('meta', intent, 'claimAttempt')
  const install = await gateway.claim(request)
  const { credential, lastSeq, maxInvoice } = install
  if (credential.storeId !== storeId || !credential.password || !credential.email ||
      credential.epoch !== request.expected + 1 || !Number.isSafeInteger(lastSeq) || lastSeq < 0 ||
      !Number.isSafeInteger(maxInvoice) || maxInvoice < 0) throw new Error('Invalid register claim')
  uuid(credential.uid)
  await db.put('meta', { ...intent, expiresAt: Date.parse(install.until) }, 'claimAttempt')
  return gateway.register(credential, async rpc => {
    const envelope = await rpc<Envelope>('register_ping', {
      p_epoch: credential.epoch, p_pending: ops.length, p_oldest_pending_at: ops[0]?.t ?? null,
    })
    if (!envelope.current || envelope.epoch !== credential.epoch || envelope.acked_seq !== lastSeq ||
      envelope.min_protocol > PROTOCOL || envelope.catalog !== CATALOG) throw new Error('Register or server update required')
    const plan: Plan = { mode, credential, expected, lastSeq, maxInvoice, envelope, reviewId }
    if (mode === 'reclaim') {
      if (lastSeq < acked || lastSeq > acked + ops.length) throw new Error('Missing register history')
      return plan
    }
    // Restore uses the authoritative post-claim snapshot as a clean base.
    // Match lost replies by id in the owner log, then fold ONLY unsent ops.
    // This avoids applying stock movements and payments twice.
    if (mode === 'restore') plan.accepted = await history(gateway.ownerRpc, acked, lastSeq)
    plan.archive = await download(rpc, install, owner, envelope, review)
    return plan
  })
}
