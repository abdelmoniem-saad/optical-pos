import { useEffect, useMemo, useRef, useState } from 'react'
import { device } from '@backend'
import { useI18n } from '../i18n/LanguageContext'
import type { PhotoSlot } from '../lib/orderPhoto'

type Props = {
  invoice: string
  slot: PhotoSlot
  target: string
  previous: string | null
  save: (path: string) => Promise<void>
}

export function RegisterPhoto(props: Props) {
  const { t } = useI18n()
  const [open, setOpen] = useState(false)
  if (!device || !props.target) return null
  return <>
    <button type="button" className="rounded-md border border-line px-2 py-1.5 text-xs text-brand hover:bg-surface"
      onClick={() => setOpen(true)}>{t('Phone QR')} · {props.slot === 'rx' ? t('Rx paper photo') : t('Frame photo')}</button>
    {open && <PhotoDialog key={JSON.stringify([props.target, props.invoice, props.slot, props.previous])}
      {...props} close={() => setOpen(false)} />}
  </>
}

function PhotoDialog({ invoice, target, previous, slot, save, close }: Props & { close: () => void }) {
  const { t } = useI18n()
  const dialog = useRef<HTMLDialogElement>(null)
  const binding = useMemo(() => ({ invoice, target, previous, slot }), [invoice, target, previous, slot])
  const [id, setId] = useState('')
  const [qr, setQr] = useState('')
  const [minutes, setMinutes] = useState(0)
  const [preview, setPreview] = useState('')
  const [error, setError] = useState<'expired' | 'offline' | 'save'>()
  const [busy, setBusy] = useState(false)
  const [attempt, setAttempt] = useState<{ replace?: string }>({})

  useEffect(() => {
    const modal = dialog.current!
    modal.showModal()
    return () => modal.close()
  }, [])

  useEffect(() => {
    const local = device!
    let cancelled = false
    let previewUrl: string | undefined
    let timer: ReturnType<typeof setTimeout>
    let encoded = false
    let lastPoll = Date.now()
    async function run() {
      const base = import.meta.env.VITE_CLOUD_URL
      if (!base || base === location.origin) throw new Error()
      const request = await local.phone.begin(binding, attempt.replace)
      if (cancelled) return
      setId(request)
      async function read() {
        const row = await local.phone.read(request, binding)
        if (cancelled) return
        if (row.path) {
          const blob = await local.backend.storage.readPhoto(row.path)
          if (cancelled) return
          previewUrl = URL.createObjectURL(blob)
          setPreview(previewUrl)
          setError(undefined)
          return
        }
        const now = Date.now()
        if (row.failed || (!row.ticket && now - row.created > 30_000)) return setError('offline')
        if (now - lastPoll >= 5000) {
          local.phone.poll()
          lastPoll = now
        }
        if (navigator.onLine === false) setError('offline')
        else if (row.ticket && row.until) {
          if (now >= row.until) setError('expired')
          else {
            setError(undefined)
            setMinutes(Math.min(15, Math.ceil((row.until - now) / 60_000)))
            if (!encoded) {
              const url = new URL('/photo-drop', base)
              url.hash = new URLSearchParams({ t: row.ticket, slot: binding.slot }).toString()
              const { default: code } = await import('qrcode')
              const png = await code.toDataURL(url.href, { width: 320, margin: 4 })
              if (cancelled) return
              setQr(png)
              encoded = true
            }
          }
        }
        timer = setTimeout(() => void read().catch(fail), row.ticket ? 1000 : 400)
      }
      await read()
    }
    function fail() { if (!cancelled) setError('offline') }
    void run().catch(fail)
    return () => {
      cancelled = true
      clearTimeout(timer)
      if (previewUrl) URL.revokeObjectURL(previewUrl)
    }
  }, [binding, attempt])

  async function accept() {
    setBusy(true)
    try { await device!.phone.attach(id, binding, save); close() }
    catch { setError('save') }
    finally { setBusy(false) }
  }

  return <dialog ref={dialog} aria-labelledby="qr-title" className="m-auto w-[min(92vw,24rem)] rounded-2xl bg-white p-5 text-center text-brand-dark shadow-xl backdrop:bg-black/40"
    onCancel={e => { e.preventDefault(); if (!busy) close() }}>
    <h2 className="font-semibold" id="qr-title">{slot === 'rx' ? t('Rx paper photo') : t('Frame photo')} · {t('Invoice')} #{invoice}</h2>
    {preview ? <>
      <img src={preview} alt={t('Photo preview')} className="my-3 max-h-[45vh] w-full object-contain" />
      <button type="button" disabled={busy} onClick={() => void accept()}
        className="w-full rounded-lg bg-brand py-2 text-sm font-semibold text-white">{previous ? t('Replace') : t('Attach')}</button>
    </> : !error && (qr ? <>
      <img src={qr} alt="QR" className="mx-auto" />
      <p className="text-sm">{t('Scan for one photo. Minutes left')} · {minutes}</p>
    </> : <p role="status" className="py-4">{t('Loading…')}</p>)}
    {error && <p role="alert" className="my-3 text-sm text-danger">
      {error === 'expired' ? t('This code has expired.') : error === 'save' ? t('Cannot attach photo. Check the order.')
        : t('Phone QR needs internet. Attach from this PC.')}
    </p>}
    {(error || qr || preview) && <button type="button" className="mt-3 text-sm text-brand" disabled={busy} onClick={() => {
      setQr(''); setPreview(''); setError(undefined); setAttempt({ replace: id })
    }}>{preview ? t('Discard and retake') : t('Get a new code')}</button>}
    <button type="button" disabled={busy} className="mt-3 w-full rounded-lg border border-line py-2 text-sm" onClick={close}>{t('Close')}</button>
  </dialog>
}
