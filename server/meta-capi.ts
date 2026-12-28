/**
 * Meta Conversions API: the server's copy of each Meta Pixel event, so ads are measured even when
 * the browser blocks Meta's script (ad blockers, Safari, in-app browsers). Sent only for visitors
 * who tapped "Allow" on the ad-cookie question (routes/shop-events.ts checks the consent cookie).
 *
 * Meta drops the duplicate: the browser event and this one carry the same event_id
 * (src/shared/meta-events.ts). user_data is only what the Pixel itself sends: IP address,
 * browser, and Meta's cookie IDs (_fbp, _fbc). Never name, email, mobile or address
 * (the privacy notice promises that).
 *
 * Env: META_CAPI_TOKEN (Events Manager → the dataset → Settings → Conversions API → Generate access token),
 * the Pixel ID from META_PIXEL_ID or VITE_META_PIXEL_ID, optional META_TEST_EVENT_CODE (Events Manager →
 * Test events) while checking the setup, optional META_API_VERSION (default v24.0).
 */
import { log } from './http.js'
import type { MetaEvent } from '../src/shared/meta-events.js'

export type CapiConfig = { pixelId: string; token: string; testCode: string | undefined; version: string }

/** null while the Conversions API isn't set up (no token or no Pixel ID): nothing is sent. */
export function capiConfig(env = process.env): CapiConfig | null {
  const pixelId = (env.META_PIXEL_ID || env.VITE_META_PIXEL_ID || '').trim()
  const token = (env.META_CAPI_TOKEN || '').trim()
  if (!/^\d{10,20}$/.test(pixelId) || !token) return null
  return { pixelId, token, testCode: env.META_TEST_EVENT_CODE?.trim() || undefined, version: (env.META_API_VERSION || 'v24.0').trim() }
}

export type ServerEvent = {
  name: MetaEvent
  id: string
  /** Page the event happened on (a tracked shop page, never /order/…). */
  url: string
  /** Seconds since the epoch. */
  time: number
  ip: string | null
  userAgent: string | null
  fbp: string | null
  fbc: string | null
  customData?: Record<string, unknown>
}

/** The Graph API body for one event. */
export function capiBody(e: ServerEvent, testCode?: string) {
  const user_data: Record<string, string> = {}
  if (e.ip) user_data.client_ip_address = e.ip
  if (e.userAgent) user_data.client_user_agent = e.userAgent
  if (e.fbp) user_data.fbp = e.fbp
  if (e.fbc) user_data.fbc = e.fbc
  return {
    data: [
      {
        event_name: e.name,
        event_time: e.time,
        event_id: e.id,
        event_source_url: e.url,
        action_source: 'website',
        user_data,
        ...(e.customData ? { custom_data: e.customData } : {}),
      },
    ],
    ...(testCode ? { test_event_code: testCode } : {}),
  }
}

/** Sends one event. Never throws: a Meta outage must not break the shop. */
export async function sendCapiEvent(cfg: CapiConfig, e: ServerEvent, fetchImpl: typeof fetch = fetch): Promise<boolean> {
  try {
    const res = await fetchImpl(`https://graph.facebook.com/${cfg.version}/${cfg.pixelId}/events`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      // Token in the body, not the URL, so it never shows up in request logs.
      body: JSON.stringify({ ...capiBody(e, cfg.testCode), access_token: cfg.token }),
      signal: AbortSignal.timeout(4000),
    })
    if (!res.ok) {
      const err = (await res.json().catch(() => ({}))) as { error?: { code?: number; message?: string } }
      log('meta_capi_error', { status: res.status, code: err.error?.code, event: e.name, message: err.error?.message?.slice(0, 160) })
      return false
    }
    return true
  } catch (err) {
    log('meta_capi_error', { event: e.name, message: err instanceof Error ? err.message.slice(0, 160) : 'unknown' })
    return false
  }
}

/** A cookie from the request's Cookie header, or null. */
export function readCookie(request: Request, name: string) {
  for (const part of (request.headers.get('cookie') ?? '').split(';')) {
    const i = part.indexOf('=')
    if (i > 0 && part.slice(0, i).trim() === name) return decodeURIComponent(part.slice(i + 1).trim())
  }
  return null
}

/** _fbp / _fbc as Meta formats them (fb.<n>.<ms>.<value>); anything else is not passed on. */
export const metaCookie = (v: string | null) => (v && /^fb\.\d\.\d{10,16}\.[\w.-]{1,500}$/.test(v) ? v : null)
