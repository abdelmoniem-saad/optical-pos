import { fromMinor, minor, toMinor, type Money } from './money'

export interface Tender { method: string; amount: Money }
export interface Payment { id: string; method: string; amount: number }

export const tenderKey = (method?: string | null) => (method ?? '').replace(/^ +| +$/g, '').toLowerCase() || 'cash'

export function newTender(method: string): string {
  const key = tenderKey(method)
  if (!['cash', 'card', 'wallet', 'instapay'].includes(key)) throw new Error('Invalid payment method')
  return key
}

export function byTender(lines: Tender[], exact = false): Map<string, number> {
  const result = new Map<string, number>()
  for (const line of lines) {
    const key = exact ? line.method : tenderKey(line.method)
    result.set(key, minor((result.get(key) ?? 0) + toMinor(line.amount)))
  }
  return result
}

export function paid(lines: Tender[]): number {
  return lines.reduce((sum, line) => minor(sum + toMinor(line.amount)), 0)
}

export function expectation(ledger: Tender[]) {
  const tenders = Array.from(byTender(ledger), ([method, n]) => ({ method, amount: fromMinor(n) }))
  return { paid: fromMinor(paid(ledger)), tenders }
}

export function verifySnapshot(ledger: Tender[], expected: ReturnType<typeof expectation>) {
  if (toMinor(expected.paid) !== paid(ledger)) throw new Error('Payment total changed')
  const was = byTender(expected.tenders)
  const now = byTender(ledger)
  for (const key of new Set([...now.keys(), ...was.keys()])) {
    if ((was.get(key) ?? 0) !== (now.get(key) ?? 0)) throw new Error('Payment split changed')
  }
}

export function takePayments(lines: Tender[]): Payment[] {
  return lines.map(({ method, amount }) => {
    const n = toMinor(amount)
    if (n <= 0) throw new Error('Payment must be positive')
    return { id: crypto.randomUUID(), method: newTender(method), amount: fromMinor(n) }
  })
}

/** Compare canonical tenders, but reverse the actual stored spelling(s).
 * This preserves the per-method ceiling even on old mixed-case sales. */
export function deltas(current: Tender[], desired: Tender[], mayRefund: boolean): Payment[] {
  if (desired.some(line => toMinor(line.amount) < 0)) throw new Error('Negative payment')
  if (paid(desired) < paid(current)) throw new Error('Refund first')
  const old = byTender(current)
  const target = byTender(desired)
  const rows: Payment[] = []
  for (const key of new Set([...old.keys(), ...target.keys()])) {
    const diff = (target.get(key) ?? 0) - (old.get(key) ?? 0)
    if (diff > 0) rows.push({ id: crypto.randomUUID(), method: newTender(key), amount: fromMinor(diff) })
    if (diff >= 0) continue
    if (!mayRefund) throw new Error('Requires history.refund')
    let left = -diff
    for (const [method, balance] of [...byTender(current, true)].sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0)) {
      if (tenderKey(method) !== key || balance <= 0 || !left) continue
      const refund = Math.min(left, balance)
      rows.push({ id: crypto.randomUUID(), method, amount: fromMinor(-refund) })
      left -= refund
    }
    if (left) throw new Error('Refund exceeds tender')
  }
  return rows.sort((a, b) => b.amount - a.amount)
}
