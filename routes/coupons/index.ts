import { json, log } from '../../server/http.js'
import { suggestedCoupons } from '../../server/promos.js'

/** GET /api/coupons → { coupons: SuggestedCoupon[] } — usable coupons the admin shows at checkout (cached for a minute). */
export async function GET() {
  try {
    return json({ coupons: await suggestedCoupons() }, { cache: 'public, max-age=30, s-maxage=60' })
  } catch (err) {
    log('coupon_suggestions_error', { message: err instanceof Error ? err.message.slice(0, 200) : 'unknown' })
    // Checkout simply suggests nothing; typing a code still works.
    return json({ coupons: [] }, { cache: 'no-store' })
  }
}
