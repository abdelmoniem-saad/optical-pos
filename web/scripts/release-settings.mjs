import { createHash } from 'node:crypto'

const shared = Object.freeze({
  id: 'shared',
  branch: 'main',
  project: 'https://qhbprvavoudetjbyxrsn.supabase.co',
  phone: 'https://lensy-web.onrender.com',
  register: 'https://lensy-register.onrender.com',
  brand: 'LensyPOS',
  fingerprint: 'a123c7c8bdf5b73879089d32c50a7d4f8d1030eebe6ae0204ad543a450ae5176',
})
const staging = {
  project: 'https://fbikirmegkjoibdzurbk.supabase.co',
  fingerprint: '54c6a3675c671bbfd57c015a1409cd5479c2096c6830e206d01673fd5f0a7fbf',
}
const star = {
  id: 'star', branch: 'release/star-optics', brand: 'ST💫R Optics',
  phone: 'https://star-optics-phone.onrender.com',
  register: 'https://star-optics.onrender.com',
}

// Resolve the entire pair at once. Never inherit the shared project for a new
// customer. Only an explicitly provisioned Star project can serve either app.
export function deployment(env) {
  if (env.POS_DEPLOYMENT === 'shared') return shared
  if (env.POS_DEPLOYMENT !== 'star') throw Error('Choose POS_DEPLOYMENT=shared or star')
  const ref = env.STAR_PROJECT_REF
  const fingerprint = env.STAR_PUBLIC_KEY_SHA256
  if (!/^[a-z]{20}$/.test(ref) || !/^[a-f0-9]{64}$/.test(fingerprint)) {
    throw Error('Provision a dedicated Star project and pin its public browser key first')
  }
  const project = 'https://' + ref + '.supabase.co'
  if ([shared, staging].some(row => row.project === project || row.fingerprint === fingerprint)) {
    throw Error('Star cannot use the shared or staging database or key')
  }
  return Object.freeze({ ...star, project, fingerprint })
}

export function browserKey(key, target) {
  if (!key || createHash('sha256').update(key).digest('hex') !== target.fingerprint ||
      (target.id === 'star' && !/^sb_publishable_[A-Za-z0-9_-]+$/.test(key))) {
    throw Error('Expected the approved public browser key for this deployment')
  }
  return key
}

export function productionEnv(env, app) {
  const target = deployment(env)
  if ((env.RENDER || env.RENDER_GIT_BRANCH) && env.RENDER_GIT_BRANCH !== target.branch) {
    throw Error('This release branch is for a different deployment')
  }
  if (!['phone', 'register'].includes(app) || env.RENDER_EXTERNAL_URL !== target[app]) {
    throw Error('Unexpected Render site for this deployment')
  }
  if (env.VITE_SUPABASE_URL && env.VITE_SUPABASE_URL !== target.project) {
    throw Error('Conflicting Supabase project')
  }
  const register = app === 'register'
  return {
    VITE_POS_DEPLOYMENT: target.id,
    VITE_APP_BRAND: target.id === 'star' ? target.brand : '',
    VITE_LENSY_STAGING: 'false',
    VITE_DATA_MODE: register ? 'register' : 'cloud',
    VITE_SUPABASE_URL: target.project,
    VITE_SUPABASE_ANON_KEY: browserKey(env.VITE_SUPABASE_ANON_KEY, target),
    VITE_AUTH_EMAIL_DOMAIN: 'lensypos.local',
    ...(register && { VITE_REGISTER_ORIGIN: target.register, VITE_CLOUD_URL: target.phone }),
  }
}

export function verifyBundle({ js, manifest, key, origin, target }) {
  const foreign = target.id === 'shared' ? star : shared
  const projects = new Set(js.match(/https:\/\/[a-z]{20}\.supabase\.co/g))
  if (manifest.name !== target.brand + (origin ? ' Register' : '') ||
      manifest.display !== 'standalone' || manifest.start_url !== '/' ||
      projects.size !== 1 || !projects.has(target.project) || !js.includes(browserKey(key, target)) ||
      /sb_secret_|lensy-(?:phone|register)-test\.onrender\.com/.test(js) ||
      js.includes(foreign.phone) || js.includes(foreign.register) ||
      (target.id === 'shared' && js.includes(star.brand)) ||
      (origin ? origin !== target.register || !js.includes(origin) || !js.includes(target.phone)
        : js.includes(target.register))) {
    throw Error('Unexpected production app, origin or Supabase configuration')
  }
}
