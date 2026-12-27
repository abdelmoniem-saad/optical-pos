/* eslint-disable react-refresh/only-export-components */
import { useEffect, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { QueryClientProvider, useQuery } from '@tanstack/react-query'
import { registerSW } from 'virtual:pwa-register'
import { appInitial, appName } from './lib/appName'
import { backend, device as selected } from '@backend'
import { queryClient } from './lib/register/cache'
import { idleLock } from './lib/register/idle'
import { clockStatus } from './lib/register/rules/clock'
import { evaluateLicense } from './lib/register/rules/license'
import { AuthProvider, useAuth } from './lib/auth'
import { LanguageProvider, useI18n } from './i18n/LanguageContext'
import { FeedbackProvider, useToast } from './components/Feedback'
import { protectStorage } from './lib/register/provision'
import { AppRouter } from './routes/AppRouter'
import { PinButton } from './components/PinButton'
import { RegisterSync } from './components/RegisterSync'
import { RegisterSetup } from './components/RegisterSetup'
import { startWorker, transferLock } from './lib/register/worker'

const device = selected!
const db = device.db
const button = 'rounded-lg border border-line/60 bg-white px-3 py-1.5 text-xs font-semibold text-brand-dark hover:bg-brand-bg'

function LockScreen({ ready }: { ready: boolean }) {
  const { signIn } = useAuth()
  const { lang, toggle, t } = useI18n()
  const [uid, choose] = useState('')
  const [pin, enter] = useState('')
  const [busy, wait] = useState(false)
  const [error, report] = useState('')
  const staff = useQuery({ queryKey: ['unlock'], enabled: ready, queryFn: async () =>
    (await backend.staff.list()).filter(u => u.is_active && u.roles) })
  const store = useQuery({ queryKey: ['shop-name'], queryFn: async () => (await db.get('meta', 'store'))?.name ?? '' })
  const user = staff.data?.find(u => u.id === uid)
  async function unlock() {
    if (busy || !user || !pin) return
    wait(true)
    report('')
    try { await signIn(user.id, pin) }
    catch (e) { report((e as Error).message); enter('') }
    finally { wait(false) }
  }
  return <main className="flex min-h-full flex-col bg-surface p-5">
    <header className="flex items-center justify-between">
      <div className="flex items-center gap-2 font-semibold text-brand-dark">
        <span className="grid size-9 place-items-center rounded-xl bg-brand text-white">{appInitial}</span>
        <bdi dir="ltr">{appName}</bdi> <span className="text-xs text-muted">{t('Register')}</span>
      </div>
      <button className={button} onClick={toggle}>{lang === 'ar' ? 'English' : 'العربية'}</button>
    </header>
    <section className="m-auto w-full max-w-md rounded-2xl border border-line/40 bg-white p-6 shadow-sm">
      {store.data && <div className="mb-1 text-sm text-muted">{store.data}</div>}
      <h1 className="mb-4 text-xl font-semibold text-brand-dark">{t(!ready ? 'Register setup required' : user ? 'Enter your PIN' : 'Choose your name')}</h1>
      {!ready ? <>{!store.data && <p className="text-sm text-muted">{t('This profile has no shop data. Check the address and Chrome profile. Do not clear site data.')}</p>}
        <RegisterSetup/></>
        : user ? <form className="space-y-4" onSubmit={e => { e.preventDefault(); void unlock() }}>
          <div className="flex items-center justify-between gap-2">
            <strong>{user.full_name || user.username}</strong>
            <button type="button" className={button} disabled={busy} onClick={() => { choose(''); enter(''); report('') }}>{t('Switch user')}</button>
          </div>
          <input key={uid} autoFocus inputMode="numeric" type="password" dir="ltr" aria-label={t('PIN')} autoComplete="off"
            value={pin} onChange={e => enter(e.target.value.replace(/\D/g, '').slice(0, 32))}
            className="w-full rounded-xl border border-line p-2 text-center text-2xl tracking-widest outline-brand"/>
          {error && <p className="text-sm text-danger" role="alert">{error.startsWith('PIN locked.')
            ? t('PIN locked. Seconds remaining') + ' ' + error.match(/\d+/)?.[0] : t(error)}</p>}
          <button disabled={!pin || busy} className="w-full rounded-xl bg-brand p-3 font-semibold text-white disabled:opacity-50">{busy ? '…' : t('Unlock')}</button>
        </form> : <div className="grid gap-2">
          {staff.isPending && t('Loading…')}
          {staff.error && <p role="alert">{staff.error.message}</p>}
          {staff.data?.length === 0 && t('No active staff with a position')}
          {staff.data?.map(u => <button className="flex items-center gap-3 rounded-xl border border-line/50 p-3 text-start hover:border-brand hover:bg-brand-bg"
            key={u.id} onClick={() => choose(u.id)}>
            <span className="grid size-10 shrink-0 place-items-center rounded-full bg-brand-bg font-semibold text-brand-dark">{(u.full_name || u.username).slice(0, 1).toUpperCase()}</span>
            <span className="min-w-0 flex-1 truncate font-semibold">{u.full_name || u.username}
              <span className="block text-xs font-normal text-muted">{u.username}</span></span>
            <span className="text-xs text-muted">{u.roles?.name}</span>
          </button>)}
        </div>}
    </section>
  </main>
}

async function status() {
  const [clock, license, store, sync, idle, persisted, usage] = await Promise.all([
    db.get('meta', 'clock'), db.get('meta', 'license'), db.get('meta', 'store'), db.get('meta', 'sync'),
    db.getFromIndex('settings', 'key', 'idle_lock_minutes'),
    navigator.storage.persisted().catch(() => false), navigator.storage.estimate(),
  ])
  return { clock: clockStatus(clock), license: evaluateLicense(license, clock), expires: license?.expires_at,
    store, sync: sync?.state ?? sync, idle: Number(idle?.value), persisted,
    full: !!usage.quota && (usage.usage ?? 0) / usage.quota >= 0.8 }
}

function RegisterBar() {
  const { user } = useAuth()
  const { t } = useI18n()
  const { data: s, refetch } = useQuery({ queryKey: ['device-status'], queryFn: status, refetchOnWindowFocus: 'always' })
  const [protecting, setProtecting] = useState(false)
  const notify = useToast()
  async function retryStorage() {
    if (protecting) return
    setProtecting(true)
    try {
      await protectStorage()
      const result = await refetch()
      if (!result.isSuccess || !result.data.persisted) throw new Error('Storage unavailable')
      notify(t('Storage protection is active.'), 'success')
    } catch {
      notify(t('Storage protection could not be confirmed. Download a backup and keep this Chrome profile.'))
    } finally { setProtecting(false) }
  }
  const idle = s?.idle
  useEffect(() => idleLock(idle ?? 5, () => void device.end('idle').catch(device.warn)), [idle])
  const clock = s?.clock
  const license = s?.license
  const danger = s && (!s.persisted || s.sync === 'stranded' || license?.state !== 'active' || license.syncWarning === 'red')
  return <div className="print:hidden">
    <div className="flex flex-wrap items-center gap-2 border-b border-line/40 bg-white px-3 py-1 text-xs">
      <strong className="text-brand-dark">{s?.store.name || t('Register')}</strong>
      <RegisterSync/>
      <div className="ms-auto"><PinButton id={user!.id} self owner={s?.store.owner_uid === user!.id}/></div>
      <button className={button} onClick={() => void device.end('switch').catch(device.warn)}>{t('Lock')}</button>
    </div>
    {s && <div className={'flex flex-wrap items-center gap-x-3 px-3 text-xs empty:hidden ' +
        (danger ? 'bg-red-50 text-danger' : 'bg-warning-bg text-amber-900')}>
      {!s.persisted && <>
        <span>{t('Storage is not protected. Do not clear site data.')}</span>
        <button className={button + ' my-1'} disabled={protecting} onClick={() => void retryStorage()}>
          {protecting ? t('Loading…') : t('Protect storage')}
        </button>
      </>}
      {s.full && <span>{t('Storage over 80% full')}</span>}
      {s.sync === 'stranded' && <span>{t('Another register took over. View only.')}</span>}
      {license?.state !== 'active' && <span>{t('License')} · {t(license!.state)} · {t('View only')}</span>}
      {license?.checkPcDate && <span>{t('Check the date on this PC')}</span>}
      {license?.syncWarning && <span>{t('Days since last sync')} {license.unsyncedDays}</span>}
      {license?.renewalWarning && <span>{t('Renew before')} {s.expires?.slice(0, 10)}</span>}
      {!!clock?.correction && <span>{t('Internet time correction (minutes)')} {Math.round(clock.correction / 60000)}</span>}
      {!!clock?.rollbackMinutes && <span>{t('Clock moved back (minutes)')} {clock.rollbackMinutes}</span>}
      {!!clock?.rollbackMinutes && s.store.owner_uid === user?.id &&
        <button className={button} onClick={() => void device.write('clock.reset', { source: 'pc' }).catch(device.warn)}>{t('Accept PC clock')}</button>}
      {clock?.driftWarning && <span>{t('Check Windows date and time settings')}</span>}
      {clock?.driftWarning && clock.fresh && <button className={button}
        onClick={() => void device.write('clock.reset', { source: 'internet' }).catch(device.warn)}>{t('Use internet time')}</button>}
    </div>}
  </div>
}

function Shell({ ready }: { ready: boolean }) {
  const { user } = useAuth()
  const { t } = useI18n()
  const [warning, show] = useState('')
  const [update, available] = useState(false)
  useEffect(() => device.onWarning(show), [])
  useEffect(() => {
    const reset = new BroadcastChannel(db.name + ':installed')
    reset.onmessage = () => location.reload()
    return () => reset.close()
  }, [])
  useEffect(() => {
    if (!ready) return
    return startWorker(db, device.reap, () => {
      void device.refreshClock().catch(device.warn)
      void queryClient.invalidateQueries()
    }, device.warn)
  }, [ready])
  useEffect(() => {
    applyUpdate = registerSW({ onNeedRefresh: () => available(true), onRegisterError: device.warn })
    const refresh = () => { void device.refresh().catch(device.warn) }
    const flush = () => { void device.drafts.flush().catch(device.warn) }
    window.addEventListener('focus', refresh)
    window.addEventListener('pageshow', refresh)
    window.addEventListener('pagehide', flush)
    const visibility = () => document.hidden ? flush() : refresh()
    document.addEventListener('visibilitychange', visibility)
    return () => {
      window.removeEventListener('focus', refresh)
      window.removeEventListener('pageshow', refresh)
      window.removeEventListener('pagehide', flush)
      document.removeEventListener('visibilitychange', visibility)
    }
  }, [])
  useEffect(() => {
    if (!user) return
    // Local dates and licence warnings can change without an operation.
    const timer = setInterval(() => {
      for (const key of ['device-status', 'my-license', 'my-permissions']) void queryClient.invalidateQueries({ queryKey: [key] })
    }, 60_000)
    return () => clearInterval(timer)
  }, [user])
  return <div className="flex h-full flex-col">
    {warning && <button role="alert" className="bg-red-50 p-2 text-sm text-danger" onClick={() => show('')}>{t(warning)} ×</button>}
    {update && <button className="bg-brand-bg p-2 text-xs text-brand-dark" onClick={() => void updateSafely().catch(device.warn)}>{t('Update available. Apply now')}</button>}
    {user && <RegisterBar/>}
    <div className="min-h-0 flex-1 overflow-auto">{user ? <AppRouter/> : <LockScreen ready={ready}/>}</div>
  </div>
}

let applyUpdate: ReturnType<typeof registerSW>
async function updateSafely() {
  await navigator.locks.request(transferLock(db), async () => {
    await device.drafts.flush()
    await navigator.locks.request(db.name + ':commits', () => applyUpdate(true))
  })
}

export function renderRegister(ready: boolean) {
  device.auth.onChange(() => queryClient.clear())
  device.subscribe(event => {
    // First focus can happen during installation, before a shop exists.
    // Setup reloads the shell with ready=true after the import commits.
    if (ready && (!event || event.kind === 'clock.reset' || event.kind === 'setting.set' || event.kind === 'store.update')) {
      void device.refreshClock().catch(device.warn)
    }
    void queryClient.invalidateQueries()
  })
  createRoot(document.getElementById('root')!).render(
    <LanguageProvider><QueryClientProvider client={queryClient}>
      <AuthProvider><FeedbackProvider><Shell ready={ready}/></FeedbackProvider></AuthProvider>
    </QueryClientProvider></LanguageProvider>,
  )
}
