import { expect, it } from 'vitest'
import { customerBalance, customerDebtors, labQueue, reportSalesWindow, searchText } from './reports'
import { zReport } from './zreport'

const from = '2026-05-01T00:00:00Z', to = '2026-05-02T00:00:00Z'
const customer = { id: 'c', name: 'Customer (1)', phone: '123' }
const sale = { id: 's', invoice_no: '000001', customer_id: 'c', net_amount: 10.15, amount_paid: 5.05,
  order_date: from, kind: 'sale', lab_status: 'In Lab' }
const prescription = { ...sale, id: 'p', kind: 'prescription', net_amount: 0, amount_paid: 0, lab_status: 'Ready' }
const voided = { ...sale, id: 'v', lab_status: 'Received', lab_status_changed_at: from, voided_at: from }

it('counts prescriptions and voids separately and counts handover by its own timestamp', () => {
  const sales = [sale, prescription, voided, { ...sale, order_date: to }]
  expect(reportSalesWindow(sales, { from, to })).toEqual({
    revenue: 10.15, paid: 5.05, balanceDue: 5.1, orderCount: 1, pendingLab: 1, readyLab: 1,
  })
  expect(zReport(sales, [], { from, to })).toMatchObject({
    order_count: 2, void_count: 1, prescription_count: 1, lab_delivered: 1,
  })
  expect(labQueue(sales, [customer], 'In Lab', Date.parse(to))[0]).toMatchObject({
    hours_in_status: 24, customer_name: customer.name,
  })
})

it('uses the live signed ledger for a balance and filters insignificant debtor balances', () => {
  const payments = [{ sale_id: 's', amount: 8, method: 'cash' }, { sale_id: 's', amount: -2, method: 'cash' },
    { sale_id: 'v', amount: 10, method: 'card' }]
  expect(customerBalance(customer, [sale, voided], payments)).toMatchObject({
    balance_due: 4.15, lifetime: 10.15, invoice_count: 1,
  })
  expect(customerDebtors([customer], [sale, voided])[0].balance_due).toBe(5.1)
  expect(customerDebtors([customer], [{ ...sale, amount_paid: 10.14 }])).toEqual([])
})

it('treats percent, underscore and parentheses as ordinary characters in a search', () => {
  const products = [{ id: 'a', name: 'Lens', sku: 'ABC_10%' }, { id: 'b', name: 'Lens', sku: 'ABCX10Y' }]
  expect(searchText('_10%', [customer], products, [sale]).map(r => r.id)).toEqual(['a'])
  expect(searchText('(1)', [customer], products, [sale]).map(r => r.id)).toEqual(['c'])
  expect(searchText('1', [customer], products, [sale])).toEqual([])
})
