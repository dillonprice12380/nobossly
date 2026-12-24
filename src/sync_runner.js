// Connector syncs: Stripe (src/stripe_sync.js), the other income connections
// and banks (src/connections), and members' app databases (src/app_data).
// Each pass also finishes account deletions that are due (src/account_deletion.js),
// deletes unconfirmed lead form messages (src/lead_cleanup.js) and sends the Monday check-in email when it is due (src/weekly.js).
//
// Each pass only touches connections not synced for six hours, so running it
// often is cheap. It used to run only from 30-minute timers, which never fire
// when the host recycles the Node process more often than that (Hostinger
// does): nothing synced from Nov 30 to Dec 3 2026. Now three things start it:
//
//   1. a Supabase cron job that POSTs /internal/run-syncs every 30 minutes
//      (migrations/2026-12-03_connector_sync_cron.sql), the one that matters;
//   2. one pass a minute after the app starts;
//   3. the old 30-minute timer, for a process that does live that long.
//
// Only one pass runs at a time in a process. Two processes overlapping is
// harmless: payments upsert on (user_id, external_id) and daily counts on
// (connection_id, tracker, day).

const crypto = require('crypto');
const stripeSync = require('./stripe_sync');
const connections = require('./connections');
const appData = require('./app_data');
const channelConnectors = require('./channel_connectors');
const weekly = require('./weekly');
const accountDeletion = require('./account_deletion');
const leadCleanup = require('./lead_cleanup');

let running = null;

async function runAll(sc, { now = new Date(), log = console } = {}) {
  if (running) return { skipped: 'already running' };
  running = (async () => {
    const out = {};
    const step = async (name, fn) => {
      try { out[name] = await fn(); } catch (e) { out[name] = { error: e && e.message }; log.error('[sync ' + name + ']', e && e.message); }
    };
    await step('deletions', () => accountDeletion.run(sc, { now, log }));
    await step('leads', () => leadCleanup.run(sc, { now }));
    await step('stripe', () => stripeSync.runAll(sc, { now }));
    await step('connections', () => connections.runAll(sc, { now }));
    await step('appData', () => appData.runAll(sc, { now }));
    await step('channels', () => channelConnectors.runAll(sc, { now }));
    await step('weekly', () => weekly.run(sc, { now }));
    return out;
  })();
  try { return await running; } finally { running = null; }
}

// The cron job's secret lives in app_secrets (key 'cron_sync'), so nothing
// new has to be set on Hostinger. Read with the service client, cached briefly.
let cached = { value: null, at: 0 };
async function cronSecret(sc, { now = Date.now() } = {}) {
  if (cached.value && now - cached.at < 10 * 60 * 1000) return cached.value;
  const { data, error } = await sc.from('app_secrets').select('value').eq('key', 'cron_sync').maybeSingle();
  if (error || !data || !data.value) return null;
  cached = { value: String(data.value), at: now };
  return cached.value;
}
const sameSecret = (a, b) => {
  const x = Buffer.from(String(a || '')), y = Buffer.from(String(b || ''));
  return x.length > 0 && x.length === y.length && crypto.timingSafeEqual(x, y);
};

// POST /internal/run-syncs. Answers at once (the cron's HTTP call has a short
// timeout) and runs the pass in the background.
function handler({ service, log = console }) {
  return async (req, res) => {
    let sc;
    try { sc = service(); } catch (_) { return res.status(503).json({ ok: false, error: 'service key not set' }); }
    const want = await cronSecret(sc).catch(() => null);
    if (!want || !sameSecret(req.get('x-cron-secret'), want)) return res.status(401).json({ ok: false });
    if (running) return res.status(202).json({ ok: true, started: false, note: 'already running' });
    res.status(202).json({ ok: true, started: true });
    runAll(sc, { log }).then(r => {
      const busy = r && ((r.stripe && r.stripe.imported) || (r.connections && (r.connections.imported || r.connections.bankAdded)) || (r.appData && r.appData.synced) || (r.weekly && r.weekly.sent) || (r.deletions && r.deletions.due));
      if (busy) log.log('connector syncs:', JSON.stringify(r));
    }, e => log.error('[connector syncs]', e && e.message));
  };
}

const _reset = () => { running = null; cached = { value: null, at: 0 }; };

module.exports = { runAll, handler, cronSecret, sameSecret, _reset };
