// @vitest-environment jsdom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { expect, it, vi } from 'vitest'
import { backend } from '@backend'
import { POSProvider, usePOS } from './POSContext'

vi.mock('../../lib/auth', () => ({ useAuth: () => ({ user: { id: 'cashier' } }) }))
vi.mock('../../lib/licensing', () => ({ useStoreId: () => ({ data: 'store', isLoading: false }) }))
vi.mock('../../i18n/LanguageContext', () => ({ useI18n: () => ({ t: (s: string) => s }) }))
vi.mock('../../data/permissions', () => ({ usePermissions: () => ({ can: () => false }) }))

const db = vi.hoisted(() => ({ from: vi.fn(), rpc: vi.fn() }))
vi.mock('../../lib/supabase', () => ({ supabase: db }))

it('keeps the saved invoice and refunded split on Back, and leaves them intact on a failed load', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  const customer = { id: 'customer', name: 'Test', phone: '', city: '', email: '', address: '' }
  const sale = { id: 'saved', invoice_no: '000081', customer_id: customer.id, amount_paid: 100 }
  const tenders = [{ method: 'cash', amount: 70 }, { method: 'card', amount: 30 }]
  const rows: Record<string, unknown> = {
    sales: sale, customers: customer, sale_items: [], order_examinations: [],
    sale_payments: [{ method: 'cash', amount: 80 }, { method: 'cash', amount: -10 }, tenders[1]],
  }
  let ledgerError: Error | null = null
  db.from.mockImplementation((table: string) => {
    const read = async () => ({ data: rows[table], error: table === 'sale_payments' ? ledgerError : null })
    return { select: () => ({ eq: () => ({ returns: read, single: read, maybeSingle: read }) }) }
  })
  const client = new QueryClient()
  const root = createRoot(document.createElement('div'))
  const reserve = vi.spyOn(backend.sales, 'reserveInvoice')
  let pos!: ReturnType<typeof usePOS>
  function Probe() {
    pos = usePOS()
    return null
  }
  try {
    await act(() => root.render(
      <QueryClientProvider client={client}><POSProvider><Probe /></POSProvider></QueryClientProvider>,
    ))
    await act(() => pos.loadSale(sale.id))
    await act(() => pos.back())
    expect(pos.state.step).toBe('customer')
    await act(() => pos.continueWithCustomer(customer, customer))
    expect(pos.state).toMatchObject({ step: 'cart', invoiceNo: sale.invoice_no, error: null, savedTenders: tenders })
    expect(reserve).not.toHaveBeenCalled()
    expect(db.rpc).not.toHaveBeenCalled()

    ledgerError = new Error('Ledger unavailable')
    await act(async () => {
      await expect(pos.loadSale('different')).rejects.toThrow('Ledger unavailable')
    })
    expect(pos.state).toMatchObject({ savedSale: sale, invoiceNo: sale.invoice_no, payments: tenders, busy: false })
  } finally {
    await act(() => root.unmount())
    reserve.mockRestore()
    client.clear()
    sessionStorage.clear()
    vi.unstubAllGlobals()
  }
})
