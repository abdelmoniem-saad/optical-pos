import { afterEach, expect, it, vi } from 'vitest'
import { commit } from './commit'
import { connect, fixture, id, owner, store } from './fixtures.test-support'
import { CATALOG, type Request, type Envelope } from './protocol'
import { authOptions, authenticate, registerClient, retryDelay } from './registerClient'
import { storeDayRange, dayAt } from './rules/time'
import { startWorker, syncNow } from './worker'

afterEach(() => {
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
  vi.restoreAllMocks()
})
const credential = { uid: id(), email: 'fixture@example.test', password: 'fixture', epoch: 3, storeId: store.id }

it('isolates the register token in IndexedDB by identity, including after a replacement', async () => {
  const db = await fixture()
  const options = authOptions(db, credential.uid)
  expect(options).toMatchObject({ autoRefreshToken: false, persistSession: true, detectSessionInUrl: false,
    storageKey: 'lensy-register-session' })
  await options.storage.setItem(options.storageKey, 'sample')
  const other = await connect(db.name)
  expect(await authOptions(other, id()).storage.getItem(options.storageKey)).toBeNull()
  expect(await authOptions(other, credential.uid).storage.getItem(options.storageKey)).toBe('sample')
  await options.storage.removeItem(options.storageKey)
  expect(await options.storage.getItem(options.storageKey)).toBeNull()
})

it('refreshes within a minute and signs back in on a reused token, never on an ordinary network failure', async () => {
  const now = Math.floor(Date.now() / 1000)
  const valid = { data: { session: { user: { id: credential.uid }, expires_at: now + 100 } }, error: null }
  const expired = { data: { session: { ...valid.data.session, expires_at: now + 60 } }, error: null }
  const refreshSession = vi.fn().mockResolvedValue(valid)
  const signInWithPassword = vi.fn().mockResolvedValue(valid)
  const auth = { getSession: vi.fn().mockResolvedValue(valid), refreshSession, signInWithPassword }
  await authenticate(auth, credential)
  expect(refreshSession).not.toHaveBeenCalled()
  auth.getSession.mockResolvedValue(expired)
  await authenticate(auth, credential)
  expect(refreshSession).toHaveBeenCalledTimes(1)
  expect(signInWithPassword).not.toHaveBeenCalled()
  refreshSession.mockResolvedValue({ data: { session: null }, error: { message: 'Refresh Token Already Used' } })
  await authenticate(auth, credential)
  expect(signInWithPassword).toHaveBeenCalledWith({ email: credential.email, password: credential.password })
  refreshSession.mockResolvedValue({ data: { session: null }, error: { message: 'offline', status: 0 } })
  await expect(authenticate(auth, credential)).rejects.toMatchObject({ status: 0 })
  expect(signInWithPassword).toHaveBeenCalledTimes(1)
  auth.getSession.mockResolvedValue({ data: { session: null }, error: null })
  signInWithPassword.mockResolvedValue({ data: { session: null }, error: { code: 'invalid_credentials' } })
  await expect(authenticate(auth, credential)).rejects.toMatchObject({ code: 'invalid_credentials' })
  expect(retryDelay('75')).toBe(75000)
  expect(retryDelay(new Date(Date.now() + 120000).toUTCString())).toBeGreaterThan(118000)
  expect(retryDelay('garbage')).toBe(0)
})

it('uses the isolated Supabase client against a fake HTTP endpoint for auth, ping, ingest and photo upload', async () => {
  vi.stubEnv('VITE_SUPABASE_URL', 'https://register.example.test')
  vi.stubEnv('VITE_SUPABASE_ANON_KEY', 'test-key')
  const calls: string[] = []
  const http = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(input instanceof Request ? input.url : input)
    expect(url.origin).toBe('https://register.example.test')
    calls.push(url.pathname)
    if (url.pathname === '/auth/v1/token') {
      expect(JSON.parse(String(init?.body))).toMatchObject({ email: credential.email, password: credential.password })
      return Response.json({ access_token: 'access-test', refresh_token: 'refresh-test', token_type: 'bearer',
        expires_in: 3600, expires_at: Math.floor(Date.now() / 1000) + 3600, user: { id: credential.uid } })
    }
    expect(new Headers(init?.headers).get('authorization')).toBe('Bearer access-test')
    if (url.pathname.startsWith('/storage/')) return Response.json({ Key: 'path' })
    if (url.pathname.endsWith('/register_ingest')) {
      return Response.json({ code: 'PGRST202', message: 'Not installed' }, { status: 404, headers: { 'Retry-After': '120' } })
    }
    return Response.json({ current: false, reason: 'revoked' })
  })
  vi.stubGlobal('fetch', http)
  const db = await fixture()
  const client = registerClient(db, credential)
  const body = { p_epoch: 3, p_pending: 0, p_oldest_pending_at: null }
  await expect(client.send(body)).resolves.toMatchObject({ current: false, reason: 'revoked' })
  await expect(client.send({ ...body, p_protocol: 1, p_ops: [] })).rejects.toMatchObject({
    code: 'PGRST202', retryAfter: 120000, status: 404,
  })
  await client.upload('test.jpg', new Blob(['fixture']))
  expect(calls).toEqual(['/auth/v1/token', '/rest/v1/rpc/register_ping', '/rest/v1/rpc/register_ingest',
    '/storage/v1/object/prescriptions/test.jpg'])
  expect(await db.get('meta', 'auth:' + credential.uid + ':lensy-register-session')).toContain('refresh-test')
})

function browser() {
  const queues = new Map<string, Promise<unknown>>()
  const locks = {
    request(name: string, opts: { signal?: AbortSignal } | (() => Promise<void>), fn?: () => Promise<void>) {
      const run = typeof opts === 'function' ? opts : fn!
      const next = (queues.get(name) ?? Promise.resolve()).then(() => {
        if (typeof opts === 'function' || !opts.signal?.aborted) return run()
      })
      queues.set(name, next.catch(() => {}))
      return next
    },
  }
  vi.stubGlobal('window', new EventTarget())
  vi.stubGlobal('navigator', { locks, onLine: true })
}

it('elects only one sender, pushes on sign-in, 50 pending and close, and hands off on exit', async () => {
  const db = await fixture()
  const second = await connect(db.name)
  await db.put('meta', credential, 'registerCredential')
  browser()
  let ack = 0
  const send = vi.fn(async (r: Request): Promise<Envelope> => {
    ack = r.p_ops?.at(-1)?.s ?? ack
    return { current: true, epoch: 3, acked_seq: ack, license: { state: 'active' },
      min_protocol: 1, catalog: CATALOG, commands: [], held: null, more: false, retry: false, results: [],
      store_day: storeDayRange(dayAt(Date.now(), 'Africa/Cairo'), 'Africa/Cairo'),
      server_now: new Date().toISOString(), flags_total: 0, parked_total: 0, skipped_total: 0 }
  })
  const factory = vi.fn(async () => ({ send, upload: vi.fn() }))
  const warn = vi.fn()
  const start = (connection: typeof db) => startWorker(connection, async () => {}, vi.fn(), warn, factory)
  const stop = start(db)
  const stop2 = start(second)
  try {
    await vi.waitFor(() => expect(send).toHaveBeenCalledTimes(1))
    expect(factory).toHaveBeenCalledTimes(1)
    syncNow(second)
    await vi.waitFor(() => expect(send).toHaveBeenCalledTimes(2))
    await commit(second, owner, 'session.start', { sid: owner.sid, user_id: owner.actor })
    await vi.waitFor(() => expect(ack).toBe(1))
    for (let n = 0; n < 50; n++) {
      await commit(second, owner, 'note.upsert', { id: id(), user_id: null, body: 'Test' })
    }
    await vi.waitFor(() => expect(ack).toBe(51))
    await commit(second, owner, 'shift.close', { from: '2026-01-01T00:00:00Z', to: '2026-01-01T13:00:00Z', countedCash: 0 })
    await vi.waitFor(() => expect(ack).toBe(52))
    expect(factory).toHaveBeenCalledTimes(1)
    stop()
    await vi.waitFor(() => expect(factory).toHaveBeenCalledTimes(2))
    expect(warn).not.toHaveBeenCalled()
    expect(await db.count('outbox')).toBe(0)
  } finally { stop(); stop2() }
})

it('does not construct any client for an unprovisioned PC and fails closed without locks', async () => {
  const db = await fixture()
  browser()
  const factory = vi.fn()
  const stop = startWorker(db, async () => {}, vi.fn(), vi.fn(), factory)
  await new Promise(resolve => setTimeout(resolve, 40))
  stop()
  expect(factory).not.toHaveBeenCalled()
  vi.stubGlobal('navigator', {})
  expect(() => startWorker(db, vi.fn(), vi.fn(), vi.fn(), factory)).toThrow(/Web Locks/)
})
