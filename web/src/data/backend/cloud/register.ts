import type { Backend } from '../types'
import { supabase } from '../../../lib/supabase'
import { isMissingRpc } from '../../rpc'
import { parseFlags, parseRegisterStatus } from '../../registerStatus'

export const register: Backend['register'] = {
  async status() {
    const { data, error } = await supabase.rpc('register_status')
    if (error) {
      if (isMissingRpc('register_status', error)) return null
      throw error
    }
    return parseRegisterStatus(data)
  },

  async flags() {
    const { data, error } = await supabase.rpc('register_flags', { p_limit: 50 })
    if (error) throw error
    return parseFlags(data)
  },

  async revoke({ storeId }) {
    const { error } = await supabase.rpc('revoke_register', { p_store: storeId })
    if (error) throw error
  },

  async deactivateStaff({ userId }) {
    const { error } = await supabase.rpc('owner_deactivate_staff', { p_user: userId })
    if (error) throw error
  },
}
