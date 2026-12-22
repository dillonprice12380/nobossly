-- Portfolio work and media / press kits (src/proof/kits.js, src/routes/kits.js).
--
--   work_items          a member's pieces of work: a UGC video, a client
--                       project, a launch. A client can confirm one by email,
--                       which labels it Attested.
--   work_confirmations  confirmations waiting on an email click. Service key
--                       only, so an owner can never read a code and confirm
--                       their own work.
--   kits                one media kit and one press kit per project.
--
-- Members write their own work and kits, but never the confirmed_* columns,
-- and changing what a client confirmed clears the confirmation.
-- Run in the Supabase SQL editor before deploying. Only adds; safe to re-run.

create table if not exists public.work_items (
  id                uuid primary key default gen_random_uuid(),
  project_id        uuid not null,
  user_id           uuid not null,
  title             text not null check (char_length(btrim(title)) between 1 and 120),
  kind              text not null default 'other' check (kind in ('ugc_video', 'photo', 'post', 'video', 'article', 'design', 'website', 'product', 'event', 'other')),
  client_name       text check (client_name is null or char_length(client_name) <= 100),
  description       text check (description is null or char_length(description) <= 600),
  result            text check (result is null or char_length(result) <= 200),
  url               text check (url is null or (char_length(url) <= 500 and url ~* '^https?://')),
  image_url         text check (image_url is null or (char_length(image_url) <= 600 and image_url ~* '^https://')),
  done_on           date,
  displayed         boolean not null default true,
  sort              integer not null default 0,
  confirm_token     text not null unique default encode(extensions.gen_random_bytes(12), 'hex'),
  confirmed_at      timestamptz,
  confirmed_name    text check (confirmed_name is null or char_length(confirmed_name) <= 80),
  confirmed_role    text check (confirmed_role is null or char_length(confirmed_role) <= 120),
  confirmed_domain  text check (confirmed_domain is null or char_length(confirmed_domain) <= 200),
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),
  foreign key (project_id, user_id) references public.projects (id, user_id) on delete cascade
);
create index if not exists work_items_project on public.work_items (project_id, sort, created_at desc);
alter table public.work_items enable row level security;
drop policy if exists work_items_own on public.work_items;
create policy work_items_own on public.work_items for all to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
revoke all on public.work_items from anon, authenticated;
grant select, delete on public.work_items to authenticated;
grant insert (id, project_id, user_id, title, kind, client_name, description, result, url, image_url, done_on, displayed, sort) on public.work_items to authenticated;
grant update (title, kind, client_name, description, result, url, image_url, done_on, displayed, sort) on public.work_items to authenticated;
grant select, insert, update, delete on public.work_items to service_role;

create or replace function public.work_items_guard() returns trigger language plpgsql set search_path to 'public'
as $function$
begin
  if (new.title, new.kind, new.client_name, new.description, new.result, new.url, new.image_url, new.done_on)
     is distinct from (old.title, old.kind, old.client_name, old.description, old.result, old.url, old.image_url, old.done_on) then
    new.confirmed_at := null; new.confirmed_name := null; new.confirmed_role := null; new.confirmed_domain := null;
  end if;
  new.updated_at := now();
  return new;
end $function$;
drop trigger if exists work_items_guard on public.work_items;
create trigger work_items_guard before update on public.work_items for each row execute function public.work_items_guard();

create table if not exists public.work_confirmations (
  id          uuid primary key default gen_random_uuid(),
  work_id     uuid not null references public.work_items (id) on delete cascade,
  code        text not null unique check (char_length(code) between 20 and 40),
  name        text not null check (char_length(name) between 1 and 80),
  role        text check (role is null or char_length(role) <= 120),
  email       text not null check (char_length(email) between 3 and 254),
  seen        text not null check (seen ~ '^[0-9a-f]{64}$'),
  used_at     timestamptz,
  created_at  timestamptz not null default now()
);
create index if not exists work_confirmations_work on public.work_confirmations (work_id, created_at desc);
alter table public.work_confirmations enable row level security;
revoke all on public.work_confirmations from anon, authenticated;
grant select, insert, update, delete on public.work_confirmations to service_role;

create table if not exists public.kits (
  id          uuid primary key default gen_random_uuid(),
  project_id  uuid not null,
  user_id     uuid not null,
  kind        text not null check (kind in ('media', 'press')),
  published   boolean not null default false,
  content     jsonb not null default '{}'::jsonb check (jsonb_typeof(content) = 'object' and pg_column_size(content) < 40000),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  unique (project_id, kind),
  foreign key (project_id, user_id) references public.projects (id, user_id) on delete cascade
);
alter table public.kits enable row level security;
drop policy if exists kits_own on public.kits;
create policy kits_own on public.kits for all to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
revoke all on public.kits from anon, authenticated;
grant select, insert, update, delete on public.kits to authenticated;
grant select, insert, update, delete on public.kits to service_role;

-- Two new project tabs a member can show or hide.
alter table public.projects drop constraint if exists projects_hidden_tabs_check;
alter table public.projects add constraint projects_hidden_tabs_check
  check (hidden_tabs is null or hidden_tabs <@ array['evidence', 'numbers', 'channels', 'proof', 'work', 'kits']::text[]);

-- One new email: the client confirms a piece of work.
alter table public.email_log drop constraint if exists email_log_email_type_check;
alter table public.email_log add constraint email_log_email_type_check check (email_type = any (array[
  'welcome', 'weekly_brief', 'subscription_confirmed', 'milestone_achieved', 'streak_reminder', 'badge_earned',
  'notification_digest', 'custom', 'resume_questionnaire', 'comeback', 'task_reminder', 'doc_share', 'testimonial_confirm',
  'weekly_checkin', 'proof_request_confirm', 'proof_request', 'proof_request_answered', 'work_confirm'
]::text[]));
