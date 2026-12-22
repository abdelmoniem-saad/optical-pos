import { atomic, type Tx, type RegisterDB } from './db'

export const DRAFT_VERSION = 1
export type Draft = {
  userId: string
  draftVersion: number
  invoiceNo: string
  idempotencyKey: string | null
  saleId?: string
  // Captured when opening an existing invoice, independent of clock changes.
  editRevision?: number
  state: unknown
  photoPaths: string[]
  updatedAt: number
}

export async function readDraft(db: RegisterDB, userId: string) {
  const draft: Draft | undefined = await db.get('drafts', userId)
  return draft && { draft, readOnly: draft.draftVersion !== DRAFT_VERSION }
}

export async function editRevision(db: RegisterDB, userId: string): Promise<number> {
  return (await db.get('meta', 'draftRevision:' + userId)) ?? 0
}

export function saveDraft(db: RegisterDB, draft: Draft) {
  return atomic(db, ['drafts', 'sales', 'meta'], async tx => {
    const drafts = tx.objectStore('drafts')
    const existing = await drafts.get(draft.userId)
    if (draft.draftVersion !== DRAFT_VERSION || (existing && existing.draftVersion !== DRAFT_VERSION)) {
      throw new Error('Update required to edit this draft')
    }
    if (existing && existing.updatedAt > draft.updatedAt) return
    // A late debounce must never resurrect a completed checkout.
    if (draft.idempotencyKey && await tx.objectStore('sales').index('idempotency_key').getKey(draft.idempotencyKey)) return
    if (draft.saleId) {
      const revision = await tx.objectStore('meta').get('draftRevision:' + draft.userId) ?? 0
      if ((draft.editRevision ?? 0) !== revision) return
    }
    await drafts.put(draft)
  }, 'relaxed')
}

/** One writer per wizard. Flush on lock or route change. */
export function draftWriter(db: RegisterDB, onError: (error: unknown) => void) {
  let timer: ReturnType<typeof setTimeout> | undefined
  let pending: Draft | undefined
  function cancel() {
    clearTimeout(timer)
    pending = undefined
  }
  async function flush() {
    const draft = pending
    cancel()
    if (draft) await saveDraft(db, draft)
  }
  return {
    schedule(draft: Draft) {
      cancel()
      pending = structuredClone(draft)
      timer = setTimeout(() => void flush().catch(onError), 300)
    },
    flush, cancel,
  }
}

export async function finishDraft(tx: Tx, userId: string, match: { saleId: string } | { idempotencyKey: string }) {
  const drafts = tx.objectStore('drafts')
  const draft: Draft | undefined = await drafts.get(userId)
  if ('saleId' in match && (!draft || draft.saleId === match.saleId)) {
    const meta = tx.objectStore('meta')
    const key = 'draftRevision:' + userId
    await meta.put(((await meta.get(key)) ?? 0) + 1, key)
  }
  if (!draft) return
  if ('saleId' in match ? draft.saleId === match.saleId : draft.idempotencyKey === match.idempotencyKey) {
    await drafts.delete(userId)
  }
}

export function pruneDrafts(db: RegisterDB, now: number) {
  return atomic(db, ['drafts', 'images'], async tx => {
    const all: Draft[] = await tx.objectStore('drafts').getAll()
    const expired = (d: Draft) => now - d.updatedAt > 30 * 86400000
    const kept = new Set(all.filter(d => !expired(d)).flatMap(d => d.photoPaths))
    const images = tx.objectStore('images')
    for (const d of all.filter(expired)) {
      for (const path of d.photoPaths) {
        if (!kept.has(path) && (await images.get(path))?.status === 'draft') await images.delete(path)
      }
      await tx.objectStore('drafts').delete(d.userId)
    }
  })
}
