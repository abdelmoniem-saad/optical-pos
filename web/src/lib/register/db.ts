import { openDB, type IDBPDatabase, type IDBPTransaction } from 'idb'
import type { Store } from './ops'
import { initialClock, type Clock } from './rules/clock'
import type { License } from './rules/license'
import { storeTimeZone } from './rules/time'

export const LOCAL_SCHEMA_VERSION = 3
export const MIRROR = [
  'customers', 'inventory', 'stock_movements', 'sales', 'sale_items', 'sale_payments',
  'order_examinations', 'shift_closes', 'suppliers', 'purchases', 'purchase_items',
  'purchase_payments', 'lens_types', 'frame_colors', 'frame_types', 'notes', 'settings',
  'users', 'roles', 'role_permissions', 'user_permissions', 'permissions', 'note_seen', 'prescriptions',
] as const
export type MirrorTable = typeof MIRROR[number]
export const COMMIT_STORES = [...MIRROR, 'outbox', 'meta', 'images', 'drafts']
export type RegisterDB = IDBPDatabase
export type Tx = IDBPTransaction<unknown, string[], 'readwrite'>

export async function openRegister(name = 'lensy-register', version = LOCAL_SCHEMA_VERSION) {
  try {
    const db = await openDB(name, version, {
      upgrade(db, old, next, tx) {
        if (old < 1) {
          for (const table of MIRROR) db.createObjectStore(table, { keyPath: 'id' })
          for (const table of ['outbox', 'skipped']) db.createObjectStore(table, { keyPath: 's' })
          db.createObjectStore('meta')
          db.createObjectStore('images', { keyPath: 'path' })
          db.createObjectStore('credentials', { keyPath: 'userId' })
          db.createObjectStore('drafts', { keyPath: 'userId' })
          const meta = tx.objectStore('meta')
          for (const [key, value] of Object.entries({
            nextSeq: 1, ackedSeq: 0, invoiceNext: 1, commitSeq: 0, clock: initialClock, sync: 'idle',
          })) void meta.put(value, key)
        }
        if (old < 2 && next! >= 2) {
          const index = (table: MirrorTable, field: string, unique = false) =>
            tx.objectStore(table).createIndex(field, field, { unique })
          index('sales', 'invoice_no', true)
          index('sales', 'idempotency_key', true)
          for (const key of ['order_date', 'customer_id', 'lab_status_changed_at']) index('sales', key)
          tx.objectStore('shift_closes').createIndex('window', ['from_at', 'to_at'], { unique: true })
          for (const table of ['sale_items', 'order_examinations', 'sale_payments'] as const) index(table, 'sale_id')
          index('sale_payments', 'paid_at')
          index('stock_movements', 'ref_no')
          index('stock_movements', 'product_id')
          index('inventory', 'sku', true)
          index('settings', 'key', true)
          index('permissions', 'code', true)
          index('role_permissions', 'role_id')
          index('user_permissions', 'user_id')
          index('purchases', 'supplier_id')
          index('purchase_payments', 'purchase_id')
          index('purchase_items', 'purchase_id')
          index('note_seen', 'note_id')
          index('prescriptions', 'customer_id')
        }
        if (old < 3 && next! >= 3) tx.objectStore('images').createIndex('status', 'status')
      },
    })
    db.onversionchange = () => db.close()
    return db
  } catch (error) {
    if ((error as Error).name === 'VersionError') throw new Error('Register data is newer than this app. Update the app.')
    throw error
  }
}

/** Builders may only await requests on this transaction. Network and
 * WebCrypto work must finish before entering it. */
export async function atomic<T>(db: RegisterDB, stores: string[], fn: (tx: Tx) => Promise<T>,
  durability: IDBTransactionDurability = 'strict'): Promise<T> {
  const tx = db.transaction(stores, 'readwrite', { durability })
  try {
    const result = await fn(tx)
    await tx.done
    return result
  } catch (error) {
    try { tx.abort() } catch { /* an IDB request already aborted it */ }
    await tx.done.catch(() => {})
    throw error
  }
}

export interface Context {
  tx: Tx
  store: Store
  license: License | null
  clock: Clock
  actor: string
  at: string
  zone: string
}

export async function timeZone(tx: Tx, store: Store) {
  const setting = await tx.objectStore('settings').index('key').get('time_zone')
  return storeTimeZone(store.time_zone, setting?.value)
}

export async function requireRow(tx: Tx, table: MirrorTable, id: string) {
  const row = await tx.objectStore(table).get(id)
  if (!row) throw new Error('Missing row in ' + table)
  return row
}

export async function removeChildren(tx: Tx, table: MirrorTable, field: string, id: string) {
  const rows = tx.objectStore(table)
  for (const key of await rows.index(field).getAllKeys(id)) await rows.delete(key)
}
