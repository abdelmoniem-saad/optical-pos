import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { backend } from '@backend'
import { useAuth } from '../lib/auth'
import { invalidateAccess } from './refresh'
import { ACCESS_STALE_MS } from './permissionModel'
import { usePermissions } from './permissions'

export const resolveStaffUserId = backend.staff.resolveStaffUserId

export function useUsers() {
  return useQuery({ queryKey: ['users'], queryFn: backend.staff.list })
}

/** The signed-in staff row. Not polled (it was every 15 s while Notes/Staff
 *  was open): re-read on mount / tab return once stale, and at once after any
 *  server denial (lib/queryClient.ts). The database enforces access itself. */
export function currentUserQuery(uid: string | undefined) {
  return {
    queryKey: ['current-user', uid] as const,
    queryFn: () => backend.staff.get(uid!),
    staleTime: ACCESS_STALE_MS,
    refetchOnWindowFocus: true,
    refetchInterval: false as const,
  }
}

export function useCurrentUser() {
  const { user } = useAuth()
  return useQuery({ ...currentUserQuery(user?.id), enabled: !!user })
}

/** Admin/owner of this shop, from my_permissions.is_admin (is_store_admin() in
 *  SQL: the same active + admin/owner rule this used to re-derive from a polled
 *  users row). */
export function useIsAdmin(): boolean {
  return usePermissions().isAdmin
}

export function useUpdateUserRole() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: backend.staff.setAccess,
    onSuccess: () => invalidateAccess(qc),
  })
}
