import type { RegisterFreshness } from './register'

function num(x: unknown): number | null {
  if (x === null || x === undefined || x === '') return null
  const n = typeof x === 'number' ? x : Number(x)
  return Number.isFinite(n) ? n : null
}

function str(x: unknown): string | null {
  return typeof x === 'string' && x.trim() ? x : null
}

/** register_status() answer -> the freshness line. The RPC returns one row
 *  (PostgREST may hand a set-returning function back as an array) or a json
 *  object; anything else, including no register row yet, is null. */
export function parseRegisterStatus(data: unknown): RegisterFreshness | null {
  const row = Array.isArray(data) ? data[0] : data
  if (!row || typeof row !== 'object') return null
  const r = row as Record<string, unknown>
  const lastSyncAt = str(r.last_ingest_at) ?? str(r.last_contact_at)
  const pending = num(r.pending_reported)
  if (lastSyncAt === null && pending === null) return null
  return { lastSyncAt, pending }
}
