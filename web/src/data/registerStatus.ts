export type RegisterFlag = {
  seq: number
  kind: string
  actor: string | null
  occurred: string | null
  status: string
  violations: string[]
  summary: string | null
}

export function parseFlags(rows: unknown): RegisterFlag[] {
  if (!Array.isArray(rows)) throw new Error('Invalid flag list')
  return rows.map(row => {
    const seq = num(row?.seq)
    if (seq === null || !str(row.kind) || !str(row.status)) throw new Error('Invalid flag')
    return {
      seq, kind: row.kind, status: row.status,
      actor: str(row.actor_name) ?? str(row.actor),
      occurred: str(row.occurred_at) ?? str(row.received_at),
      violations: Array.isArray(row.violations) ? row.violations.filter((v: unknown) => typeof v === 'string') : [],
      summary: str(row.summary)?.slice(0, 200) ?? null,
    }
  })
}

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
export function parseRegisterStatus(data: unknown) {
  const row = Array.isArray(data) ? data[0] : data
  if (!row || typeof row !== 'object') return null
  const r = row as Record<string, unknown>
  const lastSyncAt = str(r.last_ingest_at) ?? str(r.last_contact_at)
  const pending = num(r.pending_reported)
  const held = r.held as Record<string, unknown> | null
  const details = str(r.state) || r.acked_seq != null || r.alert || held ? {
    state: str(r.state), contact: str(r.last_contact_at), ingest: str(r.last_ingest_at),
    acked: num(r.acked_seq), oldest: str(r.oldest_pending_at),
    held: held ? { seq: num(held.seq), code: str(held.code) } : null,
    alert: str(r.alert), conflict: num(r.conflict_seq),
    flags: num(r.flags_total), refused: num(r.refused_total),
    skipped: num(r.skipped_total), parked: num(r.parked_total),
  } : undefined
  if (lastSyncAt === null && pending === null && !details) return null
  return { lastSyncAt, pending, details }
}

export type RegisterFreshness = NonNullable<ReturnType<typeof parseRegisterStatus>>
