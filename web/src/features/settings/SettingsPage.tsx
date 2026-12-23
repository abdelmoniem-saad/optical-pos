import { useEffect, useState } from 'react'
import { device } from '@backend'
import { useSettings, useSetSetting } from '../../data/settings'
import { useI18n } from '../../i18n/LanguageContext'
import { usePermissions } from '../../data/permissions'

const FIELDS: { key: string; label: string; multiline?: boolean }[] = [
  { key: 'shop_name', label: 'Shop Name' },
  { key: 'store_address', label: 'Address', multiline: true },
  { key: 'store_phone', label: 'Phone' },
  { key: 'currency', label: 'Currency' },
  // Used to address the WhatsApp share when a phone is stored in national form.
  { key: 'country_code', label: 'Country Code' },
  ...(import.meta.env.VITE_DATA_MODE === 'register' ? [{ key: 'idle_lock_minutes', label: 'Lock after inactivity (minutes)' }] : []),
]

export function SettingsPage() {
  const { t } = useI18n()
  const settings = useSettings()
  const setSetting = useSetSetting()
  const perms = usePermissions()
  const canEdit = perms.isAdmin || perms.can('settings.edit' as never)
  const [form, setForm] = useState<Record<string, string>>({})
  const [saved, setSaved] = useState(false)
  const [directory, setDirectory] = useState('')
  useEffect(() => {
    if (device) void device.backups.folder().then(folder => setDirectory(folder?.name ?? '')).catch(device.warn)
  }, [])
  const invalidIdle = import.meta.env.VITE_DATA_MODE === 'register' && !!form.idle_lock_minutes &&
    (!/^\d+$/.test(form.idle_lock_minutes) || Number(form.idle_lock_minutes) < 1 || Number(form.idle_lock_minutes) > 1440)

  useEffect(() => {
    if (settings.data) setForm(settings.data)
  }, [settings.data])

  async function save() {
    if (!canEdit || setSetting.isPending || invalidIdle) return
    setSaved(false)
    try {
      await Promise.all(FIELDS.map((f) => setSetting.mutateAsync({ key: f.key, value: form[f.key] ?? '' })))
      setSaved(true)
    } catch { /* The mutation error is displayed below. */ }
  }

  const cls = 'w-full rounded-lg border border-line bg-white px-3 py-2.5 outline-none focus:border-brand'

  return (
    <div className="mx-auto max-w-xl p-6">
      <h1 className="mb-1 text-2xl font-semibold text-brand-dark">{t('Settings')}</h1>
      <p className="mb-5 text-sm text-muted">{t('Shop information shown on receipts.')}</p>
      {device && perms.isAdmin && <section className="mb-4 space-y-2 rounded-xl bg-white p-5 text-sm shadow-sm">
        <h2 className="font-semibold">{t('Shift backups')} · {directory || t('Downloads')}</h2>
        <p className="text-muted">{t('Keep backups private. The selected folder keeps the newest 30 daily backups.')}</p>
        <button className="me-3 font-semibold text-brand" onClick={() =>
          void device!.backups.choose().then(setDirectory).catch(e => { if (e.name !== 'AbortError') device!.warn(e) })}>
          {t('Choose backup folder')}</button>
        {directory && <button className="text-brand" onClick={() =>
          void device!.backups.reset().then(() => setDirectory('')).catch(device!.warn)}>{t('Use Downloads')}</button>}
      </section>}

      {settings.isLoading && <p className="text-sm text-muted">{t('Loading…')}</p>}

      <div className="space-y-4 rounded-xl bg-white p-5 shadow-sm">
        {FIELDS.map((f) => (
          <label key={f.key} className="block">
            <span className="mb-1 block text-sm font-medium text-muted">{t(f.label)}</span>
            {f.multiline ? (
              <textarea
                readOnly={!canEdit}
                className={cls}
                rows={2}
                value={form[f.key] ?? ''}
                onChange={(e) => setForm((s) => ({ ...s, [f.key]: e.target.value }))}
              />
            ) : (
              <input
                readOnly={!canEdit}
                placeholder={f.key === 'idle_lock_minutes' ? '5' : undefined}
                className={cls}
                value={form[f.key] ?? ''}
                onChange={(e) => setForm((s) => ({ ...s, [f.key]: e.target.value }))}
              />
            )}
          </label>
        ))}

        <div className="flex items-center gap-3">
          {invalidIdle && <p role="alert" className="text-sm text-danger">{t('Enter 1 to 1440 minutes')}</p>}
          {setSetting.isError && <p role="alert" className="text-sm text-danger">{String(setSetting.error.message)}</p>}
          <button
            onClick={save}
            disabled={setSetting.isPending || !canEdit || invalidIdle}
            title={canEdit ? undefined : t('You do not have access to this page.')}
            className="rounded-lg bg-brand px-5 py-2.5 font-semibold text-white disabled:opacity-60"
          >
            {setSetting.isPending ? t('Saving…') : t('Save Settings')}
          </button>
          {saved && <span className="text-sm text-success">✓ {t('Saved')}</span>}
        </div>
      </div>

    </div>
  )
}
