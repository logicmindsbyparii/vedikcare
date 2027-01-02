import { describe, expect, it } from 'vitest'
import { getJson } from '../../src/lib/fetchRetry'

const hang = (init?: RequestInit) => new Promise<Response>((_, reject) => init?.signal?.addEventListener('abort', () => reject(new Error('aborted'))))
const answers = (...list: ((init?: RequestInit) => Promise<Response>)[]) => {
  const calls = { n: 0 }
  return { calls, fetchImpl: ((_: string, init?: RequestInit) => list[calls.n++](init)) as unknown as typeof fetch }
}
const ok = async () => new Response('{"status":"ok"}')
const status = (s: number) => async () => new Response('{"status":"x"}', { status: s })

describe('getJson', () => {
  it('tries again after a hang, a dropped connection or a 5xx', async () => {
    for (const first of [hang, async () => Promise.reject(new TypeError('network')), status(503)]) {
      const { calls, fetchImpl } = answers(first, ok)
      expect(await getJson('/x', { timeouts: [20, 500], signal: new AbortController().signal, fetchImpl })).toEqual({ status: 'ok' })
      expect(calls.n).toBe(2)
    }
  })

  it('returns a 4xx answer at once', async () => {
    const { calls, fetchImpl } = answers(status(429))
    expect(await getJson('/x', { timeouts: [500, 500], signal: new AbortController().signal, fetchImpl })).toEqual({ status: 'x' })
    expect(calls.n).toBe(1)
  })

  it('throws when every attempt failed, and stops when the caller aborts', async () => {
    const a = answers(status(503), status(503))
    await expect(getJson('/x', { timeouts: [500, 500], signal: new AbortController().signal, fetchImpl: a.fetchImpl })).rejects.toThrow('503')
    const ctrl = new AbortController()
    const b = answers(hang, ok)
    const p = getJson('/x', { timeouts: [5000, 5000], signal: ctrl.signal, fetchImpl: b.fetchImpl })
    ctrl.abort()
    await expect(p).rejects.toThrow()
    expect(b.calls.n).toBe(1)
  })
})
