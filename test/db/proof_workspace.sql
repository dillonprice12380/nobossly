\set ON_ERROR_STOP 1
create table _results(n serial, label text, ok bool);
grant all on _results to anon, authenticated, service_role; grant usage on sequence _results_n_seq to anon, authenticated, service_role;
create function t(label text, cond boolean) returns void language sql as $$ insert into _results(label, ok) values (label, coalesce(cond,false)) $$;
grant execute on function t(text, boolean) to anon, authenticated, service_role;
create function fails(sql text) returns boolean language plpgsql as $$ begin execute sql; return false; exception when others then return true; end $$;
grant execute on function fails(text) to anon, authenticated, service_role;
create function as_user(u uuid) returns void language sql as $$ select set_config('request.jwt.claim.sub', u::text, false) $$;
grant execute on function as_user(uuid) to anon, authenticated, service_role;
grant usage on schema extensions to anon, authenticated, service_role;

insert into profiles(id, username) values ('00000000-0000-0000-0000-00000000000a', 'ana'), ('00000000-0000-0000-0000-00000000000b', 'ben');

set role authenticated;
select as_user('00000000-0000-0000-0000-00000000000a');
insert into projects(user_id, name, kind, slug, goal_monthly) values ('00000000-0000-0000-0000-00000000000a', 'Ana Bakes', 'local', 'ana-bakes-1x2', 4500);
select t('a member makes a project', (select count(*) from projects) = 1);
select t('...with a link for collecting testimonials', (select char_length(collect_token) from projects) = 24);
select t('a project cannot be made for someone else', fails($q$insert into projects(user_id, name, slug) values ('00000000-0000-0000-0000-00000000000b', 'X', 'xyz-123')$q$));
select t('slugs stay simple', fails($q$insert into projects(user_id, name, slug) values ('00000000-0000-0000-0000-00000000000a', 'X', 'Bad Slug!')$q$));
insert into claims(project_id, user_id, statement, kind, risk) select id, user_id, 'Offices nearby will order lunch boxes every week', 'demand', 5 from projects;
insert into experiments(project_id, user_id, claim_id, title, measure, threshold) select p.id, p.user_id, c.id, 'Flyers to 20 offices', 'orders', '3 orders' from projects p, claims c;
select t('claims and experiments are saved', (select count(*) from claims) = 1 and (select count(*) from experiments) = 1);
insert into evidence(project_id, user_id, claim_id, kind, title, signal) select p.id, p.user_id, c.id, 'interview', 'Call with office manager', 'for' from projects p, claims c;
insert into metrics(project_id, user_id, label) select id, user_id, 'Weekly orders' from projects;
insert into metric_values(metric_id, user_id, day, value) select id, user_id, current_date, 7 from metrics;
select t('evidence, metrics and values are saved', (select count(*) from evidence) = 1 and (select count(*) from metric_values) = 1);
insert into channel_tests(project_id, user_id, name, hourly_rate, channels) select id, user_id, 'Lunch test', 25, '[{"name":"Flyers"},{"name":"Instagram"},{"name":"Cold email"}]' from projects;
select t('a channel test holds three channels at most', fails($q$insert into channel_tests(project_id, user_id, name, channels) select id, user_id, 'x', '[{},{},{},{}]' from projects$q$));
insert into leads(project_id, user_id, name, channel) select id, user_id, 'Acme office', 'Flyers' from projects;
insert into checkins(project_id, user_id, week_start, learned) select id, user_id, date_trunc('week', now())::date, 'Price was fine' from projects;
select t('one check-in per project per week', fails($q$insert into checkins(project_id, user_id, week_start) select id, user_id, date_trunc('week', now())::date from projects$q$));
insert into testimonials(project_id, user_id, source, author_name, quote) select id, user_id, 'self', 'Jo', 'Best cookies in town, really.' from projects;

select as_user('00000000-0000-0000-0000-00000000000b');
select t('another member sees none of it',
  (select count(*) from projects) + (select count(*) from claims) + (select count(*) from experiments) + (select count(*) from evidence)
  + (select count(*) from metrics) + (select count(*) from metric_values) + (select count(*) from channel_tests) + (select count(*) from leads)
  + (select count(*) from checkins) + (select count(*) from testimonials) = 0);
select t('...and cannot write into it', fails($q$insert into claims(project_id, user_id, statement) values ((select id from projects limit 1), '00000000-0000-0000-0000-00000000000a', 'xxx')$q$));
insert into projects(user_id, name, slug) values ('00000000-0000-0000-0000-00000000000b', 'Ben Builds', 'ben-builds-9z9');
select t('a claim cannot point at another member''s project',
  fails($q$insert into claims(project_id, user_id, statement) select p.id, '00000000-0000-0000-0000-00000000000b', 'xxxx' from (select '00000000-0000-0000-0000-000000000000'::uuid as id) p$q$));
reset role;

select t('an experiment cannot test a claim from another project',
  fails($q$insert into experiments(project_id, user_id, claim_id, title) select p.id, p.user_id, c.id, 'cross' from projects p, claims c where p.slug = 'ben-builds-9z9'$q$));
select t('a value cannot be added to another member''s metric',
  fails($q$insert into metric_values(metric_id, user_id, day, value) select id, '00000000-0000-0000-0000-00000000000b', current_date - 1, 1 from metrics$q$));
set role anon;
select t('signed-out visitors read nothing', fails('select count(*) from projects') and fails('select count(*) from testimonials'));
reset role;
delete from projects where slug = 'ana-bakes-1x2';
select t('deleting a project takes everything in it', (select count(*) from claims) + (select count(*) from experiments) + (select count(*) from metrics) + (select count(*) from testimonials) = 0);
insert into revenue_entries(user_id, amount, entry_date, origin) values ('00000000-0000-0000-0000-00000000000a', 10, current_date, 'csv');
select t('imported income is marked as imported', (select origin from revenue_entries) = 'csv');
select t('...and nothing else is allowed there', fails($q$insert into revenue_entries(user_id, amount, origin) values ('00000000-0000-0000-0000-00000000000a', 1, 'stripe')$q$));
select t('a project can be the Self-employed income type',
  not fails($q$insert into projects(user_id, name, kind, slug) values ('00000000-0000-0000-0000-00000000000a', 'Ana income', 'income', 'ana-income-1x2')$q$));
select t('...but not a type that does not exist', fails($q$insert into projects(user_id, name, kind, slug) values ('00000000-0000-0000-0000-00000000000a', 'Nope', 'nope', 'nope-1x2')$q$));

select case when ok then '  ✓ ' else '  ✗ ' end || label from _results order by n;
select count(*) filter (where not ok) as failed, count(*) as total from _results;
