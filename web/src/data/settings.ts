import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { backend } from '@backend'
export { SETTINGS_CONFLICT } from './settingKeys'

const KEY = ['settings'] as const

/** All shop settings as a key→value map. Mirrors repo.get_setting() callers. */
export function useSettings() {
  return useQuery({
    queryKey: KEY,
    queryFn: backend.settings.list,
  })
}

/** Upsert a single setting. Mirrors repo.set_setting(). */
export const saveSetting = backend.settings.save

export function useSetSetting() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: saveSetting,
    onSuccess: () => qc.invalidateQueries({ queryKey: KEY }),
  })
}
