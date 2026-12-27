import {
  createContext,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from 'react'
import type { AppSession, Actor } from '../data/backend/types'
import { backend } from '@backend'
import { queryClient } from '@cache'
import { clearPosDraft } from './posDraft'

/* eslint-disable react-refresh/only-export-components */

type AuthState = {
  session: AppSession | null
  user: Actor | null
  loading: boolean
  signIn: (username: string, password: string) => Promise<void>
  signOut: () => Promise<void>
}

const AuthContext = createContext<AuthState | undefined>(undefined)

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<AppSession | null>(null)
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    // Hydrate from any persisted session, then subscribe to changes.
    let active = true
    void backend.auth.session().then((value) => {
      if (!active) return
      setSession(value)
      setLoading(false)
    })
    const unsubscribe = backend.auth.onChange(setSession)
    return () => {
      active = false
      unsubscribe()
    }
  }, [])

  async function signOut() {
    await backend.auth.signOut()
    if (import.meta.env.VITE_DATA_MODE === 'register') return
    // Don't leave another staff member's data cached on a shared tablet.
    clearPosDraft()
    queryClient.clear()
    try {
      window.localStorage.removeItem('lensy-query-cache')
    } catch {
      // ignore storage errors
    }
  }

  return (
    <AuthContext.Provider
      value={{ session, user: session?.user ?? null, loading, signIn: backend.auth.signIn, signOut }}
    >
      {children}
    </AuthContext.Provider>
  )
}

export function useAuth(): AuthState {
  const ctx = useContext(AuthContext)
  if (!ctx) throw new Error('useAuth must be used within <AuthProvider>')
  return ctx
}

/** Display name for the signed-in user, from auth metadata or email local-part. */
export function displayName(user: Actor | null): string {
  if (!user) return ''
  const meta = user.user_metadata ?? {}
  return (
    (meta.full_name as string) ||
    (meta.username as string) ||
    user.email?.split('@')[0] ||
    'User'
  )
}
