-- Facebook Pages, TikTok and LinkedIn Pages join Instagram as read-only
-- connections that feed channels. TikTok shares no daily account numbers, so
-- each read keeps a daily snapshot of total likes and videos beside followers.
-- (Applied 2026-12-07.)
alter table public.channel_connections drop constraint if exists channel_connections_provider_check;
alter table public.channel_connections add constraint channel_connections_provider_check check (provider in ('instagram', 'facebook', 'tiktok', 'linkedin'));
alter table public.channel_connection_days add column if not exists likes_total bigint check (likes_total is null or likes_total >= 0);
alter table public.channel_connection_days add column if not exists posts_total bigint check (posts_total is null or posts_total >= 0);
