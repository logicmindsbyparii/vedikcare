import { isResponse, requireAdmin } from '../../../server/admin-auth.js'
import { json } from '../../../server/http.js'
import { listOutsideRequests } from '../../../server/outside-requests.js'

/** GET /api/admin/requests → { requests } — order requests from outside Gujarat, newest first */
export async function GET(request: Request) {
  const admin = await requireAdmin(request)
  if (isResponse(admin)) return admin
  return json({ requests: await listOutsideRequests() })
}
