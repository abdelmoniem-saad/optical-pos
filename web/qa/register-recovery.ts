// Runs only from scripts/test-register-recovery.mjs on a random loopback
// origin. The export pages are synthetic. Storage, commits and recovery use
// the real register modules. No browser profile or OS folder is shared.
import { accessFolder, makeBackup, readBackup, writeBackup, type Folder } from '../src/lib/register/backup'
import { commit } from '../src/lib/register/commit'
import { MIRROR, openRegister, type RegisterDB } from '../src/lib/register/db'
import { startSession } from '../src/lib/register/pins'
import { CATALOG, DAY } from '../src/lib/register/protocol'
import { prepare, type Gateway, type Rpc } from '../src/lib/register/provision'
import { activate, importPlan } from '../src/lib/register/recovery'

const assert = (ok: unknown, message: string) => { if (!ok) throw new Error(message) }
const id = () => crypto.randomUUID()
const pin = '362875'
const invoice = (n: number) => String(n).padStart(6, '0')
const total = 20_000
const customers = 5_000
const products = 2_000
const metrics: Record<string, number> = {}
let peak = 0
function sample() {
  const heap = (performance as Performance & { memory?: { usedJSHeapSize: number } }).memory
  if (heap) peak = Math.max(peak, heap.usedJSHeapSize)
}
async function measure<T>(label: string, task: () => Promise<T>) {
  const start = performance.now()
  const result = await task()
  metrics[label + 'Ms'] = Math.round(performance.now() - start)
  sample()
  return result
}

// Allocate only one source page at a time. The importer keeps the assembled
// mirror, just as it does on a PC claiming an existing online shop.
function syntheticShop(): Gateway {
  const store_id = id(), owner = id(), role_id = id()
  const uid = (type: number, n: number) => '1000000' + type + '-0000-4000-8000-' + String(n).padStart(12, '0')
  const counts: Record<string, number> = {
    stores: 1, users: 1, roles: 1, customers, inventory: products, sales: total,
    sale_items: total, sale_payments: total, stock_movements: total, order_examinations: total,
  }
  const tables = [...MIRROR.filter(t => t !== 'note_seen' && t !== 'prescriptions'),
    'stores', 'store_licenses', 'invoice_counter']
  function row(table: string, n: number) {
    const sale_id = uid(3, n), product_id = uid(2, n % products)
    const date = new Date(Date.UTC(2024, 0, 1) + n * 2700000).toISOString()
    const base = { id: id(), store_id, created_at: date }
    switch (table) {
      case 'stores': return { id: store_id, name: 'Recovery QA', owner_uid: owner, register_only: true, time_zone: 'Africa/Cairo' }
      case 'users': return { ...base, id: owner, role_id, username: 'qa', is_active: true }
      case 'roles': return { ...base, id: role_id, name: 'Admin' }
      case 'customers': return { ...base, id: uid(1, n), name: 'Test customer ' + n, phone: 'test-' + n }
      case 'inventory': return { ...base, id: uid(2, n), name: 'Test frame ' + n, sku: 'TEST' + n,
        category: 'Frame', stock_qty: 10, sale_price: 120.25, cost_price: 60 }
      case 'sales': return { ...base, id: sale_id, customer_id: uid(1, n % customers), invoice_no: invoice(n + 1),
        idempotency_key: id(), order_date: date, total_amount: 120.25, net_amount: 120.25, discount: 0, lab_status: 'Delivered' }
      case 'sale_items': return { ...base, sale_id, product_id, qty: 1, unit_price: 120.25 }
      case 'sale_payments': return { ...base, sale_id, amount: 120.25, method: 'cash', paid_at: date }
      case 'stock_movements': return { ...base, product_id, qty: -1, ref_no: invoice(n + 1) }
      case 'order_examinations': return { ...base, sale_id, exam_type: 'Distance', right_sph: -1 }
      default: throw new Error('Unknown test table ' + table)
    }
  }
  const rpc = (async (name: string, args: Record<string, unknown> = {}) => {
    if (name === 'register_ping') return { current: true, epoch: 1, acked_seq: 0, min_protocol: 1,
      catalog: CATALOG, server_now: new Date().toISOString(), license: { state: 'active' } }
    if (name === 'register_export_heads') return tables.map(table_name => ({
      table_name, row_count: counts[table_name] ?? 0, bytes: (counts[table_name] ?? 0) * 250 }))
    if (name !== 'register_export') throw new Error(name)
    const table = String(args.p_table)
    const start = Number(args.p_after), count = counts[table] ?? 0
    const end = Math.min(count, start + Number(args.p_limit))
    const rows = Array.from({ length: end - start }, (_, i) => row(table, i + start))
    return { table, rows, after: String(end), more: end < count }
  }) as Rpc
  return { owner, storeId: store_id, epoch: 0, ownerRpc: rpc, register: (_c, run) => run(rpc),
    claim: async () => ({ lastSeq: 0, maxInvoice: total, until: new Date(Date.now() + DAY).toISOString(),
      credential: { uid: id(), storeId: store_id, epoch: 1, email: 'fake@example.invalid', password: 'forbidden-test-value' } }) }
}

async function populate(db: RegisterDB) {
  const shop = syntheticShop()
  const plan = await prepare(db, shop, 'setup', 0, async () => {})
  await importPlan(db, plan, { expected: 0 }, { [shop.owner]: pin })
  await activate(db, async () => {})
  const session = await startSession(db, shop.owner, pin)
  const product_id = (await db.getAllKeys('inventory', undefined, 1))[0] as string
  const customer_id = (await db.getAllKeys('customers', undefined, 1))[0] as string
  const invoice_no = invoice(total + 1)
  const path = 'store/' + shop.storeId + '/orders/' + invoice_no + '-rx-abcdefghijklmnop.jpg'
  const canvas = document.createElement('canvas')
  const full = await new Promise<Blob>(resolve => canvas.toBlob(b => resolve(b!), 'image/jpeg'))
  await db.add('images', { path, status: 'draft', full, thumb: full, createdAt: Date.now() })
  await commit(db, session, 'sale.create', { invoice_no, idempotency_key: id(), customer_id, rx_image_path: path,
    exams: [{ exam_type: 'Distance' }], net_amount: 120.25, items: [{ product_id, qty: 1, unit_price: 120.25 }],
    payments: [{ method: 'cash', amount: 50 }, { method: 'card', amount: 30 }] })
}

async function verify(db: RegisterDB) {
  assert(await db.count('customers') === customers && await db.count('inventory') === products, 'Customer or stock count')
  assert(await db.count('sales') === total + 1 && await db.count('sale_payments') === total + 2, 'Invoice or payment count')
  const sale = await db.getFromIndex('sales', 'invoice_no', invoice(total + 1))
  const payments = await db.getAllFromIndex('sale_payments', 'sale_id', sale.id)
  const items = await db.getAllFromIndex('sale_items', 'sale_id', sale.id)
  assert(payments.length === 2 && payments.reduce((n, p) => n + p.amount, 0) === 80, 'Split tender')
  assert(sale.net_amount === 120.25 && (await db.get('inventory', items[0].product_id)).stock_qty === 9, 'Money or stock')
  const photo = await db.get('images', sale.rx_image_path)
  assert(photo.status === 'pending' && photo.full.size > 0 && photo.full.type === 'image/jpeg', 'Missing pending photo')
  assert((await db.getAll('outbox')).filter(op => op.k === 'sale.create').length === 1, 'Pending sale count')
}

async function rotate(db: RegisterDB) {
  const root = await navigator.storage.getDirectory()
  const folder = await root.getDirectoryHandle('test-only', { create: true }) as Folder
  await db.put('meta', folder, 'backupFolder')
  const file = await makeBackup(db)
  assert(!file.json.includes('forbidden-test-value'), 'Register credential in backup')
  metrics.backupBytes = new Blob([file.json]).size
  const old = (n: number) => file.prefix + '20230101-0800-s' + n + '.json'
  const protectedNames = ['unrelated.txt', file.prefix + 'notes.json', 'lensy-archive-' + file.name.slice(6),
    'lensy-other-20220101-0800-s1.json']
  const previous = Array.from({ length: 32 }, (_, i) => old(i + 1))
  for (const name of [...previous, ...protectedNames]) await folder.getFileHandle(name, { create: true })
  await writeBackup(folder, file)
  await writeBackup(folder, file)
  const names = new Set<string>()
  for await (const name of folder.keys()) names.add(name)
  assert(names.size === 30 + protectedNames.length && names.has(file.name) &&
    protectedNames.every(name => names.has(name)) && previous.every((name, i) => names.has(name) === (i >= 3)),
  'Rotation removed the wrong files')
  await db.put('meta', file.name, 'testFile')
  metrics.dailyFiles = names.size - protectedNames.length
}

async function main() {
  const phase = document.documentElement.dataset.phase
  assert(location.hostname === '127.0.0.1', 'Local rehearsal only')
  const db = await openRegister('recovery-qa')
  const timer = setInterval(sample, 100)
  try {
    if (phase === 'create') {
      assert(!await db.get('meta', 'store'), 'Expected a fresh test profile')
      await measure('setup', () => populate(db))
      await verify(db)
      await measure('backupAndRotate', () => rotate(db))
    } else if (phase === 'restart') {
      await verify(db)
      const folder = await accessFolder(await db.get('meta', 'backupFolder'))
      if (!folder) throw new Error('Folder lost after Chrome restart')
      const handle = await folder.getFileHandle(await db.get('meta', 'testFile'))
      const file = await handle.getFile()
      assert((await fetch('backup', { method: 'POST', body: file })).ok, 'Backup transfer')
      metrics.reopenedBytes = file.size
    } else if (phase === 'restore') {
      assert(!await db.get('meta', 'store'), 'Spare profile must be blank')
      const archive = await measure('read', async () => readBackup(await (await fetch('backup')).text()))
      const actor = archive.store.owner_uid
      await measure('restore', () => importPlan(db, { mode: 'file', archive, expected: 0, maxInvoice: 0,
        lastSeq: archive.ackedSeq }, { expected: 0 }, { [actor]: pin }))
      assert(!await db.get('meta', 'registerCredential') && !await db.get('meta', 'backupFolder'), 'Leaked device state')
      assert((await db.get('meta', 'sync')).state === 'reclaim_required', 'Spare connected without owner approval')
      await startSession(db, actor, pin)
      await verify(db)
      metrics.sales = await db.count('sales')
      metrics.payments = await db.count('sale_payments')
    } else throw new Error('Unknown test phase')
    sample()
    metrics.sampledPeakHeapMiB = Math.round(peak / 1048576)
    return metrics
  } finally { clearInterval(timer); db.close() }
}

void main().catch(e => ({ error: String(e) })).then(report =>
  fetch('result', { method: 'POST', body: JSON.stringify(report) }))
