import { fileURLToPath } from 'node:url'
import type { Plugin } from 'vite'

// One static entry point for production, Vitest and the isolated QA build.
// Register mode gets its own implementation in Phase 3b. Until then an
// explicit request for it must fail before a cloud build can be published.
export function backendPlugin(): Plugin {
  return {
    name: 'lensy-backend',
    enforce: 'pre',
    configResolved({ env }) {
      const mode = env.VITE_DATA_MODE ?? 'cloud'
      if (mode !== 'cloud') {
        throw new Error('Unsupported VITE_DATA_MODE. Only "cloud" is available in this build.')
      }
    },
    resolveId(id) {
      if (id === '@backend') return fileURLToPath(new URL('./src/data/backend/cloud/index.ts', import.meta.url))
    },
    generateBundle(_, bundle) {
      for (const entry of Object.values(bundle)) {
        if (entry.type === 'chunk' && /\bindexedDB\b|lensy-register/.test(entry.code)) {
          this.error(`Register code found in cloud bundle ${entry.fileName}`)
        }
      }
    },
  }
}
