import { useState } from 'react'
import { appInitial, appName } from '../../lib/appName'
import { useNavigate } from 'react-router-dom'
import { useAuth } from '../../lib/auth'
import { useI18n } from '../../i18n/LanguageContext'

/** Real Supabase Auth login. Staff enter a username; the AuthProvider maps it
 *  to an email behind the scenes. A full email also works. */
export function LoginPage() {
  const { t, lang, toggle } = useI18n()
  const navigate = useNavigate()
  const { signIn } = useAuth()
  const staging = import.meta.env.VITE_LENSY_STAGING === 'true'
  const [showPassword, setShowPassword] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  async function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault()
    if (busy) return
    // Read the actual fields at submit time, including browser autofill.
    const values = new FormData(e.currentTarget)
    const username = String(values.get('username') ?? '').trim()
    const password = String(values.get('password') ?? '')
    setShowPassword(false)
    setError(null)
    if (!username || !password) {
      setError('Enter username and password')
      return
    }
    setBusy(true)
    try {
      await signIn(username, password)
      navigate('/', { replace: true })
    } catch (err) {
      const code = (err as { code?: string } | null)?.code
      const message = err instanceof Error ? err.message : 'Sign in failed'
      setError(code === 'invalid_credentials' || message === 'Invalid login credentials'
        ? 'Check the username and online password. A register PIN only unlocks the shop PC.'
        : message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="flex min-h-full items-center justify-center p-4">
      <form
        onSubmit={handleSubmit}
        className="w-full max-w-sm rounded-2xl bg-white p-5 shadow-lg sm:p-8"
      >
        <div className="mb-6 text-center">
          <div className="mx-auto mb-3 flex h-14 w-14 items-center justify-center rounded-xl bg-brand text-2xl font-bold text-white">
            {appInitial}
          </div>
          <h1 dir="ltr" className="text-xl font-semibold text-brand-dark">{appName}{staging && ' · Phone TEST'}</h1>
          <p className="mt-1 text-sm text-muted">{t(staging
            ? 'New test shop? Use the username and online password created for that shop.'
            : 'Sign in to continue')}</p>
        </div>

        {error && (
          <div role="alert" className="mb-4 rounded-lg bg-warning-bg px-3 py-2 text-sm text-amber-900">
            {t(error)}
          </div>
        )}

        <label className="mb-3 block">
          <span className="mb-1 block text-sm font-medium text-muted">{t('Username')}</span>
          <input
            name="username" dir="auto" autoCapitalize="none" autoCorrect="off" spellCheck={false}
            autoFocus={!staging}
            autoComplete="username"
            className="w-full rounded-lg border border-line px-3 py-2.5 outline-none focus:border-brand"
          />
        </label>

        <div className="mb-5">
          <div className="mb-1 flex items-center justify-between text-sm font-medium">
            <label htmlFor="web-password" className="text-muted">{t('Online password')}</label>
            <button type="button" className="px-1 py-1 text-brand-dark" disabled={busy}
              aria-controls="web-password" onClick={() => setShowPassword(v => !v)}>
              {t(showPassword ? 'Hide password' : 'Show password')}
            </button>
          </div>
          <input id="web-password" name="password" type={showPassword ? 'text' : 'password'}
            dir="ltr" autoComplete="current-password" autoCapitalize="none" autoCorrect="off" spellCheck={false}
            aria-describedby="web-password-hint"
            className="w-full rounded-lg border border-line px-3 py-2.5 outline-none focus:border-brand"
          />
          <p id="web-password-hint" className="mt-2 text-sm text-muted">
            {staging && <>{t('For the original test shop only, open')} <bdi dir="ltr" className="font-semibold">2 - Show test login</bdi>. </>}
            {t('Your PIN only unlocks the register.')}
          </p>
        </div>

        <button
          type="submit"
          disabled={busy}
          className="w-full rounded-lg bg-brand py-2.5 font-semibold text-white transition hover:bg-brand-dark disabled:opacity-60"
        >
          {busy ? t('Signing in…') : t('Sign in')}
        </button>

        {staging && <p className="mt-4 text-center text-xs text-muted">
          {t('Sending a photo? Scan the QR on the register. No sign-in needed.')}
        </p>}
        <button
          type="button"
          onClick={toggle}
          className="mt-4 w-full text-center text-xs text-faint hover:text-muted"
        >
          {lang === 'ar' ? 'English' : 'العربية'}
        </button>
      </form>
    </div>
  )
}
