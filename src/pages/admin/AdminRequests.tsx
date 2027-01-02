import { useCallback, useEffect, useState } from 'react'
import { adminJson } from '../../admin/client'
import { REQUEST_STATUSES, type OutsideRequest, type RequestStatus } from '../../shared/outside-request'
import { useAdmin } from './context'
import { AdminPage } from './ui'

const dateFmt = new Intl.DateTimeFormat('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', timeZone: 'Asia/Kolkata' })
const LABEL: Record<RequestStatus, string> = { new: 'New', contacted: 'Contacted', closed: 'Closed' }
const STYLE: Record<RequestStatus, string> = { new: 'bg-[#FBE7B8]', contacted: 'bg-[#DCEBD6]', closed: 'bg-[#EADCC8]' }

/** /admin/requests: people outside Gujarat who asked to order, to call or message back. */
export default function AdminRequests() {
  const { notify, handleError } = useAdmin()
  const [requests, setRequests] = useState<OutsideRequest[] | null>(null)

  const load = useCallback(async () => {
    try {
      setRequests((await adminJson<{ requests: OutsideRequest[] }>('/api/admin/requests')).requests)
    } catch (err) {
      handleError(err, 'Could not load the requests')
    }
  }, [handleError])

  useEffect(() => {
    const t = window.setTimeout(load, 0)
    return () => clearTimeout(t)
  }, [load])

  const setStatus = async (r: OutsideRequest, status: RequestStatus) => {
    try {
      await adminJson(`/api/admin/requests/${r.id}`, { method: 'PATCH', body: JSON.stringify({ status }) })
      setRequests((all) => all?.map((x) => (x.id === r.id ? { ...x, status } : x)) ?? null)
      notify(`${r.name}: ${LABEL[status]}`)
    } catch (err) {
      handleError(err, 'Could not update the request')
    }
  }

  const remove = async (r: OutsideRequest) => {
    if (!window.confirm(`Delete ${r.name}’s request and number? This can’t be undone.`)) return
    try {
      await adminJson(`/api/admin/requests/${r.id}`, { method: 'DELETE' })
      setRequests((all) => all?.filter((x) => x.id !== r.id) ?? null)
      notify('Request deleted')
    } catch (err) {
      handleError(err, 'Could not delete the request')
    }
  }

  const fresh = requests?.filter((r) => r.status === 'new').length ?? 0

  return (
    <AdminPage title="Outside Gujarat" sub={requests ? `${requests.length} requests · ${fresh} new. Nothing has been paid. Deleted automatically after 90 days.` : 'Loading…'}>
      {requests?.length === 0 && <p className="m-0 rounded-[18px] border border-gold/28 bg-card p-6 text-sm text-body">No requests yet. When someone outside Gujarat presses the WhatsApp button at checkout, they show up here.</p>}
      <ul className="m-0 grid list-none gap-3 p-0">
        {requests?.map((r) => (
          <li key={r.id} className="flex flex-wrap items-center gap-x-6 gap-y-3 rounded-[18px] border border-gold/28 bg-card p-4">
            <div className="min-w-[190px] flex-1">
              <div className="text-[15px] font-extrabold">{r.name}</div>
              <div className="text-[13px] font-medium text-body">
                {r.city}, {r.state} {r.pincode}
              </div>
              <div className="text-[12px] font-medium text-muted">
                {r.qty} {r.qty === 1 ? 'box' : 'boxes'} · {dateFmt.format(new Date(r.updated_at))}
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <a href={`tel:+91${r.mobile}`} className="adm-btn adm-btn-primary !px-3.5 !py-2.5 no-underline" aria-label={`Call ${r.name}`}>
                Call {r.mobile}
              </a>
              <a
                href={`https://wa.me/91${r.mobile}?text=${encodeURIComponent(`Hello ${r.name}, this is VedikCare. You asked about ordering our protein powder.`)}`}
                target="_blank"
                rel="noopener noreferrer"
                className="adm-btn adm-btn-outline !px-3.5 !py-2.5 no-underline"
                aria-label={`WhatsApp ${r.name}`}
              >
                WhatsApp
              </a>
              <select aria-label={`Status of ${r.name}’s request`} value={r.status} onChange={(e) => setStatus(r, e.target.value as RequestStatus)} className={`h-10 rounded-full border-0 px-3.5 text-[13px] font-bold text-ink ${STYLE[r.status]}`}>
                {REQUEST_STATUSES.map((s) => (
                  <option key={s} value={s}>
                    {LABEL[s]}
                  </option>
                ))}
              </select>
              <button type="button" onClick={() => remove(r)} className="cursor-pointer border-0 bg-transparent p-2 text-[12.5px] font-bold text-[#8E2B1F] underline" aria-label={`Delete ${r.name}’s request`}>
                Delete
              </button>
            </div>
          </li>
        ))}
      </ul>
    </AdminPage>
  )
}
