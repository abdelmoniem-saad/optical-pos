import { invalidatePurchases } from './refresh'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { backend } from '@backend'

export type Supplier = {
  id: string
  name: string
  phone: string | null
  email: string | null
  address: string | null
}
export type SupplierInsert = Omit<Supplier, 'id'> & { name: string }

export type Purchase = {
  id: string
  supplier_id: string | null
  total_amount: number | null
  amount_paid: number | null
  purchase_date: string | null
}
export type PurchaseInsert = Omit<Purchase, 'id'>

/** One dated installment/deposit toward a shipment's total. */
export type PurchasePayment = {
  id: string
  purchase_id: string
  amount: number | null
  paid_at: string | null
  note: string | null
}
export type PurchasePaymentInsert = Omit<PurchasePayment, 'id'>

const SKEY = ['suppliers'] as const
const PURCHASES_KEY = ['purchases'] as const
const PAYMENTS_KEY = ['purchase_payments'] as const

export function useSuppliers() {
  return useQuery({
    queryKey: SKEY,
    queryFn: backend.suppliers.list,
  })
}

export function useAddSupplier() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: backend.suppliers.add,
    onSuccess: () => invalidatePurchases(qc),
  })
}

export function useUpdateSupplier() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: backend.suppliers.update,
    onSuccess: () => invalidatePurchases(qc),
  })
}

/**
 * Delete a supplier AND their shipments. The FK has no ON DELETE CASCADE, so
 * deleting only the supplier fails whenever shipments exist - we therefore
 * remove the shipments ourselves first (their purchase_items/payments cascade
 * server-side). Returns how many shipments were removed for the confirm flow.
 */
export function useDeleteSupplier() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: backend.suppliers.remove,
    onSuccess: () => {
      void invalidatePurchases(qc)
      qc.invalidateQueries({ queryKey: SKEY })
      qc.invalidateQueries({ queryKey: PURCHASES_KEY })
      qc.invalidateQueries({ queryKey: PAYMENTS_KEY })
    },
  })
}

/** Shipments / purchases, optionally scoped to one supplier. */
export function usePurchases(supplierId?: string) {
  return useQuery({
    queryKey: [...PURCHASES_KEY, supplierId ?? 'all'],
    queryFn: () => backend.suppliers.purchases(supplierId),
  })
}

export function useAddPurchase() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (input: PurchaseInsert) => backend.suppliers.addPurchase(input),
    onSuccess: () => invalidatePurchases(qc),
  })
}

/** One line of a purchase: which product, how many, at what cost. */
export type PurchaseItem = {
  product_id: string
  qty: number
  unit_cost: number
  total_cost: number
}

export type PurchaseItemInsert = PurchaseItem & { purchase_id: string }

/** The line items of one shipment (migration 018).
 *
 *  `received_at` is what the Receive button keys off, and it is the only way a
 *  shop can tell "ordered" from "on the shelf". Null means paid for and not
 *  counted, which is the state that was previously invisible. */
export type PurchaseItemRow = PurchaseItem & {
  id: string
  received_at: string | null
  product_id: string | null
}

export function usePurchaseItems(purchaseId: string | null) {
  return useQuery({
    queryKey: ['purchase-items', purchaseId],
    enabled: !!purchaseId,
    queryFn: () => backend.suppliers.items(purchaseId!),
  })
}

/** Receive a shipment into stock (migration 018).
 *
 *  Until this existed the app recorded a purchase as a bare TOTAL and never
 *  wrote a single `purchase_items` row, so there was no line for the database
 *  to receive and `stock_qty` never moved: the shop paid for frames, the money
 *  left, and the inventory screen disagreed with the delivery note. Returns how
 *  many lines were received so the UI can say "10 items" rather than implying
 *  the whole shipment was received. */
export function useReceivePurchase() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: backend.suppliers.receive,
    onSuccess: () => {
      void invalidatePurchases(qc)
      // Stock moved and costs may have been re-averaged, so every inventory
      // view is now stale. Both keys, not just purchases.
      qc.invalidateQueries({ queryKey: PURCHASES_KEY })
      qc.invalidateQueries({ queryKey: ['inventory'] })
    },
  })
}

/** Add the line items for a purchase, then receive them in one action.
 *
 *  Inserting the lines and receiving are two calls, so a failure between them
 *  would leave a shipment recorded but not on the shelf. That is recoverable —
 * `receive_purchase` skips lines already stamped, so pressing Receive again
 * picks up exactly what is outstanding — and the UI shows the difference. Doing
 * it in one mutation keeps the shop from counting frames twice. */
export function useAddPurchaseWithItems() {
  const qc = useQueryClient()
  const addPurchase = useAddPurchase()
  const receive = useReceivePurchase()
  return useMutation({
    mutationFn: async (input: {
      purchase: PurchaseInsert
      items: PurchaseItem[]
    }): Promise<{ purchase: Purchase; received: number }> => {
      const local = import.meta.env.VITE_DATA_MODE === 'register'
      const purchase = local ? await backend.suppliers.addPurchase(input.purchase, input.items)
        : await addPurchase.mutateAsync(input.purchase)
      if (!input.items.length) return { purchase, received: 0 }

      const rows: PurchaseItemInsert[] = input.items.map((i) => ({
        ...i,
        purchase_id: purchase.id,
      }))
      if (!local) await backend.suppliers.addItems(rows)

      const received = await receive.mutateAsync(purchase.id)
      return { purchase, received }
    },
    onSuccess: () => invalidatePurchases(qc),
  })
}

// ---- payment ledger (migration 003) ----

/** Every recorded payment - powers the per-supplier outstanding badges. */
export function useAllPurchasePayments() {
  return useQuery({
    queryKey: [...PAYMENTS_KEY, 'all'],
    queryFn: backend.suppliers.allPayments,
  })
}

/** Payments of ONE shipment, oldest first (reads like a running ledger). */
export function usePurchasePayments(purchaseId: string | null) {
  return useQuery({
    queryKey: [...PAYMENTS_KEY, purchaseId],
    enabled: !!purchaseId,
    queryFn: () => backend.suppliers.payments(purchaseId!),
  })
}

export function useAddPurchasePayment() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: backend.suppliers.addPayment,
    onSuccess: () => {
      void invalidatePurchases(qc)
      qc.invalidateQueries({ queryKey: PAYMENTS_KEY })
    },
  })
}

export function useDeletePurchasePayment() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: backend.suppliers.deletePayment,
    onSuccess: () => invalidatePurchases(qc),
  })
}
