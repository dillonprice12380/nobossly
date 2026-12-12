-- Proof requests (src/proof/requests.js, src/routes/requests.js): a reader
-- such as a landlord, lender, sponsor or client asks a member for proof; the
-- member answers with a snapshot. The app reads and writes them with the
-- service key only. The member's email is never stored, only an HMAC of it
-- (to_hash), so a request can find its member when they log in.
-- Safe to re-run.
create table if not exists public.proof_requests (
  id            uuid primary key default gen_random_uuid(),
  code          text not null unique check (code ~ '^[A-Za-z0-9_-]{16}$'),
  reader_name   text not null check (char_length(reader_name) between 1 and 80),
  reader_org    text check (reader_org is null or char_length(reader_org) <= 120),
  reader_email  text not null check (char_length(reader_email) between 3 and 254),
  purpose       text not null check (purpose in ('rental', 'loan', 'sponsor', 'client', 'investor', 'other')),
  months        smallint not null check (months in (3, 6, 12)),
  note          text check (note is null or char_length(note) <= 600),
  to_hash       text check (to_hash is null or to_hash ~ '^[0-9a-f]{64}$'),
  to_project    uuid references public.projects (id) on delete cascade,
  status        text not null default 'unconfirmed' check (status in ('unconfirmed', 'open', 'fulfilled', 'declined')),
  user_id       uuid references public.profiles (id) on delete set null,
  project_id    uuid references public.projects (id) on delete set null,
  snapshot_id   uuid references public.proof_snapshots (id) on delete set null,
  created_at    timestamptz not null default now(),
  confirmed_at  timestamptz,
  answered_at   timestamptz,
  check (to_hash is not null or to_project is not null)
);
create index if not exists proof_requests_to_hash on public.proof_requests (to_hash, status);
create index if not exists proof_requests_to_project on public.proof_requests (to_project, status);
create index if not exists proof_requests_reader on public.proof_requests (reader_email, created_at desc);
alter table public.proof_requests enable row level security;
revoke all on public.proof_requests from anon, authenticated;

alter table public.email_log drop constraint if exists email_log_email_type_check;
alter table public.email_log add constraint email_log_email_type_check check (email_type = any (array[
  'welcome', 'weekly_brief', 'subscription_confirmed', 'milestone_achieved', 'streak_reminder', 'badge_earned',
  'notification_digest', 'custom', 'resume_questionnaire', 'comeback', 'task_reminder', 'doc_share', 'testimonial_confirm',
  'weekly_checkin', 'proof_request_confirm', 'proof_request', 'proof_request_answered'
]::text[]));
