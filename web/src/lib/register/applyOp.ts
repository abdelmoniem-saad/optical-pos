import { removeChildren, requireRow, timeZone, type MirrorTable, type Tx } from './db'
import type { Exam, Identified, Movement, Operation, Payloads, Store } from './ops'
import { raiseInvoiceFloor } from './rules/invoice'
import { fromMinor, minor, toMinor } from './rules/money'
import { paid, type Payment } from './rules/tender'
import { dayAt, instant } from './rules/time'

function movementKind(type: string) {
  const key = type.trim().toLowerCase()
  if (['initial', 'opening', 'new'].includes(key)) return 'initial'
  if (['sale', 'pos', 'pos_sale', 'pos sale'].includes(key)) return 'sale'
  if (['return', 'void', 'void_restock', 'restock'].includes(key)) return 'void_restock'
  if (['adjustment', 'adjust', 'correction', 'fix'].includes(key)) return 'adjustment'
  if (['purchase', 'purchase_in', 'receipt', 'in'].includes(key)) return 'purchase'
  return key === 'transfer' ? key : 'other'
}

/** The same fold for a new operation and recovery. No permissions, clock
 * readings, fresh ids or calls to the cloud here. The caller owns the tx. */
export async function applyOp(tx: Tx, op: Operation) {
  const meta = tx.objectStore('meta')
  const store: Store = await meta.get('store')
  const { t, a } = op
  const stamp = { store_id: store.id, created_at: t }
  const sales = tx.objectStore('sales')
  const inventory = tx.objectStore('inventory')

  async function merge(table: MirrorTable, row: Identified, changes: object = row) {
    const rows = tx.objectStore(table)
    const current = await rows.get(row.id)
    await rows.put({ ...(current ?? stamp), ...changes, id: row.id })
  }

  async function move(m: Movement, type: string, ref_no: string | null = null, note: string | null = null) {
    const product = await requireRow(tx, 'inventory', m.product_id)
    await tx.objectStore('stock_movements').add({ ...stamp, ...m, type, ref_no, note, kind: movementKind(type) })
    const stock_qty = minor((product.stock_qty ?? 0) + m.qty)
    if (Math.abs(stock_qty) > 2147483647) throw new Error('Stock quantity out of range')
    await inventory.put({ ...product, stock_qty })
  }

  async function ledger(sale_id: string, payments: Payment[], refundNote: string | null = null) {
    const sale = await requireRow(tx, 'sales', sale_id)
    for (const p of [...payments].sort((x, y) => y.amount - x.amount)) {
      await tx.objectStore('sale_payments').add({
        ...stamp, ...p, sale_id, recorded_by: a, paid_at: t,
        kind: p.amount > 0 ? 'payment' : 'refund', note: p.amount < 0 ? refundNote : null,
      })
    }
    const balance = paid(await tx.objectStore('sale_payments').index('sale_id').getAll(sale_id))
    if (balance < 0) throw new Error('Negative payment ledger')
    await sales.put({ ...sale, amount_paid: fromMinor(balance) })
  }

  async function updateSale(id: string, patch: { lab_status?: string | null } & Record<string, unknown>) {
    const sale = await requireRow(tx, 'sales', id)
    const next = { ...sale, ...patch }
    if (next.lab_status !== sale.lab_status) {
      next.lab_status_changed_at = t
      if (next.lab_status && next.lab_status !== 'Not Started') next.lab_started_at ??= t
      if (['Ready', 'Received'].includes(next.lab_status)) next.lab_ready_at ??= t
    }
    await sales.put(next)
  }

  async function replaceExams(sale_id: string, exams: (Exam & Identified)[], doctor?: string | null) {
    await removeChildren(tx, 'order_examinations', 'sale_id', sale_id)
    for (const e of exams) {
      await tx.objectStore('order_examinations').add({ ...stamp, ...e, sale_id, doctor_name: e.doctor_name ?? doctor ?? null })
    }
  }

  async function checkoutItems(sale_id: string, items: Payloads['sale.recheckout']['items']) {
    await removeChildren(tx, 'sale_items', 'sale_id', sale_id)
    for (const item of items) {
      const { movement_id: _id, ...row } = item as typeof item & { movement_id?: string }
      await tx.objectStore('sale_items').add({ ...stamp, ...row, sale_id })
    }
  }

  switch (op.k) {
    case 'sale.create': {
      const { items, payments, exams, renumbered_from: _previous, ...header } = op.p
      await sales.add({
        ...stamp, ...header, order_date: t, user_id: a, amount_paid: 0, payment_method: header.payment_method ?? 'Cash',
        voided_at: null, void_reason: null, voided_by: null, lab_status_changed_at: null,
        lab_started_at: null, lab_started_by: null, lab_ready_at: null,
      })
      await checkoutItems(header.id, items)
      await replaceExams(header.id, exams, header.doctor_name)
      for (const i of items) {
        await move({ id: i.movement_id, product_id: i.product_id, qty: -i.qty },
          'sale', header.invoice_no, 'POS Sale: ' + header.invoice_no)
      }
      await ledger(header.id, payments)
      await raiseInvoiceFloor(tx, header.invoice_no)
      break
    }
    case 'sale.recheckout': {
      const { sale_id, items, payments, exams, movements, expect: _expected, ...header } = op.p
      const old = await requireRow(tx, 'sales', sale_id)
      const doctor = header.doctor_name ?? old.doctor_name
      await updateSale(sale_id, { ...header, doctor_name: doctor, customer_id: header.customer_id ?? old.customer_id,
        payment_method: header.payment_method ?? old.payment_method })
      await checkoutItems(sale_id, items)
      await replaceExams(sale_id, exams, doctor)
      for (const m of movements) await move(m, 'sale', old.invoice_no, 'POS Re-checkout: ' + old.invoice_no)
      await ledger(sale_id, payments, 'Re-checkout refund ' + old.invoice_no)
      break
    }
    case 'sale.header': {
      const { sale_id, ...patch } = op.p
      await updateSale(sale_id, patch)
      break
    }
    case 'sale.lab_status': await updateSale(op.p.sale_id, { lab_status: op.p.status }); break
    case 'sale.exams': await replaceExams(op.p.sale_id, op.p.exams); break
    case 'payment.collect': await ledger(op.p.sale_id, op.p.lines); break
    case 'sale.refund': {
      const { sale_id, row, note } = op.p
      const sale = await requireRow(tx, 'sales', sale_id)
      await ledger(sale_id, [{ ...row, amount: -row.amount }], 'Refund ' + sale.invoice_no + (note?.trim() ? ': ' + note : ''))
      break
    }
    case 'sale.void': {
      const { sale_id, refunds, restock, reason } = op.p
      const sale = await requireRow(tx, 'sales', sale_id)
      const note = 'Void ' + sale.invoice_no
      for (const m of restock) await move(m, 'return', sale.invoice_no, note + (reason ? ': ' + reason : ''))
      await ledger(sale_id, refunds, note)
      await updateSale(sale_id, { voided_at: t, voided_by: a, void_reason: reason })
      break
    }
    case 'shift.close': {
      const { counted_cash, expected_cash } = op.p
      await tx.objectStore('shift_closes').add({
        ...op.p, store_id: store.id, closed_at: t, closed_by: a,
        variance: fromMinor(toMinor(counted_cash) - toMinor(expected_cash)),
      })
      break
    }
    case 'product.upsert': {
      const { initial, ...product } = op.p
      const old = await inventory.get(product.id)
      await inventory.put({ ...(old ?? { ...stamp, stock_qty: 0 }), ...product, sku: product.sku?.trim() ? product.sku : null })
      if (initial) await move({ id: initial.movement_id, qty: initial.qty, product_id: product.id }, 'initial')
      break
    }
    case 'stock.adjust': {
      const p = op.p
      await move({ id: p.movement_id, qty: p.qty, product_id: p.product_id },
        p.type?.trim() || 'adjustment', p.ref_no, p.note)
      break
    }
    case 'purchase.upsert': {
      const { items, ...header } = op.p
      const existing = await tx.objectStore('purchases').get(header.id)
      await merge('purchases', header, { ...header, purchase_date: header.purchase_date ?? existing?.purchase_date ?? t })
      const lines = tx.objectStore('purchase_items')
      const ids = new Set(items.map(i => i.id))
      for (const row of await lines.index('purchase_id').getAll(header.id)) {
        if (!row.received_at && !ids.has(row.id)) await lines.delete(row.id)
      }
      for (const row of items) {
        if ((await lines.get(row.id))?.received_at) continue
        await merge('purchase_items', row, { ...row, purchase_id: header.id, received_at: null })
      }
      break
    }
    case 'purchase.delete':
      await removeChildren(tx, 'purchase_items', 'purchase_id', op.p.id)
      await removeChildren(tx, 'purchase_payments', 'purchase_id', op.p.id)
      await tx.objectStore('purchases').delete(op.p.id)
      break
    case 'purchase.payment.add':
      await tx.objectStore('purchase_payments').add({
        ...stamp, ...op.p, paid_at: op.p.paid_at ?? dayAt(instant(t), await timeZone(tx, store)),
      })
      break
    case 'purchase.payment.delete': await tx.objectStore('purchase_payments').delete(op.p.id); break
    case 'purchase.receive': {
      const { purchase_id, lines, cost_after } = op.p
      for (const { item_id, movement_id } of lines) {
        const line = await requireRow(tx, 'purchase_items', item_id)
        if (line.purchase_id !== purchase_id || line.received_at) throw new Error('Invalid receipt')
        await move({ id: movement_id, qty: line.qty, product_id: line.product_id },
          'purchase', purchase_id, 'Received from purchase ' + purchase_id)
        await tx.objectStore('purchase_items').put({ ...line, received_at: t })
      }
      for (const [id, cost_price] of Object.entries(cost_after)) {
        await inventory.put({ ...await requireRow(tx, 'inventory', id), cost_price })
      }
      break
    }
    case 'supplier.upsert': await merge('suppliers', op.p); break
    case 'supplier.delete': await tx.objectStore('suppliers').delete(op.p.id); break
    case 'customer.upsert': await merge('customers', op.p); break
    case 'customer.delete':
      await removeChildren(tx, 'prescriptions', 'customer_id', op.p.id)
      await tx.objectStore('customers').delete(op.p.id)
      break
    case 'metadata.upsert': {
      const { table, ...row } = op.p
      await merge(table, row)
      break
    }
    case 'metadata.delete': await tx.objectStore(op.p.table).delete(op.p.id); break
    case 'metadata.reorder':
      for (const [i, id] of op.p.ids.entries()) {
        const row = await requireRow(tx, op.p.table, id)
        await tx.objectStore(op.p.table).put({ ...row, sort_order: i + 1 })
      }
      break
    case 'note.upsert': {
      const existing = await tx.objectStore('notes').get(op.p.id)
      await merge('notes', op.p, { ...op.p, ...(existing ? { updated_at: t } : { created_by: a, updated_at: null }) })
      break
    }
    case 'note.delete':
      await removeChildren(tx, 'note_seen', 'note_id', op.p.id)
      await tx.objectStore('notes').delete(op.p.id)
      break
    case 'setting.set': {
      const settings = tx.objectStore('settings')
      const old = await settings.index('key').get(op.p.key)
      if (old) await settings.put({ ...old, value: op.p.value })
      else await settings.add({ ...stamp, ...op.p })
      break
    }
    case 'store.update': await meta.put({ ...store, ...op.p }, 'store'); break
    case 'staff.create':
      await tx.objectStore('users').add({ ...stamp, ...op.p, password_hash: 'register-local', protected: false })
      break
    case 'staff.set_access': {
      const { user_id, role_id, active, via_command } = op.p
      const user = await requireRow(tx, 'users', user_id)
      await tx.objectStore('users').put({ ...user, role_id: role_id === undefined ? user.role_id : role_id, is_active: active })
      if (via_command) await meta.put(op.s, 'command:' + via_command)
      break
    }
    case 'staff.update_profile':
      await tx.objectStore('users').put({ ...await requireRow(tx, 'users', op.p.user_id), full_name: op.p.full_name })
      break
    case 'role.create': await tx.objectStore('roles').add({ ...stamp, ...op.p }); break
    case 'role.set_permission':
    case 'user.set_permission': {
      const perm = await tx.objectStore('permissions').index('code').get(op.p.code)
      if (!perm) throw new Error('Unknown permission')
      const [table, key, owner, remove] = op.k === 'role.set_permission'
        ? ['role_permissions', 'role_id', op.p.role_id, !op.p.granted] as const
        : ['user_permissions', 'user_id', op.p.user_id, op.p.allow == null] as const
      const grants = tx.objectStore(table)
      const old = (await grants.index(key).getAll(owner)).find(row => row.permission_id === perm.id)
      const row = old ?? { id: op.p.id, [key]: owner, permission_id: perm.id, value: null }
      if (remove) {
        if (old) await grants.delete(old.id)
      } else {
        if (op.k === 'user.set_permission') row.allow = op.p.allow
        if (old) await grants.put(row)
        else await grants.add(row)
      }
      break
    }
    case 'session.start': case 'session.end': case 'credential.set': case 'auth.lockout':
    case 'clock.reset': case 'noop':
      break
    default: {
      const impossible: never = op
      throw new Error('Unsupported operation ' + String(impossible))
    }
  }
}
