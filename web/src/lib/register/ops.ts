import type { OrderExamination } from '../database.types'
import type { Payment, expectation } from './rules/tender'
import type { priceCart } from './rules/pricing'

export type Session = { actor: string; sid: string | null; managed?: boolean }
export type Store = { id: string; owner_uid: string; time_zone?: string; allow_negative_stock?: boolean }
export type Identified = { id: string }
type Named = Identified & { name: string }
export type MetaTable = 'lens_types' | 'frame_colors' | 'frame_types'
type SaleRef = { sale_id: string }
type PurchaseRef = { purchase_id: string }
type Person = { user_id: string }
type Contact = Named & { phone?: string | null; email?: string | null; address?: string | null }
type Move = { movement_id: string; qty: number }
export type Movement = Identified & { product_id: string; qty: number }
export type Exam = Partial<Omit<OrderExamination, 'id' | 'sale_id'>> & { doctor_name?: string | null }
export type Header = {
  doctor_name?: string | null
  delivery_date?: string | null
  rx_image_path?: string | null
  frame_image_path?: string | null
  lab_status?: string | null
}
type Item = ReturnType<typeof priceCart>['items'][number]
type Checkout = Header & {
  customer_id: string | null
  total_amount: number
  discount: number
  net_amount: number
  payment_method: string | null
  payments: Payment[]
  exams: (Exam & Identified)[]
}
type Expected = SaleRef & { expect: ReturnType<typeof expectation> }
export type PurchaseLine = Identified & { product_id: string; qty: number; unit_cost: number; total_cost: number }
export type Close = Identified & {
  from_at: string; to_at: string; counted_cash: number; note: string | null
  expected_cash: number; expected_total: number; expected_by_tender: Record<string, number>
  variance: number; order_count: number; prescription_count: number; void_count: number
  refund_total: number; lab_delivered: number
}
export interface Payloads {
  'customer.upsert': Contact & { phone2?: string | null; city?: string | null; notes?: string | null }
  'customer.delete': Identified
  'product.upsert': Named & {
    category?: string | null; sku?: string | null; barcode?: string | null; brand?: string | null
    frame_type?: string | null; frame_color?: string | null; cost_price: number; sale_price: number; initial?: Move
  }
  'stock.adjust': Move & { product_id: string; type: string; ref_no?: string | null; note?: string | null }
  'metadata.upsert': Named & { table: MetaTable; sort_order?: number | null }
  'metadata.delete': Identified & { table: MetaTable }
  'metadata.reorder': { table: MetaTable; ids: string[] }
  'supplier.upsert': Contact
  'supplier.delete': Identified
  'purchase.upsert': Identified & {
    supplier_id: string; total_amount: number; amount_paid: number; purchase_date?: string; items: PurchaseLine[]
  }
  'purchase.delete': Identified
  'purchase.receive': PurchaseRef & {
    lines: { item_id: string; movement_id: string }[]; cost_after: Record<string, number>
  }
  'purchase.payment.add': Identified & PurchaseRef & { amount: number; paid_at?: string; note?: string | null }
  'purchase.payment.delete': Identified
  'sale.create': Checkout & Identified & {
    invoice_no: string; idempotency_key: string; amount_paid: number; kind: 'sale' | 'prescription'
    items: (Item & { movement_id: string })[]; renumbered_from?: string
  }
  'sale.recheckout': Checkout & Expected & { items: Item[]; movements: Movement[] }
  'sale.header': SaleRef & Header
  'sale.lab_status': SaleRef & { status: string }
  'sale.exams': SaleRef & { exams: (Exam & Identified)[] }
  'payment.collect': Expected & { lines: Payment[] }
  'sale.refund': Expected & { row: Payment; note: string }
  'sale.void': Expected & { reason: string | null; refunds: Payment[]; restock: Movement[] }
  'shift.close': Close
  'note.upsert': Identified & { user_id: string | null; body: string }
  'note.delete': Identified
  'setting.set': Identified & { key: string; value: string }
  'store.update': { allow_negative_stock?: boolean; time_zone?: string }
  'staff.create': Identified & { username: string; full_name?: string; role_id: string | null; is_active: boolean }
  'staff.set_access': Person & { active: boolean; role_id?: string | null; via_command?: string }
  'staff.update_profile': Person & { full_name: string }
  'role.create': Named
  'role.set_permission': Identified & { role_id: string; code: string; granted: boolean }
  'user.set_permission': Person & Identified & { code: string; allow: boolean | null }
  'session.start': Person & { sid: string }
  'session.end': Person & { sid: string; reason: 'signout' | 'idle' | 'switch' | 'deactivated' | 'reload' }
  'credential.set': Person & { by: string; kind: string }
  'auth.lockout': Person & { failures: number; until: string }
  'clock.reset': { from: string; to: string }
  'noop': { skipped: unknown; reason: string; by: string }
}

export type Kind = keyof Payloads
export const OP_FORMAT = {
  'customer.upsert': 1, 'customer.delete': 1, 'product.upsert': 1, 'stock.adjust': 1,
  'metadata.upsert': 1, 'metadata.delete': 1, 'metadata.reorder': 1,
  'supplier.upsert': 1, 'supplier.delete': 1, 'purchase.upsert': 1, 'purchase.delete': 1,
  'purchase.receive': 1, 'purchase.payment.add': 1, 'purchase.payment.delete': 1,
  'sale.create': 1, 'sale.recheckout': 1, 'sale.header': 1, 'sale.exams': 1,
  'sale.lab_status': 1, 'payment.collect': 1, 'sale.refund': 1, 'sale.void': 1, 'shift.close': 1,
  'note.upsert': 1, 'note.delete': 1, 'setting.set': 1, 'store.update': 1,
  'staff.create': 1, 'staff.set_access': 1, 'staff.update_profile': 1, 'role.create': 1,
  'role.set_permission': 1, 'user.set_permission': 1, 'session.start': 1, 'session.end': 1,
  'credential.set': 1, 'auth.lockout': 1, 'clock.reset': 1, noop: 1,
} as const satisfies Record<Kind, number>

export const MONEY_KINDS: ReadonlySet<Kind> = new Set([
  'sale.create', 'sale.recheckout', 'sale.refund', 'sale.void', 'payment.collect',
  'shift.close', 'purchase.receive', 'purchase.payment.add', 'purchase.payment.delete', 'stock.adjust',
])
export const LOG_KINDS: ReadonlySet<Kind> = new Set([
  'session.start', 'session.end', 'auth.lockout', 'credential.set', 'clock.reset',
])
export type Operation<K extends Kind = Kind> = {
  [T in K]: {
    k: T; p: Payloads[T]; s: number; i: string; v: number; a: string
    sid?: string; t: string; e: number; f?: ['tz_mismatch']
  }
}[K]
