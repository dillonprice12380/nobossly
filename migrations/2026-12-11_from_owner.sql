-- Proof labels: a payment made from the owner's own email is read from the
-- source but is not arm's length, so it is marked and labeled self-reported
-- (src/proof/numbers.js originOf). Only adds a column; safe to re-run.
-- Run before deploying the code that writes it.
alter table public.revenue_entries add column if not exists from_owner boolean default false;

-- One-time recheck: the next sync of each connection re-reads the last year to
-- mark older payments from the owner's email, without re-adding payments the
-- owner deleted (src/connections/common.js recheckFrom). Cleared after it runs.
alter table public.payment_connections add column if not exists owner_recheck boolean default false;
update public.payment_connections set owner_recheck = true where provider in ('stripe', 'gumroad', 'square') and synced_through is not null;
