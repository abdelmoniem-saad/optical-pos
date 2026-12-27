import { useState } from 'react'
import { device } from '@backend'
import { useI18n } from '../i18n/LanguageContext'

export function PinButton({ id, self = false, owner = false, name }: { id: string; self?: boolean; owner?: boolean; name?: string }) {
  const { t } = useI18n()
  const [open, show] = useState(false)
  const [busy, wait] = useState(false)
  const [error, report] = useState('')
  if (!device) return null
  const title = t(self ? 'Change PIN' : 'Reset PIN')
  const input = 'mt-1 block w-full rounded-lg border border-line px-3 py-2'
  return <>
    <button type="button"
      className="rounded-lg px-2 py-1.5 text-xs font-semibold text-brand hover:bg-brand-bg" onClick={() => show(true)}>{title}</button>
    {open && <div className="fixed inset-0 z-[70] grid place-items-center bg-black/40 p-4">
      <form role="dialog" aria-label={title} className="w-full max-w-sm space-y-3 rounded-2xl bg-white p-5 text-start text-sm shadow-xl"
        onSubmit={async e => {
          e.preventDefault()
          if (busy) return
          const data = new FormData(e.currentTarget)
          const pin = String(data.get('new'))
          if (pin !== data.get('confirm')) { report('PINs do not match'); return }
          wait(true)
          try {
            await device!.changePin(id, pin, String(data.get('current') ?? ''))
            show(false)
            report('')
          } catch (e) { report((e as Error).message) }
          finally { wait(false) }
        }}>
        <h2 className="font-semibold text-brand-dark">{title} {name}</h2>
        {self && <label className="block">{t(owner ? 'Owner cloud password (internet required)' : 'Current PIN')}
          <input required className={input} name="current" type="password" autoComplete="off" inputMode={owner ? 'text' : 'numeric'}/></label>}
        <p className="text-xs text-muted">{t('At least 4 digits, or 6 for admins. Avoid runs and repeats.')}</p>
        {['new', 'confirm'].map(key => <label className="block" key={key}>{t(key === 'new' ? 'New PIN' : 'Confirm PIN')}
          <input required className={input} name={key} type="password" autoComplete="new-password" inputMode="numeric" pattern="[0-9]{4,32}"/></label>)}
        {error && <p role="alert" className="text-danger">{t(error)}</p>}
        <div className="flex justify-end gap-2">
          <button type="button" disabled={busy} className="px-3" onClick={() => { show(false); report('') }}>{t('Cancel')}</button>
          <button disabled={busy} className="rounded-lg bg-brand px-4 py-2 text-white">{t('Save')}</button>
        </div>
      </form>
    </div>}
  </>
}
