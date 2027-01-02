import { beforeEach, describe, expect, it, vi } from 'vitest'

const saved = vi.hoisted(() => [] as unknown[])
const limits = vi.hoisted(() => ({ ok: true }))
vi.mock('../../server/outside-requests.js', () => ({ saveOutsideRequest: async (r: unknown) => void saved.push(r) }))
vi.mock('../../server/rate-limit.js', () => ({ allow: async () => limits.ok, clientIp: () => '1.2.3.4' }))

import { POST } from '../../routes/orders/request'

const good = { name: ' Asha Rao ', mobile: '+91 98765 43210', pincode: '400001', city: 'Mumbai', state: 'Maharashtra', qty: 2 }
const send = (body: unknown) => POST(new Request('https://x.in/api/orders/request', { method: 'POST', body: JSON.stringify(body) }))

describe('POST /api/orders/request', () => {
  beforeEach(() => {
    saved.length = 0
    limits.ok = true
    vi.stubEnv('GST_REGISTERED', 'false')
  })

  it('saves only what a call back needs', async () => {
    expect((await send({ ...good, email: 'a@b.co', line1: 'B-204' })).status).toBe(200)
    expect(saved).toEqual([{ name: 'Asha Rao', mobile: '9876543210', pincode: '400001', city: 'Mumbai', state: 'Maharashtra', qty: 2 }])
  })

  it('refuses bad details, addresses we deliver to, and floods', async () => {
    expect((await send({ ...good, mobile: '123' })).status).toBe(400)
    expect((await send({ ...good, pincode: '395007', city: 'Surat', state: 'Gujarat' })).status).toBe(400)
    limits.ok = false
    expect((await send(good)).status).toBe(429)
    vi.stubEnv('GST_REGISTERED', 'true')
    limits.ok = true
    expect((await send(good)).status).toBe(400)
    expect(saved).toEqual([])
  })
})
