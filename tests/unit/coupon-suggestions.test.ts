import { describe, expect, it, vi } from 'vitest'

const base = { kind: 'flat', value: 40000, max_discount_paise: null, min_order_paise: 0, starts_at: null, ends_at: null, usage_limit: null, used_count: 0, active: true, show_on_site: true, description: 'private note' }
const rows = [
  { ...base, code: 'FLAT400' },
  { ...base, code: 'ENDED', ends_at: '2020-01-01T00:00:00Z' },
  { ...base, code: 'USEDUP', usage_limit: 1, used_count: 1 },
  { ...base, code: 'LATER', starts_at: '2999-01-01T00:00:00Z' },
]
const filters = vi.hoisted(() => [] as unknown[][])
vi.mock('../../server/db.js', () => {
  const q: Record<string, unknown> = {}
  for (const m of ['from', 'select', 'order']) q[m] = () => q
  q.eq = (...a: unknown[]) => (filters.push(a), q)
  q.limit = () => ({ data: rows, error: null })
  return { db: () => q, must: (r: { data: unknown }) => r.data }
})

import { suggestedCoupons } from '../../server/promos'
import { couponInputSchema } from '../../src/shared/promos'

describe('coupons suggested at checkout', () => {
  it('lists only shown coupons usable now, without the admin’s note', async () => {
    expect(await suggestedCoupons()).toEqual([{ code: 'FLAT400', summary: '₹400 off' }])
    expect(filters).toContainEqual(['show_on_site', true])
    expect(filters).toContainEqual(['active', true])
  })
  it('a new coupon is private unless the admin says otherwise', () => {
    expect(couponInputSchema.parse({ code: 'ABC', kind: 'flat', value: 100 }).showOnSite).toBe(false)
  })
})
