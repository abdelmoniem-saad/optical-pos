import { cloudBootError, DEVICE_MARKER_KEY, reloadAfterDeploy } from './lib/cloudBoot'

let marker: string | null = null
try {
  marker = localStorage.getItem(DEVICE_MARKER_KEY)
} catch {
  // No readable device marker in this browser.
}

const register = import.meta.env.VITE_DATA_MODE === 'register'
const error = register ? null : cloudBootError(import.meta.env.VITE_DATA_MODE, marker)
if (error) {
  const root = document.getElementById('root')!
  root.setAttribute('role', 'alert')
  root.textContent = error
} else if (register) {
  void import('./registerMain').then(m => m.boot(marker)).catch(err => {
    const root = document.getElementById('root')!
    root.setAttribute('role', 'alert')
    root.textContent = 'Cannot open the register. Do not clear site data. ' + err.message
  })
} else if (location.pathname === '/photo-drop') {
  void import('./features/mobile/photoDropMain')
} else {
  window.addEventListener('vite:preloadError', reloadAfterDeploy)
  void import('./cloudApp')
}
