import { atomic, MIRROR, type MirrorTable, type RegisterDB } from './db'
import { uuid, validateOperation } from './contract'
import { DAY } from './protocol'
import type { Operation, Store } from './ops'
import type { Clock } from './rules/clock'
import type { License } from './rules/license'

export type Row = { id: string; store_id?: string; [key: string]: unknown }
export type Mirror = Record<MirrorTable, Row[]>
export type ImageRow = {
  path: string; status: 'pending' | 'set_aside' | 'uploaded'; ref_seq: number; createdAt: number
  uploadedAt?: number; replacedAtSeq?: number; thumb?: Blob; full?: Blob
}
export type Archive = {
  format: 'lensy-register-backup'; version: 3; createdAt: number; store: Store & { name?: string }
  epoch: number; ackedSeq: number; nextSeq: number; invoiceNext: number; clock: Clock
  license: License | null; mirror: Mirror; outbox: Operation[]; skipped: Operation[]; images: ImageRow[]
}
const secrets = /^(password(_hash)?|credentials?|pin|hash|salt|token|refresh_token|access_token|verifier|registerCredential|__proto__|constructor|prototype)$/i
const clean = (k: string, v: unknown) => secrets.test(k) ? undefined : v

async function encode(blob?: Blob) {
  if (!blob) return
  const bytes = new Uint8Array(await blob.arrayBuffer())
  let data = ''
  for (let i = 0; i < bytes.length; i += 16384) data += String.fromCharCode(...bytes.subarray(i, i + 16384))
  return btoa(data)
}
function decode(value?: string) {
  if (!value) return
  if (typeof value !== 'string') throw new Error('Invalid backup')
  return new Blob([Uint8Array.from(atob(value), ch => ch.charCodeAt(0))], { type: 'image/jpeg' })
}

export async function fingerprint(data: string) {
  const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(data))
  return Array.from(new Uint8Array(hash), x => x.toString(16).padStart(2, '0')).join('')
}

export function evidence(seq: number, skipped: Operation[], ops: Operation[]) {
  return [seq, ...skipped.map(row => row.i), '|', ...ops.map(row => row.i + '/' + row.k)].join(',')
}

// Take a single IDB snapshot. Never enumerate meta or include the credentials
// store. Only encode photos after releasing the transaction to the till.
export async function makeBackup(db: RegisterDB, mode: 'daily' | 'archive' | 'ops' = 'daily') {
  const tx = db.transaction([...MIRROR, 'outbox', 'skipped', 'images', 'meta'])
  const meta = tx.objectStore('meta')
  const [store, register, nextSeq, ackedSeq, invoiceNext, clock, license, seq] = await Promise.all(
    ['store', 'register', 'nextSeq', 'ackedSeq', 'invoiceNext', 'clock', 'license', 'commitSeq'].map(k => meta.get(k)))
  if (!store?.id) throw new Error('Register setup required')
  const outbox: Operation[] = await tx.objectStore('outbox').getAll()
  const skipped: Operation[] = await tx.objectStore('skipped').getAll()
  const mirror = {} as Mirror
  const opsOnly = mode === 'ops'
  if (!opsOnly) for (const key of MIRROR) mirror[key] = await tx.objectStore(key).getAll()
  const createdAt = Date.now()
  const photos: ImageRow[] = []
  for (let c = await tx.objectStore('images').openCursor(); c; c = await c.continue()) {
    const { path, status, ref_seq, createdAt: time, uploadedAt, full, thumb, replacedAtSeq } = c.value
    if (status === 'draft') continue
    if (status === 'uploaded' && (opsOnly || (mode !== 'archive' && (uploadedAt ?? time) < createdAt - 30 * DAY))) continue
    photos.push({ path, status, ref_seq, replacedAtSeq, createdAt: time, uploadedAt, thumb, full: status === 'uploaded' ? undefined : full })
  }
  await tx.done
  const images = []
  for (const row of photos) images.push({ ...row, thumb: await encode(row.thumb), full: await encode(row.full) })
  const common = { version: 3, createdAt, store, epoch: register.epoch ?? register.auditEpoch, outbox, skipped, images, nextSeq, ackedSeq }
  const raw = JSON.stringify(opsOnly ? { ...common, format: 'lensy-ops' } :
    { ...common, format: 'lensy-register-backup', mirror, invoiceNext, clock, license }, clean)
  const json = raw.slice(0, -1) + ',"checksum":"' + await fingerprint(raw) + '"}'
  const stamp = new Date(createdAt).toISOString().slice(0, 16).replace(/[-:]/g, '').replace('T', '-')
  const prefix = 'lensy-' + (opsOnly ? 'ops-' : mode === 'archive' ? 'archive-' : '') + store.id.slice(0, 8) + '-'
  return { json, prefix, name: prefix + stamp + '-s' + nextSeq + '.json', createdAt, evidence: evidence(seq, skipped, outbox) }
}

export async function readBackup(json: string): Promise<Archive> {
  const row = JSON.parse(json, clean)
  const checksum = row?.checksum
  const invalid = () => { throw new Error('Invalid backup') }
  if (!checksum || row.format !== 'lensy-register-backup' || row.version !== 3) return invalid()
  delete row.checksum
  if (await fingerprint(JSON.stringify(row)) !== checksum) return invalid()
  const data = row as Archive
  uuid(data.store.id)
  uuid(data.store.owner_uid)
  if (![data.epoch, data.nextSeq, data.invoiceNext, data.ackedSeq + 1].every(n => Number.isSafeInteger(n) && n > 0) ||
    !Number.isSafeInteger(data.ackedSeq) || !Array.isArray(data.outbox) || !Array.isArray(data.skipped) ||
    data.nextSeq !== data.ackedSeq + data.outbox.length + 1 || !Number.isFinite(data.clock?.offsetMs) ||
    !Number.isFinite(data.clock?.high) || !Array.isArray(data.images)) return invalid()
  for (const key of MIRROR) {
    if (!Array.isArray(data.mirror[key]) || data.mirror[key].some(r => !r.id || (r.store_id && r.store_id !== data.store.id))) return invalid()
  }
  const ids = new Set<string>()
  for (const [index, op] of data.outbox.entries()) {
    if (op.s !== data.ackedSeq + index + 1 || ids.has(op.i) || !Number.isFinite(Date.parse(op.t))) return invalid()
    validateOperation(op)
    ids.add(op.i)
  }
  for (const skipped of data.skipped) validateOperation(skipped)
  data.images = row.images.map((image: Omit<ImageRow, 'full' | 'thumb'> & { full?: string; thumb?: string }) => {
    if (!image.path.startsWith('store/' + data.store.id + '/orders/') ||
        (image.replacedAtSeq != null && (!Number.isSafeInteger(image.replacedAtSeq) ||
          image.replacedAtSeq <= image.ref_seq || image.replacedAtSeq >= data.nextSeq)) ||
        !['uploaded','pending','set_aside'].includes(image.status) || (image.status !== 'uploaded' && !image.full) ||
        !Number.isSafeInteger(image.ref_seq) || image.ref_seq < 1 || image.ref_seq >= data.nextSeq) return invalid()
    return { ...image, thumb: decode(image.thumb), full: decode(image.full) }
  })
  return data
}

export type Folder = FileSystemDirectoryHandle & {
  requestPermission(options: { mode: 'readwrite' }): Promise<PermissionState>
  keys(): AsyncIterableIterator<string>
}
type Picker = { showDirectoryPicker?: (o: { mode: 'readwrite' }) => Promise<Folder> }
export async function chooseFolder(db: RegisterDB) {
  const picker = (window as Picker).showDirectoryPicker
  if (!picker) throw new Error('Use Chrome to choose a backup folder')
  const folder = await picker.call(window, { mode: 'readwrite' })
  await db.put('meta', folder, 'backupFolder')
  return folder.name
}
export async function accessFolder(folder?: Folder) {
  try { if (folder && await folder.requestPermission({ mode: 'readwrite' }) === 'granted') return folder }
  catch { /* permission expired, use download */ }
}
export async function writeBackup(folder: Folder, file: Awaited<ReturnType<typeof makeBackup>>) {
  const handle = await folder.getFileHandle(file.name, { create: true })
  const stream = await handle.createWritable()
  try {
    await stream.write(file.json)
    await stream.close()
  } catch (error) { await stream.abort().catch(() => {}); throw error }
  const names: string[] = []
  const pattern = new RegExp('^' + file.prefix + '[0-9]{8}-[0-9]{4}-s[0-9]+[.]json$')
  for await (const name of folder.keys()) if (pattern.test(name)) names.push(name)
  // Only prune this shop's daily snapshots, and only after a successful close.
  const old = names.filter(name => name !== file.name).sort((a, b) => b.localeCompare(a, 'en', { numeric: true }))
  for (const name of old.slice(29)) await folder.removeEntry(name).catch(() => {})
}

export async function saveBackup(db: RegisterDB, mode: 'daily' | 'archive' | 'ops', folder?: Folder) {
  const file = await makeBackup(db, mode)
  let saved = false
  if (mode === 'daily' && folder) {
    try { await writeBackup(folder, file); saved = true } catch { /* fall back to Downloads */ }
  }
  if (!saved) {
    const url = URL.createObjectURL(new Blob([file.json], { type: 'application/json' }))
    const link = document.createElement('a')
    link.href = url
    link.download = file.name
    try { link.click() } finally { setTimeout(() => URL.revokeObjectURL(url), 60_000) }
  }
  await atomic(db, ['meta'], async tx => {
    const meta = tx.objectStore('meta')
    await meta.put(file.evidence, 'exportEvidence')
    if (mode !== 'ops') {
      await meta.put(file.createdAt, 'lastBackupAt')
      await meta.put(saved ? folder!.name : null, 'lastBackupFolder')
    }
  })
  return saved
}
