import type { Backend } from '../types'
import { supabase } from '../../../lib/supabase'
import type { User } from '../../../lib/database.types'

/** Auth UUID is the only identity key, matching auth_store_id() in SQL. */
async function queryStaffRow(uid: string): Promise<User | null> {
  const { data, error } = await supabase.from('users').select('*, roles(*)').eq('id', uid).maybeSingle<User>()
  if (error) throw error
  return data
}

/** The staff id to stamp on a write. Reads the LOCAL session: getUser() always
 *  makes a network call, which made an offline checkout fail before it could
 *  be queued. A staff-row lookup that cannot reach the server falls back to
 *  null (the checkout RPC records auth.uid() itself). */
export async function resolveStaffUserId(): Promise<string | null> {
  const { data } = await supabase.auth.getSession()
  const uid = data.session?.user.id
  if (!uid) return null
  try {
    return (await queryStaffRow(uid))?.id ?? null
  } catch {
    return null
  }
}

export const staff: Backend['staff'] = {
  async list() {
    const { data, error } = await supabase.from('users').select('*, roles(*)').order('username').returns<User[]>()
    if (error) throw error
    return data ?? []
  },

  async setAccess({ id, role_id, is_active }) {
    const { error } = await supabase.rpc('set_staff_access', { p_user: id, p_role: role_id, p_active: is_active })
    if (error) throw error
  },

  get: queryStaffRow,
  resolveStaffUserId,

  async create(input) {
    const { data, error: failure } = await supabase.functions.invoke('create-user', {
      body: input,
    })
    if (failure) {
      const response = (failure as { context?: Response }).context
      const detail = response ? await response.json().catch(() => null) : null
      throw new Error(detail?.error ?? failure.message)
    }
    if (data?.error) throw new Error(data.error)
  },

  async createRole(name) {
    const { data, error } = await supabase.rpc('create_staff_role', { p_name: name })
    if (error) throw error
    return data.id
  },
}
