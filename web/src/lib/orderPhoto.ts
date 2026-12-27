export type PhotoSlot = 'rx' | 'frame'

export async function compressPhoto(file: Blob, slot: PhotoSlot, mode: 'capture' | 'phone' | 'received') {
  const image = await createImageBitmap(file)
  try {
    const encode = (edge: number, quality: number) => {
      const scale = Math.min(1, edge / Math.max(image.width, image.height))
      const canvas = document.createElement('canvas')
      canvas.width = Math.max(1, Math.round(image.width * scale))
      canvas.height = Math.max(1, Math.round(image.height * scale))
      const ctx = canvas.getContext('2d')
      if (!ctx) throw new Error('Image unavailable')
      ctx.fillStyle = 'white'
      ctx.fillRect(0, 0, canvas.width, canvas.height)
      ctx.drawImage(image, 0, 0, canvas.width, canvas.height)
      return new Promise<Blob>((resolve, reject) =>
        canvas.toBlob(blob => blob?.type === 'image/jpeg' ? resolve(blob) : reject(new Error('Photo compression failed')), 'image/jpeg', quality))
    }
    const rx = slot === 'rx'
    const full = mode === 'received' ? file : await encode(rx ? 1280 : 1024, rx ? 0.65 : 0.7)
    if (!full.size || full.size > 1024 * 1024) throw new Error('Photo size exceeded')
    return { full, thumb: mode === 'phone' ? undefined : await encode(320, 0.75) }
  } finally { image.close() }
}
