import { useId, useState, type FormEvent } from 'react'
import { ApiError, adminJson } from '../../admin/client'
import { formatPaise } from '../../content/site'

const REASONS = ['Customer asked to cancel', 'Out of stock', 'Wrong address or phone number', 'Duplicate order', 'Test order']
const OTHER = 'Other'

type Props = {
  orderId: string
  orderNo: string
  /** The booked AWB, if any: it is cancelled at the courier first. */
  awb: string | null
  /** Paid online and not refunded yet: the admin must refund it in Razorpay. */
  refundDuePaise: number
  disabled: boolean
  onCancelled: (message: string) => void
}

/** Cancel an order that hasn't shipped: asks for a reason, warns what happens, then cancels at Shadowfax and here. */
export function CancelOrder({ orderId, orderNo, awb, refundDuePaise, disabled, onCancelled }: Props) {
  const [open, setOpen] = useState(false)
  const [reason, setReason] = useState('')
  const [other, setOther] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<{ message: string; courier: boolean } | null>(null)
  const ids = { reason: useId(), other: useId() }
  const text = reason === OTHER ? other.trim() : reason
  const ready = text.length >= 3 && !busy

  const cancel = async (skipCourier: boolean) => {
    setBusy(true)
    setError(null)
    try {
      const r = await adminJson<{ courier: 'cancelled' | 'none' | 'skipped'; emailed: boolean }>(`/api/admin/orders/${orderId}/cancel`, {
        method: 'POST',
        body: JSON.stringify({ reason: text, skipCourier }),
      })
      onCancelled(`${orderNo} cancelled${r.courier === 'cancelled' ? ' here and in Shadowfax' : ''}${r.emailed ? ', customer emailed' : ''}`)
    } catch (err) {
      setError({ message: err instanceof Error ? err.message : 'The order was not cancelled', courier: err instanceof ApiError && err.status === 502 })
      setBusy(false)
    }
  }

  if (!open)
    return (
      <button type="button" className="adm-btn mt-2.5 w-full border border-[#8E2B1F]/35 bg-transparent text-[#8E2B1F] hover:bg-[#F6D9D4]" disabled={disabled} onClick={() => setOpen(true)}>
        Cancel order
      </button>
    )

  return (
    <form
      aria-label={`Cancel order ${orderNo}`}
      onSubmit={(e: FormEvent) => {
        e.preventDefault()
        if (ready) void cancel(false)
      }}
      className="mt-3 flex flex-col gap-2.5 rounded-[14px] border border-[#8E2B1F]/30 bg-[#FDF1EE] p-3.5"
    >
      <strong className="text-[14px] text-[#8E2B1F]">Cancel {orderNo}?</strong>
      <ul className="m-0 flex list-disc flex-col gap-1 pl-4 text-[12.5px] font-medium leading-[1.5] text-body">
        {awb && <li>The Shadowfax shipment ({awb}) is cancelled too.</li>}
        <li>The customer gets an email.</li>
        {refundDuePaise > 0 && (
          <li className="font-bold text-[#8E2B1F]">Paid online: refund {formatPaise(refundDuePaise)} yourself in the Razorpay dashboard. It is not refunded automatically.</li>
        )}
        <li>This can’t be undone.</li>
      </ul>
      <div>
        <label htmlFor={ids.reason} className="co-lbl">
          Reason
        </label>
        <select id={ids.reason} required autoFocus className="adm-inp" value={reason} onChange={(e) => setReason(e.target.value)}>
          <option value="">Choose a reason</option>
          {[...REASONS, OTHER].map((r) => (
            <option key={r}>{r}</option>
          ))}
        </select>
      </div>
      {reason === OTHER && (
        <div>
          <label htmlFor={ids.other} className="co-lbl">
            What happened?
          </label>
          <input id={ids.other} required minLength={3} maxLength={200} className="adm-inp" value={other} onChange={(e) => setOther(e.target.value)} />
        </div>
      )}
      {error && (
        <div role="alert" className="text-[12.5px] font-semibold leading-[1.5] text-[#8E2B1F]">
          Not cancelled. {error.message}
          {error.courier && awb && (
            <>
              <span className="mt-1.5 block text-body">If you have already cancelled {awb} in Shadowfax 360, you can cancel the order here only.</span>
              <button type="button" className="adm-btn adm-btn-outline mt-2 !px-3.5 !py-2" disabled={!ready} onClick={() => void cancel(true)}>
                Cancel on the website only
              </button>
            </>
          )}
        </div>
      )}
      <div className="flex flex-wrap gap-2">
        <button type="submit" className="adm-btn bg-[#8E2B1F] !px-4 !py-2.5 text-white disabled:opacity-50" disabled={!ready}>
          {busy ? 'Cancelling…' : 'Yes, cancel order'}
        </button>
        <button type="button" className="adm-btn adm-btn-outline !px-4 !py-2.5" disabled={busy} onClick={() => setOpen(false)}>
          Keep order
        </button>
      </div>
    </form>
  )
}
