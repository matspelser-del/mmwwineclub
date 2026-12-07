-- =====================================================================
-- Event attendance + move lunch members to the Club (classic) tier
-- Run in Supabase: SQL Editor -> New query -> paste all -> Run.
-- Safe to re-run (idempotent): it will not duplicate the event, the
-- attendees, or re-move members who are already on the club tier.
-- =====================================================================

-- 1) Events and attendance (additive - keeps a permanent record of who
--    attended which event, independent of a member's current tier)
create table if not exists events (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz default now(),
  name text,
  event_date date,
  venue text,
  notes text
);

create table if not exists event_attendees (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz default now(),
  event_id uuid references events(id) on delete cascade,
  member_id uuid references members(id) on delete cascade,
  seats int default 1,
  unique (event_id, member_id)
);

alter table events          enable row level security;
alter table event_attendees enable row level security;

-- 2) Record the launch lunch as an event (only once)
insert into events (name, event_date, venue)
select 'Launch Lunch', date '2026-12-06', 'Good to Gather, Stellenbosch'
where not exists (
  select 1 from events where name = 'Launch Lunch' and event_date = date '2026-12-06'
);

-- 3) Record every current lunch-tier member as an attendee, preserving the
--    number of seats they booked. Re-running does nothing (unique constraint).
insert into event_attendees (event_id, member_id, seats)
select e.id, m.id, coalesce(m.seats, 1)
from members m
cross join lateral (
  select id from events
  where name = 'Launch Lunch' and event_date = date '2026-12-06'
  limit 1
) e
where m.tier = 'lunch'
on conflict (event_id, member_id) do nothing;

-- 4) Move all lunch members to the club (classic) tier. Their seat count
--    resets to 1 (a single ongoing membership); the lunch seats they booked
--    are preserved above in event_attendees.
update members set tier = 'club', seats = 1 where tier = 'lunch';

-- 5) Check: how many attended, and confirm no one is left on 'lunch'
-- select count(*) as lunch_attendees from event_attendees;
-- select tier, count(*) from members group by tier;
