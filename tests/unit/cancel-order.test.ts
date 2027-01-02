import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Config } from '../../server/config'
import type { OrderRow } from '../../server/types'

const s = vi.hoisted(() => ({ order: null as Record<string, unknown> | null, rpc: [] as unknown[][], rpcResult: 'cancelled', events: [] as Record<string, unknown>[], mails: [] as Record<string, unknown>[] }))
vi.mock('../../server/orders.js', () => ({ getOrder: async () => s.order, notifyStatus: async () => {} }))
vi.mock('../../server/mail.js', () => ({ sendMail: async (m: Record<string, unknown>) => (s.mails.push(m), 'smtp') }))
vi.mock('../../server/db.js', () => ({
  must: (r: { data: unknown }) => r.data,
  db: () => ({
    rpc: async (...a: unknown[]) => (s.rpc.push(a), { data: a[0] === 'cancel_order' ? s.rpcResult : 'updated', error: null }),
    from: () => ({
      insert: async (e: Record<string, unknown>) => (s.events.push(e), { data: null, error: null }),
      select: () => ({ eq: () => ({ limit: () => ({ maybeSingle: async () => ({ data: s.order, error: null }) }) }) }),
    }),
  }),
}))

import { cancelOrder } from '../../server/cancel-order'
import { applyCourierEvent } from '../../server/courier-events'
import { cancelShadowfax, latestEvent, parseTracked, shadowfaxConfig } from '../../server/shadowfax'

const env = { SHADOWFAX_TOKEN: 'tok', SHADOWFAX_PICKUP_PINCODE: '395007', SHADOWFAX_PICKUP_ADDRESS: 'A', SHADOWFAX_PICKUP_CITY: 'Surat', SHADOWFAX_PICKUP_PHONE: '9876543210' }
const app = { siteUrl: 'https://x.test', adminAlertEmails: [], whatsappEnabled: false, gst: { registered: false } } as unknown as Config
const order = (over: Partial<OrderRow> = {}) => ({
  id: 'o1', order_no: 'VC-000042', public_token: 't', name: 'Asha Patel', email: 'asha@example.com', is_test: false, payment_status: 'cod', payment_method: 'cod', fulfilment_status: 'packed',
  total_paise: 233920, refunded_paise: 0, courier: 'Shadowfax', tracking_no: 'SF1', post_payment_lock_until: null, courier_status: null, ...over,
})
const input = { reason: 'Customer asked to cancel', actor: 'admin@example.com' }

/** Shadowfax: where the box is (track) and its answer to a cancel. */
function shadowfax(status: string, cancel: { status?: number; body: unknown } = { body: { responseMsg: 'Request has been marked as cancelled', responseCode: 200 } }) {
  const calls: { url: string; body: unknown }[] = []
  vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
    calls.push({ url, body: init.body ? JSON.parse(String(init.body)) : null })
    if (url.includes('/cancel/')) return new Response(JSON.stringify(cancel.body), { status: cancel.status ?? 200 })
    return new Response(JSON.stringify({ order_details: { awb_number: 'SF1', client_order_id: 'VC-000042', status }, tracking_details: [] }))
  })
  return calls
}
const cancelCalls = (c: { url: string }[]) => c.filter((x) => x.url.includes('/cancel/'))

beforeEach(() => {
  Object.assign(s, { order: order(), rpc: [], rpcResult: 'cancelled', events: [], mails: [] })
  for (const [k, v] of Object.entries(env)) vi.stubEnv(k, v)
  return () => {
    vi.unstubAllEnvs()
    vi.unstubAllGlobals()
  }
})

describe('cancel at Shadowfax', () => {
  const cfg = shadowfaxConfig(env)!
  it('sends the AWB and the reason to the cancel endpoint', async () => {
    const calls = shadowfax('new')
    await cancelShadowfax('SF1', 'Out of stock', { cfg })
    expect(calls).toEqual([{ url: 'https://dale.staging.shadowfax.in/api/v3/clients/orders/cancel/', body: { request_id: 'SF1', cancel_remarks: 'Out of stock' } }])
  })
  it('a refusal sent with HTTP 200 is still a refusal', async () => {
    shadowfax('new', { body: { responseMsg: 'Order cannot be cancelled', responseCode: 400 } })
    await expect(cancelShadowfax('SF1', 'x', { cfg })).rejects.toThrow(/cannot be cancelled/)
    shadowfax('new', { body: { message: 'Failure', errors: 'Invalid AWB' } })
    await expect(cancelShadowfax('SF1', 'x', { cfg })).rejects.toThrow(/Invalid AWB/)
  })
})

describe('cancel an order', () => {
  it('cancels at Shadowfax, then here, then emails the customer', async () => {
    const calls = shadowfax('new')
    expect(await cancelOrder('o1', input, app)).toEqual({ status: 'cancelled', courier: 'cancelled', emailed: true })
    expect(cancelCalls(calls)).toHaveLength(1)
    expect(s.rpc).toEqual([['cancel_order', { p_order: 'o1', p_tracking: 'SF1', p_reason: input.reason, p_actor: input.actor, p_detail: { courier: 'cancelled' } }]])
    expect(s.mails[0]).toMatchObject({ to: ['asha@example.com'], subject: 'Your VedikCare order VC-000042 is cancelled' })
    expect(s.mails[0].text).toContain('nothing to pay')
  })

  it('changes nothing here when Shadowfax refuses', async () => {
    shadowfax('new', { body: { responseMsg: 'Not allowed', responseCode: 400 } })
    expect(await cancelOrder('o1', input, app)).toMatchObject({ status: 'courier_failed', message: expect.stringContaining('Not allowed') })
    expect(s.rpc).toEqual([])
    expect(s.mails).toEqual([])
  })

  it('does not cancel a box the rider has already picked up', async () => {
    const calls = shadowfax('picked')
    expect(await cancelOrder('o1', input, app)).toEqual({ status: 'picked_up' })
    expect(cancelCalls(calls)).toHaveLength(0)
    expect(s.rpc.map((r) => r[0])).toEqual(['courier_update'])
  })

  it('accepts a shipment already cancelled in Shadowfax 360', async () => {
    const calls = shadowfax('cancelled_by_customer')
    expect(await cancelOrder('o1', input, app)).toMatchObject({ status: 'cancelled', courier: 'cancelled' })
    expect(cancelCalls(calls)).toHaveLength(0)
  })

  it('does not call Shadowfax for an order it never had, or when told to skip it', async () => {
    const calls = shadowfax('new')
    s.order = order({ tracking_no: null, courier: null, fulfilment_status: 'new' })
    expect(await cancelOrder('o1', input, app)).toMatchObject({ status: 'cancelled', courier: 'none' })
    s.order = order()
    expect(await cancelOrder('o1', { ...input, skipCourier: true }, app)).toMatchObject({ status: 'cancelled', courier: 'skipped' })
    expect(calls).toEqual([])
  })

  it('tells a customer who paid online about the refund', async () => {
    shadowfax('new')
    s.order = order({ payment_status: 'paid', payment_method: 'upi', total_paise: 223920 })
    await cancelOrder('o1', input, app)
    expect(s.mails[0].text).toMatch(/refund ₹\s?2,239\.20/)
  })

  it.each([
    ['shipped', { fulfilment_status: 'shipped' }, 'not_allowed'],
    ['delivered', { fulfilment_status: 'delivered', payment_status: 'paid' }, 'not_allowed'],
    ['unpaid', { payment_status: 'created' }, 'not_allowed'],
    ['already cancelled', { payment_status: 'cancelled' }, 'not_allowed'],
    ['still being booked', { post_payment_lock_until: '2999-01-01T00:00:00Z' }, 'busy'],
  ] as const)('refuses an order that is %s', async (_, over, status) => {
    const calls = shadowfax('new')
    s.order = order(over as Partial<OrderRow>)
    expect(await cancelOrder('o1', input, app)).toEqual({ status })
    expect(calls).toEqual([])
    expect(s.rpc).toEqual([])
  })
})

describe('cancelled in Shadowfax', () => {
  const ev = (status = 'CANCELLED BY SELLER', awb = 'SF1') => ({ awb, courierName: 'Shadowfax', status, statusAt: null, etd: null, channelOrderId: 'VC-000042', trackingUrl: null })
  const alerts = { ...app, adminAlertEmails: ['shop@example.com'] } as Config
  const fns = () => s.rpc.map((r) => r[0])

  it('cancels a packed order here and emails the customer and the shop', async () => {
    s.order = order({ courier_status: 'CANCELLED BY SELLER', needs_review: true })
    expect(await applyCourierEvent(ev(), alerts)).toBe('cancelled')
    expect(s.rpc[1]).toEqual(['cancel_order', expect.objectContaining({ p_order: 'o1', p_tracking: 'SF1', p_reason: 'Cancelled in Shadowfax', p_actor: null })])
    expect(s.mails.map((m) => (m.to as string[])[0])).toEqual(['asha@example.com', 'shop@example.com'])
  })

  it('leaves a shipped order, another AWB and other problems alone', async () => {
    s.order = order({ courier_status: 'CANCELLED BY SELLER', fulfilment_status: 'shipped', needs_review: true })
    expect(await applyCourierEvent(ev(), app)).toBe('updated')
    s.order = order({ courier_status: 'CANCELLED BY SELLER', needs_review: true })
    expect(await applyCourierEvent(ev('CANCELLED BY SELLER', 'SFOLD'), app)).toBe('updated')
    s.order = order({ tracking_no: null, courier_status: 'CANCELLED BY SELLER', needs_review: true })
    expect(await applyCourierEvent(ev('CANCELLED BY SELLER', 'SFOLD'), app)).toBe('updated')
    s.order = order({ courier_status: 'PICKUP EXCEPTION - QC FAILED', needs_review: true })
    expect(await applyCourierEvent(ev('PICKUP EXCEPTION - QC FAILED'), app)).toBe('updated')
    expect(fns()).not.toContain('cancel_order')
    expect(s.mails).toEqual([])
  })

  it('believes the order status when there is no scan for the cancellation', () => {
    const t = parseTracked({ order_details: { awb_number: 'SF1', status: 'cancelled_by_seller', status_display: 'Cancelled By Seller' }, tracking_details: [{ status_id: 'assigned_for_seller_pickup', status: 'Assigned', created: '2027-01-01T10:00:00Z' }] })!
    expect(latestEvent(t)).toMatchObject({ status: 'CANCELLED BY SELLER', statusAt: null })
  })

  it('the admin button accepts “Cancelled by seller” without calling cancel again', async () => {
    const calls: string[] = []
    vi.stubGlobal('fetch', async (url: string) => (calls.push(url), new Response(JSON.stringify({ order_details: { awb_number: 'SF1', status: 'x', status_display: 'Cancelled By Seller' }, tracking_details: [] }))))
    expect(await cancelOrder('o1', input, app)).toMatchObject({ status: 'cancelled', courier: 'cancelled' })
    expect(calls.filter((u) => u.includes('/cancel/'))).toEqual([])
  })
})
