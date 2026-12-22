import { cloudBootError, DEVICE_MARKER_KEY, reloadAfterDeploy } from './lib/cloudBoot'

let marker: string | null = null
try {
  marker = localStorage.getItem(DEVICE_MARKER_KEY)
} catch {
  // No readable device marker in this browser.
}

const error = cloudBootError(import.meta.env.VITE_DATA_MODE, marker)
if (error) {
  const root = document.getElementById('root')!
  root.setAttribute('role', 'alert')
  root.textContent = error
} else {
  window.addEventListener('vite:preloadError', reloadAfterDeploy)
  void import('./cloudApp')
}
