/**
 * Meta ad events, shared by the browser Pixel (src/lib/metaPixel.ts) and the Conversions API
 * (server/meta-capi.ts, routes/shop-events.ts), so both send Meta the same event with the same data.
 * Meta counts the pair once: each browser event and its server copy carry the same event_id.
 */
import { MAX_QTY, PRICE_PAISE, PRODUCT_SKU, site } from '../content/site.js'

export const META_EVENTS = ['PageView', 'ViewContent', 'AddToCart', 'InitiateCheckout', 'Purchase'] as const
export type MetaEvent = (typeof META_EVENTS)[number]

/**
 * Only the shop pages are tracked. /order/<token> must never reach Meta: whoever has that address
 * can open the customer's name, address and invoice. Nor /track, /admin or the policy pages.
 */
const TRACKED = new Set(['/', '/shop', '/about', '/checkout'])
const cleanPath = (path: string) => path.replace(/(.)\/+$/, '$1')
export const isTrackedPath = (path: string) => TRACKED.has(cleanPath(path))
/** The product page: the homepage (the Shop section) and /shop. */
export const isProductPath = (path: string) => ['/', '/shop'].includes(cleanPath(path))
export const isCheckoutPath = (path: string) => cleanPath(path) === '/checkout'

/** Name of the first-party cookie that records "Allow" (the server sends nothing to Meta without it). */
export const AD_CONSENT_COOKIE = 'vc_ads'

export const clampQty = (qty: unknown) => Math.min(MAX_QTY, Math.max(1, Math.floor(Number(qty)) || 1))

/** custom_data for `qty` boxes; `valuePaise` defaults to the selling price × qty. */
export function productData(qty: number, valuePaise = qty * PRICE_PAISE) {
  return {
    content_ids: [PRODUCT_SKU],
    content_type: 'product',
    content_name: site.product.fullName,
    contents: [{ id: PRODUCT_SKU, quantity: qty }],
    num_items: qty,
    value: Math.round(valuePaise) / 100,
    currency: 'INR',
  }
}

/** event_id of an order's Purchase: the same from the browser, the server and any repeat. */
export const purchaseEventId = (orderNo: string) => `purchase-${orderNo}`
