// Read-only. No user login or shop data. Only the pinned public key is sent
// to the production API, never to the static sites or a redirect.
import { loadEnv } from 'vite'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { browserKey, deployment, verifyBundle } from './release-settings.mjs'
import { sameFile, sameWorker } from './compare-release.mjs'
import assert from 'node:assert/strict'

const [step] = process.argv.slice(2)
assert(['before', 'hold', 'released'].includes(step), 'Choose before, hold or released')
const released = step === 'released'
const target = deployment(process.env)
const { phone, project, brand, register } = target
const apiKey = step === 'hold' ? null : browserKey(
  target.id === 'star' ? process.env.VITE_SUPABASE_ANON_KEY : loadEnv('production', process.cwd()).VITE_SUPABASE_ANON_KEY, target)
const options = () => ({ redirect: 'error', signal: AbortSignal.timeout(25000) })
async function get(url, api = false) {
  const r = await fetch(url, { ...options(), headers: api ? { apikey: apiKey } : {} })
  assert.equal(r.status, 200, 'Unexpected response from ' + url + ' (' + r.status + ')')
  return Buffer.from(await r.arrayBuffer())
}

async function checkApp(site, origin) {
  const sw = (await get(site + '/sw.js')).toString()
  const paths = new Set(Array.from(sw.matchAll(/\{url:"([^"]+)",revision:/g), m => m[1]))
  assert(paths.has('index.html') && paths.has('manifest.webmanifest') && paths.has('pwa-512x512.png') &&
    paths.has('pwa-192x192.png') && paths.size > 10, 'Incomplete service worker')
  const runtime = sw.match(/define\(\["\.\/(workbox-[\w-]+)"\]/)?.[1]
  assert(runtime, 'Missing service worker runtime')
  paths.add(runtime + '.js')
  const assets = new Map()
  const queue = [...paths]
  await Promise.all(Array.from({ length: 5 }, async () => {
    while (queue.length) {
      const file = queue.pop()
      assert(/^(?:assets\/)?[\w.-]+\.(?:js|css|html|svg|png|woff2|webmanifest)$/.test(file), 'Unexpected asset')
      const data = await get(site + '/' + file)
      assert(data.length && (file === 'index.html' || !data.toString('utf8', 0, 80).includes('<!doctype html>')),
        'Missing static asset ' + file)
      if (released) {
        const local = readFileSync((origin ? 'dist-register/' : 'dist/') + file)
        assert(sameFile(file, local, data), 'Deployed asset differs from the reviewed build ' + file)
      }
      assets.set(file, data)
    }
  }))
  if (released) assert(sameWorker(sw, readFileSync((origin ? 'dist-register/' : 'dist/') + 'sw.js', 'utf8')), 'Wrong worker')
  const html = assets.get('index.html').toString()
  const entry = html.match(/src="\/(assets\/index-[\w-]+\.js)"/)?.[1]
  assert(assets.has(entry), 'Entrypoint missing from precache')
  for (const path of origin ? ['/', '/history'] : ['/', '/login', '/history', '/platform']) {
    assert((await get(site + path)).toString() === html, 'Check rewrite for ' + path)
  }
  const js = [...assets].filter(([name]) => name.endsWith('.js')).map(([, b]) => b.toString()).join('\n')
  verifyBundle({ js, manifest: JSON.parse(assets.get('manifest.webmanifest')), key: apiKey, origin, target })
  if (released && !origin) assert(js.includes('users!user_id'), 'Missing History cashier join')
  console.log(site, entry, assets.size, 'assets checked. Worker SHA-256', createHash('sha256').update(sw).digest('hex'))
}

if (step === 'hold') {
  assert.equal(target.id, 'star')
  const site = register
  const page = await get(site + '/')
  assert(page.toString().replaceAll('\r\n', '\n') === readFileSync('register-hold/index.html', 'utf8').replaceAll('\r\n', '\n') && page.toString().includes(brand),
    'Unexpected content on the reserved address')
  console.log(site, 'is reserved. The holding page has no login, service worker or shop data.')
} else {
  const settings = JSON.parse(await get(project + '/auth/v1/settings', true))
  assert.equal(settings.disable_signup, true, 'Verify signup settings')
  const version = Number(JSON.parse(await get(project + '/rest/v1/rpc/schema_version', true)))
  console.log('Public sign-up disabled. Database schema', version)
  assert.equal(version, released ? 34 : 33, 'Unexpected production schema')
  for (const fn of ['create-user', 'create-register', 'register-photo-drop']) {
    const response = await fetch(project + '/functions/v1/' + fn, {
      ...options(), method: 'OPTIONS', headers: { Origin: phone, 'Access-Control-Request-Method': 'POST' },
    })
    console.log(fn, 'OPTIONS', response.status)
    assert(released || fn === 'create-user' ? response.ok : response.status === 404, 'Review deployment of ' + fn)
  }
  await checkApp(phone)
  if (released) {
    await checkApp(register, register)
  }
}
