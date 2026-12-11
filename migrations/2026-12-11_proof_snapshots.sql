-- Proof snapshots (src/proof/snapshot.js): a proof page frozen on a date, with
-- a public link, a PDF and a SHA-256 fingerprint. The app writes them with the
-- service key; members can read and delete their own, never write or edit
-- one, so a snapshot shows what NoBossly read. Only adds; safe to re-run.
create table if not exists public.proof_snapshots (
  id          uuid primary key default gen_random_uuid(),
  project_id  uuid not null,
  user_id     uuid not null,
  code        text not null unique check (code ~ '^[A-Za-z0-9_-]{16}$'),
  taken_at    timestamptz not null default now(),
  model       jsonb not null,
  sha256      text not null check (sha256 ~ '^[0-9a-f]{64}$'),
  created_at  timestamptz not null default now(),
  foreign key (project_id, user_id) references public.projects (id, user_id) on delete cascade
);
create index if not exists proof_snapshots_project on public.proof_snapshots (project_id, taken_at desc);
alter table public.proof_snapshots enable row level security;
drop policy if exists proof_snapshots_read on public.proof_snapshots;
create policy proof_snapshots_read on public.proof_snapshots for select to authenticated using (user_id = auth.uid());
drop policy if exists proof_snapshots_delete on public.proof_snapshots;
create policy proof_snapshots_delete on public.proof_snapshots for delete to authenticated using (user_id = auth.uid());
revoke all on public.proof_snapshots from anon, authenticated;
grant select, delete on public.proof_snapshots to authenticated;

-- Customer counts on proof pages: who paid, as a hash of the payer's email
-- salted with the member's id (src/connections/common.js payerKey). No email
-- is stored.
alter table public.revenue_entries add column if not exists payer_key text check (payer_key is null or payer_key ~ '^[0-9a-f]{24}$');

-- One more recheck, so payments saved before payer_key get theirs. Like the
-- owner recheck, it re-reads a year and does not re-add deleted payments.
update public.payment_connections set owner_recheck = true
where provider in ('stripe', 'gumroad', 'square') and synced_through is not null;
