import type { Kind, Operation } from './ops'

// Writable payload columns from the 034 kind catalog. Omit server-owned
// timestamps, actor, tenant and all local-only fields, including PIN data.
const fields = {
  'customer.upsert': 'id name phone phone2 email city address notes',
  'customer.delete': 'id',
  'product.upsert': 'id name sku barcode category brand frame_type frame_color cost_price sale_price initial',
  'stock.adjust': 'movement_id product_id qty type ref_no note',
  'metadata.upsert': 'table id name sort_order',
  'metadata.delete': 'table id',
  'metadata.reorder': 'table ids',
  'supplier.upsert': 'id name phone email address',
  'supplier.delete': 'id',
  'note.upsert': 'id body user_id',
  'note.delete': 'id',
  'setting.set': 'id key value',
  'store.update': 'allow_negative_stock time_zone',
  'purchase.upsert': 'id supplier_id total_amount amount_paid purchase_date items',
  'purchase.delete': 'id',
  'purchase.payment.add': 'id purchase_id amount paid_at note',
  'purchase.payment.delete': 'id',
  'purchase.receive': 'purchase_id lines cost_after',
  'sale.create': 'id invoice_no idempotency_key customer_id kind total_amount discount net_amount amount_paid payment_method delivery_date doctor_name lab_status rx_image_path frame_image_path renumbered_from items exams payments',
  'sale.recheckout': 'sale_id customer_id total_amount discount net_amount payment_method delivery_date doctor_name lab_status rx_image_path frame_image_path items exams movements payments expect',
  'sale.header': 'sale_id doctor_name delivery_date rx_image_path frame_image_path lab_status',
  'sale.exams': 'sale_id exams',
  'sale.lab_status': 'sale_id status',
  'payment.collect': 'sale_id lines expect',
  'sale.refund': 'sale_id row note expect',
  'sale.void': 'sale_id reason refunds restock expect',
  'shift.close': 'id from_at to_at counted_cash expected_cash expected_by_tender expected_total variance order_count prescription_count void_count refund_total lab_delivered note',
  'staff.create': 'id username full_name role_id is_active',
  'staff.set_access': 'user_id role_id active via_command',
  'staff.update_profile': 'user_id full_name',
  'role.create': 'id name',
  'role.set_permission': 'id role_id code granted',
  'user.set_permission': 'id user_id code allow',
  'session.start': 'sid user_id',
  'session.end': 'sid user_id reason',
  'credential.set': 'user_id by kind',
  'auth.lockout': 'user_id failures until',
  'clock.reset': 'from to',
  'noop': 'skipped reason by',
} satisfies Record<Kind, string>

export function uuid(id: string) {
  if (typeof id !== 'string' || !/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/.test(id)) {
    throw new Error('Invalid register identifier')
  }
  return id
}

export const MAX_PAYLOAD_BYTES = 128 * 1024
export class OversizedPayload extends Error {
  constructor() { super('Register payload exceeds 128 KB') }
}

const moneyFields = new Set([
  'total_amount', 'discount', 'net_amount', 'amount_paid', 'sale_price', 'cost_price',
  'amount', 'unit_price', 'total_price', 'unit_cost', 'total_cost',
])
const closingFields = new Set(['counted_cash', 'expected_cash', 'expected_total', 'variance', 'refund_total'])

export function validateOperation(op: Operation) {
  uuid(op.a)
  uuid(op.i)
  if (op.sid != null) uuid(op.sid)
  const allowed = fields[op.k].split(' ')
  for (const key of Object.keys(op.p)) {
    if (!allowed.includes(key)) throw new Error('Unexpected field for ' + op.k + ': ' + key)
  }
  // Write exactly the JSON form that will reach ingest. Fail closed for
  // non-serializable amounts and identifiers outside the server's range.
  const json = JSON.stringify(op.p, function (key, value) {
    if (value == null) return value
    if (typeof value === 'number' && !Number.isFinite(value)) throw new Error('Invalid numeric value')
    // Keys in this object are historic tender names, not field names.
    if (op.k === 'shift.close' && this === op.p.expected_by_tender) return value
    if ((moneyFields.has(key) && Math.abs(value) >= 1e8) ||
        (closingFields.has(key) && Math.abs(value) >= 1e10)) throw new Error('Amount exceeds database range')
    if (typeof value === 'string' && value.includes('\u0000')) throw new Error('Invalid text')
    if (key === 'id' || key.endsWith('_id') || ['idempotency_key', 'sid', 'via_command', 'by'].includes(key)) uuid(value)
    if (key === 'qty' && (!Number.isInteger(value) || Math.abs(value) > 999999999)) throw new Error('Invalid quantity')
    if (/^(?:password|password_hash|pin|verifier|salt|token|credentials)$/i.test(key)) throw new Error('Secret in operation')
    return value
  })
  if (new TextEncoder().encode(json).length > MAX_PAYLOAD_BYTES) throw new OversizedPayload()
  op.p = JSON.parse(json)
}
