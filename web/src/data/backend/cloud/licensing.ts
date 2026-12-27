import type { Backend } from '../types'
import { supabase } from '../../../lib/supabase'
import type { MyLicense } from '../../../lib/licensing'

export const licensing: Backend['licensing'] = {
  async current() {
    const { data, error } = await supabase.rpc('my_license_state').maybeSingle<MyLicense>()
    if (error) throw error
    return data
  },

  async storeId() {
    const { data, error } = await supabase.rpc('auth_store_id')
    if (error) throw error
    return (data as string | null) ?? null
  },

  async isPlatformAdmin() {
    const { data, error } = await supabase.rpc('is_platform_admin')
    if (error) return false
    return !!data
  },
}
