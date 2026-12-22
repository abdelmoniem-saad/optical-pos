import type { CustomerBalance } from './customerLedger'

/** PostgREST wraps a `returns table` function in an array even when it returns
 *  one row, so the field must be read off `[0]`. 016 shipped this bug and it
 *  rendered a confident row of zeros, because `Number(undefined ?? 0)` is 0 and
 *  nothing throws — `oneRow` makes that shape explicit. Exported for the test,
 *  which pins the unwrap in both directions. */
export function oneRow<T>(data: unknown): T | null {
  if (Array.isArray(data)) return (data[0] as T) ?? null
  return (data as T) ?? null
}

export function asNumber(value: unknown): number {
  const parsed = typeof value === 'number' ? value : Number(value ?? 0)
  return Number.isFinite(parsed) ? parsed : 0
}

/** PostgREST returns `numeric` as a JSON number or string depending on the
 *  column, so both are coerced here rather than trusted to one shape. Exported
 *  for the test: this coercion is the exact thing that produced Phase 4's
 *  silent zeros, so it is worth pinning directly. */
export function toBalance(row: Record<string, unknown> | null): CustomerBalance | null {
  if (!row) return null
  return {
    customer_id: String(row.customer_id ?? ''),
    balance_due: asNumber(row.balance_due),
    lifetime: asNumber(row.lifetime),
    invoice_count: asNumber(row.invoice_count),
    last_activity: (row.last_activity as string | null) ?? null,
  }
}
