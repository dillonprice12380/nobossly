-- Read-only connections that feed a channel's numbers (first: Instagram,
-- through Business Login for Instagram with instagram_business_basic and
-- instagram_business_manage_insights only).
--
--   channel_connections        one row per connected account; the access
--                              token lives in Supabase Vault
--   channel_connection_days    what the account did each day: views, reach,
--                              link taps, and the follower count that day
--   channels.connection_id     which connected account feeds a channel
--
-- Tokens are written and read only by the server (service role). Members can
-- see their own connections (never the token) and disconnect them.

create table if not exists public.channel_connections (
  id                uuid primary key default gen_random_uuid(),
  user_id           uuid not null references public.profiles(id) on delete cascade,
  provider          text not null check (provider in ('instagram')),
  account_id        text not null check (char_length(account_id) between 1 and 64),
  account_name      text check (account_name is null or char_length(account_name) <= 100),
  secret_id         uuid,
  token_expires_at  timestamptz,
  meta              jsonb not null default '{}'::jsonb,
  status            text not null default 'active' check (status in ('active', 'error')),
  last_error        text check (last_error is null or char_length(last_error) <= 300),
  last_synced_at    timestamptz,
  synced_through    date,
  created_at        timestamptz not null default now(),
  unique (user_id, provider, account_id)
);

alter table public.channel_connections enable row level security;
revoke all on public.channel_connections from anon, authenticated;
grant select, insert, update, delete on public.channel_connections to service_role;
grant select (id, user_id, provider, account_id, account_name, token_expires_at, status, last_error, last_synced_at, synced_through, created_at)
  on public.channel_connections to authenticated;
drop policy if exists channel_connections_own on public.channel_connections;
create policy channel_connections_own on public.channel_connections for select to authenticated using (user_id = auth.uid());

create table if not exists public.channel_connection_days (
  connection_id    uuid not null references public.channel_connections (id) on delete cascade,
  day              date not null,
  views            bigint check (views is null or views >= 0),
  reach            bigint check (reach is null or reach >= 0),
  link_taps        bigint check (link_taps is null or link_taps >= 0),
  followers_total  bigint check (followers_total is null or followers_total >= 0),
  updated_at       timestamptz not null default now(),
  primary key (connection_id, day)
);
alter table public.channel_connection_days enable row level security;
revoke all on public.channel_connection_days from anon, authenticated;
grant select, insert, update, delete on public.channel_connection_days to service_role;
grant select on public.channel_connection_days to authenticated;
drop policy if exists channel_connection_days_own on public.channel_connection_days;
create policy channel_connection_days_own on public.channel_connection_days for select to authenticated
  using (exists (select 1 from public.channel_connections c where c.id = connection_id and c.user_id = auth.uid()));

alter table public.channels add column if not exists connection_id uuid references public.channel_connections (id) on delete set null;

-- Save (or refresh) a connection and its token. Server only.
create or replace function public.channel_connection_store(p_user uuid, p_provider text, p_account_id text, p_account_name text, p_secret text, p_expires timestamptz, p_meta jsonb)
returns uuid language plpgsql security definer set search_path to 'public'
as $function$
declare
  conn public.channel_connections;
  sid uuid;
begin
  if p_user is null or coalesce(p_secret, '') = '' then raise exception 'missing user or token'; end if;
  select * into conn from public.channel_connections where user_id = p_user and provider = p_provider and account_id = p_account_id for update;
  if found and conn.secret_id is not null then
    perform vault.update_secret(conn.secret_id, p_secret);
    sid := conn.secret_id;
  else
    sid := vault.create_secret(p_secret, 'channel_connection_' || p_provider || '_' || p_user::text || '_' || p_account_id, 'Read-only ' || p_provider || ' token for a NoBossly member');
  end if;
  insert into public.channel_connections (user_id, provider, account_id, account_name, secret_id, token_expires_at, meta, status, last_error)
  values (p_user, p_provider, p_account_id, left(p_account_name, 100), sid, p_expires, coalesce(p_meta, '{}'::jsonb), 'active', null)
  on conflict (user_id, provider, account_id) do update
    set account_name = excluded.account_name, secret_id = excluded.secret_id, token_expires_at = excluded.token_expires_at,
        meta = public.channel_connections.meta || excluded.meta, status = 'active', last_error = null
  returning id into conn.id;
  return conn.id;
end $function$;

-- Swap in a refreshed token. Server only.
create or replace function public.channel_connection_update_secret(p_id uuid, p_secret text, p_expires timestamptz)
returns boolean language plpgsql security definer set search_path to 'public'
as $function$
declare conn public.channel_connections;
begin
  select * into conn from public.channel_connections where id = p_id for update;
  if not found or conn.secret_id is null or coalesce(p_secret, '') = '' then return false; end if;
  perform vault.update_secret(conn.secret_id, p_secret);
  update public.channel_connections set token_expires_at = p_expires where id = p_id;
  return true;
end $function$;

create or replace function public.channel_connection_secret(p_id uuid)
returns text language sql security definer set search_path to 'public'
as $function$
  select s.decrypted_secret from vault.decrypted_secrets s
    join public.channel_connections c on c.secret_id = s.id
   where c.id = p_id
$function$;

-- Disconnect: deletes the token and the connection. The member's own, or
-- (server) any, for Meta's deauthorize and data-deletion callbacks.
create or replace function public.channel_disconnect(p_id uuid)
returns boolean language plpgsql security definer set search_path to 'public'
as $function$
declare
  uid uuid := auth.uid();
  conn public.channel_connections;
begin
  select * into conn from public.channel_connections where id = p_id for update;
  if not found then return false; end if;
  if uid is not null and conn.user_id <> uid then return false; end if;
  if conn.secret_id is not null then delete from vault.secrets where id = conn.secret_id; end if;
  delete from public.channel_connections where id = conn.id;
  return true;
end $function$;

revoke all on function public.channel_connection_store(uuid, text, text, text, text, timestamptz, jsonb) from public, anon, authenticated;
revoke all on function public.channel_connection_update_secret(uuid, text, timestamptz) from public, anon, authenticated;
revoke all on function public.channel_connection_secret(uuid) from public, anon, authenticated;
revoke all on function public.channel_disconnect(uuid) from public, anon;
grant execute on function public.channel_connection_store(uuid, text, text, text, text, timestamptz, jsonb) to service_role;
grant execute on function public.channel_connection_update_secret(uuid, text, timestamptz) to service_role;
grant execute on function public.channel_connection_secret(uuid) to service_role;
grant execute on function public.channel_disconnect(uuid) to authenticated, service_role;
