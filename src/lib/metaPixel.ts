/**
 * Meta Pixel (Facebook / Instagram ads) + its Conversions API copy. Off until VITE_META_PIXEL_ID
 * is set, and even then nothing is loaded or sent until the visitor taps "Allow"
 * (src/components/layout/MetaPixel.tsx).
 *
 * Every event goes two ways with one event_id, and Meta counts it once:
 *   1. the browser Pixel (connect.facebook.net), and
 *   2. our server (/api/shop-events → routes/shop-events.ts → Meta's Conversions API), which still
 *      gets through when an ad blocker, Safari or an in-app browser stops Meta's script.
 *
 * Only the shop pages are tracked (src/shared/meta-events.ts). /order/<token> must never reach
 * Meta: whoever has that address can open the customer's name, address and invoice. So Meta's own
 * automatic tracking (page changes, button clicks) is switched off and every event is sent from here.
 */
import { create } from 'zustand'
import {
  AD_CONSENT_COOKIE,
  isCheckoutPath,
  isProductPath,
  isTrackedPath,
  productData,
  purchaseEventId,
  type MetaEvent,
} from '../shared/meta-events'
import { META_PIXEL_ID } from './features'

export { isTrackedPath }

type Choice = 'yes' | 'no' | null
type Fbq = {
  (...args: unknown[]): void
  callMethod?: (...args: unknown[]) => void
  queue: unknown[][]
  push: unknown
  loaded: boolean
  version: string
  disablePushState: boolean
}
declare global {
  interface Window {
    fbq?: Fbq
    _fbq?: Fbq
  }
}

const SCRIPT = 'https://connect.facebook.net/en_US/fbevents.js'
const CHOICE_KEY = 'vc-ad-cookies'
const DAY = 86_400

// ── Cookies ──────────────────────────────────────────────────────────────

function setCookie(name: string, value: string, maxAge: number) {
  const secure = location.protocol === 'https:' ? '; Secure' : ''
  document.cookie = `${name}=${value}; path=/; max-age=${maxAge}; SameSite=Lax${secure}`
}
const getCookie = (name: string) => document.cookie.split('; ').find((c) => c.startsWith(`${name}=`))?.slice(name.length + 1) ?? null

/**
 * The ad click this visit came from (?fbclid=…), read before anything changes the address. The
 * question is often answered a page or two later, when the address no longer has it: without this,
 * Meta can't tell which ad brought the order. Kept in memory only until the visitor allows ad cookies.
 */
const landing = (() => {
  try {
    const fbclid = new URLSearchParams(location.search).get('fbclid')
    return fbclid && /^[\w-]{10,500}$/.test(fbclid) ? { fbclid, at: Date.now() } : null
  } catch {
    return null
  }
})()

/**
 * Meta's own first-party cookies, as its script would write them: _fbc for the ad click and _fbp
 * for this browser. Written by us so the server copy has them even when the script is blocked.
 */
function ensureMetaCookies() {
  if (landing && !getCookie('_fbc')) setCookie('_fbc', `fb.1.${landing.at}.${landing.fbclid}`, 90 * DAY)
  if (!getCookie('_fbp')) setCookie('_fbp', `fb.1.${Date.now()}.${Math.floor(1e9 + Math.random() * 9e9)}`, 90 * DAY)
}

// ── The visitor's choice ─────────────────────────────────────────────────

function savedChoice(): Choice {
  try {
    const v = localStorage.getItem(CHOICE_KEY)
    return v === 'yes' || v === 'no' ? v : null
  } catch {
    return null
  }
}

/** "Allow" is also kept in a cookie: the server sends nothing to Meta without it. */
function syncConsentCookie(choice: Choice) {
  if (choice === 'yes') setCookie(AD_CONSENT_COOKIE, 'yes', 365 * DAY)
  else document.cookie = `${AD_CONSENT_COOKIE}=; path=/; max-age=0`
}
// Visitors who allowed before the cookie existed.
if (typeof document !== 'undefined' && savedChoice() === 'yes' && getCookie(AD_CONSENT_COOKIE) !== 'yes') syncConsentCookie('yes')

type AdCookies = { choice: Choice; asking: boolean; ask: () => void; choose: (choice: 'yes' | 'no') => void }

export const useAdCookies = create<AdCookies>()((set) => ({
  choice: savedChoice(),
  asking: false,
  /** "Ad cookies" in the footer: show the question again. */
  ask: () => set({ asking: true }),
  choose: (choice) => {
    try {
      localStorage.setItem(CHOICE_KEY, choice)
    } catch {
      /* storage blocked: the choice lasts until the page is closed */
    }
    syncConsentCookie(choice)
    set({ choice, asking: false })
    if (choice === 'yes') window.fbq?.('consent', 'grant')
    else {
      window.fbq?.('consent', 'revoke')
      const host = location.hostname.replace(/^www\./, '')
      for (const name of ['_fbp', '_fbc'])
        for (const domain of ['', `; domain=.${host}`]) document.cookie = `${name}=; path=/; max-age=0${domain}`
    }
  },
}))

// ── Loading and sending ──────────────────────────────────────────────────

let ready = false
let loading: Promise<void> | null = null

function load(): Promise<void> {
  loading ??= new Promise<void>((resolve) => {
    const fbq = ((...args: unknown[]) => (fbq.callMethod ? fbq.callMethod(...args) : fbq.queue.push(args))) as unknown as Fbq
    Object.assign(fbq, { queue: [], push: fbq, loaded: true, version: '2.0', disablePushState: true })
    window.fbq = fbq
    window._fbq = fbq
    fbq('set', 'autoConfig', false, META_PIXEL_ID)
    fbq('init', META_PIXEL_ID)
    const script = document.createElement('script')
    script.src = SCRIPT
    script.async = true
    script.onload = () => {
      ready = true
      resolve()
    }
    // Blocked (ad blocker, offline): the server copy still counts the visit, and the shop works the same.
    script.onerror = () => script.remove()
    document.head.appendChild(script)
  })
  return loading
}

function allowed(): boolean {
  if (!META_PIXEL_ID || useAdCookies.getState().choice !== 'yes' || !isTrackedPath(location.pathname)) return false
  // Reloaded straight from an order or admin page: the browser would pass that address on as the referrer.
  return !(document.referrer.startsWith(location.origin) && /^\/(order|admin)(\/|$)/.test(new URL(document.referrer).pathname))
}

const newEventId = () =>
  typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`

/** The server copy (Conversions API). keepalive: it still goes out when the page changes right after. */
function sendToServer(event: MetaEvent, id: string, extra: { qty?: number; token?: string }) {
  try {
    void fetch('/api/shop-events', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ event, id, url: `${location.origin}${location.pathname}`, ...extra }),
      keepalive: true,
      credentials: 'same-origin',
    }).catch(() => {})
  } catch {
    /* never let tracking break the shop */
  }
}

/**
 * One event, to the Pixel and to the server, with the same event_id. Meta records the page address at
 * the moment of sending, so the page is checked again once the script is in.
 */
function send(event: MetaEvent, params: Record<string, unknown> | undefined, extra: { qty?: number; token?: string; eventID?: string } = {}) {
  if (!allowed()) return
  ensureMetaCookies()
  const eventID = extra.eventID ?? newEventId()
  sendToServer(event, eventID, { qty: extra.qty, token: extra.token })
  const fire = () => window.fbq?.('track', event, params ?? {}, { eventID })
  if (ready) fire()
  else void load().then(() => allowed() && fire())
}

/** Once per tab for a given key (a reload or Back must not count a second checkout or purchase). */
function firstTime(key: string) {
  try {
    const seen = new Set<string>(JSON.parse(sessionStorage.getItem('vc-meta-sent') ?? '[]') as string[])
    if (seen.has(key)) return false
    seen.add(key)
    sessionStorage.setItem('vc-meta-sent', JSON.stringify([...seen].slice(-50)))
  } catch {
    /* storage blocked: send it */
  }
  return true
}

// ── Events ───────────────────────────────────────────────────────────────

/**
 * PageView on every shop page; ViewContent on the product pages (the homepage is the product page:
 * most ad visitors land there); InitiateCheckout on /checkout with something in the cart.
 */
export function trackPage(path: string, cartQty: number) {
  send('PageView', undefined)
  if (isProductPath(path)) send('ViewContent', productData(1), { qty: 1 })
  if (isCheckoutPath(path) && cartQty > 0 && firstTime(`checkout-${cartQty}`)) send('InitiateCheckout', productData(cartQty), { qty: cartQty })
}

export const trackAddToCart = (qty: number) => send('AddToCart', productData(qty), { qty })

/**
 * Call before leaving /checkout for the order page. The order number is the event_id, so the
 * browser and server copies (and any repeat) count as one purchase. The server sends the
 * amount it charged; `token` lets it find the order.
 */
export function trackPurchase(orderNo: string, token: string, qty: number, totalPaise: number) {
  const eventID = purchaseEventId(orderNo)
  if (!firstTime(eventID)) return
  // A next order from this tab is a new checkout.
  try {
    const seen = JSON.parse(sessionStorage.getItem('vc-meta-sent') ?? '[]') as string[]
    sessionStorage.setItem('vc-meta-sent', JSON.stringify(seen.filter((k) => !k.startsWith('checkout-'))))
  } catch {
    /* ignore */
  }
  send('Purchase', { ...productData(qty, totalPaise), order_id: orderNo }, { eventID, token })
}
