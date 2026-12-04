-- Channels: every place a project finds customers, with numbers over time.
--
--   channels            one row per channel (as many as the member wants)
--   channel_entries     numbers for a channel over a period, typed in,
--                       imported from a CSV export, or counted by a connector
--   channel_links       tracked links: nobossly.com/c/<code> counts clicks and
--                       forwards to the member's own page
--   channel_link_days   clicks per link per day
--
-- Replaces the fixed three-channel comparison (channel_tests), whose rows are
-- copied over. channel_tests stays for now and is no longer written to.

create table if not exists public.channels (
  id           uuid primary key default gen_random_uuid(),
  project_id   uuid not null,
  user_id      uuid not null,
  name         text not null check (char_length(btrim(name)) between 1 and 60),
  kind         text not null default 'other' check (kind in ('social', 'video', 'search', 'ads', 'email', 'content', 'referral', 'events', 'partners', 'marketplace', 'outreach', 'other')),
  url          text check (url is null or (char_length(url) <= 500 and url ~* '^https?://')),
  tracker_ref  text check (tracker_ref is null or char_length(tracker_ref) <= 120),
  tracker_as   text check (tracker_as is null or tracker_as in ('leads', 'customers')),
  archived_at  timestamptz,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  foreign key (project_id, user_id) references public.projects (id, user_id) on delete cascade
);
create unique index if not exists channels_project_name on public.channels (project_id, lower(btrim(name)));
create unique index if not exists channels_id_user on public.channels (id, user_id);

create table if not exists public.channel_entries (
  id            uuid primary key default gen_random_uuid(),
  project_id    uuid not null,
  user_id       uuid not null,
  channel_id    uuid not null,
  period_start  date not null,
  period_end    date,
  spend         numeric(12,2) not null default 0 check (spend >= 0),
  hours         numeric(8,2) not null default 0 check (hours >= 0 and hours <= 10000),
  reach         bigint check (reach is null or reach >= 0),
  clicks        bigint check (clicks is null or clicks >= 0),
  followers     integer check (followers is null or followers between -10000000 and 10000000),
  leads         integer check (leads is null or leads >= 0),
  customers     integer check (customers is null or customers >= 0),
  revenue       numeric(12,2) check (revenue is null or revenue >= 0),
  source        text not null default 'manual' check (source in ('manual', 'csv', 'connector')),
  note          text check (note is null or char_length(note) <= 500),
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  check (period_end is null or period_end >= period_start),
  foreign key (project_id, user_id) references public.projects (id, user_id) on delete cascade,
  foreign key (channel_id, user_id) references public.channels (id, user_id) on delete cascade
);
create index if not exists channel_entries_channel on public.channel_entries (channel_id, period_start desc);
create index if not exists channel_entries_project on public.channel_entries (project_id, period_start desc);

create table if not exists public.channel_links (
  id          uuid primary key default gen_random_uuid(),
  project_id  uuid not null,
  user_id     uuid not null,
  channel_id  uuid not null,
  code        text not null unique check (code ~ '^[a-z0-9]{6,12}$'),
  target_url  text not null check (char_length(target_url) <= 1000 and target_url ~* '^https?://'),
  label       text check (label is null or char_length(label) <= 60),
  clicks      bigint not null default 0,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  foreign key (project_id, user_id) references public.projects (id, user_id) on delete cascade,
  foreign key (channel_id, user_id) references public.channels (id, user_id) on delete cascade
);
create index if not exists channel_links_channel on public.channel_links (channel_id);

create table if not exists public.channel_link_days (
  link_id  uuid not null references public.channel_links (id) on delete cascade,
  day      date not null,
  clicks   integer not null default 0,
  primary key (link_id, day)
);

alter table public.projects add column if not exists hour_value numeric(10,2) not null default 0 check (hour_value >= 0 and hour_value <= 10000);

-- Row security: the owner's alone.
do $$
declare t text;
begin
  foreach t in array array['channels', 'channel_entries', 'channel_links'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists %I on public.%I', t || '_own', t);
    execute format('create policy %I on public.%I for all to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid())', t || '_own', t);
    execute format('grant select, insert, update, delete on public.%I to authenticated', t);
    execute format('revoke all on public.%I from anon', t);
    execute format('drop trigger if exists %I on public.%I', t || '_touch', t);
    execute format('create trigger %I before update on public.%I for each row execute function public.touch_updated_at()', t || '_touch', t);
  end loop;
end $$;

alter table public.channel_link_days enable row level security;
drop policy if exists channel_link_days_own on public.channel_link_days;
create policy channel_link_days_own on public.channel_link_days for select to authenticated
  using (exists (select 1 from public.channel_links l where l.id = link_id and l.user_id = auth.uid()));
grant select on public.channel_link_days to authenticated;
revoke all on public.channel_link_days from anon;

-- A visit to nobossly.com/c/<code>: count it and return where to send the
-- visitor. Callable without an account; touches nothing but the click counts.
create or replace function public.channel_link_hit(p_code text)
returns text language plpgsql security definer set search_path = public as $$
declare l record;
begin
  if p_code is null or p_code !~ '^[a-z0-9]{6,12}$' then return null; end if;
  select id, target_url into l from public.channel_links where code = p_code;
  if not found then return null; end if;
  update public.channel_links set clicks = clicks + 1 where id = l.id;
  insert into public.channel_link_days (link_id, day, clicks) values (l.id, (now() at time zone 'America/New_York')::date, 1)
    on conflict (link_id, day) do update set clicks = public.channel_link_days.clicks + 1;
  return l.target_url;
end $$;
revoke all on function public.channel_link_hit(text) from public;
grant execute on function public.channel_link_hit(text) to anon, authenticated;

-- Copy any old three-channel comparisons over.
insert into public.channels (project_id, user_id, name)
select distinct t.project_id, t.user_id, btrim(c->>'name')
from public.channel_tests t, jsonb_array_elements(t.channels) c
where char_length(btrim(coalesce(c->>'name', ''))) between 1 and 60
on conflict do nothing;

insert into public.channel_entries (project_id, user_id, channel_id, period_start, period_end, spend, hours, leads, customers, note)
select t.project_id, t.user_id, ch.id, t.started_on, t.ends_on,
       greatest(0, coalesce((c->>'cash')::numeric, 0)), least(10000, greatest(0, coalesce((c->>'hours')::numeric, 0))),
       greatest(0, coalesce((c->>'leads')::int, 0)), greatest(0, coalesce((c->>'customers')::int, 0)), left('From: ' || t.name, 500)
from public.channel_tests t
cross join lateral jsonb_array_elements(t.channels) c
join public.channels ch on ch.project_id = t.project_id and lower(btrim(ch.name)) = lower(btrim(c->>'name'))
where not exists (select 1 from public.channel_entries e where e.channel_id = ch.id and e.note = left('From: ' || t.name, 500));

update public.projects p set hour_value = sub.rate
from (select project_id, max(hourly_rate) rate from public.channel_tests group by project_id) sub
where sub.project_id = p.id and p.hour_value = 0;
