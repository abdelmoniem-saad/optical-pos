export const modes = ['setup', 'restore', 'takeover', 'reclaim'] as const
export type Mode = typeof modes[number]
export type Claim = {
  mode: Mode; storeId: string; expected: number; attempt: string; force?: boolean; reason?: string
  acked?: number; ids?: string[]; resume?: boolean
}
type Facts = { owner: boolean; platform: boolean; licensed: boolean; uid: string; store: string; schema: number }
const valid = (x: unknown) => typeof x === 'string' && /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(x)

export function authorize(f: Facts, request: Claim) {
  if (f.owner !== true || f.platform !== false || f.licensed !== true || !valid(f.uid) || !valid(f.store) ||
      f.store !== request?.storeId || !(f.schema >= 34)) throw new Error('Owner or database unavailable')
  if (!modes.includes(request.mode) || !valid(request.attempt) || !Number.isSafeInteger(request.expected) ||
      request.expected < 0 || (request.reason != null && typeof request.reason !== 'string')) throw new Error('Invalid claim')
  const recovery = request.mode === 'restore' || request.mode === 'reclaim'
  if (recovery && (!Number.isSafeInteger(request.acked) || request.acked! < 0)) throw new Error('Missing sequence')
  if (request.mode === 'reclaim' && (!Array.isArray(request.ids) || !request.ids.every(valid) ||
    new Set(request.ids).size !== request.ids.length)) throw new Error('Missing outbox')
  return { p_store: f.store, p_owner: f.uid, p_expected: request.expected, p_mode: request.mode,
    p_attempt: request.attempt, p_force: request.force === true, p_reason: request.reason?.trim().slice(0, 500) ?? null,
    p_acked: recovery ? request.acked : null, p_ids: request.mode === 'reclaim' ? request.ids : null }
}

export async function convertStaff(ids: string[], owner: string, ban: (id: string) => Promise<void>,
  mark: (converted: string[]) => Promise<void>) {
  // _register_convert_staff also filters platform and legacy logins.
  if (!Array.isArray(ids) || ids.includes(owner) || !ids.every(valid)) throw new Error('Unexpected conversion list')
  for (const id of ids) await ban(id)
  // Call even for [] to mark legacy staff with no auth login.
  await mark(ids)
}
