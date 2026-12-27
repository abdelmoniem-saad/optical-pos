import type { Backend } from '../types'
import { supabase } from '../../../lib/supabase'

// Private Supabase bucket. Store paths in orders, never shareable URLs.
const BUCKET = 'prescriptions'

/** Upload a prescription image and return its storage path. */
export async function uploadPrescriptionImage(file: File): Promise<string> {
  const ext = (file.name.split('.').pop() || 'jpg').toLowerCase()
  const { data: storeId, error: storeError } = await supabase.rpc('auth_store_id')
  if (storeError || !storeId) throw new Error('no-store')
  const path = `store/${storeId}/${crypto.randomUUID()}.${ext.replace(/[^a-z0-9]/g, '') || 'jpg'}`
  const { error } = await supabase.storage.from(BUCKET).upload(path, file, {
    cacheControl: '3600',
    upsert: false,
  })
  if (error) throw error
  return path
}

/** Per-request user authorization, including for pre-existing order paths. */
export async function readPhoto(path: string, signal?: AbortSignal): Promise<Blob> {
  const { data, error } = await supabase.storage.from(BUCKET).download(path, {}, { signal, cache: 'no-store' })
  if (error) throw error
  return data
}

/** Downscale a camera/mobile photo so uploads stay light (max edge ~1600px). */
async function downscaleImage(file: File, max = 1600): Promise<File> {
  try {
    const img = await createImageBitmap(file)
    const scale = Math.min(1, max / Math.max(img.width, img.height))
    if (scale >= 1) return file
    const canvas = document.createElement('canvas')
    canvas.width = Math.round(img.width * scale)
    canvas.height = Math.round(img.height * scale)
    canvas.getContext('2d')?.drawImage(img, 0, 0, canvas.width, canvas.height)
    const blob: Blob = await new Promise((resolve, reject) =>
      canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('toBlob failed'))), 'image/jpeg', 0.82),
    )
    return new File([blob], file.name.replace(/\.\w+$/, '') + '.jpg', { type: 'image/jpeg' })
  } catch {
    return file // fall back to the original file if the browser can't decode
  }
}

/**
 * Upload one of an order's photos (prescriptions paper or frame picture) and
 * return its storage path. Every file lives under the STORE's folder
 * (`store/<store_id>/orders/...`) - the tenancy boundary enforced by the
 * storage policies. Images are downscaled client-side first.
 */
export async function uploadOrderImage(
  file: File,
  invoiceNo: string,
  slot: 'rx' | 'frame',
  storeId: string | null | undefined,
): Promise<string> {
  if (!storeId) throw new Error('no-store')
  const safe = invoiceNo.replace(/[^\w-]/g, '') || 'order'
  const compressed = await downscaleImage(file)
  const ext = (compressed.name.split('.').pop() || 'jpg').toLowerCase()
  const path = `store/${storeId}/orders/${safe}-${slot}-${Date.now().toString(36)}.${ext}`
  const { error } = await supabase.storage.from(BUCKET).upload(path, compressed, {
    cacheControl: '3600',
    upsert: false,
  })
  if (error) throw error
  return path
}

/** Remove a previously uploaded order image (used when replacing). */
export async function removeOrderImage(path: string): Promise<void> {
  const { error } = await supabase.storage.from(BUCKET).remove([path])
  if (error) throw error
}

/**
 * Find mobile-uploaded photos for an invoice that were stored BEFORE the sale
 * row existed (pre-checkout QR flow uploads to storage only, keyed by the
 * invoice number). Checkout adopts them into the sales columns.
 */
export async function findOrderImages(
  storeId: string,
  invoiceNo: string,
): Promise<{ rx?: string; frame?: string }> {
  const safe = invoiceNo.replace(/[^\w-]/g, '') || 'order'
  const dir = `store/${storeId}/orders`
  const { data, error } = await supabase.storage
    .from(BUCKET)
    .list(dir, { limit: 30, search: `${safe}-` })
  if (error || !data) return {}
  const bySlot = (slot: 'rx' | 'frame'): string | undefined => {
    const files = data
      .filter((f) => f.name.includes(`${safe}-${slot}-`))
      .map((f) => f.name)
      .sort()
    const last = files[files.length - 1]
    return last ? `${dir}/${last}` : undefined
  }
  return { rx: bySlot('rx'), frame: bySlot('frame') }
}

export const storage: Backend['storage'] = {
  uploadPrescriptionImage, readPhoto, uploadOrderImage, removeOrderImage, findOrderImages,
}
