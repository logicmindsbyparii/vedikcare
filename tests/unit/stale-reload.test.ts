import { describe, expect, it, vi } from 'vitest'
import { reloadWhenStale } from '../../src/lib/staleReload'

describe('a page left open across a site update', () => {
  it('reloads once, not in a loop', () => {
    const store = new Map<string, string>()
    let fire: (e: { preventDefault: () => void }) => void = () => {}
    let t = 1_000_000
    const reload = vi.fn()
    const win = {
      addEventListener: (_: string, f: typeof fire) => void (fire = f),
      sessionStorage: { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v) },
      location: { reload },
    }
    reloadWhenStale(win, () => t)
    fire({ preventDefault: () => {} })
    fire({ preventDefault: () => {} })
    expect(reload).toHaveBeenCalledTimes(1)
    t += 60_000
    fire({ preventDefault: () => {} })
    expect(reload).toHaveBeenCalledTimes(2)
  })
})
