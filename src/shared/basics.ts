/**
 * Small rules the homepage and shop need, kept apart from the zod schemas that also use them, so
 * visitors don't download the validation library before they reach checkout. Don't import zod here.
 */
export const MOBILE_RE = /^[6-9]\d{9}$/
export const PINCODE_RE = /^[1-9]\d{5}$/

/** Mobile: digits only, drop a leading +91 / 91 / 0. */
export const normalizeMobile = (raw: string) => raw.replace(/\D/g, '').replace(/^(?:91|0)(?=\d{10}$)/, '')

/**
 * Without a GSTIN the seller may only supply goods within Gujarat (inter-state supply needs GST
 * registration), so the site then delivers only there. Gujarat pincodes are 36xxxx–39xxxx; the few
 * in that range that belong to Diu, Daman and Dadra-Nagar Haveli are caught by the state.
 */
export const GUJARAT = 'Gujarat'
export const GUJARAT_ONLY_TEXT = 'For now we deliver only within Gujarat.'
export function deliversTo(gujaratOnly: boolean, pincode: string, state?: string) {
  return !gujaratOnly || (/^3[6-9]\d{4}$/.test(pincode) && (state === undefined || state === GUJARAT))
}

/** The cart shows, and the server stores as proof of consent, exactly these words. */
export const CART_REMINDER_CONSENT =
  'I agree to receive one WhatsApp message from VedikCare about this cart. My number is used only for this reminder and is deleted within 30 days.'

/** Checkout reads this to pre-fill a code chosen from an offer card. */
export const COUPON_PREFILL_KEY = 'vc-coupon'
