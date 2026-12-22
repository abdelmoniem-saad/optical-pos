import type { Backend } from '../types'
import { supabase } from '../../../lib/supabase'
import type { Setting } from '../../../lib/database.types'
import { SETTINGS_CONFLICT } from '../../settingKeys'

/** Upsert a single setting for the signed-in user's store. */
export async function saveSetting({ key, value }: { key: string; value: string }): Promise<void> {
  const { error } = await supabase
    .from('settings')
    .upsert({ key, value }, { onConflict: SETTINGS_CONFLICT })
  if (error) throw error
}

export const settings: Backend['settings'] = {
  async list() {
    const { data, error } = await supabase
      .from('settings')
      .select('*')
      .returns<Setting[]>()
    if (error) throw error
    const map: Record<string, string> = {}
    for (const s of data ?? []) map[s.key] = s.value ?? ''
    return map
  },

  save: saveSetting,
}
