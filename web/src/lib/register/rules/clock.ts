export interface Clock {
  offsetMs: number
  high: number
  serverNow: number | null
  serverSeenAt: number | null
  closesSinceContact: number
}
export const initialClock: Clock = { offsetMs: 0, high: 0, serverNow: null, serverSeenAt: null, closesSinceContact: 0 }

const minute = 60_000
export const eventNow = (clock: Clock, now = Date.now()) => now + clock.offsetMs
export const licenceNow = (clock: Clock, now = Date.now()) => Math.max(eventNow(clock, now), clock.serverNow ?? 0)
export const rollbackMinutes = (clock: Clock, now = Date.now()) =>
  Math.max(0, Math.floor((clock.high - eventNow(clock, now)) / minute))

export function contact(clock: Clock, serverNow: number, now = Date.now()): Clock {
  if (!Number.isFinite(serverNow)) throw new Error('Invalid server time')
  const clear = Math.abs(now - serverNow) < 2 * minute
  return {
    ...clock, serverNow, serverSeenAt: now, closesSinceContact: 0,
    ...(clear ? { high: now, offsetMs: 0 } : {}),
  }
}

export function clockStatus(clock: Clock, now = Date.now()) {
  const { serverNow, serverSeenAt } = clock
  const drift = serverNow != null && serverSeenAt != null ? serverNow - serverSeenAt : 0
  return {
    rollbackMinutes: rollbackMinutes(clock, now), correction: clock.offsetMs,
    driftWarning: Math.abs(drift) > 5 * minute,
    fresh: serverSeenAt != null && now >= serverSeenAt && now - serverSeenAt < minute,
  }
}

export function useInternetTime(clock: Clock, admin: boolean, now = Date.now()): Clock {
  if (!admin || !clockStatus(clock, now).fresh || clock.serverNow == null || clock.serverSeenAt == null) {
    throw new Error('A recent time check and administrator access are required')
  }
  const offsetMs = clock.serverNow - clock.serverSeenAt
  return { ...clock, offsetMs, high: now + offsetMs }
}
