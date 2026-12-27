import { useState, type FormEvent } from 'react'
import { useQuery } from '@tanstack/react-query'
import { device as selected } from '@backend'
import { useI18n } from '../i18n/LanguageContext'
import { readBackup } from '../lib/register/backup'
import { checkDevice, installedChrome, prepare, type Plan } from '../lib/register/provision'
import { activate, exclusive, importPlan, preflight, staffForPins } from '../lib/register/recovery'
import { transferLock } from '../lib/register/worker'
import { useConfirm } from './Feedback'

const device = selected!
const db = device.db
const field = 'mt-1 block w-full rounded-lg border border-line p-2 outline-brand'
const button = 'rounded-lg border border-line bg-white px-3 py-2 font-semibold text-brand-dark disabled:opacity-50'
type Choice = Plan['mode']
type Review = { plan: Plan; guard: Parameters<typeof preflight>[1] }

export function RegisterSetup({ existing = false }: { existing?: boolean }) {
  const { t } = useI18n()
  const confirm = useConfirm()
  const [show, open] = useState(false)
  const [busy, wait] = useState(false)
  const [error, report] = useState('')
  const [review, showReview] = useState<Review>()
  const [mode, setMode] = useState<Choice>(existing ? 'restore' : 'setup')
  // Preview readiness without requesting persistence or writing a device
  // marker. The full check still runs at submit before any cloud claim.
  const { data: browser } = useQuery({
    queryKey: ['device-status', 'browser'], enabled: !existing, refetchOnWindowFocus: 'always',
    queryFn: async () => {
      if (!installedChrome()) return 'Install and open this app in Chrome'
      return await navigator.storage.persisted()
        ? 'Chrome app installed. Storage protection is active.'
        : 'Chrome app installed. Setup will request storage protection.'
    },
  })
  const { data: state, refetch } = useQuery({ queryKey: ['device-status','setup'], queryFn: async () => ({
    pending: !!await db.getKey('meta','pendingActivation'),
    attempt: (await db.get('meta','claimAttempt'))?.mode as Choice | undefined,
    epoch: (await db.get('meta','register'))?.epoch,
    status: (await db.get('meta','sync'))?.state,
  }) })
  const names = { setup: t('Set up this shop'), takeover: t('Replace the old register'),
    file: t('Restore a backup offline'), restore: t('Reconnect restored data'), reclaim: t('Reclaim this register') }
  const replace = mode === 'takeover' || mode === 'setup' || mode === 'file'
  const pending = state?.pending
  function restart() {
    const channel = new BroadcastChannel(db.name + ':installed')
    channel.postMessage('installed')
    channel.close()
    location.reload()
  }
  const choices: Choice[] = existing ? [
    ...(!state?.epoch || state?.status === 'stranded' ? ['restore' as const] : []),
    ...(state?.epoch && ['diverged','reclaim_required'].includes(state.status) ? ['reclaim' as const] : []),
    'file', 'takeover',
  ] : ['setup','takeover','file']

  async function finish() {
    const { finishSnapshot } = await import('../lib/register/owner')
    await activate(db, finishSnapshot)
  }
  async function save({ plan, guard }: Review, pins: Record<string,string>) {
    await exclusive(db, async () => {
      await importPlan(db, plan, guard, pins)
      if (plan.credential) await finish()
    })
    restart()
  }
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    if (busy) return
    const form = e.currentTarget
    const values = new FormData(form)
    const value = (key: string) => String(values.get(key) ?? '')
    wait(true)
    report('')
    try {
      await checkDevice()
      if (pending) {
        await exclusive(db, finish)
        restart()
        return
      }
      if (review) {
        const pins: Record<string, string> = {}
        for (const person of staffForPins(review.plan.archive!)) {
          const pin = value(person.id)
          if (pin !== value('confirm-' + person.id)) throw new Error('PINs do not match')
          if (pin) pins[person.id] = pin
        }
        await save(review, pins)
        return
      }
      if (existing) await device.drafts.flush()
      const guard = { expected: await db.get('meta', 'commitSeq'),
        session: existing ? device.session() : undefined, discard: value('discard') }
      await preflight(db, guard, replace)
      let plan: Plan
      if (mode === 'file') {
        const file = values.get('file') as File
        const archive = await readBackup(await file.text())
        plan = { archive, expected: guard.expected, mode, lastSeq: archive.ackedSeq, maxInvoice: 0 }
      } else {
        const { withOwner } = await import('../lib/register/owner')
        const password = value('password')
        form.querySelector<HTMLInputElement>('input[name="password"]')!.value = ''
        plan = await withOwner(value('username'), password, async gateway => {
          if (!await confirm(t('Confirm the owner account and shop before continuing') + '\n' +
            t('Username') + ' \u2066' + value('username').trim() + '\u2069\n' +
            t('Shop ID') + ' \u2066' + gateway.storeId + '\u2069\n' + names[mode])) throw new Error('Cancelled')
          return navigator.locks.request(transferLock(db), async () => {
            await preflight(db, guard, replace)
            return prepare(db, gateway, mode, guard.expected, async size => {
              const storage = await navigator.storage.estimate()
              if (storage.quota && storage.quota - (storage.usage ?? 0) < size) throw new Error('Insufficient storage')
              if (!await confirm(t('Download shop data (MB)') + ' ' + (size / 1e6).toFixed(2) + '?\n' +
                t('The register is claimed. Finish setup within 24 hours.'), { danger: false })) throw new Error('Cancelled')
            }, values.has('force'), value('reason'))
          })
        })
      }
      if (!replace) await save({ plan, guard }, {})
      else {
        staffForPins(plan.archive!)
        showReview({ plan, guard })
      }
    } catch (err) {
      const message = (err as Error).message
      report(message === 'Cancelled' ? '' : message)
      if ((await refetch()).data?.pending) showReview(undefined)
    } finally { wait(false) }
  }

  function launch() {
    setMode(state?.attempt && choices.includes(state.attempt) ? state.attempt : choices[0])
    showReview(undefined)
    report('')
    open(true)
  }
  const archive = review?.plan.archive
  return <>
    {!existing && browser && <p className="mt-2 text-sm text-brand-dark">{t(browser)}</p>}
    <button className={button + ' my-2 text-sm'} type="button" disabled={!state} onClick={launch}>
      {pending ? t('Finish register setup') : existing ? t('Owner recovery') : t('Set up or restore')}</button>
    {show && <div className="fixed inset-0 z-[60] grid place-items-center bg-black/50 p-4">
      <form role="dialog" aria-modal="true" aria-label={t('Register setup')} onSubmit={submit}
        className="max-h-[90vh] w-full max-w-lg space-y-4 overflow-y-auto rounded-2xl bg-white p-6 text-start text-sm text-brand-dark shadow-xl">
        <h2 className="text-xl font-bold">{pending ? t('Finish register setup') : t('Register setup')}</h2>
        {pending ? <p>{t('The data is saved. Connect to finish activation.')}</p> : archive ? <>
          <strong>{archive.store.name || archive.store.id} · {archive.mirror.sales.length} {t('Invoices')}</strong>
          <p>{t('Choose a new owner PIN. Staff PINs can be set later from Staff.')}</p>
          <p className="rounded-lg bg-brand-bg p-3 text-brand-dark">{t('Your PIN only unlocks the register.')}
            {' '}{t('Keep the owner’s online password for the phone and recovery.')}</p>
          {staffForPins(archive).map(person => <fieldset key={person.id}>
            <legend>{person.name} · {person.admin ? t('6 or more digits') : t('4 or more digits')}</legend>
            <div className="flex gap-2">
              <input type="password" dir="ltr" inputMode="numeric" autoComplete="new-password" name={person.id}
                placeholder={t('New PIN')} required={person.owner} className={field}/>
              <input type="password" dir="ltr" inputMode="numeric" autoComplete="new-password" name={'confirm-' + person.id}
                placeholder={t('Confirm PIN')} required={person.owner} className={field}/>
            </div>
          </fieldset>)}
        </> : <>
          <label className="block">{t('Action')}
            <select className={field} disabled={busy} value={mode} onChange={e => { setMode(e.target.value as Choice); report('') }}>
              {choices.map(choice => <option key={choice} value={choice}>{names[choice]}</option>)}
            </select>
          </label>
          <p className="text-muted">{t('Use the installed Chrome app in the dedicated shop profile.')}</p>
          {!import.meta.env.VITE_REGISTER_ORIGIN && <p className="text-danger">{t('This build has no permanent register address.')}</p>}
          {mode === 'file' ? <label className="block">{t('Backup file')}
            <input type="file" name="file" accept=".json" required className={field}/></label> : <>
            <label className="block">{t('Username')}<input className={field} required name="username" autoComplete="off"/></label>
            <label className="block">{t('Owner cloud password (internet required)')}
              <input className={field} type="password" required name="password" autoComplete="off"/></label>
            {mode === 'setup' && <p className="text-sm text-muted">
              {t('Keep the owner’s online password for the phone and recovery.')}
            </p>}
            {mode === 'takeover' && <>
              <label className="block"><input type="checkbox" name="force"/> {t('Force takeover if the old PC has pending sales or lost contact')}</label>
              <label className="block">{t('Reason')}<input className={field} name="reason" minLength={10} maxLength={500}/></label>
            </>}
          </>}
          {existing && replace && <label className="block">{t('Export first. Verify the file and type DISCARD to replace all local data and drafts.')}
            <input className={field} name="discard" dir="ltr" required pattern="DISCARD"/></label>}
          <label className="block rounded-lg bg-warning-bg p-3 text-amber-900"><input type="checkbox" key={mode} required/> {
            mode === 'file' ? t('I trust this private backup. Sync will wait for owner reconnection.') :
              mode === 'setup' ? t('Make the web app read-only and switch staff logins to PC PINs.') :
                t('Replace the current register login. Unsynced work on another PC could be lost.')}</label>
        </>}
        {error && <p className="text-danger" role="alert">{t(error)}</p>}
        <div className="flex justify-end gap-2">
          <button type="button" className={button} disabled={busy} onClick={() => { open(false); showReview(undefined) }}>{t('Cancel')}</button>
          <button disabled={busy || !import.meta.env.VITE_REGISTER_ORIGIN}
            className="rounded-lg bg-brand px-4 py-2 font-semibold text-white disabled:opacity-50">
            {busy ? t('Loading…') : review ? t('Install shop data') : t('Continue')}</button>
        </div>
      </form>
    </div>}
  </>
}
