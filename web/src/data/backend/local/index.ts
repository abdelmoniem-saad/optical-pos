import type { Backend } from '../types'
import { atomic, type RegisterDB } from '../../../lib/register/db'
import { readDraft, editRevision, DRAFT_VERSION, type Draft } from '../../../lib/register/drafts'
import { access } from './access'
import { catalog } from './catalog'
import { orders, zone } from './orders'
import { dayAt } from '../../../lib/register/rules/time'
import { photos } from './photos'
import { phonePhotos } from '../../../lib/register/photoDrop'
import { reporting } from './reports'
import { shop } from './shop'
import { createWindow } from './session'
import { accessFolder, chooseFolder, saveBackup, type Folder } from '../../../lib/register/backup'

export function createLocal(db: RegisterDB) {
  const local = createWindow(db)
  const { storage, cache } = photos(local)
  let offset = 0, timeZone = 'UTC'
  const api = {
    ...access(local), ...catalog(local), ...orders(local), ...reporting(local), ...shop(local), storage,
  } satisfies Backend
  return {
    ...local, backend: api as Backend, cache,
    phone: phonePhotos(db, local.session, cache),
    backups: {
      folder: (): Promise<Folder | undefined> => db.get('meta', 'backupFolder'),
      choose: () => chooseFolder(db),
      reset: () => db.delete('meta', 'backupFolder'),
      access: accessFolder,
      daily: (folder?: Folder) => saveBackup(db, 'daily', folder),
    },
    async refreshClock() {
      timeZone = await zone(local)
      offset = (await db.get('meta', 'clock')).offsetMs
    },
    today: () => dayAt(Date.now() + offset, timeZone),
    readDraft: (uid: string) => readDraft(db, uid),
    revision: (uid: string) => editRevision(db, uid),
    schedule(draft: Omit<Draft, 'draftVersion' | 'updatedAt'>) {
      local.drafts.schedule({ ...draft, draftVersion: DRAFT_VERSION, updatedAt: Date.now() })
    },
    discard(uid: string, key: string | null, saleId?: string) {
      local.drafts.cancel()
      return atomic(db, ['drafts'], async tx => {
        const drafts = tx.objectStore('drafts')
        const old: Draft | undefined = await drafts.get(uid)
        if (old?.draftVersion === DRAFT_VERSION && old.idempotencyKey === key && old.saleId === saleId) {
          await drafts.delete(uid)
        }
      })
    },
  }
}

// registerMain opens the database before any shared hook imports @backend.
export let device: ReturnType<typeof createLocal>
export let backend: Backend
export function connectRegister(db: RegisterDB) {
  device = createLocal(db)
  backend = device.backend
  return device
}
