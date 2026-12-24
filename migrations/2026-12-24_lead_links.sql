-- Lead links (src/routes/leads_public.js): every channel gets its own form at
-- /l/<lead_token>. Whoever fills it in confirms by email, and the lead lands on
-- that channel. A lead a member typed in stays self-reported.
--
--   leads.source        manual (typed in) or form (came through a lead link)
--   leads.confirmed_at  the person confirmed their email. Server only.
--   leads.confirm_hash  a hash of the code in that email. Members can read the
--                       row but never the code, so they cannot confirm for them.
--   leads.accepted_at   the member vouched for a lead that never confirmed.
--
-- Run BEFORE deploying the code that goes with it. Only adds; safe to re-run.

alter table public.leads add column if not exists email text;
alter table public.leads add column if not exists source text not null default 'manual';
alter table public.leads add column if not exists confirm_hash text;
alter table public.leads add column if not exists confirmed_at timestamptz;
alter table public.leads add column if not exists accepted_at timestamptz;
alter table public.leads drop constraint if exists leads_email_check;
alter table public.leads add constraint leads_email_check check (email is null or char_length(email) between 3 and 254);
alter table public.leads drop constraint if exists leads_source_check;
alter table public.leads add constraint leads_source_check check (source = any (array['manual', 'form']::text[]));
create unique index if not exists leads_confirm_hash on public.leads (confirm_hash) where confirm_hash is not null;

-- Members keep reading, adding, changing and deleting their own leads, but
-- cannot write where a lead came from or whether the person confirmed.
revoke insert, update, truncate on public.leads from anon, authenticated;
grant insert (id, project_id, user_id, name, email, channel, stage, value, came_in_at, note) on public.leads to authenticated;
grant update (name, channel, stage, value, came_in_at, first_reply_at, touches, closed_at, note, accepted_at) on public.leads to authenticated;

alter table public.channels add column if not exists lead_token text not null default encode(extensions.gen_random_bytes(12), 'hex');
alter table public.channels add column if not exists lead_views integer not null default 0;
create unique index if not exists channels_lead_token on public.channels (lead_token);

create or replace function public.lead_form_opened(p_channel uuid) returns void
language sql security definer set search_path to ''
as $$ update public.channels set lead_views = lead_views + 1 where id = p_channel $$;
revoke all on function public.lead_form_opened(uuid) from public, anon, authenticated;
grant execute on function public.lead_form_opened(uuid) to service_role;

-- Two new emails: the person confirms, then the member hears about the lead.
alter table public.email_log drop constraint if exists email_log_email_type_check;
alter table public.email_log add constraint email_log_email_type_check check (email_type = any (array[
  'welcome', 'weekly_brief', 'subscription_confirmed', 'milestone_achieved', 'streak_reminder', 'badge_earned',
  'notification_digest', 'custom', 'resume_questionnaire', 'comeback', 'task_reminder', 'doc_share', 'testimonial_confirm',
  'weekly_checkin', 'proof_request_confirm', 'proof_request', 'proof_request_answered', 'work_confirm',
  'lead_confirm', 'lead_new'
]::text[]));
