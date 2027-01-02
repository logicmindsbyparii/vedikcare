-- Cancelled orders: a new payment state, in its own migration (a new enum value can't be used in the
-- same transaction that adds it). Set only by cancel_order() (20270102000002_cancel_order.sql).
-- Everything that ships, books couriers or counts sales looks for 'paid' / 'cod', so a cancelled order
-- drops out of all of it. A prepaid order then becomes 'refunded' when Razorpay reports the refund.
alter type payment_status add value if not exists 'cancelled' after 'abandoned';
