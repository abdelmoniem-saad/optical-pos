import { atomic, type RegisterDB, type Tx } from '../db'
import { DRAFT_VERSION, type Draft } from '../drafts'

const validNumber = (n: number) => {
  if (!Number.isSafeInteger(n) || n < 1) throw new Error('Invalid invoice counter')
  return n
}

export async function raiseInvoiceFloor(tx: Tx, invoice: string) {
  if (!/^\d+$/.test(invoice)) return
  const meta = tx.objectStore('meta')
  const n = validNumber(Number(invoice) + 1)
  if (n > await meta.get('invoiceNext')) await meta.put(n, 'invoiceNext')
}

/** Setup/import only. Never scan the full sales table while entering the cart. */
export function seedInvoices(db: RegisterDB, exportedNext: number, restore = false) {
  return atomic(db, ['meta', 'sales'], async tx => {
    const meta = tx.objectStore('meta')
    let floor = Math.max(validNumber(exportedNext), await meta.get('invoiceNext'))
    for (let c = await tx.objectStore('sales').index('invoice_no').openKeyCursor(); c; c = await c.continue()) {
      if (/^\d+$/.test(String(c.key))) floor = Math.max(floor, Number(c.key) + 1)
    }
    const next = validNumber(floor + (restore ? 1000 : 0))
    await meta.put(next, 'invoiceNext')
    return next
  })
}

async function allocate(tx: Tx) {
  const meta = tx.objectStore('meta')
  let n = validNumber(await meta.get('invoiceNext'))
  const invoices = tx.objectStore('sales').index('invoice_no')
  let invoice: string
  do { invoice = String(n++).padStart(6, '0') } while (await invoices.getKey(invoice))
  await meta.put(validNumber(n), 'invoiceNext')
  return invoice
}

export function reserveInvoice(db: RegisterDB, userId: string, previous = '') {
  return atomic(db, ['meta', 'sales', 'drafts'], async tx => {
    const drafts = tx.objectStore('drafts')
    const draft: Draft | undefined = await drafts.get(userId)
    if (draft && draft.draftVersion !== DRAFT_VERSION) throw new Error('Update required to edit this draft')
    const free = previous && !(await tx.objectStore('sales').index('invoice_no').getKey(previous))
    const invoiceNo = free ? previous : await allocate(tx)
    const clock = await tx.objectStore('meta').get('clock')
    await drafts.put({
      draftVersion: DRAFT_VERSION, idempotencyKey: null, state: null, photoPaths: [],
      ...draft, userId, invoiceNo, updatedAt: Date.now() + clock.offsetMs,
    })
    return invoiceNo
  })
}

export async function checkoutNumber(tx: Tx, previous: string, paths: (string | null)[]) {
  const taken = previous && await tx.objectStore('sales').index('invoice_no').getKey(previous)
  const invoice = !previous || taken ? await allocate(tx) : previous
  const images = tx.objectStore('images')
  const renamed = new Map<string, string>()
  for (const path of new Set(paths)) {
    if (!path) continue
    // Cart re-entry may already have replaced a colliding number. Keep
    // photos local until Finish, then rewrite the draft filename once.
    const source = path.match(/\/(\d+)-(?=rx-|frame-)/)?.[1] ?? (taken ? previous : '')
    if (!source || source === invoice) continue
    const image = await images.get(path)
    if (image?.status !== 'draft') continue
    const name = path.replace('/' + source + '-', '/' + invoice + '-')
    if (name === path) continue
    await images.add({ ...image, path: name })
    await images.delete(path)
    renamed.set(path, name)
  }
  return { invoice, renamed, ...(taken ? { renumbered_from: previous } : {}) }
}
