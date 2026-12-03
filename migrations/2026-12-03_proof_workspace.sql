-- The proof workspace (docs/proof-workspace.md).
--
-- NoBossly is rebuilt as a free workspace where people building their own
-- income test what matters, log what customers say, connect real numbers and
-- publish a proof page. This migration adds the tables behind it. It only
-- adds: nothing existing is dropped or changed, so it is safe to run before
-- or after the new code ships (run it first). Safe to re-run.
--
--   projects        one per business or idea; income goal; proof page settings
--   claims          what the member believes and needs to prove
--   experiments     a test of a claim: what changes, what is measured, result
--   evidence        interviews, notes, quotes, links tied to a claim
--   testimonials    collected through a public link, email-confirmed
--   metrics         numbers the member tracks, with baseline and target
--   metric_values   manual or imported values of those numbers
--   channel_tests   up to three channels tested side by side
--   leads           a light lead list: speed to reply, close rate
--   checkins        the weekly "what did you learn" note
--
-- Plus: surveys.project_id and revenue_entries.origin ('csv' for imported
-- rows, so proof pages can label them).
--
-- Supersedes migrations/2026-11-30_workspaces.sql, which was never applied.

-- Projects -------------------------------------------------------------------
create table if not exists public.projects (
  id              uuid primary key default gen_random_uuid(),
  user_id         uuid not null references public.profiles(id) on delete cascade,
  name            text not null check (char_length(btrim(name)) between 1 and 80),
  kind            text not null default 'other'
                  check (kind in ('startup', 'creator', 'freelance', 'local', 'ecommerce', 'publisher', 'other')),
  one_liner       text check (one_liner is null or char_length(one_liner) <= 160),
  slug            text not null unique check (slug ~ '^[a-z0-9][a-z0-9-]{2,59}$'),
  -- The monthly income the member is working toward, and by when.
  goal_monthly    numeric(12,2) check (goal_monthly is null or (goal_monthly > 0 and goal_monthly <= 100000000)),
  goal_label      text check (goal_label is null or char_length(goal_label) <= 80),
  goal_by         date,
  -- Which income counts toward the goal: null = everything in the income log,
  -- otherwise a list of providers ('stripe', 'impact', 'shopify', 'manual', 'csv', …).
  income_sources  text[],
  proof_published boolean not null default false,
  proof_settings  jsonb not null default '{}'::jsonb
                  check (jsonb_typeof(proof_settings) = 'object' and pg_column_size(proof_settings) < 20000),
  collect_token   text not null unique default encode(extensions.gen_random_bytes(12), 'hex'),
  archived_at     timestamptz,
  opened_at       timestamptz not null default now(),
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  constraint projects_id_user unique (id, user_id)
);
create index if not exists projects_user_recent on public.projects (user_id, archived_at, opened_at desc);

-- Claims ---------------------------------------------------------------------
create table if not exists public.claims (
  id          uuid primary key default gen_random_uuid(),
  project_id  uuid not null,
  user_id     uuid not null,
  statement   text not null check (char_length(btrim(statement)) between 3 and 300),
  kind        text not null default 'demand'
              check (kind in ('demand', 'value', 'price', 'channel', 'retention', 'audience', 'other')),
  risk        smallint not null default 3 check (risk between 1 and 5),
  status      text not null default 'untested'
              check (status in ('untested', 'testing', 'supported', 'refuted', 'mixed')),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  foreign key (project_id, user_id) references public.projects (id, user_id) on delete cascade
);
create index if not exists claims_project on public.claims (project_id, status);

-- Experiments ----------------------------------------------------------------
create table if not exists public.experiments (
  id            uuid primary key default gen_random_uuid(),
  project_id    uuid not null,
  user_id       uuid not null,
  claim_id      uuid references public.claims(id) on delete set null,
  title         text not null check (char_length(btrim(title)) between 2 and 140),
  change        text check (change is null or char_length(change) <= 500),
  measure       text check (measure is null or char_length(measure) <= 300),
  keep_same     text check (keep_same is null or char_length(keep_same) <= 500),
  sample_target integer check (sample_target is null or sample_target between 1 and 10000000),
  threshold     text check (threshold is null or char_length(threshold) <= 300),
  deadline      date,
  status        text not null default 'planned' check (status in ('planned', 'running', 'done')),
  result_value  numeric(14,2),
  result_note   text check (result_note is null or char_length(result_note) <= 2000),
  outcome       text check (outcome in ('supported', 'refuted', 'mixed')),
  learned       text check (learned is null or char_length(learned) <= 1000),
  started_at    timestamptz,
  finished_at   timestamptz,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  foreign key (project_id, user_id) references public.projects (id, user_id) on delete cascade
);
create index if not exists experiments_project on public.experiments (project_id, status, deadline);

-- Evidence -------------------------------------------------------------------
create table if not exists public.evidence (
  id           uuid primary key default gen_random_uuid(),
  project_id   uuid not null,
  user_id      uuid not null,
  claim_id     uuid references public.claims(id) on delete set null,
  kind         text not null default 'note' check (kind in ('interview', 'note', 'quote', 'link', 'observation')),
  title        text not null check (char_length(btrim(title)) between 1 and 140),
  body         text check (body is null or char_length(body) <= 5000),
  source_name  text check (source_name is null or char_length(source_name) <= 120),
  occurred_on  date not null default current_date,
  url          text check (url is null or (url ~ '^https?://' and char_length(url) <= 500)),
  signal       text check (signal in ('for', 'against', 'neutral')),
  created_at   timestamptz not null default now(),
  foreign key (project_id, user_id) references public.projects (id, user_id) on delete cascade
);
create index if not exists evidence_project on public.evidence (project_id, occurred_on desc);

-- Testimonials ---------------------------------------------------------------
-- Collected from customers through the project's public link (source 'form'),
-- or typed by the member (source 'self', labeled self-reported). A form
-- testimonial counts as attested once its email is confirmed. Every one stays
-- in the count shown on the proof page, displayed or not.
create table if not exists public.testimonials (
  id                 uuid primary key default gen_random_uuid(),
  project_id         uuid not null,
  user_id            uuid not null,
  source             text not null default 'form' check (source in ('form', 'self')),
  author_name        text not null check (char_length(btrim(author_name)) between 1 and 80),
  author_email       text check (author_email is null or char_length(author_email) <= 200),
  author_context     text check (author_context is null or char_length(author_context) <= 120),
  relationship       text not null default 'other'
                     check (relationship in ('paid_customer', 'client', 'free_user', 'trial', 'friend_family', 'colleague', 'other')),
  quote              text not null check (char_length(btrim(quote)) between 10 and 1500),
  result             text check (result is null or char_length(result) <= 300),
  consent_public     boolean not null default false,
  email_token        text unique,
  email_confirmed_at timestamptz,
  displayed          boolean not null default true,
  created_at         timestamptz not null default now(),
  foreign key (project_id, user_id) references public.projects (id, user_id) on delete cascade
);
create index if not exists testimonials_project on public.testimonials (project_id, created_at desc);

-- Metrics --------------------------------------------------------------------
-- source: 'manual' values live in metric_values; 'app_tracker' reads a counter
-- from a connected app database (source_ref = data connection id + ':' +
-- tracker key). Income is not a metric: it comes from the income log.
create table if not exists public.metrics (
  id          uuid primary key default gen_random_uuid(),
  project_id  uuid not null,
  user_id     uuid not null,
  label       text not null check (char_length(btrim(label)) between 1 and 60),
  unit        text not null default 'number' check (unit in ('number', 'money', 'percent')),
  source      text not null default 'manual' check (source in ('manual', 'app_tracker')),
  source_ref  text check (source_ref is null or char_length(source_ref) <= 120),
  baseline    numeric(16,2),
  target      numeric(16,2),
  direction   text not null default 'up' check (direction in ('up', 'down')),
  public      boolean not null default true,
  sort        integer not null default 0,
  created_at  timestamptz not null default now(),
  foreign key (project_id, user_id) references public.projects (id, user_id) on delete cascade
);
create index if not exists metrics_project on public.metrics (project_id, sort);

create table if not exists public.metric_values (
  id          uuid primary key default gen_random_uuid(),
  metric_id   uuid not null references public.metrics(id) on delete cascade,
  user_id     uuid not null references public.profiles(id) on delete cascade,
  day         date not null,
  value       numeric(16,2) not null,
  note        text check (note is null or char_length(note) <= 300),
  created_at  timestamptz not null default now(),
  unique (metric_id, day)
);

-- Channel tests --------------------------------------------------------------
create table if not exists public.channel_tests (
  id           uuid primary key default gen_random_uuid(),
  project_id   uuid not null,
  user_id      uuid not null,
  name         text not null check (char_length(btrim(name)) between 1 and 100),
  hourly_rate  numeric(10,2) not null default 0 check (hourly_rate >= 0 and hourly_rate <= 10000),
  channels     jsonb not null default '[]'::jsonb
               check (jsonb_typeof(channels) = 'array' and jsonb_array_length(channels) <= 3),
  started_on   date not null default current_date,
  ends_on      date,
  status       text not null default 'running' check (status in ('running', 'done')),
  winner       text check (winner is null or char_length(winner) <= 60),
  note         text check (note is null or char_length(note) <= 1000),
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  foreign key (project_id, user_id) references public.projects (id, user_id) on delete cascade
);

-- Leads ----------------------------------------------------------------------
create table if not exists public.leads (
  id              uuid primary key default gen_random_uuid(),
  project_id      uuid not null,
  user_id         uuid not null,
  name            text not null check (char_length(btrim(name)) between 1 and 100),
  channel         text check (channel is null or char_length(channel) <= 60),
  stage           text not null default 'new' check (stage in ('new', 'contacted', 'meeting', 'proposal', 'won', 'lost')),
  value           numeric(12,2) check (value is null or value >= 0),
  came_in_at      timestamptz not null default now(),
  first_reply_at  timestamptz,
  touches         integer not null default 0 check (touches between 0 and 1000),
  closed_at       timestamptz,
  note            text check (note is null or char_length(note) <= 1000),
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  foreign key (project_id, user_id) references public.projects (id, user_id) on delete cascade
);
create index if not exists leads_project on public.leads (project_id, stage, came_in_at desc);

-- Weekly check-ins -----------------------------------------------------------
create table if not exists public.checkins (
  id          uuid primary key default gen_random_uuid(),
  project_id  uuid not null,
  user_id     uuid not null,
  week_start  date not null,
  learned     text check (learned is null or char_length(learned) <= 1000),
  next_step   text check (next_step is null or char_length(next_step) <= 300),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  unique (project_id, week_start),
  foreign key (project_id, user_id) references public.projects (id, user_id) on delete cascade
);

-- Existing tables ------------------------------------------------------------
alter table public.surveys add column if not exists project_id uuid references public.projects(id) on delete set null;
create index if not exists surveys_project on public.surveys (project_id);

alter table public.revenue_entries add column if not exists origin text;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'revenue_entries_origin_check') then
    alter table public.revenue_entries add constraint revenue_entries_origin_check check (origin is null or origin in ('manual', 'csv'));
  end if;
end $$;

-- Row security: every new table is the owner's alone. Proof pages and the
-- testimonial form are served by the app with the service key, which reads
-- only what a published page shows.
do $$
declare t text;
begin
  foreach t in array array['projects', 'claims', 'experiments', 'evidence', 'testimonials', 'metrics', 'metric_values', 'channel_tests', 'leads', 'checkins'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists %I on public.%I', t || '_own', t);
    execute format('create policy %I on public.%I for all to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid())', t || '_own', t);
    execute format('grant select, insert, update, delete on public.%I to authenticated', t);
    execute format('revoke all on public.%I from anon', t);
  end loop;
end $$;

-- A metric value must belong to one of the member's own metrics.
create or replace function public.metric_values_owner_check()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if not exists (select 1 from metrics m where m.id = new.metric_id and m.user_id = new.user_id) then
    raise exception 'metric not found';
  end if;
  return new;
end $$;
drop trigger if exists metric_values_owner on public.metric_values;
create trigger metric_values_owner before insert or update on public.metric_values
  for each row execute function public.metric_values_owner_check();

-- A claim linked from an experiment or evidence must be in the same project.
create or replace function public.same_project_claim_check()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.claim_id is not null and not exists (select 1 from claims c where c.id = new.claim_id and c.project_id = new.project_id) then
    raise exception 'claim is not in this project';
  end if;
  return new;
end $$;
drop trigger if exists experiments_claim_check on public.experiments;
create trigger experiments_claim_check before insert or update on public.experiments
  for each row execute function public.same_project_claim_check();
drop trigger if exists evidence_claim_check on public.evidence;
create trigger evidence_claim_check before insert or update on public.evidence
  for each row execute function public.same_project_claim_check();

do $$
declare t text;
begin
  foreach t in array array['projects', 'claims', 'experiments', 'channel_tests', 'leads', 'checkins'] loop
    execute format('drop trigger if exists %I on public.%I', t || '_touch', t);
    execute format('create trigger %I before update on public.%I for each row execute function public.touch_updated_at()', t || '_touch', t);
  end loop;
end $$;

revoke all on function public.metric_values_owner_check() from public, anon, authenticated;
revoke all on function public.same_project_claim_check() from public, anon, authenticated;

-- Outbound partner clicks (for example "Looking for coaching? See The Blox").
-- Written by the app with the service key; nobody else reads or writes it.
create table if not exists public.outbound_clicks (
  id          bigserial primary key,
  target      text not null check (char_length(target) <= 40),
  from_path   text check (from_path is null or char_length(from_path) <= 200),
  signed_in   boolean not null default false,
  created_at  timestamptz not null default now()
);
alter table public.outbound_clicks enable row level security;
revoke all on public.outbound_clicks from anon, authenticated;

-- The testimonial confirmation email (src/mailer.js) is logged like the others.
alter table public.email_log drop constraint if exists email_log_email_type_check;
alter table public.email_log add constraint email_log_email_type_check check (email_type = any (array[
  'welcome', 'weekly_brief', 'subscription_confirmed', 'milestone_achieved', 'streak_reminder', 'badge_earned',
  'notification_digest', 'custom', 'resume_questionnaire', 'comeback', 'task_reminder', 'doc_share', 'testimonial_confirm'
]::text[]));
