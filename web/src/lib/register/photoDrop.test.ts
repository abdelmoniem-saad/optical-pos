import { afterEach, expect, it, vi } from 'vitest'
import { photoDrop } from '../../../../supabase/functions/register-photo-drop/handler'
import { cart, cashier, connect, fixture, id, owner, store } from './fixtures.test-support'
import { phonePhotos, processPhotos } from './photoDrop'
import { commit } from './commit'
import type { DropTransport } from './protocol'

afterEach(() => vi.unstubAllGlobals())

const ticket = id()
const invoice = '000001'
const t = { slot: 'rx' as const, invoice, target: id(), previous: null }
const path = 'drop/' + store.id + '/' + ticket + '.jpg'
const remote = { id: ticket, invoice_no: invoice, slot: 'rx', path, used_at: new Date().toISOString() }
const file = new Blob(['fixture'], { type: 'image/jpeg' })
const encode = async () => ({ full: file, thumb: file })
async function setup() {
  vi.stubGlobal('navigator', { onLine: true, locks: { request: (_: string, fn: () => Promise<void>) => fn() } })
  const db = await fixture()
  await db.put('meta', { storeId: store.id, epoch: 3 }, 'registerCredential')
  const phone = phonePhotos(db, () => owner, vi.fn())
  const api = {
    ticket: vi.fn(async () => ({ ticket, expires_at: new Date(Date.now() + 900000).toISOString() })),
    open: vi.fn(async () => [remote]),
    download: vi.fn(async () => file),
    finish: vi.fn(async () => {}),
  } satisfies DropTransport
  const request = await phone.begin(t)
  const run = () => processPhotos(db, api, store.id, encode)
  await run()
  expect(api.ticket).toHaveBeenCalledWith(invoice, 'rx')
  return { db, api, request, phone, run }
}

it('saves the photo before deleting the drop, survives a restart, retries cleanup and attaches once through checkout', async () => {
  const { db, api, request, phone, run } = await setup()
  expect((await phone.read(request, t)).ticket).toBe(ticket)
  let saved = 0
  api.finish.mockImplementationOnce(async () => { saved = await db.count('images'); throw new Error('offline') })
  await run()
  expect(saved).toBe(1)
  expect(await db.count('outbox')).toBe(0)
  expect(await db.count('sales')).toBe(0)
  const reloaded = phonePhotos(await connect(db.name), () => owner, vi.fn())
  expect(await reloaded.begin(t)).toBe(request)
  const { path: local } = await reloaded.read(request, t)
  expect(local).toMatch(/000001-rx-[a-z2-7]{16}\.jpg$/)
  expect(await db.get('images', local!)).toMatchObject({ status: 'draft' })
  await run()
  expect(api.download).toHaveBeenCalledTimes(1)
  expect(api.finish).toHaveBeenCalledTimes(2)
  expect(api.finish).toHaveBeenCalledWith(path, ticket)
  const save = vi.fn(async (p: string) => {
    await commit(db, owner, 'sale.create', { ...cart(), idempotency_key: t.target, rx_image_path: p })
  })
  await reloaded.attach(request, t, save)
  expect(await db.get('images', local!)).toMatchObject({ status: 'pending', ref_seq: 1 })
  await expect(phone.attach(request, t, save)).rejects.toThrow()
  expect(save).toHaveBeenCalledTimes(1)
  expect(await db.count('outbox')).toBe(1)
})

it('rejects unrelated tickets, actors, orders, slots, paths and a changed destination', async () => {
  const { db, api, request, phone, run } = await setup()
  await expect(phonePhotos(db, () => cashier, vi.fn()).read(request, t)).rejects.toThrow()
  await expect(phone.read(request, { ...t, target: id() })).rejects.toThrow()
  await expect(phone.read(request, { ...t, previous: 'new' })).rejects.toThrow()
  for (const bad of [{ slot: 'frame' }, { id: id() }, { path: 'store/' + store.id + '/orders/a.jpg' }, { invoice_no: '000002' }]) {
    api.open.mockResolvedValueOnce([{ ...remote, ...bad }])
    await run()
  }
  expect(api.download).not.toHaveBeenCalled()
  expect(api.finish).not.toHaveBeenCalled()
  api.download.mockRejectedValueOnce({ status: 404 })
  await run()
  expect(api.finish).not.toHaveBeenCalled()
  await run()
  expect(api.finish).toHaveBeenCalledTimes(1)
  expect((await phone.read(request, t)).path).toBeTruthy()
})

it('does not deliver a late upload to a reissued code or issue one on a revoked PC', async () => {
  const { db, api, request, phone, run } = await setup()
  const next = await phone.begin(t, request)
  expect(next).not.toBe(request)
  api.ticket.mockResolvedValueOnce({ ticket: id(), expires_at: new Date().toISOString() })
  await run()
  expect(await db.count('images')).toBe(0)
  expect((await phone.read(next, t)).path).toBeUndefined()
  expect(api.finish).toHaveBeenCalledWith(path, ticket)
  await db.put('meta', { state: 'reclaim_required' }, 'sync')
  await expect(phone.begin({ ...t, slot: 'frame' })).rejects.toThrow()
})

it('a retake discards the unconfirmed preview without editing the order', async () => {
  const { phone, request, run, db } = await setup()
  await run()
  expect((await phone.read(request, t)).path).toBeTruthy()
  const next = await phone.begin(t, request)
  expect(next).not.toBe(request)
  await expect(phone.read(request, t)).rejects.toThrow()
  expect(await db.count('images')).toBe(0)
  expect(await db.count('outbox')).toBe(0)
})

// A minimal JPEG marker sequence for checking the HTTP envelope. Chrome
// separately exercises full JPEG encoding and decoding.
const jpeg = new Uint8Array([255,216,255,192,0,11,8,0,1,0,1,1,1,17,0,255,218,0,8,1,1,0,0,63,0,0,255,217])
function post(body = jpeg, token: string = ticket, type = 'image/jpeg') {
  return new Request('https://example.test/drop', { method: 'POST',
    headers: { 'x-photo-ticket': token, 'content-type': type }, body })
}

it('rejects invalid input before consuming a ticket, including a streamed oversized body and excessive dimensions', async () => {
  const service = { consume: vi.fn(), upload: vi.fn() }
  const send = (req: Request) => photoDrop(req, service).then(r => r.status)
  const preflight = await photoDrop(new Request('https://example.test', { method: 'OPTIONS' }), service)
  expect(preflight.status).toBe(204)
  expect(preflight.headers.get('access-control-allow-headers')).toContain('apikey')
  expect(await send(new Request('https://example.test'))).toBe(405)
  expect(await send(post(jpeg, 'bad'))).toBe(400)
  expect(await send(post(jpeg, ticket, 'image/png'))).toBe(415)
  expect(await send(post(new Uint8Array(1024 * 1024 + 1)))).toBe(413)
  expect(await send(post(new Uint8Array([255,216,255,217])))).toBe(415)
  expect(await send(post(jpeg.with(7, 15)))).toBe(415)
  expect(service.consume).not.toHaveBeenCalled()
  expect(service.upload).not.toHaveBeenCalled()
})

it('only uploads once to the exact server path and exposes no identifiers or backend errors', async () => {
  const service = { consume: vi.fn().mockResolvedValueOnce({ store_id: store.id, path }).mockResolvedValueOnce(null)
    .mockResolvedValueOnce({ store_id: id(), path }).mockResolvedValueOnce({ store_id: store.id, path }), upload: vi.fn() }
  const sent = await photoDrop(post(), service)
  expect(sent.status).toBe(204)
  expect(sent.headers.get('Cache-Control')).toBe('no-store')
  expect(service.consume).toHaveBeenCalledWith(ticket)
  expect(service.upload).toHaveBeenCalledWith(path, jpeg)
  expect((await photoDrop(post(), service)).status).toBe(410)
  expect((await photoDrop(post(), service)).status).toBe(503)
  expect(service.upload).toHaveBeenCalledTimes(1)
  service.upload.mockRejectedValue(new Error(path))
  const result = await photoDrop(post(), service)
  expect(result.status).toBe(503)
  expect(await result.text()).toBe('')
})
