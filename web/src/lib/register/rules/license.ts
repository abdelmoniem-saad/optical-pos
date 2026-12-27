import { eventNow, licenceNow, type Clock } from './clock'
import { instant } from './time'

export type LicenseState = 'pending' | 'active' | 'grace' | 'expired' | 'none'
export interface License {
  state: LicenseState | 'revoked'
  starts_at?: string | null
  expires_at?: string | null
  server_now?: string
  revoked?: boolean
  is_revoked?: boolean
  max_staff?: number | null
  features?: Record<string, boolean>
  plan?: string | null
}

const day = 86400000
export function evaluateLicense(license: License | null, clock: Clock, now = Date.now()) {
  const server = Math.max(clock.serverNow ?? 0, license?.server_now ? instant(license.server_now) : 0)
  const at = Math.max(licenceNow(clock, now), server)
  const start = license?.starts_at ? instant(license.starts_at) : -Infinity
  const end = license?.expires_at ? instant(license.expires_at) : Infinity
  const revoked = license?.revoked || license?.is_revoked || license?.state === 'revoked'
  let state: LicenseState
  if (!license || license.state === 'none') state = 'none'
  else if (revoked || license.state === 'expired' || at >= end + 30 * day) state = 'expired'
  else if (at < start || (license.state === 'pending' && !license.starts_at)) state = 'pending'
  else if (at >= end || license.state === 'grace') state = 'grace'
  else if (license.state === 'active' || license.state === 'pending') state = 'active'
  else state = 'none'
  const unsyncedDays = server ? Math.max(0, Math.floor((eventNow(clock, now) - server) / day)) : null
  return {
    state, unsyncedDays,
    syncWarning: unsyncedDays == null || unsyncedDays < 7 ? null : unsyncedDays >= 30 ? 'red' : 'amber',
    renewalWarning: state === 'active' && end - at <= 14 * day,
    checkPcDate: !revoked && license?.state === 'active' && at >= end && server > 0 && server < end && at > server + day,
  }
}
