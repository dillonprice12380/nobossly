-- Deleting an account also deletes its stored connection keys and its files.
--
-- Before this, purge_deleted_accounts() removed the account and every row
-- under it, but the encrypted keys in Supabase Vault and the uploaded files in
-- Storage stayed behind.
--
--   Keys:  a trigger on each connection table deletes the Vault secret with its
--          row, however the row goes: a disconnect, this purge, or a user
--          deleted by hand in the Supabase dashboard.
--   Files: Supabase only allows files to be deleted through its Storage API, so
--          the app does that (src/account_deletion.js, on every sync pass).
--          The purge leaves an account alone until its files are gone, so
--          nothing is orphaned if the app is down.
--
-- Safe to re-run, and safe to apply before or after the app is deployed.

create or replace function public.delete_connection_secret()
returns trigger
language plpgsql
security definer
set search_path to ''
as $$
begin
  if old.secret_id is not null then
    delete from vault.secrets where id = old.secret_id;
  end if;
  return old;
end $$;
revoke all on function public.delete_connection_secret() from public, anon, authenticated;

do $$
declare t text;
begin
  foreach t in array array['channel_connections', 'payment_connections', 'data_connections', 'bank_connections'] loop
    execute format('drop trigger if exists delete_connection_secret_trg on public.%I', t);
    execute format('create trigger delete_connection_secret_trg after delete on public.%I for each row execute function public.delete_connection_secret()', t);
  end loop;
end $$;

-- One account at a time, so an account that cannot be deleted (a row that still
-- points at it, say) is logged and does not hold up the others.
create or replace function public.purge_deleted_accounts()
returns integer
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  n int := 0;
  r record;
begin
  for r in
    select p.id from public.profiles p
     where p.delete_requested_at < now() - interval '7 days'
       and not exists (select 1 from storage.objects o where split_part(o.name, '/', 1) = p.id::text)
  loop
    begin
      delete from auth.users where id = r.id;
      if found then n := n + 1; end if;
    exception when others then
      raise warning 'purge_deleted_accounts: % was not deleted: %', r.id, sqlerrm;
    end;
  end loop;
  return n;
end $$;
revoke all on function public.purge_deleted_accounts() from public, anon, authenticated;
grant execute on function public.purge_deleted_accounts() to service_role;
