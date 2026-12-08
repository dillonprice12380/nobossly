-- Google Analytics joins the read-only connections that feed channels, and
-- connected days can carry key events (conversions). (Applied 2026-12-08.)
alter table public.channel_connections drop constraint if exists channel_connections_provider_check;
alter table public.channel_connections add constraint channel_connections_provider_check check (provider in ('instagram', 'facebook', 'tiktok', 'linkedin', 'youtube', 'threads', 'pinterest', 'search_console', 'google_analytics'));
alter table public.channel_connection_days add column if not exists conversions bigint check (conversions is null or conversions >= 0);
