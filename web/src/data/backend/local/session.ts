import type { AppSession, Backend } from '../types'
import type { RegisterDB } from '../../../lib/register/db'
import { commit, onCommit, type RegisterChange } from '../../../lib/register/commit'
import { changePin, startSession } from '../../../lib/register/pins'
import type { Payloads } from '../../../lib/register/ops'
import type { Input, WriteKind } from '../../../lib/register/build'
import { draftWriter } from '../../../lib/register/drafts'

type Reason = Payloads['session.end']['reason']
type Identity = Awaited<ReturnType<typeof startSession>>
const range = () => IDBKeyRange.bound('session:', 'session:~')

export function createWindow(db: RegisterDB) {
  let identity: Identity | null = null
  let current: AppSession | null = null
  let busy = false
  const listeners = new Set<(session: AppSession | null) => void>()
  const changes = new Set<(event?: RegisterChange) => void>()
  const warnings = new Set<(message: string) => void>()
  const warn = (error: unknown) => warnings.forEach(fn => fn((error as Error).message))
  const drafts = draftWriter(db, warn)
  const channel = new BroadcastChannel(db.name + ':changes')
  const claims = new BroadcastChannel(db.name + ':claims')
  const claimed = new Set<string>()
  let last = -1

  function session() {
    if (!identity) throw new Error('Register locked')
    return identity
  }

  function publish(value: AppSession | null) {
    current = value
    listeners.forEach(fn => fn(value))
  }

  async function end(reason: Reason) {
    const old = identity
    if (!old) return
    identity = null
    const flushed = drafts.flush().catch(warn)
    publish(null)
    await flushed
    await commit(db, old, 'session.end', { user_id: old.actor, sid: old.sid, reason })
  }

  async function refresh(event?: RegisterChange) {
    const old = identity
    if (old) {
      const record = await db.get('meta', 'session:' + old.sid)
      if (old === identity && (!record || record.revoked)) {
        if (record) await end('deactivated')
        else { identity = null; publish(null) }
      }
    }
    const seq = event?.commitSeq ?? await db.get('meta', 'commitSeq')
    if (seq > last) {
      last = Math.max(seq, last)
      changes.forEach(fn => fn(event))
    }
  }
  const handle = (event: RegisterChange) => { void refresh(event).catch(warn) }
  channel.onmessage = e => handle(e.data)
  const unsubscribe = onCommit(handle, db.name)
  claims.onmessage = ({ data }) => {
    if (data === 'poll' && identity) claims.postMessage({ sid: identity.sid })
    else if (data?.sid) claimed.add(data.sid)
  }

  // Snapshot candidates before polling so a brand-new sign-in cannot be
  // closed by an earlier poll. Serialise simultaneous cold starts.
  async function reap() {
    const keys = await db.getAllKeys('meta', range())
    if (!keys.length) return
    claimed.clear()
    claims.postMessage('poll')
    await new Promise(resolve => setTimeout(resolve, 500))
    for (const key of keys) {
      const sid = String(key).slice('session:'.length)
      if (sid === identity?.sid || claimed.has(sid)) continue
      const record = await db.get('meta', key)
      if (record) await commit(db, { sid, actor: record.actor }, 'session.end',
        { sid, user_id: record.actor, reason: 'reload' })
    }
  }

  const auth: Backend['auth'] = {
    async session() { return current },
    onChange(fn) { listeners.add(fn); return () => { listeners.delete(fn) } },
    async signIn(actor, pin) {
      if (busy) throw new Error('Please wait')
      busy = true
      try {
        if (identity) await end('switch')
        identity = await startSession(db, actor, pin)
        const user = await db.get('users', actor)
        await refresh()
        if (identity) publish({ user: { id: actor, user_metadata: { username: user.username, full_name: user.full_name } } })
      } finally { busy = false }
    },
    signOut: () => end('signout'),
  }
  return {
    db, session, auth, refresh, end, drafts, warn,
    reap: () => navigator.locks.request(db.name + ':sessions', reap),
    subscribe(fn: (event?: RegisterChange) => void) { changes.add(fn); return () => { changes.delete(fn) } },
    onWarning(fn: (message: string) => void) { warnings.add(fn); return () => { warnings.delete(fn) } },
    dispose() { channel.close(); claims.close(); unsubscribe(); drafts.cancel() },
    async changePin(id: string, pin: string, current: string) {
      await changePin(db, session(), id, pin, current, async (uid, password) => {
        const { verifyOwner } = await import('../../../lib/register/owner')
        await verifyOwner(uid, (await db.get('users', uid)).username.trim(), password)
      })
      await refresh()
    },
    write<K extends WriteKind>(kind: K, input: Input<K>) {
      return commit(db, session(), kind, input)
    },
  }
}

export type Local = ReturnType<typeof createWindow>
export const id = () => crypto.randomUUID()
export const matches = (term: string, ...values: (string | null | undefined)[]) =>
  values.some(value => value?.toLowerCase().includes(term.toLowerCase()))
export const byName = (a: { name: string }, b: { name: string }) => a.name.localeCompare(b.name)
export function page<T>(rows: T[], index: number, size: number) {
  return { count: rows.length, rows: rows.slice(index * size, (index + 1) * size) }
}
