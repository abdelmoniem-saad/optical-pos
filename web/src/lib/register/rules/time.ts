const zones = new Map<string, Intl.DateTimeFormat>()
export function storeTimeZone(store?: string | null, setting?: string | null): string {
  const zone = setting ?? store ?? 'UTC'
  format(zone)
  return zone
}

function format(zone: string) {
  let f = zones.get(zone)
  if (!f) {
    f = new Intl.DateTimeFormat('en-CA', {
      timeZone: zone, calendar: 'iso8601', year: 'numeric', month: '2-digit', day: '2-digit',
    })
    zones.set(zone, f)
  }
  return f
}

export function dayAt(time: number, zone: string): string {
  const parts = format(zone).formatToParts(time)
  return ['year', 'month', 'day'].map(type => parts.find(p => p.type === type)!.value).join('-')
}

export function instant(value: string): number {
  // Date-only values denote UTC dates. A timestamp without an offset would
  // silently use the browser's zone on every workstation.
  if (!/^\d{4}-\d\d-\d\d(?:[T ].*(?:Z|[+-]\d\d:?\d\d))?$/i.test(value)) throw new Error('Invalid date or missing time zone')
  const n = Date.parse(value)
  const day = value.slice(0, 10)
  if (!Number.isFinite(n) || new Date(day).toISOString().slice(0, 10) !== day) throw new Error('Invalid date')
  return n
}

const dayMs = 86_400_000
const following = (day: string) => new Date(instant(day) + dayMs).toISOString().slice(0, 10)

// Find the first instant in the local day. Cairo sometimes skips midnight.
function midnight(day: string, zone: string) {
  const utc = instant(day)
  if (new Date(utc).toISOString().slice(0, 10) !== day) throw new Error('Invalid store day')
  let lo = utc - dayMs
  let hi = utc + dayMs
  while (lo < hi) {
    const mid = lo + Math.floor((hi - lo) / 2)
    if (dayAt(mid, zone) < day) lo = mid + 1
    else hi = mid
  }
  return new Date(lo).toISOString()
}

export function storeDayRange(day: string, zone: string) {
  return { from: midnight(day, zone), to: midnight(following(day), zone) }
}

/** report_window uses the UTC date of the supplied upper instant. */
export function reportEnd(to: string, zone: string) {
  return midnight(following(new Date(instant(to)).toISOString().slice(0, 10)), zone)
}
