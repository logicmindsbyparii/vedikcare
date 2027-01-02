-- Order requests from outside Gujarat (the checkout's WhatsApp button while we deliver only within
-- Gujarat). Saved so the team can call the customer even if the WhatsApp message was never sent.
-- Only what a call needs: no email, no street address. One row per mobile number (the latest request).
-- Same security model as the first migration: RLS on, no policies, no grants to anon/authenticated.
-- Rows are deleted 90 days after the last request (routes/cron/maintenance.ts, privacy notice).

create table outside_requests (
  id          uuid primary key default gen_random_uuid(),
  mobile      text not null unique check (mobile ~ '^[6-9][0-9]{9}$'),
  name        text not null check (char_length(name) between 1 and 80),
  pincode     text not null check (pincode ~ '^[1-9][0-9]{5}$'),
  city        text not null check (char_length(city) <= 60),
  state       text not null check (char_length(state) <= 60),
  qty         integer not null check (qty between 1 and 99),
  -- new → contacted → closed; a repeat request makes it new again
  status      text not null default 'new' check (status in ('new', 'contacted', 'closed')),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

create index outside_requests_recent_idx on outside_requests (updated_at desc);

alter table outside_requests enable row level security;
revoke all on outside_requests from anon, authenticated;
grant all on outside_requests to service_role;
