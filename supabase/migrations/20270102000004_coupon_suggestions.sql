-- Coupons the admin chooses to suggest at checkout ("Show on website"). Off by default, so a private
-- code (a doctor's, a family's, a test) is never shown by accident.
alter table coupons add column show_on_site boolean not null default false;
