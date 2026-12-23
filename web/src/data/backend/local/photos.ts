import type { Backend } from '../types'
import type { Local } from './session'
import { compressPhoto } from '../../../lib/orderPhoto'
import { photoPath } from '../../../lib/register/photoDrop'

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
      const path = photoPath(storeId, invoiceNo, slot)
      const images = await compressPhoto(file, slot, 'capture')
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
