import type { Backend } from '../types'
import { supabase } from '../../../lib/supabase'
import { readEffectiveAccess } from '../../permissionModel'

export const permissions: Backend['permissions'] = {
  async roleGrants(roleId) {
    const { data, error } = await supabase.from('role_permissions').select('permissions(code)')
      .eq('role_id', roleId).returns<{ permissions: { code: string } | null }[]>()
    if (error) throw error
    return (data ?? []).flatMap(r => r.permissions ? [r.permissions.code] : [])
  },

  async userOverrides(userId) {
    const { data, error } = await supabase.from('user_permissions').select('allow, permissions(code)')
      .eq('user_id', userId).returns<{ allow: boolean | null; permissions: { code: string } | null }[]>()
    if (error) throw error
    return Object.fromEntries((data ?? []).flatMap(r => r.permissions ? [[r.permissions.code, r.allow === true]] : []))
  },

  async toggleRoleGrant({ roleId, permCode, granted }) {
    const { error } = await supabase.rpc('set_role_permission', { p_role: roleId, p_code: permCode, p_granted: granted })
    if (error) throw error
  },

  async setUserOverride({ userId, permCode, allow }) {
    const { error } = await supabase.rpc('set_user_permission', { p_user: userId, p_code: permCode, p_allow: allow })
    if (error) throw error
  },

  async current() {
    const { data, error } = await supabase.rpc('my_permissions')
    if (error) throw error
    return readEffectiveAccess(data)
  },
}
