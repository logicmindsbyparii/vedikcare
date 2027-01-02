import { useEffect, useState } from 'react'
import { getJson } from './fetchRetry'

/**
 * Shadowfax connected (see server/shadowfax.ts): each pincode is checked with the courier
 * (delivers there? delivery date? cash on delivery?). Delivery itself is free for the customer.
 */
export const LIVE_SHIPPING: boolean = __LIVE_SHIPPING__

export type QuoteState =
  | { status: 'idle' }
  | { status: 'loading' }
  /** cod: some courier to this pincode collects cash on delivery */
  | { status: 'ok'; paise: number; etdDays: number | null; etdDate: string | null; cod: boolean }
  | { status: 'not_serviceable' }
  | { status: 'unavailable' }

const PIN_RE = /^[1-9]\d{5}$/

/** sessionStorage key: a pincode checked on the Shop section pre-fills the checkout. */
export const PINCODE_KEY = 'vc-pincode'

/**
 * The live shipping quote for `qty` boxes to `pincode` (idle while live shipping is off or the
 * pincode isn't 6 digits). Bump `refresh` to ask again. State is keyed by the request, so a
 * changed pincode reads "loading" straight away and a late answer for an old one is ignored.
 */
export function useShippingQuote(pincode: string, qty: number, refresh = 0): QuoteState {
  const key = `${pincode}:${qty}:${refresh}`
  const active = LIVE_SHIPPING && PIN_RE.test(pincode) && qty > 0
  const [answer, setAnswer] = useState<{ key: string; state: QuoteState } | null>(null)

  useEffect(() => {
    if (!active) return
    const ctrl = new AbortController()
    let cancelled = false
    const done = (state: QuoteState) => !cancelled && setAnswer({ key, state })
    const timer = window.setTimeout(() => {
      getJson<{ status?: string; paise?: number; etdDays?: number | null; etdDate?: string | null; cod?: boolean }>(`/api/shipping/quote?pincode=${pincode}&qty=${qty}`, {
        timeouts: [6000, 10000],
        signal: ctrl.signal,
      })
        .then((r) => {
          if (r.status === 'ok' && typeof r.paise === 'number') done({ status: 'ok', paise: r.paise, etdDays: r.etdDays ?? null, etdDate: r.etdDate ?? null, cod: r.cod !== false })
          else done({ status: r.status === 'not_serviceable' ? 'not_serviceable' : 'unavailable' })
        })
        // Both attempts failed → "unavailable" (a cleanup abort is ignored).
        .catch(() => done({ status: 'unavailable' }))
    }, 250)
    return () => {
      cancelled = true
      clearTimeout(timer)
      ctrl.abort()
    }
  }, [active, key, pincode, qty])

  if (!active) return { status: 'idle' }
  return answer?.key === key ? answer.state : { status: 'loading' }
}

/** "Arrives by Fri, 12 Dec" / "Arrives in about 4 days" / null. */
export function etaText(q: QuoteState): string | null {
  if (q.status !== 'ok') return null
  if (q.etdDate) {
    const [y, m, d] = q.etdDate.split('-').map(Number)
    const date = new Date(y, m - 1, d)
    if (!Number.isNaN(date.getTime())) return `Arrives by ${date.toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short' })}`
  }
  return q.etdDays ? `Arrives in about ${q.etdDays} ${q.etdDays === 1 ? 'day' : 'days'}` : null
}

/** The summary's delivery line: free, unless the courier doesn't deliver to this pincode. */
export const deliveryLabel = (q: QuoteState): string => (q.status === 'not_serviceable' ? 'Not available' : 'Free')
