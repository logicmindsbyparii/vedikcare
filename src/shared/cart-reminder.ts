/**
 * "Remind me on WhatsApp" in the cart (server/cart-reminders.ts). The consent wording is shared so
 * the cart shows, and the server stores as proof of consent, exactly the same words.
 */
import { z } from 'zod'
import { CART_REMINDER_CONSENT, MOBILE_RE, normalizeMobile } from './basics.js'

export { CART_REMINDER_CONSENT }

export const cartReminderSchema = z.object({
  mobile: z
    .string()
    .trim()
    .transform(normalizeMobile)
    .pipe(z.string().regex(MOBILE_RE, 'Enter a 10-digit Indian mobile number starting with 6–9.')),
  qty: z.number().int().min(1).max(99),
  consent: z.literal(true, 'Please tick the box to agree.'),
})
export type CartReminderInput = z.input<typeof cartReminderSchema>
