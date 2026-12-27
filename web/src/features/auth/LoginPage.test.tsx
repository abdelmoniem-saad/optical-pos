// @vitest-environment jsdom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { MemoryRouter } from 'react-router-dom'
import { expect, it, vi } from 'vitest'
import { LanguageProvider } from '../../i18n/LanguageContext'
import { SalesLoadError } from '../../components/SalesLoadError'
import { LoginPage } from './LoginPage'

const signIn = vi.hoisted(() => vi.fn())
vi.mock('../../lib/auth', () => ({ useAuth: () => ({ signIn }) }))

it('reads autofilled credentials exactly and explains the register PIN on a rejected online login', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  vi.stubEnv('VITE_LENSY_STAGING', 'true')
  const el = document.createElement('div')
  const root = createRoot(el)
  localStorage.setItem('lensy-lang', 'en')
  try {
    act(() => root.render(<MemoryRouter><LanguageProvider><LoginPage/></LanguageProvider></MemoryRouter>))
    expect(el.textContent).toContain('Show test login')
    expect(el.textContent).toContain('original test shop only')
    expect(el.textContent).toContain('online password created for that shop')
    el.querySelector<HTMLInputElement>('[name=username]')!.value = ' owner '
    const password = el.querySelector<HTMLInputElement>('[name=password]')!
    password.value = ' example only '
    act(() => el.querySelector<HTMLButtonElement>('[aria-controls=web-password]')!.click())
    expect(password.type).toBe('text')
    signIn.mockRejectedValueOnce({ code: 'invalid_credentials' })
    await act(async () => el.querySelector('form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })))
    expect(signIn).toHaveBeenCalledExactlyOnceWith('owner', ' example only ')
    expect(password.type).toBe('password')
    expect(el.querySelector('[role=alert]')?.textContent).toContain('register PIN')
  } finally {
    act(() => root.unmount())
    localStorage.clear()
    vi.unstubAllEnvs()
    vi.unstubAllGlobals()
  }
})

it('offers retry for a structured sales error without printing internal details', () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  const el = document.createElement('div')
  const root = createRoot(el)
  const retry = vi.fn()
  try {
    act(() => root.render(<LanguageProvider>
      <SalesLoadError error={{ message: 'Internal details', code: 'PGRST201' }} busy={false} retry={retry}/>
    </LanguageProvider>))
    expect(el.textContent).toContain('PGRST201')
    expect(el.textContent).not.toMatch(/Internal details|\[object Object\]/)
    act(() => el.querySelector('button')!.click())
    expect(retry).toHaveBeenCalledOnce()
  } finally {
    act(() => root.unmount())
    localStorage.clear()
    vi.unstubAllGlobals()
  }
})
