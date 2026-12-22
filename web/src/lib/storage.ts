import { useEffect, useReducer } from 'react'
import { backend, device } from '@backend'

/** Resolve the blobs visible in this view before consuming their synchronous URLs. */
export function useOrderPhotos(paths: (string | null | undefined)[]) {
  const [, refresh] = useReducer(n => n + 1, 0)
  const key = device ? JSON.stringify(paths.filter(Boolean)) : '[]'
  useEffect(() => {
    if (!device || key === '[]') return
    let mounted = true
    void Promise.all((JSON.parse(key) as string[]).map(device.cache)).then(() => {
      if (mounted) refresh()
    }).catch(device.warn)
    return () => { mounted = false }
  }, [key])
}

export const {
  uploadPrescriptionImage, prescriptionImageUrl, uploadOrderImage, removeOrderImage, findOrderImages,
} = backend.storage
