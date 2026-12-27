// @vitest-environment jsdom
// Run with qa/vite.config.ts to exercise the real entry point and @backend
// against the same in-memory data as the visual fixture.
import { afterEach, expect, it, vi } from 'vitest'

afterEach(() => {
  vi.unstubAllGlobals()
  localStorage.clear()
})

it('stops before restoring the cloud cache when this origin belongs to the register', async () => {
  document.body.innerHTML = '<div id="root"></div>'
  localStorage.setItem('lensypos-device', 'register')
  const boot = vi.fn(() => ({}))
  vi.doMock('../src/cloudApp', boot)
  try {
    await import('../src/main')
    await vi.dynamicImportSettled()
    expect(document.querySelector('[role=alert]')?.textContent).toContain('Do not clear site data')
    expect(boot).not.toHaveBeenCalled()
  } finally {
    vi.doUnmock('../src/cloudApp')
    vi.resetModules()
  }
})

it('opens the seller lab and the POS through the cloud app without a network request', async () => {
  const fetch = vi.fn(() => { throw new Error('Unexpected request from visual fixture') })
  vi.stubGlobal('fetch', fetch)
  // The real app scrolls the main pane on route changes. jsdom has no layout.
  HTMLElement.prototype.scrollTo = vi.fn()
  document.body.innerHTML = '<div id="root"></div>'
  localStorage.setItem('lensy-lang', 'en')
  history.replaceState({}, '', '/lab?qaRole=seller')
  await import('../src/main')
  // Wait for the lazy app import itself before timing the DOM assertion.
  await vi.dynamicImportSettled()

  await vi.waitFor(() => {
    const status = document.querySelector<HTMLSelectElement>('select[aria-label="Lab Status: DEMO029"]')
    expect(status?.value).toBe('Ready')
    expect(status?.disabled).toBe(true)
  }, { timeout: 5000 })

  history.pushState({}, '', '/')
  window.dispatchEvent(new PopStateEvent('popstate'))
  await vi.dynamicImportSettled()
  await vi.waitFor(() => {
    expect(document.body.textContent).toContain('Select Product Category')
  }, { timeout: 5000 })
  expect(fetch).not.toHaveBeenCalled()
}, 30000)
