import { connectRegister } from './data/backend/local/index'
import { appName } from './lib/appName'
import { openRegister } from './lib/register/db'
import { pruneDrafts } from './lib/register/drafts'
import './index.css'

export async function boot(marker: string | null) {
  if ((marker && marker !== 'register' && marker !== 'local') ||
      localStorage.getItem('lensy-query-cache') || localStorage.getItem('lensy-checkout-journal')) {
    throw new Error('This address belongs to the web app. Open the dedicated register address.')
  }
  if (!navigator.locks || !crypto.subtle) throw new Error('Use Chrome on the secure register address.')
  document.title = appName + (import.meta.env.VITE_LENSY_STAGING === 'true' ? ' Register TEST' : ' Register')
  const db = await openRegister()
  // Keep the chunk retry fuse on this PC, independent of auth and drafts.
  window.addEventListener('vite:preloadError', event => {
    event.preventDefault()
    console.error('Register chunk failed', (event as Event & { payload?: Error }).payload)
    void (async () => {
      const at = Date.now()
      if (at - (await db.get('meta', 'lastChunkRetry') ?? 0) < 30_000) {
        throw new Error('Update needed. Reopen the register. Do not clear site data.')
      }
      await db.put('meta', at, 'lastChunkRetry')
      await device.drafts.flush()
      location.reload()
    })().catch(e => {
      const root = document.getElementById('root')!
      root.setAttribute('role', 'alert')
      root.textContent = e.message
    })
  })
  const device = connectRegister(db)
  const registration = await db.get('meta', 'register')
  const ready = !!(await db.get('meta', 'store'))?.id && !!(registration?.epoch || registration?.auditEpoch) &&
    !await db.getKey('meta', 'pendingActivation')
  if (ready) {
    await device.refreshClock()
    await pruneDrafts(db, Date.now())
  }
  const { renderRegister } = await import('./registerApp')
  renderRegister(ready)
}
