import { useState } from 'react'
import { useI18n } from '../../i18n/LanguageContext'

export type ShopLicence = {
  id: string
  plan: string
  starts_at: string
  expires_at: string | null
  is_revoked: boolean
  max_staff: number | null
  notes: string | null
}

function shopDay(timestamp: string, zone: string, exclusiveEnd = false) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: zone, calendar: 'iso8601', year: 'numeric', month: '2-digit', day: '2-digit',
  }).formatToParts(Date.parse(timestamp) - (exclusiveEnd ? 1 : 0))
  return ['year', 'month', 'day'].map(key => parts.find(p => p.type === key)!.value).join('-')
}

export function ShopLicenceEditor({ licence, perpetual, loadZone, save }: {
  licence: ShopLicence | null
  perpetual: boolean
  loadZone: () => Promise<string>
  save: (start: string, end: string | null) => Promise<void>
}) {
  const { t } = useI18n()
  const [edit, setEdit] = useState<{ zone: string; start: string; end: string } | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  if (!licence) return <span>{t('No license')}</span>
  const { starts_at, expires_at, is_revoked } = licence
  const status = is_revoked ? 'Revoked' : Date.parse(starts_at) > Date.now() ? 'Not started'
    : expires_at && Date.parse(expires_at) <= Date.now() ? 'Expired' : null

  async function begin() {
    setBusy(true)
    setError('')
    try {
      const zone = await loadZone()
      if (!zone || !starts_at) throw Error()
      setEdit({ zone, start: shopDay(starts_at, zone), end: expires_at ? shopDay(expires_at, zone, true) : '' })
    } catch { setError(t('Could not load the shop time zone.')) }
    finally { setBusy(false) }
  }

  async function submit() {
    if (!edit || busy || (!perpetual && (!edit.end || edit.end < edit.start))) return
    setBusy(true)
    setError('')
    try {
      await save(edit.start, perpetual ? null : edit.end)
      setEdit(null)
    } catch { setError(t('Could not save the licence. Check the dates and try again.')) }
    finally { setBusy(false) }
  }

  return <div className="flex max-w-full flex-col items-start gap-2 text-xs">
    <span className={status ? 'font-semibold text-danger' : 'font-semibold text-success'}>
      {status && <>{t(status)} · </>}
      {expires_at ? <>{t('Expires')} <time dateTime={expires_at} dir="ltr">{new Date(expires_at).toLocaleString(undefined,
        { dateStyle: 'medium', timeStyle: 'short' })}</time></> : t('No expiry')}
    </span>
    {!edit ? (!perpetual || expires_at) && <button type="button" className="text-brand underline" disabled={busy}
      onClick={begin}>{t('Change expiry')}</button> :
      <fieldset disabled={busy} className="space-y-2">
        {perpetual ? <strong>{t('No expiry')}</strong> :
          <label className="block">{t('Last trading day')} · {edit.zone}
            <input className="block rounded-md border border-line px-2 py-1" type="date" min={edit.start}
              value={edit.end} onChange={e => setEdit({ ...edit, end: e.target.value })} />
          </label>}
        <p className="text-muted">{t('The register receives changes when it syncs.')}</p>
        <div className="flex gap-3">
          <button type="button" disabled={!perpetual && (!edit.end || edit.end < edit.start)}
            className="rounded bg-brand px-3 py-1 text-white disabled:opacity-50" onClick={submit}>{t('Save')}</button>
          <button type="button" onClick={() => { setEdit(null); setError('') }}>{t('Cancel')}</button>
        </div>
      </fieldset>}
    {error && <p role="alert" className="text-danger">{error}</p>}
  </div>
}
