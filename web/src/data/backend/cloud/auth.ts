import type { Backend } from '../types'
import { supabase } from '../../../lib/supabase'

const domain = import.meta.env.VITE_AUTH_EMAIL_DOMAIN ?? 'lensypos.local'

function usernameToEmail(input: string): string {
  const v = input.trim()
  return v.includes('@') ? v : `${v}@${domain}`
}

export const auth: Backend['auth'] = {
  async session() {
    const { data } = await supabase.auth.getSession()
    return data.session
  },
  onChange(listener) {
    const { data } = supabase.auth.onAuthStateChange((_event, session) => listener(session))
    return () => data.subscription.unsubscribe()
  },
  async signIn(username, password) {
    const { error } = await supabase.auth.signInWithPassword({ email: usernameToEmail(username), password })
    if (error) throw error
  },
  async signOut() {
    await supabase.auth.signOut()
  },
}
