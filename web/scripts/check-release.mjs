import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import png from 'pngjs'
import { sameFile, sameWorker } from './compare-release.mjs'
import { createHash } from 'node:crypto'
import { deployment, productionEnv, verifyBundle } from './release-settings.mjs'


test('only lossless recompression of a known icon is acceptable', () => {
  const name = 'pwa-192x192.png'
  const original = readFileSync('public/' + name)
  const pixels = png.PNG.sync.read(original)
  const copy = png.PNG.sync.write(pixels, { deflateLevel: 1 })
  assert(sameFile(name, original, copy))
  assert(!sameFile('index.js', original, copy))
  pixels.data[0] ^= 1
  assert(!sameFile(name, original, png.PNG.sync.write(pixels)))
  assert(!sameFile(name, original, copy.subarray(0, 60)))
})
test('worker comparison ignores only precache order', () => {
  const a = '{url:"index.html",revision:"ab"}'
  const b = '{url:"assets/site.js",revision:null}'
  const worker = entries => 's.precacheAndRoute([' + entries.join(',') + '],{});s.cleanupOutdatedCaches()'
  const base = worker([a, b])
  assert(sameWorker(base, worker([b, a])))
  assert(!sameWorker(base, worker([b, a, a])))
  assert(!sameWorker(base, worker([b, a.replace('ab', 'ac')])))
  assert(!sameWorker(base, worker([b, a]) + ';extra()'))
})
const key = 'sb_publishable_mock-only'
const star = {
  POS_DEPLOYMENT: 'star', STAR_PROJECT_REF: 'abcdefghijklmnopqrst',
  STAR_PUBLIC_KEY_SHA256: createHash('sha256').update(key).digest('hex'),
  VITE_SUPABASE_ANON_KEY: key,
}
const shared = deployment({ POS_DEPLOYMENT: 'shared' })
test('each production Blueprint has a manually released phone and register from the same family', () => {
  for (const [file, target] of [['render.yaml', shared], ['render-register.yaml', deployment(star)]]) {
    const [, ...sites] = readFileSync('../' + file, 'utf8').split(/^  - type: web\s*$/m)
    assert.equal(sites.length, 2)
    for (const [i, app] of ['phone', 'register'].entries()) {
      const site = sites[i]
      const name = new URL(target[app]).hostname.split('.')[0]
      assert.equal(site.match(/^    name: (.+)$/m)?.[1], name)
      assert.equal(site.match(/^    branch: (.+)$/m)?.[1], target.branch)
      assert.match(site, /^    autoDeployTrigger: "off"$/m)
      assert.equal(site.match(/key: POS_DEPLOYMENT\s+value: (\w+)/)?.[1], target.id)
      assert(site.includes('npm run build:' + app + ':production'))
      const sources = [...site.matchAll(/^          name: (.+)$/gm)].map(m => m[1])
      assert.equal(sources.length, i === 0 ? 0 : target.id === 'star' ? 3 : 2)
      for (const source of sources) assert.equal('https://' + source + '.onrender.com', target.phone)
    }
  }
})
test('production requires an explicit target and a separate pinned Star project', () => {
  for (const env of [{}, { POS_DEPLOYMENT: 'star' }, { POS_DEPLOYMENT: 'staging' },
    { ...star, STAR_PROJECT_REF: 'qhbprvavoudetjbyxrsn' }, { ...star, STAR_PROJECT_REF: 'fbikirmegkjoibdzurbk' },
    { ...star, STAR_PUBLIC_KEY_SHA256: shared.fingerprint }]) assert.throws(() => deployment(env))
})
test('a build cannot select the wrong host, database, key or app', () => {
  const target = deployment(star)
  for (const app of ['phone', 'register']) {
    const env = { ...star, RENDER_EXTERNAL_URL: target[app] }
    const settings = productionEnv(env, app)
    assert.throws(() => productionEnv({ ...env, RENDER_GIT_BRANCH: 'main' }, app))
    assert.equal(productionEnv({ ...env, RENDER_GIT_BRANCH: 'release/star-optics' }, app).VITE_POS_DEPLOYMENT, 'star')
    assert.equal(settings.VITE_SUPABASE_URL, target.project)
    assert.equal(settings.VITE_REGISTER_ORIGIN, app === 'register' ? target.register : undefined)
    assert.equal(settings.VITE_CLOUD_URL, app === 'register' ? target.phone : undefined)
    for (const url of ['', shared[app], target[app] + '/', target[app] + '.example.org', 'https://lensy-phone-test.onrender.com']) {
      assert.throws(() => productionEnv({ ...env, RENDER_EXTERNAL_URL: url }, app))
    }
    assert.throws(() => productionEnv(env, app === 'phone' ? 'register' : 'phone'))
    assert.throws(() => productionEnv({ ...env, VITE_SUPABASE_URL: shared.project }, app))
    assert.throws(() => productionEnv({ ...env, VITE_SUPABASE_ANON_KEY: 'sb_secret_example' }, app))
  }
})
test('the built bundle cannot contain the other project or QR destination', () => {
  const target = deployment(star)
  const js = [target.project, key, target.phone, target.register].join(' ')
  const manifest = { name: target.brand + ' Register', start_url: '/', display: 'standalone' }
  const args = { js, manifest, key, origin: target.register, target }
  verifyBundle(args)
  for (const extra of [shared.phone, shared.project, shared.register, 'sb_secret_', 'https://lensy-phone-test.onrender.com']) {
    assert.throws(() => verifyBundle({ ...args, js: js + ' ' + extra }))
  }
})
