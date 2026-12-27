// @vitest-environment jsdom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { PlatformPage } from './PlatformPage'
import { LanguageProvider } from '../../i18n/LanguageContext'

const api = vi.hoisted(() => ({
  rpc: vi.fn(), from: vi.fn(), functions: { invoke: vi.fn() },
}))
vi.mock('../../lib/supabase', () => ({ supabase: api }))
vi.mock('../../lib/licensing', () => ({ useIsPlatformAdminQuery: () => ({ data: true }) }))
vi.mock('../../data/platformReports', () => ({ usePlatformReport: () => ({}) }))
vi.mock('../../data/storageCleanup', () => ({ useOrphanScan: () => ({}), useDeleteOrphans: () => ({}) }))

const fresh = vi.fn()
const client = new QueryClient()
const el = document.createElement('div')
let root: ReturnType<typeof createRoot>
const admin = { user: { id: 'admin', username: 'first', store_id: 'new-shop' }, role_granted: true }

beforeEach(async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  localStorage.setItem('lensy-lang', 'en')
  vi.resetAllMocks()
  fresh.mockResolvedValue({ data: { owner_uid: null, register_only: false } })
  api.functions.invoke.mockResolvedValue({ data: admin })
  api.rpc.mockResolvedValue({ error: null })
  api.from.mockImplementation((table: string) => ({
    insert: () => ({ select: () => ({ single: () => ({ data: { id: table === 'stores' ? 'new-shop' : 'role' } }) }) }),
    select: () => ({
      eq: () => ({ single: fresh }),
      order: () => ({ returns: () => ({ data: [] }) }),
      returns: () => ({ data: [{ id: 'permission' }] }),
    }),
  }))
  root = createRoot(el)
  await act(async () => root.render(<LanguageProvider><QueryClientProvider client={client}>
    <PlatformPage/>
  </QueryClientProvider></LanguageProvider>))
})

afterEach(() => {
  act(() => root.unmount())
  client.clear()
  localStorage.clear()
  vi.unstubAllGlobals()
})

const field = (name: string) => el.querySelector<HTMLInputElement>(`[placeholder="${name}"]`)!
async function submit(owner: boolean) {
  for (const [name, value] of [['Store name', 'Store'], ['Store admin username', 'first'], ['Store admin password', 'example-only']]) {
    const input = field(name)
    act(() => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, value)
      input.dispatchEvent(new Event('input', { bubbles: true }))
    })
  }
  if (owner) act(() => el.querySelector<HTMLInputElement>('[type=checkbox]')!.click())
  await act(async () => Array.from(el.querySelectorAll('button')).find(b => b.textContent === 'Create store')!.click())
}

it('assigns only the first admin created for the new store on explicit selection', async () => {
  await submit(true)
  expect(api.rpc).toHaveBeenCalledExactlyOnceWith('set_store_owner', { p_store: 'new-shop', p_uid: 'admin' })
  expect(el.textContent).toContain('Owner login ready')
  expect(el.querySelector('[role=status] bdi[dir=ltr]')?.textContent).toBe('new-shop')
  expect(field('Store admin password').value).toBe('')
})

it('keeps the full setup ID with the right shop even when names match in Arabic', async () => {
  const ids = ['12345678-90ab-4cde-8fab-1234567890ab', 'abcdefab-1234-4567-8910-111213141516']
  localStorage.setItem('lensy-lang', 'ar')
  await act(async () => {
    client.setQueryData(['platform-stores'], ids.map(id => ({ id, name: 'نظارات', owner_uid: 'owner' })))
    root.render(<LanguageProvider key="ar"><QueryClientProvider client={client}>
      <PlatformPage/>
    </QueryClientProvider></LanguageProvider>)
  })
  const rows = Array.from(el.querySelectorAll('li')).filter(row => row.textContent?.includes('نظارات'))
  expect(rows.map(row => row.querySelector('bdi[dir=ltr]')?.textContent)).toEqual(ids)
  expect(rows[0].textContent).toContain('معرّف المتجر')
})

it('leaves ordinary web shops unassigned by default', async () => {
  await submit(false)
  expect(api.rpc).not.toHaveBeenCalled()
  expect(el.textContent).toContain('Admin login ready')
})

it.each([
  ['owner', { owner_uid: 'other', register_only: false }],
  ['register', { owner_uid: null, register_only: true }],
  ['unverified store', null],
] as const)('does not override an existing %s', async (_, data) => {
  fresh.mockResolvedValue({ data })
  await submit(true)
  expect(api.rpc).not.toHaveBeenCalled()
  expect(el.querySelector('[role=alert]')?.textContent).toContain('Do not create it again')
})

it('rejects a cross-store response and avoids a second submission after a partial failure', async () => {
  api.functions.invoke.mockResolvedValue({ data: { ...admin, user: { ...admin.user, store_id: 'another' } } })
  await submit(true)
  expect(api.rpc).not.toHaveBeenCalled()
  expect(el.querySelector('[role=alert]')?.textContent).toContain('Could not verify')
  expect(field('Store name').value).toBe('')
})

it('reports an unconfirmed owner assignment without claiming success', async () => {
  api.rpc.mockResolvedValue({ error: { code: '42501' } })
  await submit(true)
  expect(el.querySelector('[role=alert]')?.textContent).toContain('Check the owner assignment')
  expect(el.textContent).not.toContain('Owner login ready')
})
