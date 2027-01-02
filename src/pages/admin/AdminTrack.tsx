import { useEffect, useState, type ReactNode } from 'react'
import { Link, useParams } from 'react-router'
import { adminJson } from '../../admin/client'
import { formatPaise } from '../../content/site'
import { useAdmin } from './context'
import { AdminPage, CopyTrackLink } from './ui'

/** The parts of GET /api/admin/orders/:id this page shows. */
type TrackData = {
  order: {
    order_no: string
    public_token: string
    created_at: string
    paid_at: string | null
    packed_at: string | null
    shipped_at: string | null
    delivered_at: string | null
    payment_status: 'created' | 'paid' | 'cod' | 'failed' | 'abandoned' | 'cancelled' | 'refunded' | 'partially_refunded'
    fulfilment_status: 'new' | 'packed' | 'shipped' | 'delivered'
    payment_method: string | null
    name: string
    mobile: string
    email: string
    line1: string
    line2: string
    landmark: string
    city: string
    state: string
    pincode: string
    qty: number
    total_paise: number
    courier: string | null
    tracking_no: string | null
    tracking_url: string | null
    courier_status: string | null
    courier_status_at: string | null
    courier_etd: string | null
  }
  events: { type: string; source: string; detail: Record<string, unknown>; created_at: string }[]
}

const whenFmt = new Intl.DateTimeFormat('en-IN', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'Asia/Kolkata' })
const dayFmt = new Intl.DateTimeFormat('en-IN', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'Asia/Kolkata' })
const when = (iso: string) => whenFmt.format(new Date(iso))
/** "OUT FOR DELIVERY" → "Out for delivery" */
const sentence = (s: string) => s.charAt(0).toUpperCase() + s.slice(1).toLowerCase()

const RANK = { new: 0, packed: 1, shipped: 2, delivered: 3 }
const NOW = { new: 'New: to be packed', packed: 'Packed: waiting for the courier', shipped: 'Shipped: on its way', delivered: 'Delivered' }
/** Orders with nothing to track (no payment), or whose money went back. */
const NOT_ACTIVE: Partial<Record<TrackData['order']['payment_status'], string>> = {
  created: 'Awaiting payment: nothing to ship yet.',
  failed: 'Payment failed: nothing to ship.',
  abandoned: 'Abandoned: no payment was received, nothing to ship.',
  cancelled: 'Cancelled: this order will not be shipped.',
  refunded: 'This order was refunded.',
}

/** Admin → Track order (/admin/track/VC-000012): where the box is. The customer's own page is /order/:token. */
export default function AdminTrack() {
  const { orderNo = '' } = useParams()
  // Keyed so that another order never shows the previous one's details while it loads.
  return <TrackOrder key={orderNo} orderNo={orderNo} />
}

function TrackOrder({ orderNo }: { orderNo: string }) {
  const { notify, handleError } = useAdmin()
  const [data, setData] = useState<TrackData | null>(null)
  const [failed, setFailed] = useState(false)

  useEffect(() => {
    let on = true
    adminJson<TrackData>(`/api/admin/orders/${encodeURIComponent(orderNo)}`)
      .then((d) => on && setData(d))
      .catch((err: unknown) => {
        if (!on) return
        setFailed(true)
        handleError(err, 'Could not load this order')
      })
    return () => {
      on = false
    }
  }, [orderNo, handleError])

  const o = data?.order
  return (
    <AdminPage
      title="Track order"
      sub={o ? `${o.order_no} · ${o.name} · placed ${when(o.created_at)}` : orderNo}
      actions={
        <>
          {o && <CopyTrackLink token={o.public_token} orderNo={o.order_no} notify={notify} />}
          <Link to={`/admin/orders?order=${encodeURIComponent(orderNo)}`} className="adm-btn adm-btn-primary no-underline">
            Order details
          </Link>
        </>
      }
    >
      <Link to="/admin/orders" className="w-fit text-[13px] font-bold text-brown">
        ← All orders
      </Link>
      {failed ? <p className="text-sm text-muted">We couldn’t load {orderNo}. Check the order number, or try again.</p> : o ? <Tracking order={o} events={data.events} /> : <p className="text-sm text-muted">Loading…</p>}
    </AdminPage>
  )
}

function Tracking({ order: o, events }: { order: TrackData['order']; events: TrackData['events'] }) {
  const closed = NOT_ACTIVE[o.payment_status]
  const courierEvents = events.filter((e) => e.source === 'courier')
  const address = [o.line1, o.line2, o.landmark ? `Near ${o.landmark}` : '', `${o.city}, ${o.state} ${o.pincode}`].filter(Boolean).join(', ')
  return (
    <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
      <section className="adm-card" aria-labelledby="track-status">
        <div className="adm-k">CURRENT STATUS</div>
        <h2 id="track-status" className="m-0 mt-1 text-[22px] font-extrabold">
          {closed ?? NOW[o.fulfilment_status]}
        </h2>
        {(!closed || (o.packed_at && o.payment_status !== 'cancelled')) && <Steps order={o} />}
      </section>

      <div className="grid gap-5">
        <section className="adm-card text-[13.5px] font-medium leading-[1.65] text-body" aria-label="Courier">
          <div className="adm-k mb-1.5">COURIER</div>
          {o.tracking_no ? (
            <>
              <strong className="text-ink">{o.courier}</strong> · AWB <strong className="text-ink">{o.tracking_no}</strong>
              {o.courier_status && (
                <div>
                  Latest: <strong className="text-ink">{sentence(o.courier_status)}</strong>
                  {o.courier_status_at && ` · ${when(o.courier_status_at)}`}
                </div>
              )}
              {o.courier_etd && !closed && o.fulfilment_status !== 'delivered' && <div>Expected by {dayFmt.format(new Date(o.courier_etd))}</div>}
              {o.tracking_url && (
                <a href={o.tracking_url} target="_blank" rel="noopener noreferrer" className="adm-btn adm-btn-outline mt-3 inline-block no-underline">
                  Track on {o.courier} ↗
                </a>
              )}
            </>
          ) : (
            'No courier booked yet.'
          )}
          {courierEvents.length > 0 && (
            <ul className="m-0 mt-3 grid list-none gap-1.5 border-t border-gold-text/18 p-0 pt-3 text-[12.5px]">
              {courierEvents.map((e, i) => (
                <li key={i} className="flex justify-between gap-3">
                  <span className="text-ink">{sentence(typeof e.detail.status === 'string' ? e.detail.status : e.type)}</span>
                  <span className="whitespace-nowrap text-muted">{when(e.created_at)}</span>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="adm-card text-[13.5px] font-medium leading-[1.65] text-body" aria-label="Delivery">
          <div className="adm-k mb-1.5">DELIVER TO</div>
          <strong className="text-ink">{o.name}</strong>
          <br />
          +91 {o.mobile}
          <br />
          {address}
          <div className="adm-k mb-1 mt-3">ORDER</div>
          {o.qty} {o.qty === 1 ? 'box' : 'boxes'} · {formatPaise(o.total_paise)}
          {o.payment_method === 'cod' && o.payment_status !== 'cancelled' && (
            <div className="mt-1.5 rounded-[10px] bg-[#FBE7B8] px-2.5 py-1.5 font-bold text-[#6B4A06]">
              {o.payment_status === 'cod' ? `Cash on delivery: courier collects ${formatPaise(o.total_paise)}` : 'Cash on delivery: collected'}
            </div>
          )}
        </section>
      </div>
    </div>
  )
}

function Steps({ order: o }: { order: TrackData['order'] }) {
  const rank = RANK[o.fulfilment_status]
  const steps: { title: string; text: ReactNode; at: string | null }[] = [
    { title: 'Order confirmed', text: o.payment_method === 'cod' ? 'Cash on delivery' : 'Paid online', at: o.paid_at && o.payment_method !== 'cod' ? o.paid_at : o.created_at },
    { title: 'Packed', text: 'Box packed and ready for pickup', at: o.packed_at },
    { title: 'Shipped', text: o.tracking_no ? `${o.courier} · ${o.tracking_no}` : 'With the courier', at: o.shipped_at },
    { title: 'Delivered', text: 'Handed to the customer', at: o.delivered_at },
  ]
  return (
    <ol className="m-0 mt-5 grid list-none p-0">
      {steps.map((s, i) => {
        const done = i <= rank
        const last = i === steps.length - 1
        return (
          <li key={s.title} className={`flex gap-4 ${last ? '' : 'pb-[22px]'}`} aria-current={i === rank ? 'step' : undefined}>
            <span aria-hidden="true" className="flex flex-col items-center">
              <span className={`flex size-[30px] items-center justify-center rounded-full text-[13px] font-extrabold ${done ? 'bg-veg text-white' : 'border-[1.5px] border-brown/30 bg-card text-muted'}`}>{done ? '✓' : i + 1}</span>
              {!last && <span className={`mt-1 w-0.5 flex-1 ${i < rank ? 'bg-veg' : 'bg-gold-text/25'}`} />}
            </span>
            <span>
              <span className={`block text-[15px] font-bold ${done ? 'text-ink' : 'text-muted'}`}>
                {s.title}
                <span className="sr-only">{done ? ' (done)' : ' (to come)'}</span>
                {done && s.at && <span className="ml-2 text-[12.5px] font-semibold text-muted">{when(s.at)}</span>}
              </span>
              <span className="mt-0.5 block text-[13px] font-medium text-body">{s.text}</span>
            </span>
          </li>
        )
      })}
    </ol>
  )
}
