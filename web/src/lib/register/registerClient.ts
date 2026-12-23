import { createClient } from '@supabase/supabase-js'
import type { RegisterDB } from './db'
import type { Reply, Transport } from './protocol'

export type Credential = { email: string; password: string; uid: string; epoch: number; storeId: string }

export function authOptions(db: RegisterDB, uid: string) {
  const key = (name: string) => 'auth:' + uid + ':' + name
  return {
    autoRefreshToken: false, persistSession: true, detectSessionInUrl: false, storageKey: 'lensy-register-session',
    storage: {
      async getItem(name: string) { return (await db.get('meta', key(name))) ?? null },
      async setItem(name: string, value: string) { await db.put('meta', value, key(name)) },
      async removeItem(name: string) { await db.delete('meta', key(name)) },
    },
  }
}

type AuthError = { code?: string; message: string; status?: number }
type Token = { user: { id: string }; expires_at?: number }
type Auth = {
  getSession(): Promise<{ data: { session: Token | null }; error: AuthError | null }>
  refreshSession(): Promise<{ data: { session: Token | null }; error: AuthError | null }>
  signInWithPassword(input: { email: string; password: string }): Promise<{ data: { session: Token | null }; error: AuthError | null }>
}

export async function authenticate(auth: Auth, credential: Credential) {
  let { data: { session }, error } = await auth.getSession()
  if (!error && session && (session.expires_at ?? 0) * 1000 <= Date.now() + 60_000) {
    const fresh = await auth.refreshSession()
    session = fresh.data.session
    error = fresh.error
  }
  if (error && !/refresh_token_(not_found|already_used)|invalid_grant|invalid refresh|already used|session_not_found/i
    .test(error.code + ' ' + error.message)) throw error
  if (error || !session || session.user.id !== credential.uid) {
    const signed = await auth.signInWithPassword({ email: credential.email, password: credential.password })
    if (signed.error) throw signed.error
    if (signed.data.session?.user.id !== credential.uid) throw { code: 'invalid_credentials' }
  }
}

export function retryDelay(value: string | null) {
  if (!value) return 0
  return /^\d+$/.test(value) ? Number(value) * 1000 : Math.max(0, (Date.parse(value) || 0) - Date.now())
}

// Constructed only by the elected worker. Never use the cloud UI client or
// let a register session leak into the owner sign-in or browser localStorage.
export function registerClient(db: RegisterDB, credential: Credential): Transport {
  const url = import.meta.env.VITE_SUPABASE_URL
  const key = import.meta.env.VITE_SUPABASE_ANON_KEY
  if (!url || !key) throw new Error('Register server settings missing')
  let retryAfter = 0
  let timedOut = false
  const client = createClient(url, key, {
    auth: authOptions(db, credential.uid),
    global: {
      async fetch(input, init) {
        const timeout = AbortSignal.timeout(15_000)
        const signal = init?.signal ? AbortSignal.any([timeout, init.signal]) : timeout
        try {
          const response = await fetch(input, { ...init, signal })
          retryAfter = Math.max(retryAfter, retryDelay(response.headers.get('Retry-After')))
          return response
        } finally { timedOut ||= timeout.aborted }
      },
    },
  })
  async function request<T>(run: () => Promise<T>) {
    retryAfter = 0
    timedOut = false
    try {
      await authenticate(client.auth, credential)
      return await run()
    } catch (error) {
      const e = error as AuthError
      throw { code: timedOut ? 'timeout' : e.code, status: Number(e.status), retryAfter }
    }
  }
  return {
    photos: {
      ticket: (invoice, slot) => request(async () => {
        const { data, error } = await client.rpc('register_photo_ticket', { p_invoice: invoice, p_slot: slot })
        if (error) throw error
        return data
      }),
      open: () => request(async () => {
        const { data, error } = await client.rpc('register_photo_tickets_open')
        if (error) throw error
        return data
      }),
      download: path => request(async () => {
        const { data, error } = await client.storage.from('prescriptions').download(path)
        if (error) throw { status: error.status ?? error.statusCode }
        return data
      }),
      finish: (path, id) => request(async () => {
        if (path !== 'drop/' + credential.storeId + '/' + id + '.jpg') throw { status: 400 }
        const removed = await client.storage.from('prescriptions').remove([path])
        if (removed.error) throw removed.error
        const { error } = await client.rpc('register_photo_fetched', { p_id: id })
        if (error) throw error
      }),
    },
    send: body => request(async () => {
      const rpc = body.p_ops ? 'register_ingest' : 'register_ping'
      const { data, error, status } = await client.rpc(rpc, body)
      if (error) throw { code: error.code, status }
      return data as Reply
    }),
    upload: (path, photo) => request(async () => {
      const { error } = await client.storage.from('prescriptions').upload(path, photo, { contentType: 'image/jpeg', upsert: false })
      // Immutable random filenames make a duplicate after a lost reply safe.
      if (error && error.status !== 409 && Number(error.statusCode) !== 409) {
        throw { status: error.status ?? error.statusCode }
      }
    }),
  }
}
