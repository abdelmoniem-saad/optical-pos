// Check elapsed time on return to a sleeping window before treating the
// first click as activity. A throttled background timeout alone is unsafe.
export function idleLock(minutes: number, lock: () => void) {
  const delay = (Number.isFinite(minutes) && minutes > 0 ? Math.min(minutes, 1440) : 5) * 60_000
  let deadline = Date.now() + delay
  let timer: ReturnType<typeof setTimeout>
  const events = ['keydown', 'pointerdown', 'pointermove', 'wheel', 'input']
  function check(e?: Event) {
    clearTimeout(timer)
    if (Date.now() >= deadline) {
      e?.preventDefault()
      e?.stopImmediatePropagation()
      stop()
      lock()
      return
    }
    if (e && events.includes(e.type)) deadline = Date.now() + delay
    timer = setTimeout(check, deadline - Date.now())
  }
  const watched = [...events, 'focus', 'visibilitychange', 'pageshow']
  function stop() {
    clearTimeout(timer)
    watched.forEach(k => window.removeEventListener(k, check, true))
  }
  watched.forEach(k => window.addEventListener(k, check, true))
  check()
  return stop
}
