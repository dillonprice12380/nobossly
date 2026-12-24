-- Run by test/db/run_account_deletion.sh: a small copy of the tables that
-- migrations/2026-12-24_account_deletion_cleanup.sql touches, then the checks.
\set due '''11111111-1111-4111-8111-111111111111'''
\set files '''22222222-2222-4222-8222-222222222222'''
\set recent '''33333333-3333-4333-8333-333333333333'''
\set blocked '''44444444-4444-4444-8444-444444444444'''
\set active '''55555555-5555-4555-8555-555555555555'''
insert into auth.users select unnest(array[:due, :files, :recent, :blocked, :active]::uuid[]);
insert into profiles values (:due, now() - interval '8 days'), (:files, now() - interval '8 days'),
  (:recent, now() - interval '6 days'), (:blocked, now() - interval '8 days'), (:active, null);
insert into guides values (:blocked);
insert into storage.objects values (:files || '/a.png'), (:active || '/b.png');
do $$ declare u uuid; t text; s uuid; begin
  for u in select id from profiles loop
    foreach t in array array['channel_connections', 'payment_connections', 'data_connections', 'bank_connections'] loop
      insert into vault.secrets default values returning id into s;
      execute format('insert into %I (user_id, secret_id) values ($1, $2)', t) using u, s;
    end loop;
  end loop;
end $$;
insert into channel_connections (user_id, secret_id) values (:active, null);

create function pg_temp.check_it(name text, good boolean) returns text language sql as $$ select case when good then '✓ ' else '✗ ' end || name $$;
set client_min_messages = error;
select purge_deleted_accounts() as n \gset
select pg_temp.check_it('purges one account: due, no files, not blocked', :n = 1 and not exists (select 1 from auth.users where id = :due));
select pg_temp.check_it('its four keys are gone and the others stay', (select count(*) from vault.secrets) = 16);
select pg_temp.check_it('an account with files waits', exists (select 1 from auth.users where id = :files));
select pg_temp.check_it('an account inside seven days waits', exists (select 1 from auth.users where id = :recent));
select pg_temp.check_it('a blocked account stays, with its keys', exists (select 1 from auth.users where id = :blocked) and (select count(*) from vault.secrets s join channel_connections c on c.secret_id = s.id where c.user_id = :blocked) = 1);
delete from storage.objects where name like :files || '/%';
select purge_deleted_accounts() as n \gset
select pg_temp.check_it('once its files are gone it is purged', :n = 1 and not exists (select 1 from auth.users where id = :files));
delete from payment_connections where user_id = :active;
delete from channel_connections where user_id = :active and secret_id is null;
select pg_temp.check_it('a disconnect deletes just that key', (select count(*) from vault.secrets) = 11);
set role dashboard_admin;
delete from auth.users where id = :active;
reset role;
select pg_temp.check_it('a user deleted by another database role loses their keys too', (select count(*) from vault.secrets) = 8);
select pg_temp.check_it('members cannot run the purge', not has_function_privilege('authenticated', 'purge_deleted_accounts()', 'execute') and not has_function_privilege('anon', 'purge_deleted_accounts()', 'execute') and has_function_privilege('service_role', 'purge_deleted_accounts()', 'execute'));
