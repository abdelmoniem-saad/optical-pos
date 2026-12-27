import { readFileSync, readdirSync } from 'node:fs'
import { build } from 'vite'
import { productionEnv, verifyBundle } from './release-settings.mjs'

const settings = productionEnv(process.env)
Object.assign(process.env, settings)
await build({ mode: 'register', envDir: false })
const dir = 'dist-register'
const js = readdirSync(dir + '/assets').filter(f => f.endsWith('.js'))
  .map(f => readFileSync(dir + '/assets/' + f, 'utf8')).join('\n')
verifyBundle({
  js, manifest: JSON.parse(readFileSync(dir + '/manifest.webmanifest', 'utf8')),
  key: settings.VITE_SUPABASE_ANON_KEY, origin: settings.VITE_REGISTER_ORIGIN,
})
console.log('Production register verified for', settings.VITE_REGISTER_ORIGIN)
