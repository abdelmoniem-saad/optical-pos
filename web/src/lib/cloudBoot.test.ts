import { afterEach, describe, expect, it, vi } from 'vitest'
import { cloudBootError, reloadAfterDeploy } from './cloudBoot'

afterEach(() => vi.unstubAllGlobals())

describe('cloud startup', () => {
  it('accepts normal cloud deployments with or without the optional mode', () => {
    expect(cloudBootError(undefined, null)).toBeNull()
    expect(cloudBootError('cloud', null)).toBeNull()
  })

  it('rejects unknown modes and an online build served at a register address', () => {
    for (const mode of ['cluod', 'register', 'local', '']) {
      expect(cloudBootError(mode, null)).toMatch(/VITE_DATA_MODE/)
    }
    for (const marker of ['register', 'local']) {
      expect(cloudBootError(undefined, marker)).toMatch(/Do not clear/)
    }
  })

  it('retries a missing chunk only once during a deploy', () => {
    const reload = vi.fn()
    const values = new Map<string, string>()
    vi.stubGlobal('window', { location: { reload } })
    vi.stubGlobal('sessionStorage', { getItem: values.get.bind(values), setItem: values.set.bind(values) })
    const event = () => new Event('vite:preloadError', { cancelable: true })
    const first = event()
    const second = event()
    reloadAfterDeploy(first)
    reloadAfterDeploy(second)
    expect(first.defaultPrevented).toBe(true)
    expect(second.defaultPrevented).toBe(false)
    expect(reload).toHaveBeenCalledTimes(1)
  })
})
