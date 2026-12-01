-- Grubhub pickups from campus dining (Golden Bear Cafe, Ladle & Leaf,
-- Monsoon Kitchens). The requester orders and pays on Grubhub first, then
-- posts the order with its Grubhub pickup code. The runner fronts nothing:
-- they pick it up with the code and the requester owes only the runner fee.
--
-- These orders have max_price_cents = 0 (nothing to front). The pickup code is
-- kept next to the exact drop-off spot, so only the requester, the runner who
-- claims it and admins can read it (existing request_private RLS policy).
--
-- Run this in the Supabase SQL Editor after 0006_receipt_first.sql.

alter table public.requests drop constraint if exists requests_max_price_cents_check;
alter table public.requests add constraint requests_max_price_cents_check
  check (max_price_cents = 0 or max_price_cents >= 1000);

alter table public.request_private add column if not exists grubhub_code text;
