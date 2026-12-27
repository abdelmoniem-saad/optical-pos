import type { Backend } from '../types'
import { supabase } from '../../../lib/supabase'
import type { Note } from '../../../lib/database.types'
import { staff } from './staff'

export const notes: Backend['notes'] = {
  async everyone() {
    const { data, error } = await supabase
      .from('notes')
      .select('*')
      .is('user_id', null)
      .order('created_at', { ascending: false })
      .returns<Note[]>()
    if (error) throw error
    return data ?? []
  },

  async mine(userId) {
    const { data, error } = await supabase
      .from('notes')
      .select('*')
      .eq('user_id', userId)
      .order('created_at', { ascending: false })
      .returns<Note[]>()
    if (error) throw error
    return data ?? []
  },

  async add({ body, userId }) {
    const createdBy = await staff.resolveStaffUserId()
    const { error } = await supabase.from('notes').insert({
      body: body.trim(),
      user_id: userId,
      created_by: createdBy,
    })
    if (error) throw error
  },

  async update({ id, body }) {
    const { error } = await supabase
      .from('notes')
      .update({ body: body.trim(), updated_at: new Date().toISOString() })
      .eq('id', id)
      .select('id').single()
    if (error) throw error
  },

  async seen(ids) {
    const { data, error } = await supabase
      .from('note_seen')
      .select('note_id, user_id')
      .in('note_id', ids)
      .returns<{ note_id: string; user_id: string }[]>()
    if (error) throw error
    return data ?? []
  },

  async markSeen({ noteId, userId }) {
    const { error } = await supabase
      .from('note_seen')
      .upsert(
        { note_id: noteId, user_id: userId },
        { onConflict: 'note_id,user_id' },
      )
    if (error) throw error
  },

  async remove(id) {
    const { error } = await supabase.from('notes').delete().eq('id', id).select('id').single()
    if (error) throw error
  },
}
