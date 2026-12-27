import type { License } from './rules/license'
import type { Kind, Operation } from './ops'
import { MONEY_KINDS } from './ops'

export const PROTOCOL = 1
// 034 _register_envelope's ordered supported_permissions() checksum. A test
// checks the client permission list against this wire constant.
export const CATALOG = '1304bcfc80e1a3baea5fb2b2d9789146'
export const BUILD = import.meta.url
export const MINUTE = 60_000
export const DAY = 1440 * MINUTE
export const bytes = (value: unknown) => new TextEncoder().encode(JSON.stringify(value)).length

export type Request = {
  p_epoch: number
  p_pending: number
  p_oldest_pending_at: string | null
  p_protocol?: number
  p_ops?: Operation[]
}
export type Command = { id: string; kind: 'staff.deactivate'; user_id: string }
export type Hold = { s: number; code: string; msg: string }
export type Envelope = {
  current: true; epoch: number; acked_seq: number; server_now: string; catalog: string; min_protocol: number
  held: Hold | null; more: boolean; retry: boolean; dup?: number; reason?: string; upgrade_required?: boolean
  server_upgrade_required?: boolean; results: { s: number; st: string }[]; license: License | null
  commands: Command[]; store_day: { from: string; to: string } | null
  flags_total: number; skipped_total: number; parked_total: number
}
export type Reply = Envelope | {
  current: false; reason: 'replaced' | 'quarantined' | 'revoked'; conflict?: { s: number }
}
export type DropTransport = {
  ticket(invoice: string, slot: 'rx' | 'frame'): Promise<{ ticket: string; expires_at: string }>
  open(): Promise<{ id: string; invoice_no: string; slot: string; path: string; used_at: string }[]>
  download(path: string): Promise<Blob>
  finish(path: string, id: string): Promise<void>
}
export type Transport = {
  photos?: DropTransport
  send: (body: Request) => Promise<Reply>
  upload: (path: string, photo: Blob) => Promise<void>
}
export type State = 'idle' | 'sending' | 'backoff' | 'held' | 'diverged' | 'stranded' | 'reclaim_required' | 'needs_update'
export interface Sync {
  state: State
  hold?: Hold & { heldAt: number; build: string }
  s?: number
  n?: number
  nextAttemptAt?: number
  code?: string
  build?: string
}
export function statusOf(value: Sync | State): Sync {
  return typeof value === 'string' ? { state: value } : value
}

export function backoff(n: number, retryAfter = 0, random = Math.random()) {
  const delay = [30, 60, 120, 300, 600][n] ?? 1800
  return Math.max(retryAfter, Math.round(delay * 1000 * (0.8 + random * 0.4)))
}

export function nextAttempt(sync: Sync, pending: number, oldest: number, last: number | null,
  now: number, starts?: number, urgent = false) {
  if (['stranded', 'reclaim_required', 'diverged'].includes(sync.state)) return Infinity
  if (sync.state === 'needs_update' && sync.build === BUILD) return Infinity
  if (sync.nextAttemptAt && sync.nextAttemptAt > now) return sync.nextAttemptAt
  if (urgent || !last || last > now || sync.state === 'backoff' || sync.state === 'sending' || sync.state === 'needs_update') return now
  const ping = Math.min(last + 30 * MINUTE, starts && starts > last ? starts : Infinity)
  if (sync.hold) return sync.hold.build !== BUILD ? now : Math.min(ping, sync.hold.heldAt + DAY)
  return pending >= 50 ? now : Math.min(ping, pending ? oldest + 90_000 : Infinity)
}

export function badge(sync: Sync, age: number, totalBytes: number) {
  if (sync.hold || ['diverged', 'stranded', 'reclaim_required', 'needs_update'].includes(sync.state) || age >= 3 * DAY) return 'red'
  if (age >= DAY || totalBytes > 200_000_000 || sync.state === 'backoff') return 'amber'
  return 'grey'
}

const leaves = new Set<Kind>(['note.upsert', 'note.delete', 'setting.set', 'metadata.upsert', 'metadata.delete',
  'metadata.reorder', 'customer.delete', 'purchase.delete', 'supplier.delete', 'role.set_permission', 'user.set_permission'])
export const skippable = (kind: Kind) => !MONEY_KINDS.has(kind) && leaves.has(kind)

// A single large operation is indivisible. The server accepts up to 256 KiB,
// while commit caps a single payload at 128 KiB.
export function batch(rows: Operation[], first: number, limit: number) {
  const ops: Operation[] = []
  let size = 2
  for (const row of rows) {
    if (ops.length >= limit) break
    if (row.s !== first + ops.length) return null
    size += bytes(row) + Number(ops.length > 0)
    if (size > 65536 && ops.length) break
    ops.push(row)
  }
  return ops
}
