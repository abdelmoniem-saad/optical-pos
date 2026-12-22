/** Keep arithmetic in minor units. The decimal spelling (including the
 * exponent form of JSON numbers) is what Postgres receives. */
export type Money = string | number

export function divRoundHalfAway(n: bigint, d: bigint): bigint {
  if (d === 0n) throw new RangeError('Division by zero')
  const a = n < 0n ? -n : n
  const b = d < 0n ? -d : d
  const rounded = a / b + ((a % b) * 2n >= b ? 1n : 0n)
  return (n < 0n) !== (d < 0n) ? -rounded : rounded
}

export function minor(value: number | bigint): number {
  const n = Number(value)
  if (!Number.isSafeInteger(n)) throw new RangeError('Amount out of range')
  return n
}

export function toMinor(value: Money): number {
  const raw = String(value).trim()
  const m = /^([+-]?)(\d*)(?:\.(\d*))?(?:e([+-]?\d+))?$/i.exec(raw)
  if (!m || !(m[2] || m[3]) || raw.length > 128) throw new RangeError('Invalid amount')
  const scale = 2 + Number(m[4] ?? 0) - (m[3]?.length ?? 0)
  if (Math.abs(scale) > 500) throw new RangeError('Amount out of range')
  const digits = BigInt(m[2] + (m[3] ?? '')) * (m[1] === '-' ? -1n : 1n)
  return minor(scale >= 0 ? digits * 10n ** BigInt(scale) : divRoundHalfAway(digits, 10n ** BigInt(-scale)))
}

export function parseMoneyInput(text: string): number {
  if (!/^[+-]?(?:\d+\.?\d*|\.\d+)$/.test(text.trim())) throw new RangeError('Invalid amount')
  return toMinor(text)
}

export function fromMinor(value: number): number {
  const amount = minor(value) / 100
  if (toMinor(amount) !== value) throw new RangeError('Amount loses precision in JSON')
  return amount
}

export function nonnegative(value: Money): number {
  if (Number(value) < 0) throw new RangeError('Negative amount')
  return toMinor(value)
}

export function weightedCost(before: number, cost: number, qty: number, unit: number): number {
  if (!Number.isSafeInteger(qty) || qty <= 0) throw new RangeError('Invalid receipt quantity')
  if (before <= 0) return minor(unit)
  return minor(divRoundHalfAway(
    BigInt(before) * BigInt(cost) + BigInt(qty) * BigInt(unit), BigInt(before) + BigInt(qty),
  ))
}
