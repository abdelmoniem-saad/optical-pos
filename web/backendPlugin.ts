import { fileURLToPath } from 'node:url'
import { normalizePath, type Plugin } from 'vite'

export function dataMode(env: Record<string, unknown>) {
  const mode = env.VITE_DATA_MODE ?? 'cloud'
  for (const key of Object.keys(env)) {
    if (mode === 'register' && (key === 'VITE_REGISTER_ORIGIN' || key === 'VITE_CLOUD_URL')) {
      const origin = String(env[key])
      if (!origin.startsWith('https://') || new URL(origin).origin !== origin) throw new Error('Invalid register origin for ' + key)
      if (env.VITE_CLOUD_URL === env.VITE_REGISTER_ORIGIN) throw new Error('Use separate register and cloud origins')
      continue
    }
    if (/^VITE_(DATA|D[A-Z]{2,3}_?MOD|REGISTER|OFFLINE|READ_ONLY|CLOUD_URL)/i.test(key) && key !== 'VITE_DATA_MODE') {
      throw new Error('Unexpected build flag ' + key + '. Use VITE_DATA_MODE.')
    }
  }
  if (mode !== 'cloud' && mode !== 'register') throw new Error('Invalid VITE_DATA_MODE')
  return mode
}

// Resolve before importing any application code. Never switch data stores
// in response to an outage, a query parameter or a user preference.
export function backendPlugin(): Plugin {
  let register = false
  return {
    name: 'lensy-backend',
    enforce: 'pre',
    configResolved({ env }) {
      register = dataMode(env) === 'register'
    },
    resolveId(id) {
      const path = id === '@backend' ? (register ? 'data/backend/local/index' : 'data/backend/cloud/index')
        : id === '@cache' ? (register ? 'lib/register/cache' : 'lib/queryClient') : null
      // Match Vite's canonical IDs on Windows too. Two spellings of one
      // module would create two independent session and cache singletons.
      if (path) return normalizePath(fileURLToPath(new URL('./src/' + path + '.ts', import.meta.url)))
    },
    generateBundle(_, bundle) {
      for (const entry of Object.values(bundle)) {
        if (entry.type !== 'chunk') continue
        if (register && Object.keys(entry.modules).some(path =>
          /\/src\/(data\/backend\/cloud\/|lib\/(supabase|queryClient|checkoutJournal)\.ts|features\/(mobile|platform)\/|cloudApp\.tsx)/.test(path.replaceAll('\\', '/')))) {
          this.error('Cloud module found in register chunk ' + entry.fileName)
        }
        if (!register && /\bindexedDB\b|lensy-register/.test(entry.code)) {
          this.error(`Register code found in cloud bundle ${entry.fileName}`)
        }
      }
    },
  }
}
