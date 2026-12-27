import { useState, useSyncExternalStore } from 'react'
import { useQuery } from '@tanstack/react-query'
import { device as selected } from '@backend'
import { myPermissionsQuery } from '../data/permissions'
import { useAuth } from '../lib/auth'
import { useI18n } from '../i18n/LanguageContext'
import { ageOf, deliveryStatus, resolveHold, snapshot } from '../lib/register/sync'
import { badge, skippable } from '../lib/register/protocol'
import { syncNow, transferLock } from '../lib/register/worker'
import { saveBackup } from '../lib/register/backup'
import { RegisterSetup } from './RegisterSetup'
import { useConfirm, useToast } from './Feedback'

const device = selected!
const db = device.db
const button = 'rounded-lg border border-line bg-white px-3 py-1.5 font-semibold text-brand-dark disabled:opacity-50'

function onConnectivityChange(update: () => void) {
  window.addEventListener('online', update)
  window.addEventListener('offline', update)
  return () => {
    window.removeEventListener('online', update)
    window.removeEventListener('offline', update)
  }
}

async function readSync() {
  const month = new Date().toISOString().slice(0, 7)
  const [s, bytes, photos, mismatch, aside, pendingPhotos, key] = await Promise.all([
    snapshot(db), db.get('meta', 'bytes'), db.get('meta', 'photoBytes'), db.get('meta', 'timeZoneMismatch'),
    db.countFromIndex('images', 'status', 'set_aside'), db.countFromIndex('images', 'status', 'pending'),
    db.getKey('meta', 'registerCredential'),
  ])
  const configured = !!key && !!s.register?.epoch
  const traffic = (bytes?.[month] ?? 0) + (photos?.[month] ?? 0)
  const lastBackup: number | undefined = await db.get('meta', 'lastBackupAt')
  const renumbered: { from: string; to: string }[] = await db.get('meta','renumbered') ?? []
  return { ...s, traffic, mismatch, aside, pendingPhotos, configured, age: ageOf(s), lastBackup, renumbered }
}

export function RegisterSync() {
  const { t, lang } = useI18n()
  const confirm = useConfirm()
  const notify = useToast()
  // This bar is outside the route-level PermissionsProvider. Share its cache.
  const { user } = useAuth()
  const { data: access } = useQuery(myPermissionsQuery(user?.id))
  const isAdmin = access?.is_admin === true
  const [open, setOpen] = useState(false)
  const [reason, setReason] = useState('')
  const [busy, setBusy] = useState(false)
  const online = useSyncExternalStore(onConnectivityChange, () => navigator.onLine !== false)
  const { data: s, refetch } = useQuery({ queryKey: ['device-status', 'sync'], queryFn: readSync })
  if (!s) return <span>{t('Saved on this PC')}</span>
  const { head, sync, progress, age } = s
  const delivery = deliveryStatus(s)
  const tone = badge(sync, age, s.traffic)
  const label = {
    idle: delivery === 'review' ? t('Check register sync') : s.pending ? t('waiting to sync')
      : s.pendingPhotos ? t('Photos waiting') : delivery === 'synced' ? t('Synced') : t('Saved on this PC'),
    sending: t('Syncing'),
    held: t('Sync blocked'), backoff: t('Will retry'), diverged: t('Sync conflict'),
    stranded: t('Another register took over. View only.'), reclaim_required: t('Owner reconnection required'),
    needs_update: t('Update the register'),
  }[sync.state]
  const held = head && sync.hold?.s === head.s
  const time = (n: number) => new Date(n).toLocaleString(lang)
  async function exportData(mode: 'daily' | 'archive' | 'ops') {
    if (busy) return
    const current = device.session()
    if (!await confirm(t('This file contains private shop and customer data. Save it securely.'), { danger: false })) return
    setBusy(true)
    try {
      if (device.session() !== current) throw new Error('Register locked')
      await saveBackup(db, mode)
      notify(t('Check Downloads and verify the backup file.'), 'success')
      await refetch()
    } catch (error) { device.warn(error) } finally { setBusy(false) }
  }
  async function resolve(skip: boolean) {
    if (!head || busy) return
    setBusy(true)
    try {
      const session = device.session()
      await navigator.locks.request(transferLock(db), () => resolveHold(db, session, head, skip ? reason : undefined))
      setReason('')
      await refetch()
      syncNow(db)
    } catch (error) { device.warn(error) } finally { setBusy(false) }
  }
  return <>
    <button aria-expanded={open} onClick={() => setOpen(!open)}
      className={'rounded-lg px-2 py-1.5 ' + (tone === 'red' || s.aside ? 'bg-red-50 text-danger' :
        tone === 'amber' || delivery === 'review' || !online ? 'bg-warning-bg text-amber-900' :
        delivery === 'synced' ? 'bg-green-50 text-green-800' : 'bg-slate-50 text-muted')}>
      {t('Saved on this PC')}
      {!online && <> · {t('Offline')}</>}
      {!!s.pending && <> · {s.pending} {t('waiting to sync')}</>}
      {!!s.pendingPhotos && <> · {t('Photos waiting')} {s.pendingPhotos}</>}
      {!!s.aside && <> · {t('Photos set aside')} {s.aside}</>}
      {delivery === 'synced' && <> · ✓ {t('Synced')}</>}
      {delivery === 'review' && <> · {t('Check register sync')}</>}
      {age >= 3600000 && <> · {t('Oldest (hours)')} {Math.floor(age / 3600000)}</>}
      {sync.state !== 'idle' && <> · {label}</>} ▾
    </button>
    {s.mismatch && <span className="text-danger">{t('Check store time zone')}</span>}
    {(!s.lastBackup || Date.now() - s.lastBackup >= 172800000) && <span className="text-amber-800">{t('Backup due')}</span>}
    {s.renumbered.length > 0 && <div className="w-full rounded bg-warning-bg p-2 text-amber-900">
      <strong>{t('Printed invoice numbers changed')}</strong>
      {s.renumbered.map(pair => <span key={pair.from} dir="ltr" className="mx-2">{pair.from} → {pair.to}</span>)}
      {access?.is_owner && <button className={button} onClick={() =>
        void db.delete('meta','renumbered').then(() => refetch()).catch(device.warn)}>{t('Reviewed')}</button>}
    </div>}
    {open && <section className="order-last flex w-full flex-wrap items-center gap-3 border-t border-line/50 py-2">
      <strong>{s.configured ? label : t('Register setup required')}</strong>
      {s.configured && <span>{t('Sync runs automatically while the app is open and online. One order can include several changes.')}</span>}
      <span>{t('Last sync')} · {progress.lastPushAt ? time(progress.lastPushAt) : '—'}</span>
      <span>{t('Last contact')} · {s.clock.serverSeenAt ? time(s.clock.serverSeenAt) : '—'}</span>
      {progress.lastRefusal != null && <span className="text-danger">{t('Refused')} #{progress.lastRefusal}</span>}
      {sync.nextAttemptAt && <span>{t('Will retry')} · {time(sync.nextAttemptAt)}</span>}
      {['PGRST202', '42883', 'server_upgrade_required'].includes(sync.code ?? '') && <span>{t('Server update required')}</span>}
      <span>{t('Skipped')} {progress.skipped} · {t('Parked')} {progress.parked} · {t('Flagged')} {progress.flags}</span>
      <span>{t('Photos waiting')} {s.pendingPhotos} · {t('Photos set aside')} {s.aside}</span>
      <span>{t('This month (MB)')} {(s.traffic / 1e6).toFixed(2)}</span>
      <span>{t('Last backup')} · {s.lastBackup ? time(s.lastBackup) : '—'}</span>
      {(isAdmin || access?.is_owner) && <>
        <button className={button} disabled={busy} onClick={() => void exportData('daily')}>{t('Download backup')}</button>
        <button className={button} disabled={busy} onClick={() => void exportData('archive')}>{t('Full archive')}</button>
        <button className={button} disabled={busy} onClick={() => void exportData('ops')}>{t('Export unsynced changes')}</button>
      </>}
      {access?.is_owner && <RegisterSetup existing/>}
      {s.configured && ['idle', 'held', 'backoff'].includes(sync.state) &&
        <button className={button} onClick={() => syncNow(db)}>{t('Sync now')}</button>}
      {held && <div className="flex w-full flex-wrap items-center gap-2">
        <strong>{t('Sync blocked')} #{head.s} · {head.k} · {sync.hold!.code}</strong>
        {isAdmin && <>
          <button disabled={busy} className={button} onClick={() => void resolve(false)}>{t('Retry now')}</button>
          {skippable(head.k) && <>
            <input className="rounded border border-line p-2" maxLength={500} value={reason}
              onChange={e => setReason(e.target.value)} placeholder={t('Reason')} aria-label={t('Reason')}/>
            <button className={button} disabled={busy || !reason.trim()} onClick={async () => {
              if (await confirm(t('Keep the original on this PC and skip sending this change?'))) void resolve(true)
            }}>{t('Skip change')}</button>
          </>}
        </>}
      </div>}
    </section>}
  </>
}
