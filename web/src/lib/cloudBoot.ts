// The marker belongs to this origin. A cloud deployment at the register
// address must stop before loading auth, restoring the queue or making calls.
export const DEVICE_MARKER_KEY = 'lensypos-device'

export function cloudBootError(mode: string | undefined, marker: string | null): string | null {
  if (mode !== undefined && mode !== 'cloud') {
    return 'Invalid LensyPOS build. Check VITE_DATA_MODE before deploying.'
  }
  if (marker === 'register' || marker === 'local') {
    return 'This computer is the shop register. Restore the register build at this address. Do not clear site data.'
  }
  return null
}

// If a deployment replaced a lazy chunk, try the current build once.
// Without a durable loop guard, let the original error surface.
export function reloadAfterDeploy(event: Event) {
  const key = 'lensy-reloaded-at'
  try {
    const now = Date.now()
    if (now - Number(sessionStorage.getItem(key) ?? 0) < 30_000) return
    sessionStorage.setItem(key, String(now))
  } catch {
    return
  }
  event.preventDefault()
  window.location.reload()
}
