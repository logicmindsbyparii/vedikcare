/** Order requests from outside Gujarat (table outside_requests): saved at checkout, worked through in the admin. */
import type { z } from 'zod'
import type { OutsideRequest, outsideRequestSchema, RequestStatus } from '../src/shared/outside-request.js'
import { db, must } from './db.js'

export const REQUEST_RETENTION_DAYS = 90

/** One row per mobile number: a repeat request updates it and makes it new again. */
export async function saveOutsideRequest(r: z.output<typeof outsideRequestSchema>) {
  must(
    await db()
      .from('outside_requests')
      .upsert({ ...r, status: 'new', updated_at: new Date().toISOString() }, { onConflict: 'mobile' })
      .select('id'),
    'save outside request',
  )
}

export async function listOutsideRequests() {
  return must(await db().from('outside_requests').select('*').order('updated_at', { ascending: false }).limit(300), 'list outside requests') as OutsideRequest[]
}

/** false: no such request. updated_at stays the customer's own time (retention counts from it). */
export async function setOutsideRequestStatus(id: string, status: RequestStatus) {
  const rows = must(await db().from('outside_requests').update({ status }).eq('id', id).select('id'), 'update outside request') as { id: string }[]
  return rows.length > 0
}

export async function deleteOutsideRequest(id: string) {
  const rows = must(await db().from('outside_requests').delete().eq('id', id).select('id'), 'delete outside request') as { id: string }[]
  return rows.length > 0
}

/** Deletes requests 90 days after the customer last sent one (privacy notice). */
export async function purgeOutsideRequests(now = Date.now()) {
  const cutoff = new Date(now - REQUEST_RETENTION_DAYS * 24 * 3600_000).toISOString()
  const gone = must(await db().from('outside_requests').delete().lt('updated_at', cutoff).select('id'), 'purge outside requests') as { id: string }[]
  return gone.length
}
