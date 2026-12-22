// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest'
import { onlineManager } from '@tanstack/react-query'
import { persistQueryClientRestore } from '@tanstack/react-query-persist-client'
import { cloudPersistence, queryClient, reconcileCheckoutJournal } from './queryClient'
import { findCheckout } from './offlineMutations'
import { markQueued, readJournal } from './checkoutJournal'
import fixture from './fixtures/paused-checkout-033.json'

const rpc = vi.hoisted(() => vi.fn())
vi.mock('./supabase', () => ({
  supabase: {
    rpc,
    from: () => ({ select: () => ({ eq: () => ({ limit: async () => ({ data: [], error: null }) }) }) }),
  },
}))

afterEach(() => {
  queryClient.clear()
  onlineManager.setOnline(true)
  localStorage.clear()
  vi.useRealTimers()
})

it('resumes a real pre-3a cache through the cloud backend exactly once after reconnect', async () => {
  // Captured with bfe76c6's queryClient and persister, using only synthetic
  // data. Never regenerate this fixture from the current checkout types.
  vi.useFakeTimers()
  vi.setSystemTime(fixture.timestamp + 60_000)
  onlineManager.setOnline(false)
  localStorage.setItem('lensy-query-cache', JSON.stringify(fixture))
  const v = fixture.clientState.mutations[0].state.variables
  markQueued({ key: v.idempotencyKey, invoiceNo: v.invoiceNo, net: v.totals.net_amount })
  await persistQueryClientRestore({ queryClient, ...cloudPersistence })
  reconcileCheckoutJournal()
  expect(findCheckout(queryClient, v.idempotencyKey)?.state.isPaused).toBe(true)
  expect(readJournal()[0].status).toBe('queued')
  expect(rpc).not.toHaveBeenCalled()

  queryClient.setQueryData(['customer-balance', v.customerId], {})
  rpc.mockResolvedValue({ data: { id: 'saved', invoice_no: v.invoiceNo }, error: null })
  onlineManager.setOnline(true)
  await queryClient.resumePausedMutations()
  await queryClient.resumePausedMutations()

  expect(rpc).toHaveBeenCalledTimes(1)
  expect(rpc).toHaveBeenCalledWith('create_sale_order', {
    p_idempotency_key: v.idempotencyKey,
    p_sale: expect.objectContaining({
      customer_id: v.customerId, user_id: v.userId, invoice_no: v.invoiceNo,
      order_date: v.orderDate, rx_image_path: v.rxImagePath, ...v.totals,
    }),
    p_items: v.items,
    p_exams: v.examinations,
    p_payments: v.payments.map(line => ({ ...line, paid_at: v.orderDate })),
  })
  expect(findCheckout(queryClient, v.idempotencyKey)?.state.status).toBe('success')
  expect(queryClient.getQueryState(['customer-balance', v.customerId])?.isInvalidated).toBe(true)
  expect(readJournal()).toEqual([])
})
