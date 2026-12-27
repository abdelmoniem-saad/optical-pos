import type { Backend } from '../types'
import type { Product } from '../../../lib/database.types'
import { CustomerHasRelatedRecordsError } from '../../customerErrors'
import type { MetaTable } from '../../../lib/register/ops'
import { byName, id, matches, page, type Local } from './session'

function metadataTable(table: string): MetaTable {
  if (table === 'frame_colors' || table === 'frame_types' || table === 'lens_types') return table
  throw new Error('Unknown metadata table')
}

export function catalog({ db, write }: Local) {
  const list = async () => (await db.getAll('customers')).sort(byName)
  const customers: Backend['customers'] = {
    list,
    async get(key) { return (await db.get('customers', key)) ?? null },
    async search(q) { return (await list()).filter(c => matches(q, c.name)).slice(0, 10) },
    async searchExtended(q) {
      const doctors = new Map<string, Set<string>>()
      for (const row of await db.getAll('sales')) {
        if (!row.customer_id || !row.doctor_name || !matches(q, row.doctor_name)) continue
        const names = doctors.get(row.customer_id) ?? new Set<string>()
        doctors.set(row.customer_id, names.add(row.doctor_name))
      }
      return (await list()).filter(c => doctors.has(c.id) || matches(q, c.name, c.phone, c.phone2, c.city))
        .slice(0, 50).map(c => ({ ...c, matchedDoctors: [...(doctors.get(c.id) ?? [])] }))
    },
    async page(index, size) { return page(await list(), index, size) },
    async add(input) {
      const key = id()
      await write('customer.upsert', { ...input, id: key })
      return db.get('customers', key)
    },
    async update({ id, patch }) {
      const old = await db.get('customers', id)
      if (!old) throw new Error('Missing customer')
      const { name, phone, phone2, email, address, notes, city } = { ...old, ...patch }
      await write('customer.upsert', { id, name, phone, phone2, email, address, notes, city })
    },
    async remove(input) {
      const key = typeof input === 'string' ? input : input.id
      try { await write('customer.delete', { id: key }) } catch (error) {
        const orders = await db.countFromIndex('sales', 'customer_id', key)
        const rx = await db.countFromIndex('prescriptions', 'customer_id', key)
        if (orders || rx) throw new CustomerHasRelatedRecordsError(orders, rx)
        throw error
      }
    },
  }
  const inventory: Backend['inventory'] = {
    async list(category) {
      return (await db.getAll('inventory')).filter(p => !category || p.category === category).sort(byName)
    },
    async stock(key) { return (await db.get('inventory', key))?.stock_qty ?? 0 },
    async add(input) {
      const key = id()
      const { stock_qty, sale_price, cost_price, ...product } = input
      await write('product.upsert', { ...product, id: key, sale_price: sale_price ?? 0, cost_price: cost_price ?? 0,
        ...(stock_qty ? { initial: { qty: stock_qty, movement_id: id() } } : {}) })
      return db.get('inventory', key)
    },
    async update({ id, patch }) {
      const old = await db.get('inventory', id)
      if (!old) throw new Error('Missing product')
      const { name, category, barcode, sku, brand, frame_color, frame_type, sale_price, cost_price } = { ...old, ...patch }
      await write('product.upsert', { id, name, category, barcode, sku, brand, frame_color, frame_type,
        sale_price: sale_price ?? 0, cost_price: cost_price ?? 0 })
    },
    async adjust({ productId, qtyChange, type, note, refNo }) {
      await write('stock.adjust', { movement_id: id(), product_id: productId, qty: qtyChange,
        type: type ?? 'adjustment', ref_no: refNo, note })
    },
    async quickFind(term) {
      const rows = await inventory.list()
      return rows.find(p => p.sku?.toLowerCase() === term.toLowerCase()) ?? rows.find(p => matches(term, p.name)) ?? null
    },
    async findOrCreateFrame(raw, create) {
      const name = raw.split(' (')[0].trim()
      if (!name) return null
      const rows = (await inventory.list()).filter(p => p.name.toLowerCase() === name.toLowerCase())
      if (rows.length) return rows.find(p => p.category === 'Frame') ?? rows[0]
      if (!create) return null
      return inventory.add({ name, category: 'Frame', sale_price: 0, cost_price: 0, sku: null, barcode: null })
    },
  }
  const metadata: Backend['metadata'] = {
    async list(table, order) {
      const rows = await db.getAll(table === 'roles' ? table : metadataTable(table))
      return rows.sort(order === 'name' ? byName : (a, b) => (a.sort_order ?? Infinity) - (b.sort_order ?? Infinity)
        || String(a.created_at).localeCompare(String(b.created_at)))
    },
    async add(table, { name, sortOrder }) {
      return (await write('metadata.upsert', { table: metadataTable(table), id: id(), name: name.trim(), sort_order: sortOrder })).op.p
    },
    async reorder(table, ids) { await write('metadata.reorder', { table: metadataTable(table), ids }) },
    async remove(table, id) { await write('metadata.delete', { table: metadataTable(table), id }) },
    async addMissingOrderMetadata(rows) {
      for (const [table, field] of [['lens_types', 'lens_info'], ['frame_colors', 'frame_color']] as const) {
        const names = new Set((await db.getAll(table)).map(x => x.name.toLowerCase()))
        for (const row of rows) {
          const name = row[field]?.trim()
          if (!name || names.has(name.toLowerCase())) continue
          await metadata.add(table, { name })
          names.add(name.toLowerCase())
        }
      }
    },
    async syncExamReferences({ newRows }) {
      await metadata.addMissingOrderMetadata(newRows)
      for (const row of newRows) {
        if (row.frame_info) await inventory.findOrCreateFrame(row.frame_info, true)
      }
    },
  }
  const search: Backend['search'] = {
    async global(term) {
      const q = term.trim()
      if (q.length < 2) return { customers: [], products: [], sales: [] }
      const [people, products, orders] = await Promise.all([list(), db.getAll('inventory'), db.getAll('sales')])
      const hits = [
        ...people.filter(c => matches(q, c.name, c.phone)).map(row => ({ row, kind: 'customers', at: row.created_at })),
        ...products.filter((p: Product) => matches(q, p.name, p.sku)).map(row => ({ row, kind: 'products', at: row.created_at })),
        ...orders.filter(s => matches(q, s.invoice_no)).map(row => ({ row, kind: 'sales', at: row.order_date })),
      ].sort((a, b) => (Date.parse(b.at) || 0) - (Date.parse(a.at) || 0)).slice(0, 18)
      const rows = (key: string) => hits.filter(h => h.kind === key).map(h => h.row)
      return { customers: rows('customers'), products: rows('products'), sales: rows('sales') }
    },
  }
  return { customers, inventory, metadata, search }
}
