// The one explicitly online action in the PIN UI. The owner's cloud
// session is short-lived and never becomes the register's identity.
import { createClient } from '@supabase/supabase-js'

export async function verifyOwner(id: string, username: string, password: string) {
  const url = import.meta.env.VITE_SUPABASE_URL
  const key = import.meta.env.VITE_SUPABASE_ANON_KEY
  if (!url || !key || !password) throw new Error('Online owner sign-in required')
  const client = createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  })
  const email = username.includes('@') ? username : username + '@' + (import.meta.env.VITE_AUTH_EMAIL_DOMAIN ?? 'lensypos.local')
  const { data, error } = await client.auth.signInWithPassword({ email, password })
  if (error) throw error
  try {
    // Migration 033 exposes ownership on my_permissions().
    if (data.user.id !== id) throw new Error('Incorrect owner account')
    const result = await client.rpc('my_permissions')
    if (result.error || result.data?.is_owner !== true) throw new Error('Owner verification failed')
  } finally {
    await client.auth.signOut({ scope: 'local' })
  }
}
