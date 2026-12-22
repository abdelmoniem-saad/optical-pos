import type { Backend } from '../types'
import type { Local } from './session'

function suffix() {
  const alphabet = 'abcdefghijklmnopqrstuvwxyz234567'
  return Array.from(crypto.getRandomValues(new Uint8Array(16)), n => alphabet[n & 31]).join('')
}

async function jpeg(file: File) {
  const image = await createImageBitmap(file)
  try {
    const encode = (edge: number) => {
      const scale = Math.min(1, edge / Math.max(image.width, image.height))
      const canvas = document.createElement('canvas')
      canvas.width = Math.max(1, Math.round(image.width * scale))
      canvas.height = Math.max(1, Math.round(image.height * scale))
      const ctx = canvas.getContext('2d')
      if (!ctx) throw new Error('Image unavailable')
      ctx.drawImage(image, 0, 0, canvas.width, canvas.height)
      return new Promise<Blob>((resolve, reject) =>
        canvas.toBlob(blob => blob ? resolve(blob) : reject(new Error('Photo compression failed')), 'image/jpeg', 0.82))
    }
    return { full: await encode(1600), thumb: await encode(320) }
  } finally { image.close() }
}

export function photos(local: Local) {
  const { db, session } = local
  const urls = new Map<string, string>()
  local.auth.onChange(value => {
    if (value) return
    for (const url of urls.values()) URL.revokeObjectURL(url)
    urls.clear()
  })
  async function cache(path: string) {
    const actor = session()
    if (urls.has(path)) return
    const image = await db.get('images', path)
    const blob = image?.full ?? image?.thumb ?? image?.blob
    if (blob && actor === session() && !urls.has(path)) urls.set(path, URL.createObjectURL(blob))
  }
  const storage: Backend['storage'] = {
    async uploadOrderImage(file, invoiceNo, slot, storeId) {
      const actor = session()
      if (!storeId || (await db.get('meta', 'store')).id !== storeId) throw new Error('Incorrect store')
      const safe = invoiceNo.replace(/[^\w-]/g, '') || 'order'
      const path = 'store/' + storeId + '/orders/' + safe + '-' + slot + '-' + suffix() + '.jpg'
      const images = await jpeg(file)
      if (session() !== actor) throw new Error('Register locked')
      await db.add('images', { path, status: 'draft', ...images, createdAt: Date.now() })
      await cache(path)
      return path
    },
    async uploadPrescriptionImage(file) {
      return storage.uploadOrderImage(file, 'order', 'rx', (await db.get('meta', 'store')).id)
    },
    prescriptionImageUrl(path) { return urls.get(path) ?? '' },
    async removeOrderImage() { /* Only the draft/retention sweeps remove files. */ },
    async findOrderImages() { return {} },
  }
  return { storage, cache }
}
