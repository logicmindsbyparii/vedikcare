import { z } from 'zod'
import { isResponse, requireAdmin } from '../../../../server/admin-auth.js'
import { cancelOrder } from '../../../../server/cancel-order.js'
import { badRequest, json, pathSegment } from '../../../../server/http.js'

const body = z.object({
  reason: z.string().trim().min(3).max(200),
  skipCourier: z.boolean().optional(),
})

const MESSAGES = {
  not_found: [404, 'Order not found'],
  not_allowed: [409, 'Only confirmed orders that have not been shipped can be cancelled'],
  picked_up: [409, 'The courier has already picked up this box, so the order can no longer be cancelled'],
  busy: [409, 'This order is still being set up (invoice, courier). Please try again in two minutes'],
  changed: [409, 'The courier was booked for this order just now. Reload and cancel again'],
} as const

/**
 * POST /api/admin/orders/:id/cancel { reason, skipCourier? } — cancels the shipment at Shadowfax, then
 * the order, then emails the customer (server/cancel-order.ts). No money is moved.
 *   200 { courier, emailed } · 400 no reason · 404 · 409 can't be cancelled now
 *   502 { error, courierFailed: true } Shadowfax didn't cancel: nothing was changed
 */
export async function POST(request: Request) {
  const admin = await requireAdmin(request)
  if (isResponse(admin)) return admin
  const parsed = body.safeParse(await request.json().catch(() => null))
  if (!parsed.success) return badRequest('Enter the reason for cancelling')
  const r = await cancelOrder(pathSegment(request, 3), { ...parsed.data, actor: admin.email })
  if (r.status === 'cancelled') return json({ courier: r.courier, emailed: r.emailed })
  if (r.status === 'courier_failed') return json({ error: r.message, courierFailed: true }, { status: 502 })
  const [status, error] = MESSAGES[r.status]
  return json({ error }, { status })
}
