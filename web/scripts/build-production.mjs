import { readFileSync, readdirSync } from 'node:fs'
import { build } from 'vite'
import { deployment, productionEnv, verifyBundle } from './release-settings.mjs'

const app = process.argv[2]
const target = deployment(process.env)
const settings = productionEnv(process.env, app)
for (const name of Object.keys(process.env)) {
  if (name.startsWith('VITE_')) delete process.env[name]
}
Object.assign(process.env, settings)
await build({ mode: app === 'register' ? 'register' : 'production', envDir: false })
const dir = app === 'register' ? 'dist-register' : 'dist'
const js = readdirSync(dir + '/assets').filter(f => f.endsWith('.js'))
  .map(f => readFileSync(dir + '/assets/' + f, 'utf8')).join('\n')
verifyBundle({
  js, manifest: JSON.parse(readFileSync(dir + '/manifest.webmanifest', 'utf8')),
  key: settings.VITE_SUPABASE_ANON_KEY, origin: settings.VITE_REGISTER_ORIGIN, target,
})
console.log('Production build verified for', target[app])
