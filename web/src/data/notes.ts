import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { backend } from '@backend'
import type { Note } from '../lib/database.types'

const KEY = ['notes'] as const

export type { Note }

/** Notes visible to everyone (user_id IS NULL), newest first. */
export function useEveryoneNotes() {
  return useQuery({
    queryKey: [...KEY, 'everyone'],
    queryFn: backend.notes.everyone,
  })
}

/** The signed-in user's private notes, newest first. */
export function useMyNotes(userId: string | null) {
  return useQuery({
    queryKey: [...KEY, 'mine', userId],
    enabled: !!userId,
    queryFn: () => backend.notes.mine(userId!),
  })
}

export function useAddNote() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: backend.notes.add,
    onSuccess: () => qc.invalidateQueries({ queryKey: KEY }),
  })
}

export function useUpdateNote() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: backend.notes.update,
    onSuccess: () => qc.invalidateQueries({ queryKey: KEY }),
  })
}

// ---- seen / confirm receipts (public notes, migration 006) ----

/** Seen confirmations for the given public notes. */
export function useNoteSeen(ids: string[]) {
  const idKey = [...ids].sort().join(',')
  return useQuery({
    queryKey: ['note-seen', idKey],
    enabled: ids.length > 0,
    queryFn: () => backend.notes.seen(ids),
  })
}

export function useMarkNoteSeen() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: backend.notes.markSeen,
    onSuccess: () => qc.invalidateQueries({ queryKey: ['note-seen'] }),
  })
}

export function useDeleteNote() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: backend.notes.remove,
    onSuccess: () => qc.invalidateQueries({ queryKey: KEY }),
  })
}
