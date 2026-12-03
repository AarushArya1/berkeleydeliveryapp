-- Floor Battle: floors in a building compete for points over a set period.
-- Students pick their floor once (at sign-up or on the Leaderboard tab).
-- Points come from joining, completed orders and deliveries, and inviting
-- friends who complete one. The winning floor of each building gets a party.
--
-- Points are only ever written by the server (src/lib/battle.ts) with the
-- service-role key. Each award has a unique `key`, so the same event can never
-- score twice. Bad awards are voided (kept for the audit trail), not deleted.
--
-- Run this in the Supabase SQL Editor after 0007_grubhub_pickup.sql.

-- Short invite codes people can type: no 0/O or 1/I/L.
create or replace function public.gen_ref_code() returns text
language sql volatile as $$
  select string_agg(substr('ABCDEFGHJKMNPQRSTUVWXYZ23456789', 1 + floor(random() * 31)::int, 1), '')
  from generate_series(1, 6);
$$;

alter table public.profiles add column if not exists battle_floor text;            -- e.g. 'towle-3'; null = not in the battle
alter table public.profiles add column if not exists battle_joined_at timestamptz;
alter table public.profiles add column if not exists battle_answered_at timestamptz; -- answered "are you in the battle?" (yes or no)
alter table public.profiles add column if not exists referred_by uuid references public.profiles (id) on delete set null;
alter table public.profiles add column if not exists ref_code text default public.gen_ref_code();
update public.profiles set ref_code = public.gen_ref_code() where ref_code is null;
create unique index if not exists profiles_ref_code_key on public.profiles (ref_code);

-- People who signed up before the battle haven't answered yet: they see a
-- "join the battle" banner on their list until they join or tap "not for me".

create table if not exists public.battle_points (
  id uuid primary key default gen_random_uuid(),
  -- One award per event: 'join:<user>', 'order:<request>', 'delivery:<request>', 'referral:<invited user>'.
  key text not null unique,
  user_id uuid not null references public.profiles (id) on delete cascade,
  floor text not null,                        -- the floor the points count for
  kind text not null check (kind in ('registration', 'first_order', 'repeat_order', 'first_delivery', 'repeat_delivery', 'referral')),
  points int not null check (points > 0),
  request_id uuid references public.requests (id) on delete set null,
  referred_user_id uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  voided_at timestamptz,                       -- set when the award is taken back (refund, cheating)
  void_reason text
);
create index if not exists battle_points_floor_idx on public.battle_points (floor) where voided_at is null;
create index if not exists battle_points_user_idx on public.battle_points (user_id);
create index if not exists battle_points_request_idx on public.battle_points (request_id);

alter table public.battle_points enable row level security;
drop policy if exists battle_points_read on public.battle_points;
create policy battle_points_read on public.battle_points for select
  using (user_id = auth.uid() or public.is_admin());
