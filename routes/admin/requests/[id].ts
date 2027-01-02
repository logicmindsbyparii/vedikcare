import { z } from 'zod'
import { isResponse, requireAdmin } from '../../../server/admin-auth.js'
import { badRequest, json, lastSegment } from '../../../server/http.js'
import { deleteOutsideRequest, setOutsideRequestStatus } from '../../../server/outside-requests.js'
import { REQUEST_STATUSES } from '../../../src/shared/outside-request.js'

const idOf = (request: Request) => {
  const id = lastSegment(request)
  return z.string().uuid().safeParse(id).success ? id : null
}
const notFound = () => json({ error: 'Request not found' }, { status: 404 })

/** PATCH /api/admin/requests/:id { status } */
export async function PATCH(request: Request) {
  const admin = await requireAdmin(request)
  if (isResponse(admin)) return admin
  const id = idOf(request)
  const body = z.object({ status: z.enum(REQUEST_STATUSES) }).safeParse(await request.json().catch(() => null))
  if (!id || !body.success) return badRequest('Invalid request')
  return (await setOutsideRequestStatus(id, body.data.status)) ? json({ ok: true }) : notFound()
}

/** DELETE /api/admin/requests/:id — for a customer who asks us to delete their details */
export async function DELETE(request: Request) {
  const admin = await requireAdmin(request)
  if (isResponse(admin)) return admin
  const id = idOf(request)
  if (!id) return badRequest('Invalid request')
  return (await deleteOutsideRequest(id)) ? json({ ok: true }) : notFound()
}
