/**
 * GET JSON, trying again by itself when the connection hangs or drops (common on mobile data and in
 * in-app browsers) or the server answers 5xx. `timeouts` holds one limit in ms per attempt.
 * Any other answer, including 4xx, is returned at once. Throws when every attempt failed, or as
 * soon as `signal` is aborted.
 */
export async function getJson<T>(url: string, { timeouts, signal, fetchImpl = fetch }: { timeouts: number[]; signal: AbortSignal; fetchImpl?: typeof fetch }): Promise<T> {
  let failure: unknown
  for (const ms of timeouts) {
    if (signal.aborted) throw new Error('aborted')
    // Not AbortSignal.any(): older phones' in-app browsers don't have it.
    const attempt = new AbortController()
    const stop = () => attempt.abort()
    signal.addEventListener('abort', stop)
    const timer = setTimeout(stop, ms)
    try {
      const res = await fetchImpl(url, { signal: attempt.signal })
      if (res.status >= 500) throw new Error(`HTTP ${res.status}`)
      return (await res.json()) as T
    } catch (e) {
      failure = e
    } finally {
      clearTimeout(timer)
      signal.removeEventListener('abort', stop)
    }
  }
  throw failure
}
