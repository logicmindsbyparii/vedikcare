const KEY = 'vc-reloaded-at'

/** The parts of `window` used here. */
type Win = {
  addEventListener: (type: string, listener: (e: { preventDefault: () => void }) => void) => void
  sessionStorage: { getItem: (k: string) => string | null; setItem: (k: string, v: string) => void }
  location: { reload: () => void }
}

/**
 * After the site is updated, a page that was already open asks for scripts that no longer exist, and
 * the next page would stay blank. Load the new version instead (the address, cart and checkout details
 * are kept). At most once in 30 s, so a real outage can't cause a reload loop.
 */
export function reloadWhenStale(win: Win, now = Date.now) {
  win.addEventListener('vite:preloadError', (e) => {
    try {
      const last = Number(win.sessionStorage.getItem(KEY) ?? 0)
      if (now() - last < 30_000) return
      win.sessionStorage.setItem(KEY, String(now()))
    } catch {
      return // storage blocked: no way to tell a loop from a first try
    }
    e.preventDefault()
    win.location.reload()
  })
}
