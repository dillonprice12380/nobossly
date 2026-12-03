-- Connector syncs on a schedule (src/sync_runner.js).
--
-- The syncs used to run only from 30-minute timers inside the Node process.
-- Hostinger recycles the process more often than that, so from Nov 30 2026
-- nothing synced. This job calls the app every 30 minutes instead; the app
-- only syncs connections that have not synced for six hours.
--
-- The secret is made here and read by the app from app_secrets, so nothing
-- new is set on Hostinger. Until the app with /internal/run-syncs is
-- deployed, the call gets a 404 and nothing happens. Safe to re-run.

insert into public.app_secrets (key, value)
values ('cron_sync', encode(extensions.gen_random_bytes(32), 'hex'))
on conflict (key) do nothing;

select cron.unschedule(jobid) from cron.job where jobname = 'connector-syncs';

select cron.schedule('connector-syncs', '7,37 * * * *', $job$
  select net.http_post(
    url := 'https://nobossly.com/internal/run-syncs',
    headers := jsonb_build_object('Content-Type', 'application/json',
                                  'x-cron-secret', (select value from public.app_secrets where key = 'cron_sync')),
    body := '{}'::jsonb,
    timeout_milliseconds := 10000
  );
$job$);
