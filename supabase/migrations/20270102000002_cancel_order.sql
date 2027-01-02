-- ── Cancel a confirmed order (admin), before the courier has it ──────────────
-- The courier is cancelled first, by the server (server/cancel-order.ts); p_tracking is the AWB it
-- cancelled (null: none), so an AWB booked in the meantime is never left behind.
-- The invoice is kept (its number must not be reused): an issued one needs a credit note.
-- Money is never moved here: a prepaid order is refunded in the Razorpay dashboard.
-- Returns: 'cancelled' | 'already' | 'not_found' | 'not_allowed' | 'changed' | 'busy'
create or replace function cancel_order(p_order uuid, p_tracking text, p_reason text, p_actor text, p_detail jsonb default '{}'::jsonb)
returns text
language plpgsql security definer set search_path = public as $$
declare
  o orders;
begin
  select * into o from orders where id = p_order for update;
  if not found then return 'not_found'; end if;
  if o.payment_status = 'cancelled' then return 'already'; end if;
  if o.payment_status not in ('paid', 'cod') or o.fulfilment_status not in ('new', 'packed') then return 'not_allowed'; end if;
  if o.tracking_no is distinct from p_tracking then return 'changed'; end if;
  -- The invoice, emails and courier booking are being made right now.
  if o.post_payment_lock_until > now() then return 'busy'; end if;

  update orders set
    payment_status = 'cancelled',
    needs_review = case when review_reason like 'courier:%' then false else needs_review end,
    review_reason = case when review_reason like 'courier:%' then null else review_reason end,
    credit_note_required = credit_note_required or exists (select 1 from invoices where order_id = o.id and not is_draft)
  where id = o.id;

  if o.coupon_id is not null then
    update coupons set used_count = greatest(used_count - 1, 0) where id = o.coupon_id;
  end if;

  insert into order_events (order_id, type, source, actor, detail)
  values (o.id, 'cancelled', 'admin', p_actor, coalesce(p_detail, '{}'::jsonb) || jsonb_build_object(
    'reason', nullif(trim(p_reason), ''), 'previous_status', o.payment_status, 'awb', o.tracking_no));
  return 'cancelled';
end $$;

revoke all on function cancel_order(uuid, text, text, text, jsonb) from public, anon, authenticated;
grant execute on function cancel_order(uuid, text, text, text, jsonb) to service_role;

-- ── A late payment event never brings a cancelled order back ─────────────────
-- Both functions are unchanged except that 'cancelled' counts as settled.
create or replace function mark_order_paid(
  p_order uuid,
  p_razorpay_order_id text,
  p_payment_id text,
  p_amount_paise integer,
  p_currency text,
  p_method text,
  p_source text,
  p_invoice_series text,
  p_invoice_draft boolean
) returns text
language plpgsql security definer set search_path = public as $$
declare
  o orders;
  v_reason text;
begin
  select * into o from orders where id = p_order for update;
  if not found then return 'not_found'; end if;

  if o.razorpay_order_id is distinct from p_razorpay_order_id then
    v_reason := 'razorpay_order_mismatch';
  elsif p_amount_paise is distinct from o.total_paise then
    v_reason := 'amount_mismatch';
  elsif upper(coalesce(p_currency, '')) <> o.currency then
    v_reason := 'currency_mismatch';
  end if;

  if v_reason is not null then
    update orders set needs_review = true, review_reason = v_reason where id = o.id;
    insert into order_events (order_id, type, source, detail)
    values (o.id, 'payment_mismatch', p_source, jsonb_build_object(
      'reason', v_reason, 'payment_id', p_payment_id, 'amount_paise', p_amount_paise,
      'expected_paise', o.total_paise, 'currency', p_currency));
    return 'mismatch';
  end if;

  if o.payment_status in ('paid', 'refunded', 'partially_refunded', 'cancelled') then
    if o.razorpay_payment_id is distinct from p_payment_id then
      update orders set needs_review = true, review_reason = 'second_payment' where id = o.id;
      insert into order_events (order_id, type, source, detail)
      values (o.id, 'second_payment', p_source, jsonb_build_object('payment_id', p_payment_id));
    end if;
    return 'already_paid';
  end if;

  update orders set
    payment_status = 'paid',
    razorpay_payment_id = p_payment_id,
    payment_method = p_method,
    paid_at = now(),
    failure_code = null
  where id = o.id;

  if o.coupon_id is not null then
    update coupons set used_count = used_count + 1 where id = o.coupon_id;
  end if;

  insert into order_events (order_id, type, source, detail)
  values (o.id, 'paid', p_source, jsonb_build_object(
    'payment_id', p_payment_id, 'method', p_method, 'previous_status', o.payment_status,
    'coupon', o.coupon_code));

  perform allocate_invoice(o.id, p_invoice_series, p_invoice_draft, now());
  return 'paid';
end $$;

create or replace function mark_order_failed(p_order uuid, p_payment_id text, p_code text, p_source text)
returns text
language plpgsql security definer set search_path = public as $$
declare
  o orders;
begin
  select * into o from orders where id = p_order for update;
  if not found then return 'not_found'; end if;

  insert into order_events (order_id, type, source, detail)
  values (o.id, 'payment_failed', p_source, jsonb_build_object('payment_id', p_payment_id, 'code', p_code));

  if o.payment_status in ('paid', 'refunded', 'partially_refunded', 'cancelled') then
    return 'ignored_paid';
  end if;

  update orders set payment_status = 'failed', failed_at = now(), failure_code = p_code where id = o.id;
  return 'failed';
end $$;
