// Background reads for the read-only connections that feed channels
// (src/connections/instagram.js, facebook.js, tiktok.js, linkedin.js, youtube.js, threads.js, pinterest.js, search_console.js, google_analytics.js, mailchimp.js, kit.js, beehiiv.js, resend.js). Each account is read at most
// every six hours; sync_runner.js calls runAll on its schedule.
const instagram = require('./connections/instagram');
const facebook = require('./connections/facebook');
const tiktok = require('./connections/tiktok');
const linkedin = require('./connections/linkedin');
const youtube = require('./connections/youtube');
const threads = require('./connections/threads');
const pinterest = require('./connections/pinterest');
const search_console = require('./connections/search_console');
const google_analytics = require('./connections/google_analytics');
const mailchimp = require('./connections/mailchimp');
const kit = require('./connections/kit');
const beehiiv = require('./connections/beehiiv');
const resend = require('./connections/resend');
const custom = require('./connections/custom');

const PROVIDERS = { instagram, facebook, tiktok, linkedin, youtube, threads, pinterest, search_console, google_analytics, mailchimp, kit, beehiiv, resend, custom };
const EVERY_HOURS = 6;
const due = (c, now) => !c.last_synced_at || now - new Date(c.last_synced_at) > EVERY_HOURS * 3600000;

async function runAll(sc, { now = new Date(), limit = 50 } = {}) {
  const { data, error } = await sc.from('channel_connections').select('*').order('last_synced_at', { ascending: true, nullsFirst: true }).limit(500);
  if (error) return { error: error.message };
  const list = (data || []).filter(c => PROVIDERS[c.provider] && PROVIDERS[c.provider].configured() && due(c, now)
    && !(c.status === 'error' && /connect .* again/i.test(c.last_error || ''))).slice(0, limit);
  const out = { checked: list.length, synced: 0, errors: 0 };
  for (const c of list) {
    const r = await PROVIDERS[c.provider].sync(sc, c, { now }).catch(e => ({ error: e.message }));
    if (r.error) out.errors++; else out.synced++;
  }
  return out;
}

module.exports = { PROVIDERS, EVERY_HOURS, due, runAll };
