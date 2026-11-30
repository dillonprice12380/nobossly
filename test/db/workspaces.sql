-- migrations/2026-11-30_workspaces.sql (and the answers rewording before it).
-- Members and rows are set up as on live first, then this file applies the
-- migrations itself (\ir, twice, to prove a re-run is safe), so the backfill
-- is tested on data shaped like the live data.
\set ON_ERROR_STOP 1
create table _results(n serial, label text, ok bool);
create function t(label text, cond boolean) returns void language sql as $$ insert into _results(label, ok) values (label, coalesce(cond,false)) $$;
grant all on _results to anon, authenticated, service_role; grant usage on sequence _results_n_seq to anon, authenticated, service_role;
grant all on _results, _results_n_seq to anon, authenticated;
create function refused(sql text) returns boolean language plpgsql as $$ begin execute sql; return false; exception when others then return true; end $$;

-- Members as on live: a path with answers, a subpath, exploring, none at all.
insert into profiles(id, username, path, subpath, path_answers, business_name) values
  ('00000000-0000-0000-0000-00000000000a', 'soft',  'software',     'consumer', '{"stage":"Building","can_build":"Partly — with AI help","problem":"Partly — with AI help, they said"}', null),
  ('00000000-0000-0000-0000-00000000000b', 'free',  'freelancer',   'dev',      '{}',                   'Bee Dev'),
  ('00000000-0000-0000-0000-00000000000c', 'expl',  'exploring',    null,       '{}',                   null),
  ('00000000-0000-0000-0000-00000000000d', 'none',  null,           null,       '{}',                   null),
  ('00000000-0000-0000-0000-00000000000e', 'dig',   'online_store', 'digital',  '{}',                   null),
  ('00000000-0000-0000-0000-00000000000f', 'shop',  'online_store', 'handmade', '{}',                   null);
update profiles set workspace_layout = '{"pinned":["tool:notes"]}' where username = 'soft';
-- Their rows, as on live before the migration.
alter table workspace_docs drop column if exists workspace_id cascade;
alter table pipeline_items drop column if exists workspace_id cascade;
alter table metric_entries drop column if exists workspace_id cascade;
alter table checklist_progress drop column if exists workspace_id cascade;
alter table surveys drop column if exists workspace_id cascade;
drop table if exists workspaces cascade;
insert into workspace_docs(user_id, kind, title) values ('00000000-0000-0000-0000-00000000000a', 'business_model_canvas', 'BMC'), ('00000000-0000-0000-0000-00000000000d', 'persona', 'P');
insert into metric_entries(user_id, metric, period, value) values ('00000000-0000-0000-0000-00000000000a', 'sw_mrr', '2026-11-01', 100), ('00000000-0000-0000-0000-00000000000b', 'fl_active_clients', '2026-11-01', 2);
insert into pipeline_items(user_id, board, stage, title) values ('00000000-0000-0000-0000-00000000000c', 'ex_experiments', 'planned', 'Sell to 3 friends');
insert into checklist_progress(user_id, checklist, item, done_at) values ('00000000-0000-0000-0000-00000000000b', 'fl_contract', 'scope', now());
insert into surveys(creator_id, title) values ('00000000-0000-0000-0000-00000000000e', 'Would you buy?');
create temp table before_counts as
  select 'docs' k, count(*) n from workspace_docs union all select 'metrics', count(*) from metric_entries
  union all select 'cards', count(*) from pipeline_items union all select 'ticks', count(*) from checklist_progress union all select 'surveys', count(*) from surveys;

\ir 2026-11-30_answers_plain_punctuation.sql
\ir 2026-11-30_workspaces.sql
-- and once more: it must be safe to re-run
\ir 2026-11-30_workspaces.sql

-- Backfill
select t('every member has exactly one workspace', (select count(*) from profiles) = (select count(*) from workspaces) and not exists (select owner_id from workspaces group by owner_id having count(*) > 1));
select t('software becomes Startup / Software, fit, subpath kept', exists (select 1 from workspaces w join profiles p on p.id = w.owner_id where p.username = 'soft' and w.template_key = 'startup' and w.finish_line = 'fit' and w.subpath = 'consumer' and w.name = 'Startup / Software'));
select t('setup answers and layout move into settings', (select settings->'answers'->>'stage' = 'Building' and settings->'layout'->'pinned'->>0 = 'tool:notes' from workspaces w join profiles p on p.id = w.owner_id where p.username = 'soft'));
select t('freelancer becomes Freelance Service, floor, named after the business', exists (select 1 from workspaces w join profiles p on p.id = w.owner_id where p.username = 'free' and w.template_key = 'freelance' and w.finish_line = 'floor' and w.name = 'Bee Dev'));
select t('exploring becomes a blank Untitled workspace, finish line not chosen', exists (select 1 from workspaces w join profiles p on p.id = w.owner_id where p.username = 'expl' and w.template_key = 'blank' and w.finish_line is null and w.name = 'Untitled workspace' and w.settings->>'from_path' = 'exploring'));
select t('no path becomes a blank Untitled workspace', exists (select 1 from workspaces w join profiles p on p.id = w.owner_id where p.username = 'none' and w.template_key = 'blank' and w.name = 'Untitled workspace'));
select t('digital products subpath picks its own template', exists (select 1 from workspaces w join profiles p on p.id = w.owner_id where p.username = 'dig' and w.template_key = 'digital_products' and w.finish_line = 'floor'));
select t('other online stores become E-commerce', exists (select 1 from workspaces w join profiles p on p.id = w.owner_id where p.username = 'shop' and w.template_key = 'ecommerce'));
select t('no row was lost', (select bool_and(b.n = a.n) from before_counts b join (
  select 'docs' k, count(*) n from workspace_docs union all select 'metrics', count(*) from metric_entries
  union all select 'cards', count(*) from pipeline_items union all select 'ticks', count(*) from checklist_progress union all select 'surveys', count(*) from surveys) a using (k)));
select t('every row sits in its own owner''s workspace', not exists (
  select 1 from workspace_docs r join workspaces w on w.id = r.workspace_id where w.owner_id <> r.user_id
  union all select 1 from metric_entries r join workspaces w on w.id = r.workspace_id where w.owner_id <> r.user_id
  union all select 1 from pipeline_items r join workspaces w on w.id = r.workspace_id where w.owner_id <> r.user_id
  union all select 1 from checklist_progress r join workspaces w on w.id = r.workspace_id where w.owner_id <> r.user_id
  union all select 1 from surveys r join workspaces w on w.id = r.workspace_id where w.owner_id <> r.creator_id)
  and not exists (select 1 from surveys where workspace_id is null));

-- The copy sweep's reworded options (2026-11-30_answers_plain_punctuation.sql)
select t('a saved option answer takes the new wording, in the workspace too', (select settings->'answers'->>'can_build' = 'Partly, with AI help' from workspaces w join profiles p on p.id = w.owner_id where p.username = 'soft') and (select path_answers->>'can_build' from profiles where username = 'soft') = 'Partly, with AI help');
select t('free text a member typed is left alone', (select path_answers->>'problem' from profiles where username = 'soft') = 'Partly — with AI help, they said');

-- Old code that knows nothing of workspaces keeps working
insert into metric_entries(user_id, metric, period, value) values ('00000000-0000-0000-0000-00000000000b', 'fl_hours', '2026-11-23', 12);
select t('a row written without a workspace lands in the current one', (select workspace_id from metric_entries where metric = 'fl_hours') = (select id from workspaces where owner_id = '00000000-0000-0000-0000-00000000000b'));
insert into profiles(id, username) values ('00000000-0000-0000-0000-000000000010', 'newbie');
insert into checklist_progress(user_id, checklist, item) values ('00000000-0000-0000-0000-000000000010', 'creator_setup', 'bio');
select t('a new member''s first write makes their workspace', (select count(*) from workspaces where owner_id = '00000000-0000-0000-0000-000000000010') = 1);
insert into metric_entries(user_id, metric, period, value) values ('00000000-0000-0000-0000-00000000000a', 'sw_mrr', '2026-12-01', 150)
  on conflict (user_id, metric, period) do update set value = excluded.value;
select t('the old upsert key still works', (select value from metric_entries where metric = 'sw_mrr' and period = '2026-12-01') = 150);

-- Ownership
select t('a row cannot point at someone else''s workspace (even with the service key)', refused($q$
  insert into metric_entries(user_id, metric, period, value, workspace_id)
  values ('00000000-0000-0000-0000-00000000000a', 'sw_paying', '2026-11-01', 1, (select id from workspaces where owner_id = '00000000-0000-0000-0000-00000000000b'))$q$));
select t('the per-workspace key refuses a duplicate month', refused($q$
  insert into metric_entries(user_id, metric, period, value, workspace_id)
  select user_id, metric, period, 1, workspace_id from metric_entries where metric = 'sw_mrr' limit 1$q$));

set role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000a', false);
select t('a member sees only their own workspaces', (select count(*) from workspaces) = 1);
select t('my_workspace() gives the member their current one', public.my_workspace() = (select id from workspaces));
select t('a member cannot make a workspace for someone else', refused($q$insert into workspaces(owner_id, template_key, name) values ('00000000-0000-0000-0000-00000000000b', 'blank', 'x')$q$));
insert into workspaces(owner_id, template_key, name, finish_line) values ('00000000-0000-0000-0000-00000000000a', 'creator', 'Side channel', 'floor');
select t('a member can make a second workspace', (select count(*) from workspaces) = 2);
select t('every workspace aims at $1,000,000 in revenue to start', (select bool_and(revenue_goal = 1000000) from workspaces));
update workspaces set revenue_goal = 250000 where name = 'Side channel';
select t('a member can set their own goal', (select revenue_goal from workspaces where name = 'Side channel') = 250000);
select t('a goal of zero is refused', refused($q$update workspaces set revenue_goal = 0 where name = 'Side channel'$q$));
select t('a bad finish line is refused', refused($q$insert into workspaces(owner_id, template_key, name, finish_line) values ('00000000-0000-0000-0000-00000000000a', 'blank', 'x', 'maybe')$q$));
select t('a member cannot call ensure_workspace for anyone', refused($q$select public.ensure_workspace('00000000-0000-0000-0000-00000000000b')$q$));
reset role;
set role anon;
select t('visitors cannot read workspaces', refused($q$select count(*) from workspaces$q$));
select t('visitors cannot call my_workspace()', refused($q$select public.my_workspace()$q$));
reset role;

select case when ok then '  ✓ ' else '  ✗ ' end || label from _results order by n;
select count(*) filter (where not ok) as failed, count(*) as total from _results;
