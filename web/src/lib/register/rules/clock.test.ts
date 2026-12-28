import { expect, it } from 'vitest'
import { clockStatus, contact, eventNow, initialClock, rollbackMinutes, useInternetTime } from './clock'
import { evaluateLicense, type License } from './license'
import { dayAt, instant, reportEnd, storeDayRange, storeTimeZone } from './time'

const day = 86400000
const now = Date.parse('2026-01-01T12:00Z')
const clock = contact(initialClock, now, now)
const license: License = { state: 'active', expires_at: new Date(now + 40 * day).toISOString() }

it('a perpetual shop can still trade after years offline, while a dated shop expires', () => {
  const yearsLater = now + 20 * 365 * day
  const star: License = { state: 'active', plan: 'pro', expires_at: null }
  expect(evaluateLicense(star, clock, yearsLater)).toMatchObject({
    state: 'active', syncWarning: 'red', renewalWarning: false,
  })
  expect(evaluateLicense(license, clock, yearsLater).state).toBe('expired')
  expect(evaluateLicense({ ...star, is_revoked: true }, clock, yearsLater).state).toBe('expired')
})

it('recovers after a fast year and warns on rollback without redating a sale', () => {
  const fast = now + 365 * day
  const high = { ...clock, high: fast }
  expect(evaluateLicense(license, high, fast)).toMatchObject({ state: 'expired', checkPcDate: true })
  expect(evaluateLicense(license, high, now).state).toBe('active')
  expect(eventNow(high, now)).toBe(now)
  expect(rollbackMinutes(clock, now - 1200000)).toBe(20)
  expect(contact(high, now, now).high).toBe(now)
})

it('requires an admin and fresh internet time and clears a correction on a later accurate contact', () => {
  const ahead = contact(initialClock, now, now + day)
  expect(clockStatus(ahead, now + day).driftWarning).toBe(true)
  expect(() => useInternetTime(ahead, false, now + day)).toThrow()
  expect(() => useInternetTime(ahead, true, now + day + 60000)).toThrow()
  const corrected = useInternetTime(ahead, true, now + day + 5000)
  expect(eventNow(corrected, now + day + 5000)).toBe(now + 5000)
  expect(contact(corrected, now, now).offsetMs).toBe(0)
})

it('uses the server floor for expiry, honors start and grace boundaries, and never expires on contact age', () => {
  const local = (days: number) => evaluateLicense(license, clock, now + day * days)
  expect(local(6).syncWarning).toBeNull()
  expect(local(7).syncWarning).toBe('amber')
  expect(local(30).syncWarning).toBe('red')
  expect(local(26).renewalWarning).toBe(true)
  expect(local(40).state).toBe('grace')
  expect(local(70).state).toBe('expired')
  expect(evaluateLicense(license, { ...clock, serverNow: now + 70 * day }, now).state).toBe('expired')
  const pending: License = { state: 'pending', starts_at: new Date(now + day).toISOString() }
  expect(evaluateLicense(pending, clock, now).state).toBe('pending')
  expect(evaluateLicense(pending, clock, now + day).state).toBe('active')
  expect(evaluateLicense({ state: 'active' }, clock, now + 400 * day).state).toBe('active')
  expect(evaluateLicense({ state: 'active', is_revoked: true }, clock, now).state).toBe('expired')
})

it('finds the Cairo spring gap and autumn repeated hour without using the PC zone', () => {
  const zone = storeTimeZone('UTC', 'Africa/Cairo')
  for (const [date, hours] of [['2026-04-24', 23], ['2026-10-29', 25]] as const) {
    const bounds = storeDayRange(date, zone)
    expect(instant(bounds.to) - instant(bounds.from)).toBe(hours * 3600000)
    expect(dayAt(instant(bounds.from), zone)).toBe(date)
    expect(dayAt(instant(bounds.to) - 1, zone)).toBe(date)
    expect(dayAt(instant(bounds.to), zone)).not.toBe(date)
  }
  expect(reportEnd('2026-02-02T23:00:00Z', zone)).toBe('2026-02-02T22:00:00.000Z')
  expect(() => storeDayRange('2026-02-30', zone)).toThrow()
  expect(() => instant('2026-02-01T15:00:00')).toThrow(/zone/)
  expect(() => storeTimeZone('No/Such_Zone')).toThrow()
})
