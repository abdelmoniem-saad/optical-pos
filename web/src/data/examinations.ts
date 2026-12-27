import { invalidateSales } from './refresh'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { backend } from '@backend'
import type { OrderExamination, Sale } from '../lib/database.types'

/** Examinations for a single sale. Mirrors repo.get_order_examinations(sale_id). */
export function useOrderExaminations(saleId: string | null) {
  return useQuery({
    queryKey: ['order_examinations', saleId],
    enabled: !!saleId,
    queryFn: () => backend.examinations.list(saleId!),
  })
}

export type PastExam = OrderExamination & { sale: Partial<Sale> }

/**
 * Replace all examinations on the invoice. The customer profile reads
 * the same rows, so refresh both views after a successful edit.
 */
export function useReplaceOrderExaminations(saleId: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (input: Omit<OrderExamination, 'id' | 'sale_id'>[]) => backend.examinations.replace(saleId, input),
    onSuccess: () => {
      void invalidateSales(qc)
      qc.invalidateQueries({ queryKey: ['order_examinations', saleId] })
      qc.invalidateQueries({ queryKey: ['customer-orders'] })
      qc.invalidateQueries({ queryKey: ['past_examinations'] })
      qc.invalidateQueries({ queryKey: ['sales'] })
    },
  })
}

/**
 * A customer's recent examinations with sale info attached.
 * Mirrors repo.get_customer_past_examinations(): two-step query (sales, then
 * exams by sale_id), newest first, capped at 10.
 */
export function usePastExaminations(customerId: string | null) {
  return useQuery({
    queryKey: ['past_examinations', customerId],
    enabled: !!customerId,
    queryFn: () => backend.examinations.past(customerId!),
  })
}
