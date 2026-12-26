import { beforeEach, expect, it, vi } from 'vitest'
import { backend } from '@backend'

const client = vi.hoisted(() => ({
  from: vi.fn(),
  rpc: vi.fn(),
  storage: { from: vi.fn() },
  functions: { invoke: vi.fn() },
  auth: { signInWithPassword: vi.fn(), onAuthStateChange: vi.fn(), getSession: vi.fn() },
}))
vi.mock('../../lib/supabase', () => ({ supabase: client }))
beforeEach(() => vi.resetAllMocks())

it('loads History by cashier when the person voiding the sale is a second staff relationship', async () => {
  const rows = [{ id: 'invoice', user_id: 'seller', voided_by: 'manager', users: { username: 'seller' } }]
  const query = {
    select: vi.fn().mockReturnThis(), order: vi.fn().mockReturnThis(),
    limit: vi.fn().mockReturnThis(), returns: vi.fn().mockResolvedValue({ data: rows, count: 1, error: null }),
  }
  client.from.mockReturnValue(query)
  await expect(backend.sales.page('all', '', null, null, 50)).resolves.toEqual({ rows, count: 1 })
  expect(query.select).toHaveBeenCalledWith(expect.stringContaining('users!user_id(full_name, username)'), { count: 'exact' })
  expect(query.select.mock.calls[0][0]).not.toContain('users(')
})

it('only replaces a draft invoice when another sale has taken its number', async () => {
  const limit = vi.fn()
    .mockResolvedValueOnce({ data: [] })
    .mockRejectedValueOnce(new Error('Connection lost'))
    .mockResolvedValueOnce({ data: [{ id: 'other' }] })
  const eq = vi.fn(() => ({ limit }))
  client.from.mockReturnValue({ select: () => ({ eq }) })
  client.rpc.mockResolvedValue({ data: '000082' })
  const reserve = () => backend.sales.reserveInvoice('cashier', '000081')
  await expect(reserve()).resolves.toBe('000081')
  await expect(reserve()).resolves.toBe('000081')
  await expect(reserve()).resolves.toBe('000082')
  expect(eq).toHaveBeenCalledWith('invoice_no', '000081')
  expect(client.rpc).toHaveBeenCalledExactlyOnceWith('next_invoice_no')
})

it('passes the original tenders to re-checkout and surfaces a stale split without rewriting the ledger', async () => {
  const stale = { code: 'P0001', message: 'Sale payments changed' }
  client.rpc.mockResolvedValue({ error: stale })
  const expectedTenders = [{ method: 'cash', amount: 60 }, { method: 'card', amount: 40 }]
  const payments = [{ method: 'cash', amount: 70 }, { method: 'card', amount: 40 }]
  await expect(backend.sales.recheckout({
    saleId: 'order', invoiceNo: '000081', previousHadExams: false, customerId: 'customer',
    expectedAmountPaid: 100, expectedTenders, payments, items: [],
    totals: { total_amount: 150, discount: 0, net_amount: 150, amount_paid: 110 },
  })).rejects.toBe(stale)
  expect(client.rpc).toHaveBeenCalledExactlyOnceWith('update_sale_order', expect.objectContaining({
    p_sale_id: 'order', p_payments: payments,
    p_sale: expect.objectContaining({ expected_amount_paid: 100, expected_tenders: expectedTenders }),
  }))
  expect(client.from).not.toHaveBeenCalled()
})

it('only removes photos after a successful void and tolerates a storage failure', async () => {
  const remove = vi.fn().mockResolvedValue({ error: new Error('Storage unavailable') })
  client.storage.from.mockReturnValue({ remove })
  const input = { id: 'order', reason: 'Cancelled', restock: true }
  const sale = { id: 'order', rx_image_path: 'rx.jpg', frame_image_path: 'frame.jpg' }
  client.rpc.mockResolvedValueOnce({ error: new Error('Denied') }).mockResolvedValueOnce({ data: sale })
  await expect(backend.sales.voidSale(input)).rejects.toThrow('Denied')
  expect(remove).not.toHaveBeenCalled()
  await expect(backend.sales.voidSale(input)).resolves.toBe(sale)
  expect(remove).toHaveBeenCalledWith(['rx.jpg'])
  expect(remove).toHaveBeenCalledWith(['frame.jpg'])
})

it('maps staff names to logins and releases the session subscription', async () => {
  client.auth.signInWithPassword.mockResolvedValue({ error: null })
  await backend.auth.signIn(' cashier ', 'pass')
  await backend.auth.signIn(' owner@example.test ', 'pass')
  const domain = import.meta.env.VITE_AUTH_EMAIL_DOMAIN ?? 'lensypos.local'
  expect(client.auth.signInWithPassword).toHaveBeenNthCalledWith(1, { email: 'cashier@' + domain, password: 'pass' })
  expect(client.auth.signInWithPassword).toHaveBeenNthCalledWith(2, { email: 'owner@example.test', password: 'pass' })
  const unsubscribe = vi.fn()
  client.auth.onAuthStateChange.mockReturnValue({ data: { subscription: { unsubscribe } } })
  const listener = vi.fn()
  const stop = backend.auth.onChange(listener)
  client.auth.onAuthStateChange.mock.calls[0][0]('SIGNED_OUT', null)
  expect(listener).toHaveBeenCalledWith(null)
  stop()
  expect(unsubscribe).toHaveBeenCalledOnce()
})

it('keeps the offline checkout path available when the staff lookup cannot reach the server', async () => {
  client.auth.getSession.mockResolvedValue({ data: { session: { user: { id: 'cashier' } } } })
  client.from.mockImplementation(() => { throw new Error('Connection lost') })
  await expect(backend.staff.resolveStaffUserId()).resolves.toBeNull()
  expect(client.auth.getSession).toHaveBeenCalledOnce()
  expect(client.from).toHaveBeenCalledWith('users')
})

it('shows the create-user 409 explanation for a register-only store', async () => {
  const context = Response.json({ error: 'Register mode is active' }, { status: 409 })
  client.functions.invoke.mockResolvedValue({ error: { context, message: 'Non-2xx response' } })
  const input = { username: 'demo', password: 'pass', full_name: 'Demo', role_id: 'seller', store_id: 'store' }
  await expect(backend.staff.create(input)).rejects.toThrow('Register mode is active')
  expect(client.functions.invoke).toHaveBeenCalledExactlyOnceWith('create-user', { body: input })
})
