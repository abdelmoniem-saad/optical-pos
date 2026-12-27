import { requireRow, type Context } from './db'
import { uuid } from './contract'
import type { Exam, Kind, Payloads } from './ops'
import { fromMinor, nonnegative, type Money } from './rules/money'
import { requireAccess, validateStaff, type Access } from './rules/perms'
import { purchase, purchasePayment, quantity, receivePurchase } from './rules/purchases'
import {
  collectPayment, createSale, recheckout, refundSale, replaceExams, setLabStatus, updateHeader,
  voidSale, type Create, type Recheckout,
} from './rules/sale'
import type { Tender } from './rules/tender'
import { instant, storeTimeZone } from './rules/time'
import { closeShift } from './rules/zreport'

interface Derived {
  'sale.create': Create
  'sale.recheckout': Recheckout
  'sale.void': { sale_id: string; reason: string | null; restock?: boolean }
  'sale.refund': { sale_id: string; method: string; amount: Money; note: string }
  'payment.collect': { sale_id: string; lines: Tender[] }
  'sale.exams': { sale_id: string; exams: Exam[] }
  'purchase.receive': { purchase_id: string; item_ids?: string[] }
  'shift.close': { from: string; to: string; countedCash: Money; note?: string }
  'clock.reset': { source: 'pc' | 'internet' }
}
export type WriteKind = Exclude<Kind, 'noop'>
export type Input<K extends WriteKind> = K extends keyof Derived ? Derived[K] : Payloads[K]
export type Request = { [K in WriteKind]: { k: K; p: Input<K> } }[WriteKind]

function checkName(name: string) {
  if (!name.trim()) throw new Error('Name required')
}

/** Only called inside commit. All decisions use the live transaction. */
export async function build(ctx: Context, req: Request, access: Access, sid: string | null): Promise<Payloads[Kind]> {
  const { tx, actor } = ctx
  switch (req.k) {
    case 'sale.create':
      requireAccess(access, 'pos.create')
      return createSale(ctx, req.p)
    case 'sale.recheckout':
      requireAccess(access, 'pos.edit', 'history.edit')
      return recheckout(ctx, req.p, access)
    case 'payment.collect':
      requireAccess(access, 'history.edit')
      return collectPayment(ctx, req.p.sale_id, req.p.lines)
    case 'sale.refund':
      requireAccess(access, 'history.refund')
      return refundSale(ctx, req.p.sale_id, req.p, req.p.note)
    case 'sale.void':
      requireAccess(access, 'history.void')
      return voidSale(ctx, req.p.sale_id, req.p.reason, req.p.restock)
    case 'sale.exams':
      requireAccess(access, 'history.edit')
      return replaceExams(ctx, req.p.sale_id, req.p.exams)
    case 'sale.header':
      requireAccess(access, 'history.edit')
      return updateHeader(ctx, req.p, access)
    case 'sale.lab_status':
      requireAccess(access, 'lab.edit')
      return setLabStatus(ctx, req.p)
    case 'shift.close':
      requireAccess(access, 'closing.edit')
      return closeShift(ctx, req.p)
    case 'purchase.receive':
      requireAccess(access, 'suppliers.edit')
      return receivePurchase(ctx, req.p.purchase_id, req.p.item_ids)
    case 'purchase.upsert':
      requireAccess(access, await tx.objectStore('purchases').getKey(req.p.id) ? 'suppliers.edit' : 'suppliers.create')
      return purchase(ctx, req.p)
    case 'purchase.delete':
      requireAccess(access, 'suppliers.delete')
      await requireRow(tx, 'purchases', req.p.id)
      return req.p
    case 'purchase.payment.add':
      requireAccess(access, 'suppliers.edit')
      return purchasePayment(ctx, req.p)
    case 'purchase.payment.delete':
      requireAccess(access, 'suppliers.edit')
      await requireRow(tx, 'purchase_payments', req.p.id)
      return req.p
    case 'customer.upsert':
    case 'supplier.upsert': {
      const table = req.k === 'customer.upsert' ? 'customers' : 'suppliers'
      requireAccess(access, table + (await tx.objectStore(table).getKey(req.p.id) ? '.edit' : '.create'))
      checkName(req.p.name)
      const row = { ...req.p, phone: req.p.phone ?? null, email: req.p.email ?? null, address: req.p.address ?? null }
      if (req.k === 'supplier.upsert') return row
      return { ...row, phone2: req.p.phone2 ?? null, notes: req.p.notes ?? null, city: req.p.city ?? null }
    }
    case 'customer.delete':
      requireAccess(access, 'customers.delete')
      await requireRow(tx, 'customers', req.p.id)
      if (await tx.objectStore('sales').index('customer_id').getKey(req.p.id) ||
          await tx.objectStore('prescriptions').index('customer_id').getKey(req.p.id)) throw new Error('Customer has related records')
      return req.p
    case 'supplier.delete':
      requireAccess(access, 'suppliers.delete')
      await requireRow(tx, 'suppliers', req.p.id)
      if (await tx.objectStore('purchases').index('supplier_id').getKey(req.p.id)) throw new Error('Supplier has purchases')
      return req.p
    case 'product.upsert': {
      const p = req.p
      const exists = await tx.objectStore('inventory').getKey(p.id)
      requireAccess(access, exists ? 'inventory.edit' : 'inventory.create')
      checkName(p.name)
      if (p.initial && exists) throw new Error('Initial stock only on new products')
      return {
        ...p, sku: p.sku?.trim() ? p.sku : null, barcode: p.barcode ?? null, category: p.category ?? null,
        brand: p.brand ?? null, frame_color: p.frame_color ?? null, frame_type: p.frame_type ?? null,
        cost_price: fromMinor(nonnegative(p.cost_price)), sale_price: fromMinor(nonnegative(p.sale_price)),
        ...(p.initial ? { initial: { qty: quantity(p.initial.qty), movement_id: uuid(p.initial.movement_id) } } : {}),
      }
    }
    case 'stock.adjust': {
      requireAccess(access, 'inventory.edit')
      const row = await requireRow(tx, 'inventory', req.p.product_id)
      const qty = quantity(req.p.qty, true)
      if (qty < 0 && ctx.store.allow_negative_stock === false && row.stock_qty + qty < 0) throw new Error('Insufficient stock')
      const type = req.p.type.trim() || 'adjustment'
      if (type.toLowerCase() === 'sale') throw new Error('Sale movements must come from checkout')
      return { ...req.p, type }
    }
    case 'metadata.upsert':
    case 'metadata.reorder':
    case 'metadata.delete': {
      requireAccess(access, 'inventory.edit')
      const table = req.p.table
      if (!['lens_types', 'frame_colors', 'frame_types'].includes(table)) throw new Error('Invalid metadata table')
      if (req.k === 'metadata.reorder') {
        if (table === 'frame_types' || new Set(req.p.ids).size !== req.p.ids.length) throw new Error('Invalid metadata order')
        for (const id of req.p.ids) await requireRow(tx, table, uuid(id))
      } else if (req.k === 'metadata.upsert') {
        const { id, name, sort_order } = req.p
        checkName(name)
        if ((await tx.objectStore(table).getAll()).some(r => r.name === name && r.id !== id)) throw new Error('Duplicate name')
        if (sort_order != null && !Number.isSafeInteger(sort_order)) throw new Error('Invalid sort order')
        return { table, id, name, ...(table === 'frame_types' ? {} : { sort_order: sort_order ?? null }) }
      } else await requireRow(tx, table, req.p.id)
      return req.p
    }
    case 'note.upsert':
    case 'note.delete': {
      const old = await tx.objectStore('notes').get(req.p.id)
      if (req.k === 'note.delete') {
        requireAccess(access, 'notes.delete')
        if (!old || (!access.admin && old.created_by !== actor)) throw new Error('Cannot delete this note')
      } else {
        requireAccess(access, old ? 'notes.edit' : 'notes.create')
        if ((old && old.created_by !== actor) || (req.p.user_id != null && req.p.user_id !== actor)) throw new Error('Cannot edit this note')
        if (!req.p.body.trim()) throw new Error('Empty note')
      }
      return req.p
    }
    case 'setting.set': {
      requireAccess(access, 'settings.edit')
      if (!req.p.key.trim()) throw new Error('Missing setting key')
      if (req.p.key === 'time_zone') storeTimeZone(req.p.value)
      const existing = await tx.objectStore('settings').index('key').get(req.p.key)
      return { ...req.p, id: existing?.id ?? req.p.id }
    }
    case 'store.update':
      requireAccess(access, 'settings.edit')
      if ('time_zone' in req.p) storeTimeZone(req.p.time_zone)
      if ('allow_negative_stock' in req.p && typeof req.p.allow_negative_stock !== 'boolean') throw new Error('Invalid stock setting')
      return req.p
    case 'role.create': case 'staff.create': case 'staff.set_access': case 'staff.update_profile':
    case 'role.set_permission': case 'user.set_permission': {
      await validateStaff(ctx, access, { ...req, sid: sid ?? undefined })
      return req.k === 'role.create' ? { ...req.p, name: req.p.name.trim() } : req.p
    }
    case 'session.start': case 'session.end':
      if (req.p.sid !== sid || req.p.user_id !== actor || (req.k === 'session.start' && !access.active)) throw new Error('Invalid session')
      return req.p
    case 'auth.lockout':
      if (req.p.user_id !== actor || !Number.isSafeInteger(req.p.failures) || req.p.failures < 1) throw new Error('Invalid lockout')
      instant(req.p.until)
      return req.p
    case 'credential.set':
      if (req.p.by !== actor) throw new Error('Invalid credential actor')
      await requireRow(tx, 'users', req.p.user_id)
      return req.p
    case 'clock.reset':
      if (req.p.source === 'pc' ? actor !== ctx.store.owner_uid : !access.admin) throw new Error('Cannot reset clock')
      return { from: new Date(ctx.clock.high).toISOString(), to: ctx.at }
  }
}
