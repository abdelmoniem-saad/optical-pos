import { useEffect, useState } from 'react'
import { useI18n } from '../../i18n/LanguageContext'
import { compressPhoto } from '../../lib/orderPhoto'

export function PhotoDropPage() {
  const { t, lang, toggle } = useI18n()
  const [params] = useState(() => new URLSearchParams(location.hash.slice(1)))
  const ticket = params.get('t') ?? ''
  const slot = params.get('slot')
  const valid = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/.test(ticket) && (slot === 'rx' || slot === 'frame')
  const [photo, setPhoto] = useState<{ full: Blob; url: string }>()
  const [busy, setBusy] = useState(false)
  const [outcome, setOutcome] = useState<'sent' | 'spent' | 'image' | 'error'>()

  useEffect(() => () => { if (photo) URL.revokeObjectURL(photo.url) }, [photo])

  async function select(file?: File) {
    if (!valid || !file || busy) return
    setBusy(true)
    setPhoto(undefined)
    setOutcome(undefined)
    try {
      const { full } = await compressPhoto(file, slot, 'phone')
      setPhoto({ full, url: URL.createObjectURL(full) })
    } catch { setOutcome('image') }
    finally { setBusy(false) }
  }

  async function send() {
    if (!photo || busy || !valid) return
    setBusy(true)
    setOutcome(undefined)
    try {
      const base = import.meta.env.VITE_SUPABASE_URL
      const key = import.meta.env.VITE_SUPABASE_ANON_KEY
      if (!base) throw new Error()
      const response = await fetch(new URL('/functions/v1/register-photo-drop', base), {
        method: 'POST', body: photo.full, credentials: 'omit', referrerPolicy: 'no-referrer',
        cache: 'no-store', redirect: 'error', signal: AbortSignal.timeout(45_000),
        // The hosted gateway accepts the site's public key. The one-use
        // ticket still authorizes the upload. Never forward a staff session.
        headers: { 'Content-Type': 'image/jpeg', 'X-Photo-Ticket': ticket, ...(key ? { apikey: key } : {}) },
      })
      if (response.status === 415 || response.status === 413) return setOutcome('image')
      if (response.status !== 204 && response.status !== 410) return setOutcome('error')
      setOutcome(response.status === 204 ? 'sent' : 'spent')
      setPhoto(undefined)
      history.replaceState(null, '', location.pathname)
    } catch { setOutcome('error') }
    finally { setBusy(false) }
  }

  return <main className="mx-auto max-w-md p-5 text-brand-dark">
    <header className="mb-6 flex items-center justify-between">
      <strong className="text-xl">Lensy</strong>
      <button type="button" className="rounded-lg border border-line px-4 py-2" onClick={toggle}>
        {lang === 'ar' ? 'English' : 'العربية'}
      </button>
    </header>
    {!valid || outcome === 'spent' ? <p role="alert">{t('This link is invalid, used or expired. Check the PC and scan a new code.')}</p>
      : outcome === 'sent' ? <p role="status" className="text-success">{t('Photo sent. Confirm it on the shop PC.')}</p>
      : <>
        <h1 className="text-xl font-semibold">{slot === 'rx' ? t('Rx paper photo') : t('Frame photo')}</h1>
        <p className="mt-1 text-sm text-muted">{t('One photo per code. Review it before sending.')}</p>
        {photo && <img className="my-4 max-h-[50dvh] w-full rounded-xl object-contain" alt={t('Photo preview')} src={photo.url} />}
        <div className="my-4 grid grid-cols-2 gap-3">
          {[true, false].map(camera => <label key={String(camera)}
            className="cursor-pointer rounded-lg border border-brand py-3 text-center text-brand focus-within:ring">
            {camera ? t('Take photo') : t('Choose photo')}
            <input className="sr-only" type="file" accept="image/*" capture={camera ? 'environment' : undefined}
              disabled={busy} onChange={e => { void select(e.target.files?.[0]); e.target.value = '' }} />
          </label>)}
        </div>
        <button type="button" disabled={busy || !photo || outcome === 'image'} onClick={() => void send()}
          className="w-full rounded-lg bg-brand py-3 font-semibold text-white disabled:opacity-50">
          {busy ? t('Loading…') : t('Send photo')}
        </button>
        {outcome === 'image' && <p role="alert">{t('Cannot read this photo. Choose a different image.')}</p>}
        {outcome === 'error' && <p role="alert">{t('Delivery uncertain. Check the PC before retrying or requesting a new code.')}</p>}
      </>}
  </main>
}
