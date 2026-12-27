import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { backend } from '@backend'

const KEY = ['inventory'] as const

/**
 * Inventory list. Since migration 012 `stock_qty` is a real, DB-maintained
 * column, so this is ONE table query no matter how much history exists.
 * Pre-012 databases (probe fails) fall back to pulling all movements once and
 * aggregating client-side - the slow path 012 exists to remove.
 */
export function useInventory(category?: string) {
  return useQuery({
    queryKey: [...KEY, category ?? 'all'],
    queryFn: () => backend.inventory.list(category),
  })
}

/** Current stock for a single product (012: the stock_qty read model;
 *  pre-012: sum of that product's movement rows). */
export function useProductStock(productId: string | null) {
  return useQuery({
    queryKey: ['stock', productId],
    enabled: !!productId,
    queryFn: () => backend.inventory.stock(productId!),
  })
}

export function useAddProduct() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: backend.inventory.add,
    onSuccess: () => qc.invalidateQueries({ queryKey: KEY }),
  })
}

export function useUpdateProduct() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: backend.inventory.update,
    onSuccess: () => qc.invalidateQueries({ queryKey: KEY }),
  })
}

/** Adjust stock by recording a movement. Mirrors repo.adjust_stock(). */
export function useAdjustStock() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: backend.inventory.adjust,
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: KEY })
      qc.invalidateQueries({ queryKey: ['stock'] })
    },
  })
}
