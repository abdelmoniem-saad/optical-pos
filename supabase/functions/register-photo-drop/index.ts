import { createClient } from 'jsr:@supabase/supabase-js@2'
import { photoDrop } from './handler.ts'

const client = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {
  auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
})

Deno.serve(req => photoDrop(req, {
  async consume(ticket) {
    const { data, error } = await client.rpc('register_photo_ticket_use', { p_ticket: ticket })
    if (error?.code === '22023') return null
    if (error || !data) throw new Error('Cannot check ticket')
    return data
  },
  async upload(path, bytes) {
    const { error } = await client.storage.from('prescriptions').upload(path, bytes, {
      contentType: 'image/jpeg', upsert: false, cacheControl: '0',
    })
    if (error) throw error
  },
}))
