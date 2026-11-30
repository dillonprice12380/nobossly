-- Workspaces, step 1 of 2 (docs/workspace-builder-plan.md, PR 1a).
--
-- A member can own any number of workspaces. Each one is started from a
-- template and aims at one of two finish lines: fit (builders) or floor
-- (earners). This migration only moves the data underneath; members see no
-- change yet.
--
--   1. public.workspaces, owner-only.
--   2. workspace_id on workspace_docs, pipeline_items, metric_entries,
--      checklist_progress (required) and surveys (optional).
--   3. Backfill: one workspace per member, from profiles.path, and every
--      existing row attached to its owner's workspace.
--   4. A row written without a workspace_id lands in the owner's most
--      recently opened workspace, so code that does not know about
--      workspaces yet keeps working whichever ships first.
--
-- Additive only: nothing is dropped. The old one-per-member unique keys
-- (metric_entries (user_id, metric, period), checklist_progress primary key
-- (user_id, checklist, item)) stay until step 2, when members can have two
-- workspaces from the same template. New per-workspace unique keys sit beside
-- them. Safe to re-run.

-- 1. Workspaces -------------------------------------------------------------

create table if not exists public.workspaces (
  id            uuid primary key default gen_random_uuid(),
  owner_id      uuid not null references public.profiles(id) on delete cascade,
  template_key  text not null check (template_key ~ '^[a-z][a-z0-9_]{1,39}$'),
  subpath       text check (subpath is null or subpath ~ '^[a-z][a-z0-9_]{1,39}$'),
  name          text not null check (char_length(btrim(name)) between 1 and 80),
  -- null until a blank workspace's member chooses one
  finish_line   text check (finish_line in ('fit', 'floor')),
  settings      jsonb not null default '{}'::jsonb
                check (jsonb_typeof(settings) = 'object' and pg_column_size(settings) < 50000),
  -- The revenue the member is aiming for over a year (last 12 months).
  -- $1 million unless they change it.
  revenue_goal  numeric(14,2) not null default 1000000,   -- range checked below
  archived_at   timestamptz,
  opened_at     timestamptz not null default now(),
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  -- lets child tables check that a row's workspace belongs to the row's owner
  constraint workspaces_id_owner unique (id, owner_id)
);
-- The goal's range (and the column, for a table made before it existed).
alter table public.workspaces add column if not exists revenue_goal numeric(14,2) not null default 1000000;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'workspaces_revenue_goal_range') then
    alter table public.workspaces add constraint workspaces_revenue_goal_range
      check (revenue_goal > 0 and revenue_goal <= 1000000000000);
  end if;
end $$;

comment on table public.workspaces is
  'A member''s workspace, started from a template (src/templates). settings: answers (setup questions, incl. stage), layout (blocks: order, pinned, hidden, added, labels), saved_paths. finish_line null = not chosen yet (blank). revenue_goal: yearly revenue aimed for, $1M by default.';

create index if not exists workspaces_owner_recent on public.workspaces (owner_id, archived_at, opened_at desc);

alter table public.workspaces enable row level security;
drop policy if exists workspaces_own on public.workspaces;
create policy workspaces_own on public.workspaces for all to authenticated
  using (owner_id = auth.uid()) with check (owner_id = auth.uid());
grant select, insert, update, delete on public.workspaces to authenticated;
revoke all on public.workspaces from anon;

drop trigger if exists workspaces_touch on public.workspaces;
create trigger workspaces_touch before update on public.workspaces
  for each row execute function public.touch_updated_at();

-- The template a path becomes (src/workspaces.js keeps the same table and
-- test/workspaces.js checks the two agree).
create or replace function public.workspace_template_of(p_path text, p_subpath text)
returns table (template_key text, finish_line text, template_name text)
language sql immutable set search_path = public as $$
  select t.k, t.f, t.n from (values
    ('creator',          null::text, 'creator',          'floor', 'Content Creator'),
    ('freelancer',       null,       'freelance',        'floor', 'Freelance Service'),
    ('consultant',       null,       'coach_consultant', 'floor', 'Coach or Consultant'),
    ('local_service',    null,       'local_service',    'floor', 'Local Service'),
    ('brick_mortar',     null,       'brick_mortar',     'fit',   'Brick & Mortar'),
    ('online_store',     'digital',  'digital_products', 'floor', 'Digital Products & Courses'),
    ('online_store',     null,       'ecommerce',        'fit',   'E-commerce'),
    ('physical_product', null,       'physical_product', 'fit',   'Physical Product'),
    ('software',         null,       'startup',          'fit',   'Startup / Software')
  ) as t(path, sub, k, f, n)
  where t.path = p_path and (t.sub is null or t.sub = p_subpath)
  order by t.sub is null            -- a subpath match wins over the path default
  limit 1
$$;

-- The member's current workspace: the most recently opened one that is not
-- archived. With none, one is made from their path (or blank). Used by the
-- backfill, the fill trigger below and my_workspace().
create or replace function public.ensure_workspace(p_user uuid)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  w uuid;
  p record;
  t record;
begin
  if p_user is null then return null; end if;
  select id into w from workspaces
   where owner_id = p_user and archived_at is null
   order by opened_at desc, created_at desc limit 1;
  if w is not null then return w; end if;

  -- Serialize per member so two first writes at once make one workspace.
  perform pg_advisory_xact_lock(hashtext('ensure_workspace'), hashtext(p_user::text));
  select id into w from workspaces
   where owner_id = p_user and archived_at is null
   order by opened_at desc, created_at desc limit 1;
  if w is not null then return w; end if;

  select pr.id, pr.path, pr.subpath, pr.business_name, pr.path_answers, pr.workspace_layout, pr.saved_paths
    into p from profiles pr where pr.id = p_user;
  if not found then return null; end if;
  select * into t from workspace_template_of(p.path, p.subpath);

  insert into workspaces (owner_id, template_key, subpath, name, finish_line, settings)
  values (
    p_user,
    coalesce(t.template_key, 'blank'),
    case when t.template_key is not null and p.subpath ~ '^[a-z][a-z0-9_]{1,39}$' then p.subpath end,
    coalesce(nullif(left(btrim(p.business_name), 80), ''), t.template_name, 'Untitled workspace'),
    t.finish_line,
    jsonb_strip_nulls(jsonb_build_object(
      'answers', case when t.template_key is not null and jsonb_typeof(p.path_answers) = 'object' and p.path_answers <> '{}'::jsonb then p.path_answers end,
      'layout',  case when jsonb_typeof(p.workspace_layout) = 'object' then p.workspace_layout end,
      -- exploring members keep where they were, so a later switch can carry it
      'from_path', p.path
    ))
  )
  returning id into w;
  return w;
end $$;
revoke all on function public.ensure_workspace(uuid) from public, anon, authenticated;

-- For the app: the signed-in member's current workspace, made if missing.
create or replace function public.my_workspace()
returns uuid language sql security definer set search_path = public as $$
  select public.ensure_workspace(auth.uid())
$$;
revoke all on function public.my_workspace() from public, anon;
grant execute on function public.my_workspace() to authenticated;

-- 2. The workspace_id columns ------------------------------------------------

alter table public.workspace_docs     add column if not exists workspace_id uuid;
alter table public.pipeline_items     add column if not exists workspace_id uuid;
alter table public.metric_entries     add column if not exists workspace_id uuid;
alter table public.checklist_progress add column if not exists workspace_id uuid;
alter table public.surveys            add column if not exists workspace_id uuid;

-- 3. Backfill ----------------------------------------------------------------

-- One workspace per member who has none.
do $$
begin
  perform public.ensure_workspace(p.id)
     from public.profiles p
    where not exists (select 1 from public.workspaces w where w.owner_id = p.id);
end $$;

update public.workspace_docs     r set workspace_id = public.ensure_workspace(r.user_id)    where r.workspace_id is null;
update public.pipeline_items     r set workspace_id = public.ensure_workspace(r.user_id)    where r.workspace_id is null;
update public.metric_entries     r set workspace_id = public.ensure_workspace(r.user_id)    where r.workspace_id is null;
update public.checklist_progress r set workspace_id = public.ensure_workspace(r.user_id)    where r.workspace_id is null;
update public.surveys            r set workspace_id = public.ensure_workspace(r.creator_id) where r.workspace_id is null;

-- 4. A row written without a workspace goes to the owner's current one --------

create or replace function public.fill_workspace_id()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  -- Each branch names only its own table's owner column (PL/pgSQL resolves
  -- every field it sees against the row type).
  if new.workspace_id is null then
    if tg_table_name = 'surveys' then
      new.workspace_id := public.ensure_workspace(new.creator_id);
    else
      new.workspace_id := public.ensure_workspace(new.user_id);
    end if;
  end if;
  return new;
end $$;
revoke all on function public.fill_workspace_id() from public, anon, authenticated;

do $$
declare t text;
begin
  foreach t in array array['workspace_docs', 'pipeline_items', 'metric_entries', 'checklist_progress', 'surveys'] loop
    execute format('drop trigger if exists %I on public.%I', t || '_fill_workspace', t);
    execute format('create trigger %I before insert on public.%I for each row execute function public.fill_workspace_id()',
                   t || '_fill_workspace', t);
  end loop;
end $$;

-- Required, and always the owner's own workspace (the pair (workspace_id,
-- user_id) must be a real (id, owner_id) in workspaces). That holds for every
-- writer, the service key included, so RLS policies need no change.
alter table public.workspace_docs     alter column workspace_id set not null;
alter table public.pipeline_items     alter column workspace_id set not null;
alter table public.metric_entries     alter column workspace_id set not null;
alter table public.checklist_progress alter column workspace_id set not null;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'workspace_docs_workspace_fk') then
    alter table public.workspace_docs add constraint workspace_docs_workspace_fk
      foreign key (workspace_id, user_id) references public.workspaces (id, owner_id) on delete cascade;
  end if;
  if not exists (select 1 from pg_constraint where conname = 'pipeline_items_workspace_fk') then
    alter table public.pipeline_items add constraint pipeline_items_workspace_fk
      foreign key (workspace_id, user_id) references public.workspaces (id, owner_id) on delete cascade;
  end if;
  if not exists (select 1 from pg_constraint where conname = 'metric_entries_workspace_fk') then
    alter table public.metric_entries add constraint metric_entries_workspace_fk
      foreign key (workspace_id, user_id) references public.workspaces (id, owner_id) on delete cascade;
  end if;
  if not exists (select 1 from pg_constraint where conname = 'checklist_progress_workspace_fk') then
    alter table public.checklist_progress add constraint checklist_progress_workspace_fk
      foreign key (workspace_id, user_id) references public.workspaces (id, owner_id) on delete cascade;
  end if;
  -- A survey outlives its workspace: only workspace_id is cleared.
  if not exists (select 1 from pg_constraint where conname = 'surveys_workspace_fk') then
    alter table public.surveys add constraint surveys_workspace_fk
      foreign key (workspace_id, creator_id) references public.workspaces (id, owner_id) on delete set null (workspace_id);
  end if;
end $$;

-- Per-workspace keys and lookups, beside the old per-member ones.
create unique index if not exists metric_entries_workspace_metric_period on public.metric_entries (workspace_id, metric, period);
create unique index if not exists checklist_progress_workspace_item on public.checklist_progress (workspace_id, checklist, item);
create index if not exists workspace_docs_workspace on public.workspace_docs (workspace_id, kind, updated_at desc);
create index if not exists pipeline_items_workspace on public.pipeline_items (workspace_id, board, stage, position);
create index if not exists surveys_workspace on public.surveys (workspace_id) where workspace_id is not null;
