-- Proof labels: a payment made from the owner's own email is read from the
-- source but is not arm's length, so it is marked and labeled self-reported
-- (src/proof/numbers.js originOf). Only adds a column; safe to re-run.
-- Run before deploying the code that writes it.
alter table public.revenue_entries add column if not exists from_owner boolean default false;
