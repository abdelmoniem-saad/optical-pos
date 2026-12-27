// @vitest-environment jsdom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { OrderPhotoLink } from './OrderPhotoLink'
import { LanguageProvider } from '../i18n/LanguageContext'

const mock = vi.hoisted(() => ({
  uid: 'one' as string | null,
  download: vi.fn(),
  from: vi.fn(),
}))
vi.mock('../lib/auth', () => ({ useAuth: () => ({ user: mock.uid ? { id: mock.uid } : null }) }))
vi.mock('../lib/supabase', () => ({ supabase: { storage: { from: mock.from } } }))
vi.mock('@backend', async () => ({ backend: { storage: (await import('../data/backend/cloud/storage')).storage } }))

const jpeg = { data: new Blob(['sample'], { type: 'image/jpeg' }), error: null }
const create = vi.fn(() => 'blob:local-photo')
const revoke = vi.fn()
let host: HTMLElement
let root: Root
beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  vi.stubGlobal('URL', class extends URL {
    static createObjectURL = create
    static revokeObjectURL = revoke
  })
  localStorage.setItem('lensy-lang', 'en')
  vi.clearAllMocks()
  mock.uid = 'one'
  mock.from.mockReturnValue({ download: mock.download })
  mock.download.mockResolvedValue(jpeg)
  host = document.createElement('div')
  root = createRoot(host)
})
afterEach(() => {
  act(() => root.unmount())
  vi.unstubAllGlobals()
  localStorage.clear()
})
const show = (path = 'store/a/orders/1.jpg') => act(async () => {
  root.render(<LanguageProvider><OrderPhotoLink path={path}
    thumbnail={{ alt: 'Frame', className: 'photo' }}>View</OrderPhotoLink></LanguageProvider>)
})

it('uses one uncached authenticated download for link and thumbnail and revokes on logout', async () => {
  await show()
  expect(mock.from).toHaveBeenCalledWith('prescriptions')
  expect(mock.download).toHaveBeenCalledExactlyOnceWith('store/a/orders/1.jpg', {},
    { cache: 'no-store', signal: expect.any(AbortSignal) })
  expect(host.querySelector('a')?.href).toBe('blob:local-photo')
  expect(host.querySelector('img')?.src).toBe('blob:local-photo')
  mock.uid = null
  await show()
  expect(revoke).toHaveBeenCalledWith('blob:local-photo')
  expect(host.querySelector('a')).toBeNull()
  expect(mock.download).toHaveBeenCalledTimes(1)
})

it('drops a late response when switching accounts, even for the same path', async () => {
  let finish!: (value: typeof jpeg) => void
  mock.download.mockImplementationOnce(() => new Promise(resolve => { finish = resolve }))
  await show()
  mock.uid = 'two'
  mock.download.mockResolvedValueOnce({ data: null, error: { message: 'denied' } })
  await show()
  expect(mock.download.mock.calls[0][2].signal.aborted).toBe(true)
  await act(async () => finish(jpeg))
  expect(create).not.toHaveBeenCalled()
  expect(host.querySelector('a')).toBeNull()
  expect(host.textContent).toContain('Photo unavailable')
  await act(async () => host.querySelector('button')!.click())
  expect(host.querySelector('a')?.href).toBe('blob:local-photo')
})

it.each(['text/html', 'image/svg+xml'])('never offers an openable %s document', async type => {
  await show()
  mock.download.mockResolvedValueOnce({ data: new Blob(['document'], { type }), error: null })
  await show('store/a/old-attachment')
  expect(revoke).toHaveBeenCalledWith('blob:local-photo')
  expect(create).toHaveBeenCalledTimes(1)
  expect(host.querySelector('a')).toBeNull()
})
