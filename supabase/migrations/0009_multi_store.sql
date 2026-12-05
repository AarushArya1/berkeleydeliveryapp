-- Requests can name several stores ("any of these is fine"). The runner picks
-- one when they claim it, and it's saved in `store`; `store_options` keeps the
-- full list so the order can go back on the list with every choice intact.
-- Null for a single-store order (the usual case), so `store` alone describes it.
--
-- Run this in the Supabase SQL Editor after 0008_floor_battle.sql.

alter table public.requests add column if not exists store_options text[];
