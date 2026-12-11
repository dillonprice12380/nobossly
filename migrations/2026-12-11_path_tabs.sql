-- Project tabs follow the project's path (kinds.js decides names, order and
-- which start hidden). hidden_tabs holds the member's own choice once they
-- change it in Settings; null means "use the path's defaults". (Applied 2026-12-11.)
alter table public.projects add column if not exists hidden_tabs text[] check (hidden_tabs is null or hidden_tabs <@ array['evidence', 'numbers', 'channels', 'proof']::text[]);
