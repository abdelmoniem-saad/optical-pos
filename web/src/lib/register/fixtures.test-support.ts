import 'fake-indexeddb/auto'
import { deleteDB } from 'idb'
import { afterEach } from 'vitest'
import { ALL_CODES } from '../../data/permissionModel'
import { LOCAL_SCHEMA_VERSION, openRegister, type RegisterDB } from './db'
import type { Create } from './rules/sale'

export const id = () => crypto.randomUUID()
export const owner = { actor: id(), sid: id() }
export const store = { id: id(), owner_uid: owner.actor, time_zone: 'Africa/Cairo', allow_negative_stock: false }
export const adminId = id()
export const sellerId = id()
export const product = id()
export const cashier = { actor: id(), sid: id() }
const codes = ALL_CODES.map(code => ({ id: id(), code }))
export const permissionId = (code: string) => codes.find(p => p.code === code)!.id
const connections: RegisterDB[] = []

export async function connect(name = 'test-' + id(), version = LOCAL_SCHEMA_VERSION) {
  const db = await openRegister(name, version)
  connections.push(db)
  return db
}

afterEach(async () => {
  const names = new Set(connections.map(db => db.name))
  for (const db of connections.splice(0)) db.close()
  for (const name of names) await deleteDB(name)
})

export async function fixture() {
  const db = await connect()
  await db.put('meta', store, 'store')
  await db.put('meta', { epoch: 3 }, 'register')
  await db.put('meta', { state: 'active', max_staff: 8 }, 'license')
  for (const [role, name] of [[adminId, 'Admin'], [sellerId, 'Seller']]) {
    await db.add('roles', { id: role, name, store_id: store.id })
  }
  await db.add('users', { id: owner.actor, username: 'owner', is_active: true, protected: true, role_id: adminId, store_id: store.id })
  await db.add('users', { id: cashier.actor, username: 'Ahmed ', is_active: true, role_id: sellerId, store_id: store.id })
  for (const p of codes) await db.add('permissions', p)
  await db.add('inventory', { id: product, name: 'Frame', sale_price: 100, cost_price: 4, stock_qty: 10, store_id: store.id })
  return db
}

export function cart(invoice_no = '000001'): Create {
  return {
    idempotency_key: id(), invoice_no, customer_id: null, net_amount: 100,
    items: [{ product_id: product, qty: 1, unit_price: 100 }],
    payments: [{ method: ' Cash ', amount: 60 }, { method: 'card', amount: 40 }],
  }
}
