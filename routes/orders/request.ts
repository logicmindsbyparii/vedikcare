import { gstRegistered } from '../../server/config.js'
import { json, log } from '../../server/http.js'
import { saveOutsideRequest } from '../../server/outside-requests.js'
import { allow, clientIp } from '../../server/rate-limit.js'
import { deliversTo } from '../../src/shared/checkout.js'
import { outsideRequestSchema } from '../../src/shared/outside-request.js'

/**
 * POST /api/orders/request { name, mobile, pincode, city, state, qty } — the checkout's WhatsApp
 * button outside Gujarat. Saves the request for the admin; nothing is ordered or paid.
 *   200 { ok } · 400 bad details, or an address we do deliver to · 429 too many
 */
export async function POST(request: Request) {
  try {
    const parsed = outsideRequestSchema.safeParse(await request.json().catch(() => null))
    if (!parsed.success) return json({ error: 'Please check your details.' }, { status: 400 })
    const r = parsed.data
    if (deliversTo(!gstRegistered(), r.pincode, r.state)) return json({ error: 'You can order this online.' }, { status: 400 })
    if (!(await allow('outside-request', clientIp(request), 10, 3600)) || !(await allow('outside-request-mobile', r.mobile, 5, 86_400))) {
      return json({ error: 'Too many requests. Please try again later.' }, { status: 429 })
    }
    await saveOutsideRequest(r)
    log('outside_request_saved', { state: r.state, qty: r.qty })
    return json({ ok: true })
  } catch (err) {
    log('outside_request_error', { message: err instanceof Error ? err.message.slice(0, 200) : 'unknown' })
    return json({ error: 'We couldn’t save your request.' }, { status: 500 })
  }
}
