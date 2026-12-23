import { compressPhoto, type PhotoSlot } from '../orderPhoto'
import { uuid } from './contract'
import { atomic, type RegisterDB } from './db'
import { statusOf, type DropTransport } from './protocol'

export function photoPath(store: string, invoice: string, slot: PhotoSlot) {
  const alphabet = 'abcdefghijklmnopqrstuvwxyz234567'
  const suffix = Array.from(crypto.getRandomValues(new Uint8Array(16)), n => alphabet[n & 31]).join('')
  return 'store/' + store + '/orders/' + (invoice.replace(/[^\w-]/g, '') || 'order') + '-' + slot + '-' + suffix + '.jpg'
}

type Target = { invoice: string; target: string; slot: PhotoSlot; previous: string | null }
type Drop = Target & {
  id: string; actor: string; epoch: number; created: number
  ticket?: string; until?: number; failed?: boolean; path?: string
  retired?: boolean; cleaned?: boolean
}

const range = () => IDBKeyRange.bound('qr:', 'qr:~')
const key = (id: string) => 'qr:' + id
const matches = (d: Drop, t: Target, actor: string) => d.actor === actor && d.slot === t.slot &&
  d.target === t.target && d.invoice === t.invoice && d.previous === t.previous && !d.retired

// UI windows only write a request. One elected sender owns ALL authenticated
// calls. Keep the ticket and its binding across reloads, outside backups.
export function phonePhotos(db: RegisterDB, session: () => { actor: string }, cache: (path: string) => Promise<void>) {
  function poll() {
    const channel = new BroadcastChannel(db.name + ':sync')
    channel.postMessage('photos')
    channel.close()
  }
  return {
    poll,
    async begin(t: Target, replace?: string) {
      const who = session()
      const start = () => atomic(db, ['meta', 'images'], async tx => {
        const meta = tx.objectStore('meta')
        const epoch = (await meta.get('register'))?.epoch
        const rows: Drop[] = await meta.getAll(range())
        const old = rows.find(row => row.epoch === epoch && matches(row, t, who.actor))
        if (old && old.id !== replace) return old.id
        const credential = await meta.get('registerCredential')
        const sync = statusOf(await meta.get('sync'))
        if (!epoch || epoch !== credential?.epoch || credential.storeId !== (await meta.get('store')).id ||
            !['idle', 'held', 'sending'].includes(sync.state) || navigator.onLine === false ||
            !t.target || !/^[A-Za-z0-9_-]{1,64}$/.test(t.invoice)) throw new Error('Unavailable')
        if (old) {
          if (old.path) {
            const images = tx.objectStore('images')
            if ((await images.get(old.path))?.status === 'draft') await images.delete(old.path)
          }
          if (old.cleaned) await meta.delete(key(old.id))
          else await meta.put({ ...old, retired: true }, key(old.id))
        }
        const id = crypto.randomUUID()
        await meta.add({ ...t, actor: who.actor, epoch, id, created: Date.now() } satisfies Drop, key(id))
        return id
      })
      const id = replace ? await navigator.locks.request(db.name + ':qr:' + replace, start) : await start()
      poll()
      return id
    },
    async read(id: string, t: Target) {
      const row: Drop | undefined = await db.get('meta', key(id))
      if (!row || !matches(row, t, session().actor)) throw new Error('Unavailable')
      if (row.path) await cache(row.path)
      return row
    },
    async attach(id: string, t: Target, save: (path: string) => Promise<void>) {
      await navigator.locks.request(db.name + ':qr:' + id, async () => {
        const row: Drop | undefined = await db.get('meta', key(id))
        if (!row?.path || !matches(row, t, session().actor)) throw new Error('Unavailable')
        await save(row.path)
        await atomic(db, ['meta'], async tx => {
          const meta = tx.objectStore('meta')
          const current = await meta.get(key(id))
          if (current?.cleaned) await meta.delete(key(id))
          else if (current) await meta.put({ ...current, retired: true }, key(id))
        })
      })
    },
  }
}

async function update(db: RegisterDB, row: Drop, changes: Partial<Drop>) {
  await atomic(db, ['meta'], async tx => {
    const meta = tx.objectStore('meta')
    const current = await meta.get(key(row.id))
    if (!current) return
    const next = { ...current, ...changes }
    if (next.retired && next.cleaned) await meta.delete(key(row.id))
    else await meta.put(next, key(row.id))
  })
}

// Called under the transfer lock at a ping or while any QR dialog is open.
// Never attach by invoice alone. A cancelled/reissued code cannot overwrite
// a later draft, and a failed DELETE cannot lose the only copy of a photo.
export async function processPhotos(db: RegisterDB, api: DropTransport, store: string, encode = compressPhoto) {
  const rows: Drop[] = await db.getAll('meta', range())
  if (!rows.length) return
  const { epoch } = await db.get('meta', 'register')
  const clock = await db.get('meta', 'clock')
  const drift = clock.serverSeenAt ? clock.serverNow - clock.serverSeenAt : 0
  const waiting: Drop[] = []
  for (const row of rows) {
    if (row.epoch !== epoch || row.cleaned) continue
    if (row.ticket) { waiting.push(row); continue }
    if (row.retired || Date.now() - row.created > 60_000) {
      await db.delete('meta', key(row.id))
    } else if (!row.failed) {
      try {
        const result = await api.ticket(row.invoice, row.slot)
        const until = Date.parse(result.expires_at) - drift
        if (!Number.isFinite(until)) throw new Error('Invalid expiry')
        await update(db, row, { ticket: uuid(result.ticket), until })
      } catch { await update(db, row, { failed: true }) }
    }
  }
  if (!waiting.length) return
  const open = await api.open()
  for (const row of waiting) {
    const ticket = uuid(row.ticket!)
    const path = 'drop/' + store + '/' + ticket + '.jpg'
    const remote = open.find(r => r.id === ticket)
    if (!remote) {
      if (row.path) await update(db, row, { cleaned: true })
      else if (Date.now() > row.until! + 60_000) await db.delete('meta', key(row.id))
      continue
    }
    if (remote.invoice_no !== row.invoice || remote.slot !== row.slot || remote.path !== path) continue
    try {
      if (!row.path) {
        if (row.retired && Date.now() > row.until! + 60_000) {
          // The user explicitly replaced this code and its upload window
          // has closed. A spent ticket may have no object after a failed POST.
          await api.finish(path, ticket)
          await update(db, row, { cleaned: true })
          continue
        }
        // The RPC can list a ticket a moment before the upload finishes.
        const file = await api.download(path)
        if (!file.size || file.size > 1024 * 1024 || file.type !== 'image/jpeg') throw new Error('Invalid photo')
        if (!row.retired) {
          const photo = await encode(file, row.slot, 'received')
          const local = photoPath(store, row.invoice, row.slot)
          await atomic(db, ['meta', 'images'], async tx => {
            const meta = tx.objectStore('meta')
            const current = await meta.get(key(row.id))
            if (!current || current.retired) return
            await tx.objectStore('images').add({ ...photo, path: local, status: 'draft', createdAt: Date.now() })
            await meta.put({ ...current, path: local }, key(row.id))
          })
        }
      }
      await api.finish(path, ticket)
      await update(db, row, { cleaned: true })
    } catch {
      // Retain the ticket for the next poll, including a failed cleanup.
      if (!row.path && Date.now() + drift > Date.parse(remote.used_at) + 60_000) {
        await update(db, row, { failed: true })
      }
    }
  }
}
