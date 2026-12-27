// The recovery exercise uses a temporary Chrome profile with real IndexedDB
// and a private test directory. No shop credentials or Supabase connection.
import { build } from 'vite'
import { spawn } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { once } from 'node:events'
import { mkdtemp, rm } from 'node:fs/promises'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'

const chrome = process.env.CHROME_PATH || (process.platform === 'win32'
  ? join(process.env.ProgramFiles, 'Google', 'Chrome', 'Application', 'chrome.exe') : 'google-chrome')
const result = await build({
  configFile: false, envDir: false, publicDir: false, logLevel: 'warn',
  build: { write: false, lib: { entry: 'qa/register-recovery.ts', formats: ['es'] },
    rolldownOptions: { output: { codeSplitting: false } } },
})
const script = [result].flat()[0].output.find(f => f.type === 'chunk' && f.isEntry).code
const temp = resolve(tmpdir())
const root = await mkdtemp(join(temp, 'lensy-backup-'))
const server = createServer()
let backup

async function run(phase, profile) {
  const done = Promise.withResolvers()
  const prefix = '/' + randomUUID() + '/'
  const url = 'http://127.0.0.1:' + server.address().port
  const serve = async (req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    res.setHeader('Content-Security-Policy', "default-src 'none'; script-src 'self'; connect-src 'self'")
    if (req.headers.host !== new URL(url).host || !req.url.startsWith(prefix)) return res.writeHead(404).end()
    const file = req.url.slice(prefix.length)
    if (file === '') {
      res.setHeader('Content-Type', 'text/html')
      return res.end('<!doctype html><html data-phase="' + phase + '"><script type="module" src="run.js"></script></html>')
    }
    if (file === 'run.js') {
      res.setHeader('Content-Type', 'text/javascript')
      return res.end(script)
    }
    if (file === 'backup' && phase === 'restore' && req.method === 'GET') return res.end(backup)
    if (req.method !== 'POST' || req.headers.origin !== url) return res.writeHead(403).end()
    try {
      const pieces = []
      for await (const part of req) pieces.push(part)
      const data = Buffer.concat(pieces)
      if (file === 'backup' && phase === 'restart') backup = data
      else if (file === 'result') done.resolve(JSON.parse(data.toString()))
      else return res.writeHead(404).end()
      res.end()
    } catch (error) { done.reject(error); res.destroy() }
  }
  server.on('request', serve)
  const child = spawn(chrome, ['--headless', '--no-first-run', '--disable-background-networking',
    '--disable-extensions', '--enable-precise-memory-info', '--user-data-dir=' + join(root, profile),
    url + prefix], { stdio: 'ignore', windowsHide: true })
  child.on('error', done.reject)
  child.on('exit', code => done.reject(new Error('Chrome exited early: ' + code)))
  const timer = setTimeout(() => done.reject(new Error('Timed out in ' + phase)), 180000)
  try {
    const report = await done.promise
    if (report.error) throw new Error(phase + ': ' + report.error)
    console.log(phase, report)
  } finally {
    clearTimeout(timer)
    server.off('request', serve)
    if (child.pid && child.exitCode === null && child.signalCode === null) {
      const exited = once(child, 'exit')
      child.kill()
      await exited
    }
  }
}

try {
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  await run('create', 'primary')
  await run('restart', 'primary')
  if (!backup?.length) throw new Error('Missing backup after restart')
  await run('restore', 'spare')
} finally {
  server.close()
  server.closeAllConnections()
  if (dirname(root) === temp && root.startsWith(join(temp, 'lensy-backup-'))) {
    await rm(root, { recursive: true, force: true, maxRetries: 15, retryDelay: 100 })
  }
}
