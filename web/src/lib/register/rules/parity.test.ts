import { expect, it } from 'vitest'
import { MONEY_KINDS } from '../ops'
import { divRoundHalfAway, fromMinor, parseMoneyInput, toMinor, weightedCost } from './money'
import { priceCart } from './pricing'
import { tenderKey } from './tender'
import { reportEnd } from './time'
import { zReport } from './zreport'
import vectors from './parity.vectors.json'

for (const [n, cents] of vectors.round) {
  it('rounds ' + n + ' as SQL numeric', () => {
    expect(toMinor(n)).toBe(cents)
    expect(toMinor(Number(n))).toBe(cents)
    expect(toMinor(fromMinor(Number(cents)))).toBe(cents)
  })
}

it('does not use floating point multiplication to round and rejects invalid inputs', () => {
  expect(toMinor(0.1 + 0.2)).toBe(30)
  expect(parseMoneyInput(' -.005 ')).toBe(-1)
  expect(divRoundHalfAway(3n, -2n)).toBe(-2n)
  for (const bad of ['', '1e2', '.', 'NaN', '1,23', 'Infinity', '1.2.3']) expect(() => parseMoneyInput(bad)).toThrow()
  expect(() => toMinor(Number.MAX_SAFE_INTEGER)).toThrow()
})

for (const [method, key] of vectors.tender) {
  it('normalises SQL tender ' + JSON.stringify(method), () => expect(tenderKey(method)).toBe(key))
}

for (const [price, qty, discount, net, total, off, out] of vectors.prices) {
  it('matches price_cart at net ' + net, () => {
    const products = new Map([['p', { id: 'p', name: 'Frame', sale_price: price, stock_qty: qty }]])
    const value = priceCart([{ product_id: 'p', qty, discount, unit_price: price }], products, net, false)
    expect([value.total_amount, value.discount, value.net_amount]).toEqual([total, off, out])
  })
}

for (const [before, cost, qty, unit, expected] of vectors.costs) {
  it('uses the stock before receiving ' + qty + ' at ' + unit + ' on ' + before, () => {
    expect(weightedCost(before, cost, qty, unit)).toBe(expected)
  })
}

it('shares the money kinds with the SQL gate', () => {
  expect([...MONEY_KINDS].sort()).toEqual(vectors.moneyKinds)
})

it('uses signed cash, exact methods, refund totals and an exclusive upper bound for Z', () => {
  const v = vectors.shift
  const payments = v.payments.map(([method, amount, date]) => ({ method: String(method), amount, paid_at: String(date) }))
  const z = zReport([{ order_date: v.from, kind: 'sale' }], payments, { from: v.from, to: reportEnd(v.to, v.zone) })
  expect(z).toEqual(v.expected)
  expect(fromMinor(toMinor(v.counted) - toMinor(z.expected_cash))).toBe(v.variance)
})
