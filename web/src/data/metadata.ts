import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { backend } from '@backend'
import { queryClient } from '../lib/queryClient'

export type NamedRow = { id: string; name: string; sort_order?: number | null }

/** Generic id+name lookup table (lens_types, frame_colors, roles…).
 *  Mirrors repo.get_metadata(table_name).
 *  order 'name'   → alphabetical (roles, generic lists)
 *  order 'custom' → persistent sort_order, then creation order (settings). */
function useNamedTable(table: string, order: 'name' | 'custom' = 'name') {
  return useQuery({
    queryKey: [table, order],
    queryFn: () => backend.metadata.list(table, order),
  })
}

export const useLensTypes = () => useNamedTable('lens_types', 'custom')
export const useFrameColors = () => useNamedTable('frame_colors', 'custom')
export const useRoles = () => useNamedTable('roles')

/** Add a row to a metadata table (lens_types, frame_types, frame_colors).
 *  Pass sortOrder to place the new row in the custom order (settings lists). */
export function useAddMetadata(table: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (input: { name: string; sortOrder?: number }) => backend.metadata.add(table, input),
    onSuccess: () => qc.invalidateQueries({ queryKey: [table] }),
  })
}

/** Persist a drag-and-drop reorder: every id gets its new position. */
export function useReorderMetadata(table: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (input: string[]) => backend.metadata.reorder(table, input),
    onSuccess: () => qc.invalidateQueries({ queryKey: [table] }),
  })
}

/** Delete a row from a metadata table by id. */
export function useDeleteMetadata(table: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (input: string) => backend.metadata.remove(table, input),
    onSuccess: () => qc.invalidateQueries({ queryKey: [table] }),
  })
}

export type ExamRefRow = {
  lens_info?: string | null
  frame_color?: string | null
  frame_info?: string | null
}

export async function addMissingOrderMetadata(exams: ExamRefRow[]): Promise<void> {
  await backend.metadata.addMissingOrderMetadata(exams)
  void queryClient.invalidateQueries({ queryKey: ['lens_types'] })
  void queryClient.invalidateQueries({ queryKey: ['frame_colors'] })
}

export async function syncExamReferences(params: {
  invoiceNo: string
  oldRows: ExamRefRow[]
  newRows: ExamRefRow[]
}): Promise<void> {
  try {
    await backend.metadata.syncExamReferences(params)
  } finally {
    // An earlier table can have changed even when a later lookup failed.
    for (const table of ['lens_types', 'frame_colors', 'inventory']) {
      void queryClient.invalidateQueries({ queryKey: [table] })
    }
  }
}
