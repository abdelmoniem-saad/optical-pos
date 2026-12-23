import { onCommit, type RegisterChange } from './commit'
import type { RegisterDB } from './db'
import type { Credential } from './registerClient'
import { drain, due, snapshot, uploadOne } from './sync'
import type { Transport } from './protocol'
import { processPhotos } from './photoDrop'

export const transferLock = (db: RegisterDB) => db.name + ':transfer'

export function syncNow(db: RegisterDB) {
  const channel = new BroadcastChannel(db.name + ':sync')
  channel.postMessage('now')
  channel.close()
}

// Keep the election lock across sleeps. Each drain also takes a short-lived
// transfer lock, so a waiting update or administrator can run between cycles.
export function startWorker(db: RegisterDB, reap: () => Promise<void>, refresh: () => void,
  warn: (error: unknown) => void, factory = async (db: RegisterDB, c: Credential) =>
    (await import('./registerClient')).registerClient(db, c)) {
  if (!navigator.locks) throw new Error('Register sync requires Web Locks')
  const control = new BroadcastChannel(db.name + ':sync')
  const changes = new BroadcastChannel(db.name + ':changes')
  const controller = new AbortController()
  const { signal } = controller
  let holder = false
  let running = false
  let urgent = false
  let dirty = false
  let poll = false
  let timer: ReturnType<typeof setTimeout> | undefined
  let client: Transport | undefined
  let identity: string | undefined
  const online = () => !signal.aborted && navigator.onLine !== false

  function wake(force = false) {
    if (!holder || !online()) return
    urgent ||= force
    dirty = true
    if (running) return
    clearTimeout(timer)
    timer = setTimeout(() => void run(), 0)
  }

  async function run() {
    if (!online() || !holder || running) return
    running = true
    dirty = false
    const force = urgent
    const checkPhotos = poll
    poll = false
    urgent = false
    let next = Infinity
    try {
      await navigator.locks.request(transferLock(db), async () => {
        if (!online()) return
        const credential: Credential | undefined = await db.get('meta', 'registerCredential')
        if (!credential) return
        const s = await snapshot(db)
        if (!s.register?.epoch || s.register.epoch !== credential.epoch || s.store.id !== credential.storeId) return
        if (due(s, Date.now(), force) === Infinity) return
        if (!client || identity !== credential.uid) {
          client = await factory(db, credential)
          identity = credential.uid
        }
        const now = Date.now()
        const sending = due(s, now, force) <= now
        if (sending) await drain(db, client, force, online)
        if (client.photos && online() && (sending || checkPhotos)) {
          const current = await snapshot(db)
          if (['idle', 'held'].includes(current.sync.state)) {
            await processPhotos(db, client.photos, current.store.id).catch(warn)
          }
        }
        const photo = online() ? await uploadOne(db, client) : Infinity
        next = Math.min(due(await snapshot(db), Date.now()), photo)
        if (sending || photo <= Date.now()) {
          refresh()
          if (!signal.aborted) control.postMessage('changed')
        }
      })
    } catch (error) {
      next = Date.now() + 30_000
      warn(error)
    } finally {
      running = false
      if (online() && holder && (dirty || Number.isFinite(next))) {
        timer = setTimeout(() => void run(), dirty ? 0 : Math.min(2_000_000_000, Math.max(0, next - Date.now())))
      }
    }
  }

  const changed = (event: RegisterChange) => wake(event.kind === 'shift.close' || event.kind === 'session.start')
  const off = onCommit(changed, db.name)
  changes.onmessage = e => changed(e.data)
  control.onmessage = e => {
    if (e.data === 'changed') refresh()
    if (e.data === 'now') wake(true)
    if (e.data === 'photos') { poll = true; wake() }
  }
  window.addEventListener('online', () => wake(true), { signal })
  void navigator.locks.request('lensy-register-sync', { signal }, async () => {
    holder = true
    try {
      await reap().catch(warn)
      if (signal.aborted) return
      wake(true)
      await new Promise<void>(resolve => signal.addEventListener('abort', () => resolve(), { once: true }))
    } finally { holder = false }
  }).catch(error => { if (!signal.aborted) warn(error) })

  return () => {
    controller.abort()
    clearTimeout(timer)
    off()
    changes.close()
    control.close()
  }
}
