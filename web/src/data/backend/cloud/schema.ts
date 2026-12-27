import type { Backend } from '../types'
import { supabase } from '../../../lib/supabase'
import { isMissingRpc } from '../../rpc'

export const schema: Backend['schema'] = {
  async version() {
    const { data, error } = await supabase.rpc('schema_version')
    if (error) {
      if (isMissingRpc('schema_version', error)) return null
      throw error
    }
    return data
  },
}
