// Owner and setup sessions are short-lived and separate from the worker.
import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import type { Credential } from './registerClient'
import type { Gateway, Rpc, Installation } from './provision'

async function signedIn<T>(email: string, password: string, run: (client: SupabaseClient, id: string) => Promise<T>) {
  const url = import.meta.env.VITE_SUPABASE_URL
  const key = import.meta.env.VITE_SUPABASE_ANON_KEY
  if (!url || !key || !password) throw new Error('Online owner sign-in required')
  const client = createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  })
  const { data, error } = await client.auth.signInWithPassword({ email, password })
  if (error) throw error
  try {
    return await run(client, data.user.id)
  } finally {
    await client.auth.signOut({ scope: 'local' })
  }
}

function emailOf(name: string) {
  return name.includes('@') ? name : name + '@' + (import.meta.env.VITE_AUTH_EMAIL_DOMAIN ?? 'lensypos.local')
}

function api(client: SupabaseClient): Rpc {
  return async <T>(name: string, args = {}) => {
    const { data, error } = await client.rpc(name, args)
    if (error) throw new Error(error.message)
    return data as T
  }
}

export function verifyOwner(id: string, username: string, password: string) {
  return signedIn(emailOf(username), password, async (client, uid) => {
    if (uid !== id) throw new Error('Incorrect owner account')
    if (!(await api(client)<{ is_owner: boolean }>('my_permissions'))?.is_owner) throw new Error('Owner verification failed')
  })
}

function register<T>(credential: Credential, run: (rpc: Rpc) => Promise<T>) {
  return signedIn(credential.email, credential.password, (client, uid) => {
    if (uid !== credential.uid) throw new Error('Incorrect register account')
    return run(api(client))
  })
}

export function finishSnapshot(c: Credential) {
  return register(c, async rpc => { await rpc('register_snapshot_done') })
}

export function withOwner<T>(username: string, password: string, run: (gateway: Gateway) => Promise<T>) {
  return signedIn(emailOf(username.trim()), password, async (client, owner) => {
    const rpc = api(client)
    const [access, platform, schema, storeId, status] = await Promise.all([
      rpc<{ is_owner: boolean }>('my_permissions'), rpc<boolean>('is_platform_admin'),
      rpc<number>('schema_version'), rpc<string>('auth_store_id'), rpc<{ epoch: number } | null>('register_status'),
    ])
    if (!access?.is_owner || !storeId || platform !== false) throw new Error('Owner verification failed')
    if (!(schema >= 34)) throw new Error('Server update required')
    return run({
      owner, storeId, ownerRpc: rpc, register, epoch: status?.epoch ?? 0,
      async claim(body) {
        const { data, error } = await client.functions.invoke<Installation>('create-register', { body })
        if (error || !data) {
          const details = await error?.context?.json?.().catch(() => null)
          if (details?.error === 'foreign_ops') throw new Error('Unknown operations. Contact support.' + ' #' + details.from_seq)
          if (details?.error === 'force_required') throw new Error('Confirm takeover and enter a reason')
          if (details?.error === 'retention') throw new Error('This backup is outside retained history')
          throw new Error('Claim failed. Check the owner and retry.')
        }
        return data
      },
    })
  })
}
