import { z } from 'zod'
import { db, must } from '../server/db.js'
import { log } from '../server/http.js'
import { capiConfig, metaCookie, readCookie, sendCapiEvent } from '../server/meta-capi.js'
import { allow, clientIp } from '../server/rate-limit.js'
import { AD_CONSENT_COOKIE, clampQty, isTrackedPath, META_EVENTS, productData, purchaseEventId } from '../src/shared/meta-events.js'

const body = z.object({
  event: z.enum(META_EVENTS),
  id: z.string().regex(/^[\w-]{8,80}$/),
  url: z.string().max(2000),
  qty: z.number().optional(),
  /** Purchase: the order's public token (the order page link), never sent on to Meta. */
  token: z.string().regex(/^[a-f0-9]{48}$/).optional(),
})

const noContent = () => new Response(null, { status: 204, headers: { 'cache-control': 'no-store' } })

/**
 * POST /api/shop-events: the browser's Meta Pixel event, sent on to Meta's Conversions API
 * (server/meta-capi.ts) with the same event_id, so Meta counts it once even when its script is blocked.
 * Only with the ad-cookie consent cookie, only for the shop pages, and only data the server
 * can vouch for: values are priced here, and a Purchase is sent only for an order that is
 * really paid (or a confirmed cash-on-delivery order), with its own amount and number.
 * Always 204: the page never waits on Meta and learns nothing from the answer.
 */
export async function POST(request: Request) {
  const cfg = capiConfig()
  if (!cfg || readCookie(request, AD_CONSENT_COOKIE) !== 'yes') return noContent()
  try {
    const parsed = body.safeParse(await request.json().catch(() => null))
    if (!parsed.success) return noContent()
    const e = parsed.data

    // The page must be one of ours and a tracked shop page.
    let page: URL
    try {
      page = new URL(e.url)
    } catch {
      return noContent()
    }
    const host = request.headers.get('x-forwarded-host') ?? new URL(request.url).host
    if (page.host !== host || !isTrackedPath(page.pathname)) return noContent()
    const url = `${page.origin}${page.pathname}`

    const ip = clientIp(request)
    if (!(await allow('shop-events', ip, 150, 600))) return noContent()

    let id = e.id
    let customData: Record<string, unknown> | undefined
    if (e.event === 'Purchase') {
      if (!e.token) return noContent()
      const o = must(
        await db().from('orders').select('order_no, qty, total_paise, payment_status, is_test').eq('public_token', e.token).maybeSingle(),
        'load order for Meta',
      ) as { order_no: string; qty: number; total_paise: number; payment_status: string; is_test: boolean } | null
      if (!o || !['paid', 'cod'].includes(o.payment_status)) return noContent()
      // Test orders go to Meta only while a test event code routes them to "Test events".
      if (o.is_test && !cfg.testCode) return noContent()
      id = purchaseEventId(o.order_no)
      customData = { ...productData(o.qty, o.total_paise), order_id: o.order_no }
    } else if (e.event !== 'PageView') {
      customData = productData(clampQty(e.qty))
    }

    await sendCapiEvent(cfg, {
      name: e.event,
      id,
      url,
      time: Math.floor(Date.now() / 1000),
      ip: ip === 'unknown' ? null : ip,
      userAgent: request.headers.get('user-agent')?.slice(0, 500) ?? null,
      fbp: metaCookie(readCookie(request, '_fbp')),
      fbc: metaCookie(readCookie(request, '_fbc')),
      customData,
    })
  } catch (err) {
    log('shop_events_error', { message: err instanceof Error ? err.message.slice(0, 200) : 'unknown' })
  }
  return noContent()
}
