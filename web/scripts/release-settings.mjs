import { createHash } from 'node:crypto'

export const project = 'https://qhbprvavoudetjbyxrsn.supabase.co'
export const phone = 'https://lensy-web.onrender.com'
export const brand = 'ST💫R Optics'

// Only accept the reviewed PUBLIC browser key. Rotate this fingerprint and
// both builds together. Never print a rejected credential in CI or Render.
export function browserKey(key) {
  if (!key || createHash('sha256').update(key).digest('hex') !==
    'a123c7c8bdf5b73879089d32c50a7d4f8d1030eebe6ae0204ad543a450ae5176') {
    throw Error('Expected the production public browser key')
  }
  return key
}

export function registerAddress({ REGISTER_ADDRESS: address, RENDER_EXTERNAL_URL: render }) {
  if (address === 'use-render-address') {
    if (!/^https:\/\/star-optics(?:-(?!test\b)[a-z0-9]+)?\.onrender\.com$/.test(render)) {
      throw Error('Expected the production register static site on Render')
    }
    return render
  }
  const url = URL.canParse(address) && new URL(address)
  if (!url || url.origin !== address || url.protocol !== 'https:' || url.port ||
      !/^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/.test(url.hostname) ||
      /(?:^|\.)(?:onrender\.com|supabase\.co|example\.(?:org|net|com)|localhost|local|test|invalid|example)$/.test(url.hostname)) {
    throw Error('Set REGISTER_ADDRESS to the permanent HTTPS origin of the register')
  }
  return address
}

export function productionEnv(env) {
  return {
    VITE_REGISTER_ORIGIN: registerAddress(env),
    VITE_APP_BRAND: brand,
    VITE_CLOUD_URL: phone,
    VITE_LENSY_STAGING: 'false',
    VITE_DATA_MODE: 'register',
    VITE_SUPABASE_URL: project,
    VITE_SUPABASE_ANON_KEY: browserKey(env.VITE_SUPABASE_ANON_KEY),
    VITE_AUTH_EMAIL_DOMAIN: 'lensypos.local',
  }
}

export function verifyBundle({ js, manifest, key, origin }) {
  if (manifest.name !== (origin ? brand + ' Register' : 'LensyPOS') ||
      manifest.display !== 'standalone' || manifest.start_url !== '/' ||
      !js.includes(project) || !js.includes(browserKey(key)) ||
      /fbikirmegkjoibdzurbk|sb_secret_|lensy-(?:phone|register)-test\.onrender\.com/.test(js) ||
      (origin ? !js.includes(origin) || !js.includes(phone) : js.includes('lensy-register'))) {
    throw Error('Unexpected production app, origin or Supabase configuration')
  }
}
