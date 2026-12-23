import { readFileSync, readdirSync } from 'node:fs'
import { posix } from 'node:path'
import { preProcessFile } from 'typescript'
import { describe, expect, it } from 'vitest'

const cloudOnly = new Set([
  'features/platform/PlatformPage.tsx',
  'features/mobile/MUploadPage.tsx',
  'data/platformReports.ts',
  'data/storageCleanup.ts',
])

// Resolve imports relative to each file so './supabase', barrel exports,
// multi-line imports and dynamic imports cannot bypass the boundary.
function sources() {
  return readdirSync('src', { recursive: true, encoding: 'utf8' })
    .filter(p => /\.tsx?$/.test(p) && !/\.test\.tsx?$/.test(p))
    .map(p => p.replaceAll('\\', '/'))
    .map(path => {
      const source = readFileSync('src/' + path, 'utf8')
      const imports = preProcessFile(source, true, true).importedFiles.map(({ fileName }) => {
        const id = fileName.replace(/\.[jt]sx?$/, '')
        return id.startsWith('.') ? posix.join(posix.dirname(path), id) : id
      })
      return { path, imports }
    })
}

describe('backend boundary', () => {
  const files = sources()
  it('keeps the retired v1 data modules out of the register and cloud builds', () => {
    const retired = /(?:^|\/)(?:repository\w*|wizardStore)(?:\.|$)|\badoptPhoneImages\b/
    expect(files.filter(({ path, imports }) =>
      retired.test(path) || imports.some(id => retired.test(id)) ||
      /\badoptPhoneImages\b/.test(readFileSync('src/' + path, 'utf8')))).toEqual([])
  })

  it('isolates cloud operations, register sync and temporary owner reauthentication', () => {
    const offenders: string[] = []
    for (const { path, imports } of files) {
      if (path === 'lib/supabase.ts') continue
      const cloud = path.startsWith('data/backend/cloud/')
      for (const id of imports) {
        if (['lib/register/owner.ts', 'lib/register/registerClient.ts'].includes(path) && id === '@supabase/supabase-js') continue
        const client = /(^|\/)lib\/supabase$/.test(id)
        const concrete = /(^|\/)backend\/(cloud|local)(\/|$)/.test(id)
        const localEntry = (path === 'registerMain.ts' || path === 'data/backend/types.ts' || path.startsWith('data/backend/local/'))
          && id.startsWith('data/backend/local/')
        if (id.startsWith('@supabase/') || ((client || (concrete && !localEntry)) && !cloud && !cloudOnly.has(path))) {
          offenders.push(path + ' imports ' + id)
        }
      }
    }
    expect(offenders).toEqual([])
    expect(files.filter(f => f.imports.includes('@backend')).map(f => f.path))
      .toEqual(expect.arrayContaining(['lib/auth.tsx', 'features/pos/POSContext.tsx', 'data/sales.ts']))
  })

  it('keeps cloud operations independent of React hooks, caches and the selected backend', () => {
    const offenders = files.filter(({ path, imports }) =>
      path.startsWith('data/backend/cloud/') && imports.some(id =>
        id === '@backend' || id === 'react' || id.startsWith('@tanstack/') || id === 'lib/queryClient'))
    expect(offenders).toEqual([])
  })
})
