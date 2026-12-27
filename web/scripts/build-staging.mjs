// Only for the two disposable sites. Do not fall back to .env.local or the
// regular register QR base. Both outputs use a single isolated project.
import { build } from 'vite'
import { createHash } from 'node:crypto'
import { readFileSync, readdirSync } from 'node:fs'

const target = process.argv[2]
const { STAGING_PUBLISHABLE_KEY: key, RENDER_EXTERNAL_URL: origin, STAGING_PHONE_ORIGIN: phone } = process.env
const isPhone = value => /^https:\/\/lensy-phone-test(-[a-z0-9]+)?\.onrender\.com$/.test(value)
const isRegister = value => /^https:\/\/lensy-register-test(-[a-z0-9]+)?\.onrender\.com$/.test(value)
if (target === 'phone' ? !isPhone(origin) : target !== 'register' || !isRegister(origin) || !isPhone(phone)) {
  throw Error('Expected the isolated Render staging sites')
}
if (!key?.startsWith('sb_publishable_') || createHash('sha256').update(key).digest('hex') !== '54c6a3675c671bbfd57c015a1409cd5479c2096c6830e206d01673fd5f0a7fbf') {
  throw Error('Expected the browser key from the isolated staging project')
}
const register = target === 'register'
const url = 'https://fbikirmegkjoibdzurbk.supabase.co'
Object.assign(process.env, {
  VITE_LENSY_STAGING: 'true',
  VITE_DATA_MODE: register ? 'register' : 'cloud',
  VITE_SUPABASE_URL: url,
  VITE_SUPABASE_ANON_KEY: key,
  VITE_AUTH_EMAIL_DOMAIN: 'lensypos.local',
  ...(register && { VITE_REGISTER_ORIGIN: origin, VITE_CLOUD_URL: phone }),
})
await build({ mode: register ? 'register' : 'production', envDir: false })

const dir = register ? 'dist-register' : 'dist'
const js = readdirSync(dir + '/assets').filter(f => f.endsWith('.js'))
  .map(f => readFileSync(dir + '/assets/' + f, 'utf8')).join('\n')
if (!js.includes(url) || !js.includes(key) || js.includes('qhbprvavoudetjbyxrsn') ||
    js.includes('lensy-web.onrender.com') || js.includes('sb_secret_') ||
    (register && (!js.includes(origin) || !js.includes(phone)))) {
  throw Error('Refusing to publish an unverified staging build')
}
console.log('Verified Lensy test build for', origin)
