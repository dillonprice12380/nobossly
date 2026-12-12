-- The weekly check-in email (src/weekly.js) is logged like the others. Members
-- turn it off with profiles.weekly_digest_enabled, which already exists.
-- Safe to re-run.
alter table public.email_log drop constraint if exists email_log_email_type_check;
alter table public.email_log add constraint email_log_email_type_check check (email_type = any (array[
  'welcome', 'weekly_brief', 'subscription_confirmed', 'milestone_achieved', 'streak_reminder', 'badge_earned',
  'notification_digest', 'custom', 'resume_questionnaire', 'comeback', 'task_reminder', 'doc_share', 'testimonial_confirm',
  'weekly_checkin'
]::text[]));
