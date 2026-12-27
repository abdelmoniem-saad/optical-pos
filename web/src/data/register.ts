import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { backend } from '@backend'
import { invalidateAccess } from './refresh'
export { parseRegisterStatus } from './registerStatus'
export type { RegisterFreshness } from './registerStatus'

/**
 * The owner's phone side of the register (offline-v2 design 2.8, migration 033).
 *
 * When a shop records on its register PC (stores.register_only), the cloud is
 * a read-only copy and the phone keeps only the owner's two levers: revoke the
 * register (a stolen or lost PC) and switch a staff member off (the PC applies
 * it when it next connects). The banner and flag summaries are read-only.
 *
 * Every call here is reached only while my_permissions() says read_only, which
 * only a 033 database can say, so none of this runs in a shop without a
 * register. A database without the functions answers PGRST202 and the pieces
 * hide instead of failing.
 */

export function useRegisterFlags(store: string) {
  return useQuery({
    queryKey: ['register-flags', store],
    queryFn: backend.register.flags,
    retry: false,
    gcTime: 0,
    refetchInterval: 2 * 60_000,
  })
}

/** Freshness of the store's register. Only asked while `enabled` (read-only
 *  sessions); a database without register_status() resolves to null. */
export function useRegisterStatus(enabled: boolean, store?: string | null) {
  return useQuery({
    queryKey: ['register-status', store],
    enabled,
    staleTime: 60_000,
    refetchInterval: enabled ? 2 * 60_000 : false,
    retry: false,
    queryFn: backend.register.status,
  })
}

/** Owner only (033 checks auth.uid() = stores.owner_uid): the register's
 *  credential stops working at once; the till keeps selling offline. */
export function useRevokeRegister() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: backend.register.revoke,
    onSuccess: () => qc.invalidateQueries({ queryKey: ['register-status'] }),
  })
}

/** Owner only: queues a 'staff.deactivate' command the PC applies when it
 *  next connects (design 2.7). Nothing changes in the cloud rows directly. */
export function useOwnerDeactivateStaff() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: backend.register.deactivateStaff,
    onSuccess: () => invalidateAccess(qc),
  })
}
