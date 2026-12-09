-- Custom connections (any platform with a JSON API, set up by the member)
-- join the read-only connections that feed channels. (Applied 2026-12-09.)
alter table public.channel_connections drop constraint if exists channel_connections_provider_check;
alter table public.channel_connections add constraint channel_connections_provider_check check (provider in ('instagram', 'facebook', 'tiktok', 'linkedin', 'youtube', 'threads', 'pinterest', 'search_console', 'google_analytics', 'mailchimp', 'kit', 'beehiiv', 'resend', 'custom'));
