/** An order request from outside Gujarat: what the browser sends and the admin sees. */
import { checkoutFields } from './checkout.js'

/** Only what a call back needs: the email and street address stay out of it. */
export const outsideRequestSchema = checkoutFields.pick({ name: true, mobile: true, pincode: true, city: true, state: true, qty: true })

export const REQUEST_STATUSES = ['new', 'contacted', 'closed'] as const
export type RequestStatus = (typeof REQUEST_STATUSES)[number]

export type OutsideRequest = {
  id: string
  mobile: string
  name: string
  pincode: string
  city: string
  state: string
  qty: number
  status: RequestStatus
  created_at: string
  updated_at: string
}
