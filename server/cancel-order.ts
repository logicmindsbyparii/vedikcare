/**
 * Cancel a confirmed order from the admin: first the Shadowfax shipment (if there is one), then the
 * order itself, then an email to the customer. If Shadowfax refuses, the order stays as it is, so the
 * site never says "cancelled" while a rider is still coming.
 */
import { loadConfig, type Config } from './config.js'
import { courierCancelled, shippable, stageFor } from './courier.js'
import { db, must } from './db.js'
import { orderCancelled } from './emails.js'
import { log } from './http.js'
import { sendMail } from './mail.js'
import { getOrder } from './orders.js'
import { cancelShadowfax, COURIER_NAME, latestEvent, shadowfaxConfig, syncTracked, trackShadowfax } from './shadowfax.js'
import type { OrderRow } from './types.js'

/** Confirmed (paid or COD) and not with the courier yet. After dispatch an order can't be cancelled (refund policy). */
export const cancellable = (o: Pick<OrderRow, 'payment_status' | 'fulfilment_status'>) => shippable(o) && (o.fulfilment_status === 'new' || o.fulfilment_status === 'packed')

export type CancelResult =
  | { status: 'cancelled'; courier: 'cancelled' | 'none' | 'skipped'; emailed: boolean }
  | { status: 'not_found' | 'not_allowed' | 'picked_up' | 'busy' | 'changed' }
  /** Shadowfax didn't cancel: nothing was changed here either. */
  | { status: 'courier_failed'; message: string }

export type CancelInput = {
  reason: string
  /** Cancel here without calling Shadowfax: the admin has cancelled the shipment in Shadowfax 360. */
  skipCourier?: boolean
  actor: string
}

export async function cancelOrder(id: string, input: CancelInput, cfg: Config = loadConfig()): Promise<CancelResult> {
  const order = await getOrder(id)
  if (!order) return { status: 'not_found' }
  if (!cancellable(order)) return { status: 'not_allowed' }
  // The courier may be being booked at this very moment (runPostPayment).
  if (order.post_payment_lock_until && Date.parse(order.post_payment_lock_until) > Date.now()) return { status: 'busy' }

  let courier: 'cancelled' | 'none' | 'skipped' = 'none'
  if (order.tracking_no) {
    if (input.skipCourier) courier = 'skipped'
    else {
      const r = await cancelShipment(order, input.reason, cfg)
      if (r !== 'cancelled') return r
      courier = 'cancelled'
    }
  }

  const result = must(
    await db().rpc('cancel_order', { p_order: id, p_tracking: order.tracking_no, p_reason: input.reason, p_actor: input.actor, p_detail: { courier } }),
    'cancel_order',
  ) as 'cancelled' | 'already' | 'not_found' | 'not_allowed' | 'changed' | 'busy'
  log('order_cancel', { order_no: order.order_no, result, courier })
  // Someone else cancelled it a moment ago (and the customer has been told).
  if (result === 'already') return { status: 'cancelled', courier, emailed: false }
  if (result !== 'cancelled') return { status: result }
  return { status: 'cancelled', courier, emailed: await tellCustomer(order, cfg) }
}

/**
 * The shipment was cancelled at Shadowfax (by the shop in Shadowfax 360, or by Shadowfax): cancel the order
 * here too, so it doesn't stay Packed for a rider who never comes, and tell the customer. Only before
 * dispatch; a parcel already on its way is flagged for review instead. false: the order was left as it is.
 */
export async function cancelFromCourier(id: string, cfg: Config): Promise<boolean> {
  const order = await getOrder(id)
  if (!order || !cancellable(order) || !courierCancelled(order.courier_status)) return false
  const result = must(
    await db().rpc('cancel_order', { p_order: id, p_tracking: order.tracking_no, p_reason: 'Cancelled in Shadowfax', p_actor: null, p_detail: { courier: 'cancelled_there', status: order.courier_status } }),
    'cancel_order',
  ) as string
  log('order_cancel', { order_no: order.order_no, result, courier: 'cancelled_there' })
  if (result !== 'cancelled') return result === 'already'
  await tellCustomer(order, cfg)
  return true
}

/** Stop the shipment at Shadowfax, unless the rider already has the box. */
async function cancelShipment(order: OrderRow, reason: string, cfg: Config): Promise<'cancelled' | CancelResult> {
  const awb = order.tracking_no!
  if (order.courier !== COURIER_NAME || !shadowfaxConfig()) return { status: 'courier_failed', message: `This order is booked with ${order.courier || 'a courier'}, which this site can’t cancel.` }

  // Ask where the box is first: our own status can be behind (a missed webhook).
  const tracked = await trackShadowfax(awb).catch(() => null)
  const now = tracked ? latestEvent(tracked) : null
  if (courierCancelled(now?.status)) return 'cancelled'
  const stage = now ? stageFor(now.status) : null
  if (tracked && (stage === 'shipped' || stage === 'delivered')) {
    await syncTracked(tracked, cfg)
    return { status: 'picked_up' }
  }
  try {
    await cancelShadowfax(awb, reason)
    return 'cancelled'
  } catch (err) {
    return { status: 'courier_failed', message: err instanceof Error ? err.message : 'Shadowfax did not answer' }
  }
}

async function tellCustomer(order: OrderRow, cfg: Config): Promise<boolean> {
  const event = (type: string, detail: Record<string, unknown>) => db().from('order_events').insert({ order_id: order.id, type, source: 'system', detail })
  try {
    const via = await sendMail({ to: [order.email], ...orderCancelled(order, cfg), idempotencyKey: `order-${order.id}-cancelled` })
    await event(via === 'log' ? 'email_not_sent' : 'email_sent', { kind: 'order_cancelled', via })
    return via !== 'log'
  } catch (err) {
    // The cancellation stands; the admin sees that the email failed.
    await event('email_failed', { kind: 'order_cancelled', message: err instanceof Error ? err.message.slice(0, 200) : 'error' })
    return false
  }
}
