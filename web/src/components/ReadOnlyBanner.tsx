import { useState } from 'react'
import { usePermissions } from '../data/permissions'
import { useRegisterFlags, useRegisterStatus, useRevokeRegister } from '../data/register'
import { useStoreId } from '../lib/licensing'
import { useI18n } from '../i18n/LanguageContext'
import { useConfirm, useToast } from './Feedback'

/**
 * Shown on every screen while the store records on its register PC (033:
 * my_permissions().read_only). Renders nothing otherwise, so a shop without a
 * register sees exactly what it saw before.
 *
 * The owner also gets the PC's last sync time (owner decision 12) and the
 * Revoke register lever (design 2.8). Revoke is owner-only in SQL as well:
 * the button is a convenience, never the check.
 */
export function ReadOnlyBanner() {
  const { t, lang } = useI18n()
  const perms = usePermissions()
  const owner = perms.readOnly && perms.isOwner
  const storeId = useStoreId()
  const status = useRegisterStatus(perms.readOnly && !!storeId.data, storeId.data)
  const [expanded, setExpanded] = useState(false)
  const revoke = useRevokeRegister()
  const confirm = useConfirm()
  const notify = useToast()

  if (!perms.readOnly) return null

  const fresh = status.data ?? null
  const details = fresh?.details
  const format = (date?: string | null) => date && Number.isFinite(Date.parse(date))
    ? new Date(date).toLocaleString(lang === 'ar' ? 'ar-EG' : 'en-GB') : null
  const when = format(details ? details.ingest : fresh?.lastSyncAt)
  const alert = details?.alert === 'seq_conflict' || details?.state === 'quarantined'
    ? t('Conflicting register records. Sync stopped.') + (details.conflict ? ' #' + details.conflict : '')
    : details?.state === 'revoked' ? t('Register revoked.')
    : details?.state === 'released' ? t('Register disconnected')
    : details?.alert === 'refused' ? t('Some operations were refused. Review the flags.')
    : details?.alert ? t('Check register sync') + ' · ' + details.alert : null
  const oldest = details?.oldest && Date.parse(details.oldest)
  const age = oldest && Math.max(0, Math.floor((Date.now() - oldest) / 3_600_000))

  async function onRevoke() {
    const store = storeId.data
    if (!store || revoke.isPending) return
    const ok = await confirm(
      t('Revoke the register? The shop PC stops syncing until it is set up again. Use this only if the PC is lost or stolen.'),
      { danger: true, confirmLabel: t('Revoke register') },
    )
    if (!ok) return
    try {
      await revoke.mutateAsync({ storeId: store })
      notify(t('Register revoked.'), 'success')
    } catch (e) {
      notify(e && typeof e === 'object' && 'message' in e ? String(e.message) : String(e))
    }
  }

  return (
    <div className="flex max-h-[65dvh] shrink-0 flex-wrap items-center gap-x-3 gap-y-2 overflow-auto bg-brand-bg px-4 py-2 text-xs text-brand-dark">
      <span className="font-semibold">{t('Read-only: the shop PC is the system of record')}</span>
      {fresh && (
        <span role="status" className="text-muted">
          {when ? `${t('Last sync')}: ${when}` : t('The shop PC has not synced yet')}
          {fresh.pending !== null && ` · ${t('Waiting on the PC')}: ${fresh.pending}`}
        </span>
      )}
      {owner && details && (
        <button type="button" aria-expanded={expanded} onClick={() => setExpanded(!expanded)}
          className="rounded-lg border border-brand/40 px-3 py-2 font-semibold">
          {t('Sync details and flags')} ({details.flags ?? '–'})
        </button>
      )}
      {owner && (alert || details?.held) && (
        <div role="alert" className="w-full rounded-lg bg-danger-bg p-2 font-semibold text-danger">
          {alert}
          {details?.held && <div>{t('Held operation')} #{details.held.seq} · {details.held.code}</div>}
        </div>
      )}
      {(status.isError || status.isPaused) && <span role="alert" className="text-danger">{t('Cannot refresh register status')}</span>}
      {owner && !['revoked', 'released'].includes(details?.state ?? '') && (
        <button
          type="button"
          onClick={() => void onRevoke()}
          disabled={revoke.isPending || !storeId.data}
          className="ms-auto rounded-lg border border-danger/40 px-3 py-1 text-xs font-semibold text-danger hover:bg-danger-bg disabled:opacity-50"
        >
          {t('Revoke register')}
        </button>
      )}
      {owner && expanded && details && storeId.data && (
        <section className="w-full rounded-lg border border-line bg-white p-3 text-sm">
          <dl className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            {[
              [t('Last contact'), format(details.contact)], [t('Last accepted sequence'), details.acked],
              [t('Oldest (hours)'), typeof age === 'number' && Number.isFinite(age) ? age : null],
              [t('Flagged'), details.flags], [t('Refused'), details.refused],
              [t('Skipped'), details.skipped], [t('Parked'), details.parked],
            ].map(([label, value]) => <div key={label}><dt className="text-xs text-muted">{label}</dt>
              <dd className="font-semibold">{value ?? '–'}</dd></div>)}
          </dl>
          <FlagList store={storeId.data} format={format} refresh={() => void status.refetch()} />
        </section>
      )}
    </div>
  )
}

function FlagList({ store, format, refresh }: {
  store: string; format: (date: string | null) => string | null; refresh: () => void
}) {
  const { t } = useI18n()
  const flags = useRegisterFlags(store)
  return <>
    <div className="mt-3 flex items-center justify-between border-t border-line pt-2">
      <h3 className="font-semibold">{t('Latest 50 exceptions')}</h3>
      <button type="button" className="rounded-lg px-3 py-2 text-brand" disabled={flags.isFetching}
        onClick={() => { refresh(); void flags.refetch() }}>{t('Refresh status')}</button>
    </div>
    {flags.isError || flags.isPaused ? <p role="alert">{t('Cannot load flags')}</p>
      : flags.isPending ? <p>{t('Loading…')}</p>
      : flags.data.length === 0 ? <p>{t('No exceptions')}</p>
      : <ol className="divide-y divide-line">
        {flags.data.map(f => <li key={f.seq} className="break-words py-2">
          <bdi>#{f.seq} · {f.kind} · {f.status}</bdi>
          <div className="text-xs text-muted">{f.actor ?? '–'} · {format(f.occurred)}</div>
          {f.summary !== f.kind && <div>{f.summary}</div>}
          <bdi className="text-danger">{f.violations.join(', ')}</bdi>
        </li>)}
      </ol>}
  </>
}
