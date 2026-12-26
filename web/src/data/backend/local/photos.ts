import type { Backend } from '../types'
import type { Local } from './session'
import { compressPhoto } from '../../../lib/orderPhoto'
import { photoPath } from '../../../lib/register/photoDrop'

export function photos(local: Local) {
  const { db, session } = local
  const storage: Backend['storage'] = {
    async uploadOrderImage(file, invoiceNo, slot, storeId) {
      const actor = session()
      if (!storeId || (await db.get('meta', 'store')).id !== storeId) throw new Error('Incorrect store')
      const path = photoPath(storeId, invoiceNo, slot)
      const images = await compressPhoto(file, slot, 'capture')
      if (session() !== actor) throw new Error('Register locked')
      await db.add('images', { path, status: 'draft', ...images, createdAt: Date.now() })
      return path
    },
    async uploadPrescriptionImage(file) {
      return storage.uploadOrderImage(file, 'order', 'rx', (await db.get('meta', 'store')).id)
    },
    async readPhoto(path) {
      const actor = session()
      const image = await db.get('images', path)
      const blob = image?.full ?? image?.thumb ?? image?.blob
      if (!blob || actor !== session()) throw new Error('Photo unavailable')
      return blob
    },
    async removeOrderImage() { /* Only the draft/retention sweeps remove files. */ },
    async findOrderImages() { return {} },
  }
  return storage
}
