// The ticket is the only authority. Never take a store, filename or invoice
// from the phone. The service-only RPC consumes it in one conditional UPDATE.
type Storage = {
  consume(ticket: string): Promise<{ store_id: string; path: string } | null>
  upload(path: string, bytes: Uint8Array): Promise<void>
}

const limit = 1024 * 1024
const uuid = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/
const headers = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Allow-Headers': 'content-type, apikey, x-photo-ticket',
  'Cache-Control': 'no-store',
}
const reply = (status: number) => new Response(null, { status, headers })

// Canvas produces baseline or progressive JPEG. Check its frame size before
// storing untrusted bytes for the PC to decode, including for chunked uploads.
function validFrame(b: Uint8Array) {
  if (b[0] !== 255 || b[1] !== 216 || b.at(-2) !== 255 || b.at(-1) !== 217) return false
  let frame = false
  for (let i = 2; i + 4 < b.length;) {
    if (b[i++] !== 255) return false
    while (b[i] === 255) i++
    const marker = b[i++]
    const length = b[i] * 256 + b[i + 1]
    if (length < 2 || i + length >= b.length - 2) return false
    if (marker === 218) return frame && length >= 6
    if (marker === 192 || marker === 194) {
      if (frame || length < 11 || b[i + 2] !== 8) return false
      const h = b[i + 3] * 256 + b[i + 4], w = b[i + 5] * 256 + b[i + 6]
      if (!h || !w || Math.max(w, h) > 1280) return false
      frame = true
    } else if (marker !== 196 && marker !== 219 && marker !== 221 && marker < 224) return false
    i += length
  }
  return false
}

export async function photoDrop(req: Request, storage: Storage) {
  if (req.method === 'OPTIONS') return reply(204)
  if (req.method !== 'POST') return reply(405)
  const ticket = req.headers.get('x-photo-ticket') ?? ''
  if (!uuid.test(ticket)) return reply(400)
  if (req.headers.get('content-type') !== 'image/jpeg' || !req.body) return reply(415)
  if (Number(req.headers.get('content-length')) > limit) return reply(413)
  try {
    const reader = req.body.getReader()
    const bytes = new Uint8Array(limit)
    let offset = 0
    for (;;) {
      const { value, done } = await reader.read()
      if (done) break
      if (offset + value.length > limit) {
        await reader.cancel()
        return reply(413)
      }
      bytes.set(value, offset)
      offset += value.length
    }
    const jpeg = bytes.subarray(0, offset)
    if (!validFrame(jpeg)) return reply(415)
    const result = await storage.consume(ticket)
    if (!result) return reply(410)
    if (!uuid.test(result.store_id) || result.path !== 'drop/' + result.store_id + '/' + ticket + '.jpg') return reply(503)
    await storage.upload(result.path, jpeg)
    return reply(204)
  } catch {
    // A lost answer may mean the ticket is spent. Never echo storage or
    // database errors (they may contain paths or other identifying data).
    return reply(503)
  }
}
