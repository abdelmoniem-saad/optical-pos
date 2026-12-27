import { useI18n } from '../i18n/LanguageContext'

/** PostgREST may throw a plain object. Keep SQL details out of the UI. */
export function SalesLoadError({ error, busy, retry }: { error: unknown; busy: boolean; retry: () => void }) {
  const { t } = useI18n()
  const code = (error as { code?: unknown } | null)?.code
  return (
    <div role="alert" className="my-4 flex flex-wrap items-center gap-2 rounded-lg bg-warning-bg px-3 py-2 text-sm text-amber-900">
      <span>{t('Could not load sales. Retry or contact support.')}</span>
      {typeof code === 'string' && /^[A-Z0-9]{3,16}$/.test(code) && <bdi dir="ltr">{code}</bdi>}
      <button type="button" className="ms-auto rounded-lg border px-3 py-1.5 font-semibold" disabled={busy} onClick={retry}>
        {t(busy ? 'Loading…' : 'Retry')}
      </button>
    </div>
  )
}
