-- X was taken back out of the channel connections (no X connections existed). (Applied 2026-12-07.)
alter table public.channel_connections drop constraint if exists channel_connections_provider_check;
alter table public.channel_connections add constraint channel_connections_provider_check check (provider in ('instagram', 'facebook', 'tiktok', 'linkedin'));
