import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

let order: Record<string, unknown> | null = null
vi.mock('../../server/rate-limit', () => ({ clientIp: () => '203.0.113.7', allow: async () => true }))
vi.mock('../../server/db', () => {
  const q = { select: () => q, eq: () => q, maybeSingle: async () => ({ data: order, error: null }) }
  return { db: () => ({ from: () => q }), must: (r: { data: unknown }) => r.data }
})

const { dispatch } = await import('../../server/router')
const { capiBody, capiConfig, metaCookie } = await import('../../server/meta-capi')

const sent: { url: string; body: Record<string, unknown> }[] = []
const TOKEN = 'a'.repeat(48)

function call(body: unknown, cookie = 'vc_ads=yes; _fbp=fb.1.1735000000000.1234567890; _fbc=fb.1.1735000000000.AbCdEf123') {
  return dispatch(
    new Request('https://www.vedikcare.in/api/shop-events', {
      method: 'POST',
      headers: { 'content-type': 'application/json', cookie, 'user-agent': 'Mozilla/5.0 test' },
      body: JSON.stringify(body),
    }),
  )
}
const event = () => (sent.at(-1)!.body.data as Record<string, unknown>[])[0]!

beforeEach(() => {
  sent.length = 0
  order = null
  vi.stubEnv('VITE_META_PIXEL_ID', '1167218759509907')
  vi.stubEnv('META_CAPI_TOKEN', 'secret-token')
  vi.stubEnv('META_TEST_EVENT_CODE', '')
  vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
    sent.push({ url, body: JSON.parse(init.body as string) as Record<string, unknown> })
    return new Response('{"events_received":1}', { status: 200 })
  })
})
afterEach(() => {
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
})

describe('Conversions API config', () => {
  it('is off without a token or a valid Pixel ID', () => {
    expect(capiConfig({ VITE_META_PIXEL_ID: '1167218759509907' })).toBeNull()
    expect(capiConfig({ META_CAPI_TOKEN: 'x', VITE_META_PIXEL_ID: 'abc' })).toBeNull()
    expect(capiConfig({ META_CAPI_TOKEN: 'x', META_PIXEL_ID: '1167218759509907' })).toMatchObject({ pixelId: '1167218759509907', version: 'v24.0' })
  })

  it('passes on only well-formed Meta cookies', () => {
    expect(metaCookie('fb.1.1735000000000.1234567890')).toBe('fb.1.1735000000000.1234567890')
    expect(metaCookie('evil')).toBeNull()
    expect(metaCookie(null)).toBeNull()
  })

  it('builds a website event with only IP, browser and cookie IDs', () => {
    const b = capiBody({ name: 'PageView', id: 'abc12345', url: 'https://www.vedikcare.in/', time: 1, ip: '1.2.3.4', userAgent: 'UA', fbp: 'fb.1.1.1', fbc: null })
    expect(b.data[0]).toEqual({
      event_name: 'PageView',
      event_time: 1,
      event_id: 'abc12345',
      event_source_url: 'https://www.vedikcare.in/',
      action_source: 'website',
      user_data: { client_ip_address: '1.2.3.4', client_user_agent: 'UA', fbp: 'fb.1.1.1' },
    })
  })
})

describe('/api/shop-events', () => {
  it('sends nothing without the ad-cookie consent cookie', async () => {
    const r = await call({ event: 'PageView', id: 'evt-12345678', url: 'https://www.vedikcare.in/' }, '_fbp=fb.1.1735000000000.1')
    expect(r.status).toBe(204)
    expect(sent).toEqual([])
  })

  it('sends a PageView with the same event_id, the page and the visitor’s Meta cookies', async () => {
    await call({ event: 'PageView', id: 'evt-12345678', url: 'https://www.vedikcare.in/?fbclid=x#shop' })
    expect(sent[0]!.url).toBe('https://graph.facebook.com/v24.0/1167218759509907/events')
    expect(sent[0]!.body.access_token).toBe('secret-token')
    expect(event()).toMatchObject({
      event_name: 'PageView',
      event_id: 'evt-12345678',
      event_source_url: 'https://www.vedikcare.in/',
      action_source: 'website',
      user_data: { client_ip_address: '203.0.113.7', client_user_agent: 'Mozilla/5.0 test', fbp: 'fb.1.1735000000000.1234567890', fbc: 'fb.1.1735000000000.AbCdEf123' },
    })
  })

  it('never sends order, track or admin pages, or another site', async () => {
    for (const url of ['https://www.vedikcare.in/order/' + TOKEN, 'https://www.vedikcare.in/track', 'https://www.vedikcare.in/admin', 'https://evil.example/', 'not a url'])
      await call({ event: 'PageView', id: 'evt-12345678', url })
    expect(sent).toEqual([])
  })

  it('prices AddToCart on the server, whatever the browser says', async () => {
    await call({ event: 'AddToCart', id: 'evt-12345678', url: 'https://www.vedikcare.in/shop', qty: 2, value: 1 })
    expect(event().custom_data).toMatchObject({ value: 4478.4, currency: 'INR', num_items: 2, content_ids: ['vc-protein-chocolate-28x36g'] })
    await call({ event: 'InitiateCheckout', id: 'evt-12345679', url: 'https://www.vedikcare.in/checkout', qty: 999 })
    expect(event().custom_data).toMatchObject({ num_items: 10 })
  })

  it('sends a Purchase only for a paid or confirmed COD order, with its own number and amount', async () => {
    await call({ event: 'Purchase', id: 'purchase-VC-000001', url: 'https://www.vedikcare.in/checkout', token: TOKEN })
    expect(sent).toEqual([]) // unknown order

    order = { order_no: 'VC-000042', qty: 1, total_paise: 223920, payment_status: 'created', is_test: false }
    await call({ event: 'Purchase', id: 'purchase-VC-000042', url: 'https://www.vedikcare.in/checkout', token: TOKEN })
    expect(sent).toEqual([]) // not paid

    order = { ...order, payment_status: 'paid' }
    await call({ event: 'Purchase', id: 'anything-123', url: 'https://www.vedikcare.in/checkout', token: TOKEN })
    expect(event()).toMatchObject({ event_name: 'Purchase', event_id: 'purchase-VC-000042', custom_data: { value: 2239.2, order_id: 'VC-000042', currency: 'INR' } })

    order = { ...order, payment_status: 'cod', total_paise: 233920 }
    await call({ event: 'Purchase', id: 'purchase-VC-000042', url: 'https://www.vedikcare.in/checkout', token: TOKEN })
    expect(event().custom_data).toMatchObject({ value: 2339.2 })
  })

  it('sends test orders only while a test event code is set', async () => {
    order = { order_no: 'VC-000043', qty: 1, total_paise: 223920, payment_status: 'paid', is_test: true }
    await call({ event: 'Purchase', id: 'purchase-VC-000043', url: 'https://www.vedikcare.in/checkout', token: TOKEN })
    expect(sent).toEqual([])
    vi.stubEnv('META_TEST_EVENT_CODE', 'TEST123')
    await call({ event: 'Purchase', id: 'purchase-VC-000043', url: 'https://www.vedikcare.in/checkout', token: TOKEN })
    expect(sent[0]!.body.test_event_code).toBe('TEST123')
  })

  it('answers 204 even when Meta fails', async () => {
    vi.stubGlobal('fetch', async () => new Response('{"error":{"code":190,"message":"bad token"}}', { status: 400 }))
    const r = await call({ event: 'PageView', id: 'evt-12345678', url: 'https://www.vedikcare.in/' })
    expect(r.status).toBe(204)
  })
})
