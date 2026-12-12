-- The Self-employed income project type (src/proof/kinds.js). Run in the
-- Supabase SQL editor before deploying. Safe to run more than once.
alter table public.projects drop constraint if exists projects_kind_check;
alter table public.projects add constraint projects_kind_check
  check (kind in ('startup', 'creator', 'freelance', 'local', 'ecommerce', 'publisher', 'income', 'other'));
