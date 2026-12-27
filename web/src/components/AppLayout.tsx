import { Suspense, useLayoutEffect, useRef, useState } from 'react'
import { Navigate, NavLink, Outlet, useLocation } from 'react-router-dom'
import { displayName, useAuth } from '../lib/auth'
import { useI18n } from '../i18n/LanguageContext'
import { GlobalSearch } from './GlobalSearch'
import { Calculator } from './Calculator'
import { PermissionsProvider, usePermissions } from '../data/permissions'
import { useMyLicense, useIsPlatformAdminQuery } from '../lib/licensing'
import { NAV_ITEMS } from '../routes/nav'
import { ReadOnlyBanner } from './ReadOnlyBanner'
import { appInitial, appName } from '../lib/appName'

/** Protected shell: redirects to /login when there's no Supabase session.
 *  Sidebar entries are filtered by the signed-in user's permissions. */
function AppShell() {
  const { user, loading, signOut } = useAuth()
  const { t, lang, toggle } = useI18n()
  const perms = usePermissions()
  const [calcOpen, setCalcOpen] = useState(false)
  const license = useMyLicense()
  const platform = useIsPlatformAdminQuery()
  const isPlatform = platform.data === true
  const cloud = import.meta.env.VITE_DATA_MODE !== 'register'
  const { pathname } = useLocation()
  const scrollRef = useRef<HTMLDivElement | null>(null)

  // Every tab starts at the top. Without this the one shared scroll container
  // keeps the previous tab's offset: a long History list left you mid-list, and
  // a short page (Settings) landed at its bottom.
  useLayoutEffect(() => {
    scrollRef.current?.scrollTo({ top: 0 })
  }, [pathname])

  // A vendor can have every permission code without a shop. Resolve the
  // vendor check before mounting a till or displaying an unlinked warning.
  if (loading || (cloud && user && (platform.isLoading || (isPlatform && license.isLoading)))) {
    return (
      <div className="flex min-h-full items-center justify-center text-muted">
        {t('Loading…')}
      </div>
    )
  }
  if (!user) return <Navigate to="/login" replace />

  if (!perms.loading && !perms.error && (!perms.active || perms.openAccess)) {
    return <div className="flex h-full flex-col items-center justify-center gap-4 bg-surface p-6 text-center">
      <h1 className="text-xl font-semibold text-brand-dark">{t(perms.active ? 'No position — no access':'Inactive')}</h1>
      <p className="max-w-md text-sm text-muted">{t('Assign an active position in Employees before setting exceptions.')}</p>
      <button onClick={() => signOut()} className="rounded-lg border border-line px-4 py-2">{t('Sign out')}</button>
    </div>
  }

  // Not linked to a store (migration 014). auth_store_id() no longer falls back
  // to matching the caller's EMAIL LOCAL PART against users.username, because
  // that let any auth identity with no staff row borrow whoever's username it
  // happened to match - and with it their store, role and data. The cost of
  // closing that is that an unprovisioned account now resolves to no store at
  // all, so it gets a plain explanation and a sign-out button rather than an
  // app shell full of empty screens.
  if (!isPlatform && !license.isLoading && !license.isError && license.data === null) {
    return (
      <div dir={lang === 'ar' ? 'rtl' : 'ltr'} className="flex h-full flex-col items-center justify-center bg-surface p-6 text-center">
        <div className="max-w-md rounded-2xl bg-white p-8 shadow-sm">
          <div className="mb-2 text-3xl">🧭</div>
          <h1 className="mb-2 text-xl font-bold text-danger">
            {t('This account is not linked to a store')}
          </h1>
          <p className="text-sm text-muted">
            {t(
              'Your sign-in worked, but no staff record points it at a shop, so there is nothing to show. Ask whoever administers this store to add your account.',
            )}
          </p>
          <p className="mt-2 text-xs text-faint">
            {t('Signed in as')} {user.email ?? displayName(user)}
          </p>
          <button
            onClick={() => signOut()}
            className="mt-4 rounded-lg border border-line px-4 py-2 text-sm text-muted hover:bg-surface"
          >
            {t('Sign out')}
          </button>
        </div>
      </div>
    )
  }

  // License gate: an expired (or missing) license blocks the whole app.
  const licenseState = license.data?.state
  const licenseGrace = cloud && !isPlatform && licenseState === 'grace'
  if (cloud && !isPlatform && license.data && (licenseState === 'expired' || licenseState === 'none')) {
    return (
      <div dir={lang === 'ar' ? 'rtl' : 'ltr'} className="flex h-full flex-col items-center justify-center bg-surface p-6 text-center">
        <div className="max-w-md rounded-2xl bg-white p-8 shadow-sm">
          <div className="mb-2 text-3xl">🔒</div>
          <h1 className="mb-2 text-xl font-bold text-danger">{t('License expired')}</h1>
          <p className="text-sm text-muted">
            {t('Your data is safe. Contact the vendor to renew the license for')}{' '}
            <span className="font-semibold">{license.data.store_name ?? ''}</span>
          </p>
          {license.data.expires_at && (
            <p className="mt-1 text-xs text-faint">{license.data.expires_at.slice(0, 10)}</p>
          )}
          <button
            onClick={() => signOut()}
            className="mt-4 rounded-lg border border-line px-4 py-2 text-sm text-muted hover:bg-surface"
          >
            {t('Sign out')}
          </button>
        </div>
      </div>
    )
  }

  // my_license_state returns a row even for a shop with no licence. A
  // dedicated platform account has no shop row. Keep its search and routes
  // scoped to Platform until a shop is confirmed.
  const platformOnly = cloud && isPlatform && !license.data
  if (platformOnly && pathname !== '/platform') return <Navigate to="/platform" replace />
  const visibleNav = platformOnly ? [] : NAV_ITEMS.filter((item) => perms.can(`${item.resource}.view` as never))
  if (cloud && isPlatform) visibleNav.unshift({ to: '/platform', label: 'Platform', resource: 'platform' })

  return (
    <div className="flex h-full overflow-hidden">
      <aside className="hidden w-38 shrink-0 flex-col bg-white shadow-sm sm:flex">
        <div className="flex items-center gap-2 px-4 py-4">
          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-brand font-bold text-white">
            {appInitial}
          </div>
          <bdi dir="ltr" className="font-semibold text-brand-dark">{appName}</bdi>
        </div>
        <nav className="flex-1 overflow-auto px-2 py-2">
          {visibleNav.map((item) => (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.end}
              className={({ isActive }) =>
                `mb-1 block rounded-lg px-3 py-2 text-sm font-medium transition ${
                  isActive ? 'bg-brand-bg text-brand-dark' : 'text-muted hover:bg-surface'
                }`
              }
            >
              {t(item.label)}
            </NavLink>
          ))}
          <button
            onClick={() => setCalcOpen(true)}
            className="mb-1 block w-full rounded-lg px-3 py-2 text-start text-sm font-medium text-muted transition hover:bg-surface"
          >
            🧮 {t('Calculator')}
          </button>
        </nav>
        <div className="space-y-2 border-t border-line/40 px-3 py-3 text-sm">
          {perms.openAccess && !perms.loading && (
            <p
              className="rounded-lg bg-warning-bg px-2 py-1 text-xs font-semibold text-warning"
              title={t(
                'No staff record is linked to this account, so access control is not applied.',
              )}
            >
              ⚠ {t('No position — no access')}
            </p>
          )}
          <button
            onClick={toggle}
            className="w-full rounded-lg border border-line px-3 py-2 text-muted hover:bg-surface"
          >
            {lang === 'ar' ? 'English' : 'العربية'}
          </button>
          <div className="truncate text-muted">{displayName(user)}</div>
          <button
            onClick={() => signOut()}
            className="w-full rounded-lg border border-line px-3 py-2 text-muted hover:bg-surface"
          >
            {t('Sign out')}
          </button>
        </div>
      </aside>

      <main className="flex min-w-0 flex-1 flex-col overflow-hidden">
        {perms.error && <div role="alert" className="bg-warning-bg px-4 py-2 text-sm text-warning">{t(perms.error)}</div>}
        {/* Read-only phone view (033 register_only). Renders nothing otherwise. */}
        <ReadOnlyBanner />
        {licenseGrace && (
          <div className="bg-warning-bg px-4 py-2 text-center text-xs font-semibold text-warning">
            {t('License expired - data is read-only during the grace period. Renew to continue working.')}
          </div>
        )}
        <header className="flex items-center gap-3 border-b border-line/40 bg-white px-4 py-2.5">
          {!platformOnly && (
            <div className="min-w-0 flex-1">
              {cloud && license.data?.store_name && (
                <bdi className="mb-1 block break-words text-sm font-semibold text-brand-dark">
                  {license.data.store_name}
                </bdi>
              )}
              <GlobalSearch />
            </div>
          )}
          <button
            onClick={() => setCalcOpen(true)}
            className="ms-auto rounded-lg border border-line px-3 py-2 text-sm text-muted hover:bg-surface"
            title={t('Calculator')}
          >
            🧮
          </button>
        </header>
        {/* pb-16 keeps the last row clear of the phone bottom bar. */}
        <div ref={scrollRef} className="flex-1 overflow-auto pb-16 sm:pb-0">
          <Suspense fallback={<div className="p-6 text-sm text-muted">{t('Loading…')}</div>}>
            <Outlet />
          </Suspense>
        </div>
      </main>

      {/* Phones have no sidebar, so every permitted tab stays reachable from a
          bottom bar - which also carries the language toggle and sign-out that
          otherwise live only in the (hidden) sidebar. */}
      <nav className="fixed inset-x-0 bottom-0 z-40 flex items-center gap-1 overflow-x-auto border-t border-line bg-white px-1 py-1 sm:hidden">
        {visibleNav.map((item) => (
          <NavLink
            key={item.to}
            to={item.to}
            end={item.end}
            className={({ isActive }) =>
              `shrink-0 rounded-lg px-3 py-1.5 text-xs font-medium transition ${
                isActive ? 'bg-brand-bg text-brand-dark' : 'text-muted'
              }`
            }
          >
            {t(item.label)}
          </NavLink>
        ))}
        <button
          onClick={toggle}
          className="ms-auto shrink-0 rounded-lg px-3 py-1.5 text-xs font-semibold text-muted"
        >
          {lang === 'ar' ? 'EN' : 'ع'}
        </button>
        <button
          onClick={() => signOut()}
          className="shrink-0 rounded-lg px-3 py-1.5 text-xs font-semibold text-danger"
        >
          {t('Sign out')}
        </button>
      </nav>

      {calcOpen && <Calculator onClose={() => setCalcOpen(false)} />}
    </div>
  )
}

export function AppLayout() {
  // The provider needs auth context, which wraps this route - so it lives
  // here rather than at the router root.
  return (
    <PermissionsProvider>
      <AppShell />
    </PermissionsProvider>
  )
}
