// Smoke-test only the compiled register, on a random loopback origin and
// in a new disposable Chrome profile. Never seed a normal browser or shop.
import { spawn } from 'node:child_process'
import { createServer } from 'node:http'
import { once } from 'node:events'
import { mkdtemp, readFile, readdir, rm } from 'node:fs/promises'
import { join, resolve, dirname } from 'node:path'
import { tmpdir } from 'node:os'
import { randomUUID } from 'node:crypto'

async function smoke() {
  let frame = document.querySelector('iframe')
  const win = () => frame.contentWindow
  const doc = () => frame.contentDocument
  const sleep = n => new Promise(resolve => setTimeout(resolve, n))
  const body = () => doc()?.body?.innerText ?? ''
  const assert = (ok, message) => { if (!ok) throw new Error(message) }
  const steps = []
  async function until(find, label) {
    for (let n = 0; n < 160; n++) {
      const value = find()
      if (value) return value
      await sleep(50)
    }
    throw new Error('Timed out waiting for ' + label)
  }
  const button = text => Array.from(doc().querySelectorAll('button')).find(b => b.innerText.includes(text) && !b.disabled)
  async function click(text) {
    const target = await until(() => button(text), text)
    target.click()
    await sleep(100)
  }
  async function type(selector, value) {
    const input = await until(() => doc().querySelector(selector), selector)
    input.focus()
    await sleep(30)
    Object.getOwnPropertyDescriptor(win().HTMLInputElement.prototype, 'value').set.call(input, value)
    input.dispatchEvent(new (win().Event)('input', { bubbles: true }))
    await sleep(80)
    input.blur()
    await sleep(80)
  }
  const request = req => new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error)
  })
  const uid = crypto.randomUUID()
  const pin = '594862'
  async function seed(db) {
    const store_id = crypto.randomUUID()
    const role_id = crypto.randomUUID()
    const salt = crypto.getRandomValues(new Uint8Array(16))
    const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(pin), 'PBKDF2', false, ['deriveBits'])
    const iterations = 600000
    const hash = new Uint8Array(await crypto.subtle.deriveBits({ name: 'PBKDF2', salt, iterations, hash: 'SHA-256' }, key, 256))
    const tx = db.transaction(['meta', 'users', 'roles', 'credentials', 'inventory'], 'readwrite')
    const meta = tx.objectStore('meta')
    assert(!await request(meta.get('store')), 'Refusing to seed a configured PC')
    meta.add({ id: store_id, owner_uid: uid, name: 'Sample Optical', time_zone: 'Africa/Cairo', allow_negative_stock: true }, 'store')
    meta.add({ epoch: 1 }, 'register')
    meta.add({ state: 'active' }, 'license')
    tx.objectStore('roles').add({ id: role_id, store_id, name: 'Admin' })
    tx.objectStore('users').add({ id: uid, store_id, username: 'qa', full_name: 'Test Owner', role_id, is_active: true })
    tx.objectStore('credentials').add({ userId: uid, salt, hash, iterations, failures: 0, until: 0, revision: crypto.randomUUID() })
    tx.objectStore('inventory').add({ id: crypto.randomUUID(), store_id, name: 'Test case', category: 'Accessory',
      sale_price: 100, cost_price: 30, stock_qty: 5, sku: 'CASE01' })
    await new Promise((resolve, reject) => { tx.oncomplete = resolve; tx.onabort = () => reject(tx.error) })
  }
  async function report(result) {
    await fetch('/__result', { method: 'POST', body: JSON.stringify({ ...result, steps }) })
  }
  async function unlock() {
    if (button('English')) await click('English')
    await click('Test Owner')
    await type('input[type=password]', pin)
    await click('Unlock')
    await until(() => button('Lock'), 'unlocked register')
  }
  try {
    frame.src = '/'
    await until(() => button('English'), 'unconfigured register')
    await click('English')
    assert(body().includes('Register setup required'), 'Missing setup guard')
    await click('Set up or restore')
    await until(() => body().includes('Register setup'), 'setup dialog')
    assert(doc().querySelector('select')?.options.length === 3, 'Missing recovery option')
    await click('Cancel')
    const db = await request(indexedDB.open('lensy-register'))
    await seed(db)
    const all = name => request(db.transaction(name).objectStore(name).getAll())
    await Promise.race([navigator.serviceWorker.ready, sleep(12000).then(() => { throw new Error('Precache did not finish') })])
    steps.push('setup guard and precache')
    // The HTTP server will now refuse every asset, including index.html.
    await fetch('/__offline', { method: 'POST' })
    win().location.reload()
    await until(() => body().includes('Test Owner'), 'cached lock screen')
    const attempts = []
    function offline() {
      assert(win().navigator.serviceWorker.controller, 'Missing service worker')
      win().fetch = async url => { attempts.push(String(url)); throw new Error('Offline') }
    }
    offline()
    await unlock()
    await click('waiting to sync')
    await until(() => body().includes('Last sync'), 'register sync details')
    assert(body().includes('Register setup required') && !button('Sync now'), 'Unprovisioned worker was enabled')
    await click('waiting to sync')
    steps.push('Local queue visible, no register credentials or network')
    await click('Accessories')
    await type('input[placeholder="Name *"]', 'Sample customer')
    await click('Continue with Customer')
    await type('input[placeholder*="Quick add"]', 'CASE01')
    const quick = doc().querySelector('input[placeholder*="Quick add"]')
    quick.parentElement.querySelector('button').click()
    await until(() => body().includes('Test case'), 'quick add')
    await sleep(450)
    await click('Lock')
    await until(() => body().includes('Test Owner'), 'locked register')
    assert(!body().includes('Sample customer'), 'Leaked customer on lock screen')
    await unlock()
    await until(() => body().includes('Test case'), 'restored cart')
    steps.push('PIN, customer, quick add, lock and draft recovery')
    const primary = frame
    const secondary = document.createElement('iframe')
    frame = secondary
    frame.src = '/'
    document.body.appendChild(frame)
    await until(() => button('English') && body().includes('Test Owner'), 'independent locked window')
    offline()
    await unlock()
    await until(() => body().includes('Test case'), 'same draft in the second window')
    frame = primary
    await click('Cash')
    await click('Finish Checkout')
    await until(() => body().includes('Order Saved'), 'receipt')
    assert((await all('sales'))[0].amount_paid === 100, 'Wrong collected amount')
    frame = secondary
    await until(() => body().includes('Order Saved'), 'receipt in the second window')
    assert((await all('sales')).length === 1, 'Second window duplicated the sale')
    frame.remove()
    frame = primary
    steps.push('two independent sessions, same draft, one receipt in both windows')
    await click('Done')
    await click('Finish Checkout')
    await until(() => body().includes('Order Updated'), 're-checkout')
    await click('+ New Sale')
    await click('Glasses')
    await type('input[placeholder="Name *"]', 'Second customer')
    await click('Continue with Customer')
    await type('input[data-rxc="9"]', 'Sample frame')
    assert(!body().includes('Attach from mobile'), 'Cloud QR exposed')
    const photo = doc().querySelector('input[type=file]')
    const canvas = doc().createElement('canvas')
    canvas.width = 800
    const blob = await new Promise(resolve => canvas.toBlob(resolve))
    const drop = new (win().DataTransfer)()
    drop.items.add(new (win().File)([blob], 'sample.png', { type: 'image/png' }))
    photo.files = drop.files
    photo.dispatchEvent(new (win().Event)('change', { bubbles: true }))
    await until(() => body().includes('View Image'), 'saved local photo')
    await type('label input[type="number"]', '160')
    await click('Cash')
    await click('Finish Checkout')
    await until(() => body().includes('Order Saved'), 'exam checkout')
    assert((await all('order_examinations')).some(r => r.frame_info === 'Sample frame'), 'Missing frame exam')
    assert((await all('inventory')).some(r => r.name === 'Sample frame' && r.stock_qty === -1), 'Missing stock movement')
    const [image] = await all('images')
    assert(image?.status === 'pending' && image.full.size && image.thumb.size && image.ref_seq, 'Photo missing from local order')
    steps.push('cash checkout, receipt, re-checkout, exam, new frame, local photo, thumbnail and stock')
    await click('waiting to sync')
    let backup
    // Capture the browser download entirely in memory in the disposable
    // frame. Never write even test backups to the user's Downloads directory.
    const createURL = win().URL.createObjectURL.bind(win().URL)
    win().URL.createObjectURL = file => {
      if (file.type === 'application/json') backup = file
      return createURL(file)
    }
    const clickLink = win().HTMLAnchorElement.prototype.click
    win().HTMLAnchorElement.prototype.click = function () { if (!this.download) clickLink.call(this) }
    await click('Download backup')
    await click('Continue')
    await until(() => backup, 'offline backup download')
    const raw = await backup.text()
    const data = JSON.parse(raw)
    assert(data.format === 'lensy-register-backup' && data.mirror.sales.length === 2 && data.images[0].full,
      'Offline backup is missing sales or photo')
    assert(!raw.includes('credentials') && !raw.includes('password_hash') && !raw.includes('session:'),
      'Private credentials in backup')
    await click('Owner recovery')
    await until(() => body().includes('Restore a backup offline') ||
      Array.from(doc().querySelectorAll('option')).some(opt => opt.value === 'file'), 'owner recovery options')
    await click('Cancel')
    steps.push('setup and owner recovery dialogs, offline backup with photos and without credentials')
    backup = null
    await click('waiting to sync')
    doc().querySelector('a[href="/close-shift"]').click()
    await type('#counted-cash', '260')
    await click('Close the shift')
    const confirmClose = await until(() => Array.from(doc().querySelectorAll('[role="dialog"] button'))
      .find(b => b.innerText.includes('Close the shift')), 'confirm close')
    confirmClose.click()
    await until(() => backup, 'automatic shift backup')
    const daily = JSON.parse(await backup.text())
    assert(daily.mirror.shift_closes.length === 1 && daily.outbox.at(-1).k === 'shift.close',
      'Backup omitted the committed close')
    steps.push('automatic offline backup includes the committed shift close')
    doc().querySelector('a[href="/"]').click()
    await until(() => win().location.pathname === '/', 'return to till')
    win().location.reload()
    await until(() => body().includes('Test Owner') && !!button('English'), 'reload lock')
    assert(!body().includes('Sample customer'), 'Reload restored an actor')
    offline()
    await unlock()
    await until(() => button('Glasses'), 'clean wizard after checkout')
    const ops = await all('outbox')
    assert(ops.some(o => o.k === 'session.end' && o.p.reason === 'reload'), 'Unclaimed session was not closed')
    assert(ops.filter(o => o.k === 'sale.create').length === 2 && (await all('sales')).length === 2, 'Duplicate sale')
    assert((await all('sale_payments')).length === 2, 'Duplicate payment')
    assert(!localStorage.length && !sessionStorage.length, 'Unexpected web storage keys ' +
      JSON.stringify([Object.keys(localStorage), Object.keys(sessionStorage)]))
    assert(!attempts.length, 'Unexpected fetch calls during checkout')
    steps.push('offline reload, locked boot, no duplicate receipts or payments, no web storage keys, zero app fetches')
    db.close()
    await report({ ok: true })
  } catch (e) {
    await report({ ok: false, error: e.message, view: body().slice(-720) })
  }
}

const root = resolve('dist-register')
const paths = new Set((await readdir(root, { recursive: true })).map(p => '/' + p.replaceAll('\\', '/')))
if (!paths.has('/sw.js') || !(await readFile(join(root, 'manifest.webmanifest'), 'utf8')).includes('LensyPOS Register')) {
  throw new Error('Build the register first')
}
const types = { html: 'text/html', css: 'text/css', js: 'text/javascript', webmanifest: 'application/manifest+json',
  svg: 'image/svg+xml', png: 'image/png', woff2: 'font/woff2' }
const token = randomUUID()
const { promise, resolve: done, reject } = Promise.withResolvers()
let offline = false
const server = createServer(async (req, res) => {
  res.setHeader('Cache-Control', 'no-store')
  const path = req.url === '/' ? '/index.html' : req.url
  if (path === '/' + token) {
    res.setHeader('Content-Type', 'text/html; charset=utf-8')
    return res.end('<!doctype html><body><iframe width="1500" height="950"></iframe><script>(' + smoke.toString() + ')()</script>')
  }
  if (req.method === 'POST' && path === '/__offline') { offline = true; return res.end() }
  if (req.method === 'POST' && path === '/__result') {
    let body = ''
    for await (const part of req) body += part
    res.end()
    try { done(JSON.parse(body)) } catch (e) { reject(e) }
    return
  }
  const asset = path.split('?')[0]
  if (offline || !paths.has(asset)) return res.writeHead(503).end()
  res.setHeader('Content-Type', types[asset.split('.').pop()] ?? 'application/octet-stream')
  res.setHeader('Content-Security-Policy', "connect-src 'self'")
  try { res.end(await readFile(join(root, asset))) } catch { res.writeHead(404).end() }
})
server.listen(0, '127.0.0.1')
await once(server, 'listening')
const temp = resolve(tmpdir())
const profile = await mkdtemp(join(temp, 'lensy-register-smoke-'))
const chrome = process.env.CHROME_PATH || (process.platform === 'win32'
  ? join(process.env.ProgramFiles, 'Google', 'Chrome', 'Application', 'chrome.exe') : 'google-chrome')
const child = spawn(chrome, ['--headless', '--no-first-run', '--disable-background-networking', '--disable-background-timer-throttling',
  '--disable-renderer-backgrounding', '--enable-logging=stderr',
  '--disable-extensions', '--user-data-dir=' + profile, 'http://127.0.0.1:' + server.address().port + '/' + token],
{ stdio: ['ignore', 'ignore', 'pipe'], windowsHide: true })
child.stderr.on('data', data => {
  if (String(data).includes('CONSOLE')) console.error(String(data).slice(0, 300))
})
child.on('error', reject)
child.on('exit', code => reject(new Error('Chrome exited with code ' + code)))
const timeout = setTimeout(() => reject(new Error('Chrome smoke test timed out')), 60000)
try {
  const result = await promise
  console.log(result)
  if (!result.ok) process.exitCode = 1
} finally {
  clearTimeout(timeout)
  server.close()
  server.closeAllConnections()
  if (child.pid && child.exitCode == null && child.signalCode == null) {
    const exited = once(child, 'exit')
    child.kill()
    await exited
  }
  if (dirname(resolve(profile)) === temp && profile.startsWith(join(temp, 'lensy-register-smoke-'))) {
    await rm(profile, { recursive: true, force: true, maxRetries: 15, retryDelay: 100 })
  }
}
