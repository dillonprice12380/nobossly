// Background reads for the read-only connections that feed channels
// (src/connections/instagram.js, more to come). Each account is read at most
// every six hours; sync_runner.js calls runAll on its schedule.
const instagram = require('./connections/instagram');

const PROVIDERS = { instagram };
const EVERY_HOURS = 6;
const due = (c, now) => !c.last_synced_at || now - new Date(c.last_synced_at) > EVERY_HOURS * 3600000;

async function runAll(sc, { now = new Date(), limit = 50 } = {}) {
  const { data, error } = await sc.from('channel_connections').select('*').order('last_synced_at', { ascending: true, nullsFirst: true }).limit(500);
  if (error) return { error: error.message };
  const list = (data || []).filter(c => PROVIDERS[c.provider] && PROVIDERS[c.provider].configured() && due(c, now)
    && !(c.status === 'error' && /connect .* again/i.test(c.last_error || ''))).slice(0, limit);
  const out = { checked: list.length, synced: 0, errors: 0 };
  for (const c of list) {
    const r = await PROVIDERS[c.provider].sync(sc, c, { now });
    if (r.error) out.errors++; else out.synced++;
  }
  return out;
}

module.exports = { PROVIDERS, EVERY_HOURS, due, runAll };
