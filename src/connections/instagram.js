// Instagram → a channel's numbers, read-only, through Business Login for
// Instagram (the Instagram API with Instagram Login). NoBossly asks for two
// permissions and refuses a token that carries more:
//
//   instagram_business_basic            the account's name and follower count
//   instagram_business_manage_insights  views, reach and link taps by day
//
// It cannot post, comment, message or change anything. Works with Instagram
// professional accounts (Business or Creator); personal accounts have no API.
//
// Needs NoBossly's Meta app (Instagram > API setup with Instagram login):
//   INSTAGRAM_APP_ID, INSTAGRAM_APP_SECRET
//   redirect URI      https://nobossly.com/budget/connect/instagram/callback
//   deauthorize URL   https://nobossly.com/webhooks/instagram/deauthorize
//   data deletion URL https://nobossly.com/webhooks/instagram/data-deletion
// Until Meta's App Review grants Advanced Access, only Instagram accounts
// added to the app as testers can connect.

const crypto = require('crypto');
const { call, form, redirectUri } = require('./common');

const AUTH = 'https://www.instagram.com/oauth/authorize';
const SHORT_TOKEN = 'https://api.instagram.com/oauth/access_token';
const GRAPH = 'https://graph.instagram.com';
const VERSION = 'v25.0';
const SCOPES = ['instagram_business_basic', 'instagram_business_manage_insights'];
const FIRST_DAYS = 28;      // the first read goes back four weeks
const OVERLAP_DAYS = 3;     // Instagram can fill a day in up to 48 hours late
const METRICS = ['views', 'reach', 'profile_links_taps'];

// The app ID is public (it appears in every login link); the secret is not and
// only ever comes from the environment.
const appId = () => process.env.INSTAGRAM_APP_ID || '1499167165611015';
const configured = () => !!(appId() && process.env.INSTAGRAM_APP_SECRET);

function authUrl(state) {
  return AUTH + '?' + form({
    enable_fb_login: 0, force_authentication: 1, client_id: appId(), redirect_uri: redirectUri('instagram'),
    response_type: 'code', scope: SCOPES.join(','), state
  });
}

const explain = (status, body) => {
  const e = body && body.error;
  if (status === 0) return 'Instagram did not answer. We will try again later.';
  if (e && (e.code === 190 || e.type === 'OAuthException' && /token|session|validat/i.test(e.message || ''))) return 'Instagram says NoBossly is not allowed in any more (the access may have expired or been removed). Connect Instagram again.';
  if (status === 429 || (e && (e.code === 4 || e.code === 17 || e.code === 32 || e.code === 613))) return 'Instagram asked us to slow down. We will try again shortly.';
  return 'Instagram did not answer properly (' + (status || 'no response') + '). We will try again later.';
};

// Code → short-lived token → long-lived token (about 60 days), plus the account.
async function exchange(code, { fetchImpl = fetch, now = new Date() } = {}) {
  const r = await call(fetchImpl, SHORT_TOKEN, {
    method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' },
    body: form({ client_id: appId(), client_secret: process.env.INSTAGRAM_APP_SECRET, grant_type: 'authorization_code', redirect_uri: redirectUri('instagram'), code: String(code).replace(/#_$/, '') })
  });
  const got = r.body && (Array.isArray(r.body.data) ? r.body.data[0] : r.body);
  if (r.status !== 200 || !got || !got.access_token) return { error: 'Instagram did not let NoBossly in. Try connecting again.' };
  const perms = String(Array.isArray(got.permissions) ? got.permissions.join(',') : got.permissions || SCOPES.join(',')).split(/[\s,]+/).filter(Boolean);
  if (perms.some(p => !SCOPES.includes(p))) return { error: 'Instagram granted more access than NoBossly asked for, so it was not saved. Try connecting again.' };
  if (!perms.includes('instagram_business_manage_insights')) return { error: 'NoBossly needs permission to read your insights. Connect again and leave that box ticked.' };
  const l = await call(fetchImpl, GRAPH + '/access_token?' + form({ grant_type: 'ig_exchange_token', client_secret: process.env.INSTAGRAM_APP_SECRET, access_token: got.access_token }), { headers: { Accept: 'application/json' } });
  if (l.status !== 200 || !l.body || !l.body.access_token) return { error: 'Instagram connected, but would not give a lasting key. Try connecting again.' };
  const token = l.body.access_token;
  const expires = new Date(now.getTime() + (Number(l.body.expires_in) || 60 * 86400) * 1000);
  const me = await profile(token, { fetchImpl });
  if (me.error) return { error: me.error };
  if (me.account_type && !/BUSINESS|MEDIA_CREATOR|CREATOR/i.test(me.account_type)) return { error: 'That Instagram account is personal. Switch it to a professional (Creator or Business) account in Instagram\'s settings, then connect again.' };
  return { token, expires, account: me };
}

async function profile(token, { fetchImpl = fetch } = {}) {
  const r = await call(fetchImpl, GRAPH + '/' + VERSION + '/me?' + form({ fields: 'user_id,username,followers_count,media_count,account_type', access_token: token }), { headers: { Accept: 'application/json' } });
  if (r.status !== 200 || !r.body || !(r.body.user_id || r.body.id)) return { error: explain(r.status, r.body) };
  return { id: String(r.body.user_id || r.body.id), username: r.body.username || null, followers: r.body.followers_count == null ? null : Number(r.body.followers_count), media: r.body.media_count, account_type: r.body.account_type || null };
}

// A long-lived token can be refreshed once it is a day old; do it when less
// than 20 days are left.
async function refreshIfDue(sc, conn, token, { fetchImpl = fetch, now = new Date() } = {}) {
  const exp = conn.token_expires_at ? new Date(conn.token_expires_at) : null;
  if (exp && exp - now > 20 * 86400000) return token;
  const r = await call(fetchImpl, GRAPH + '/refresh_access_token?' + form({ grant_type: 'ig_refresh_token', access_token: token }), { headers: { Accept: 'application/json' } });
  if (r.status !== 200 || !r.body || !r.body.access_token) return token;
  const next = new Date(now.getTime() + (Number(r.body.expires_in) || 60 * 86400) * 1000);
  await sc.rpc('channel_connection_update_secret', { p_id: conn.id, p_secret: r.body.access_token, p_expires: next.toISOString() });
  return r.body.access_token;
}

const dayKey = d => d.toISOString().slice(0, 10);
const startOfDay = d => new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));

// One day's totals. Asks for all metrics at once; if Instagram refuses the
// group, asks one by one and leaves out any the account doesn't have.
async function dayInsights(fetchImpl, token, userId, day, skip) {
  const since = Math.floor(day.getTime() / 1000), until = since + 86400;
  const ask = metrics => call(fetchImpl, GRAPH + '/' + VERSION + '/' + encodeURIComponent(userId) + '/insights?' + form({ metric: metrics.join(','), period: 'day', metric_type: 'total_value', since, until, access_token: token }), { headers: { Accept: 'application/json' } });
  const read = body => {
    const out = {};
    ((body && body.data) || []).forEach(m => {
      const v = m.total_value && m.total_value.value != null ? Number(m.total_value.value) : (Array.isArray(m.values) && m.values.length ? Number(m.values[m.values.length - 1].value) : null);
      if (v != null && isFinite(v)) out[m.name] = Math.max(0, Math.round(v));
    });
    return out;
  };
  const want = METRICS.filter(m => !skip.has(m));
  if (!want.length) return { values: {} };
  const r = await ask(want);
  if (r.status === 200) return { values: read(r.body) };
  if (r.status !== 400) return { error: explain(r.status, r.body) };
  const e = r.body && r.body.error;
  if (e && (e.code === 190)) return { error: explain(r.status, r.body) };
  const values = {};
  for (const m of want) {
    const one = await ask([m]);
    if (one.status === 200) Object.assign(values, read(one.body));
    else if (one.status === 400 && !(one.body && one.body.error && one.body.error.code === 190)) skip.add(m);
    else return { error: explain(one.status, one.body), values };
  }
  return { values };
}

// Read the days since the last read (four weeks the first time) and today's
// follower count, into channel_connection_days.
async function sync(sc, conn, { fetchImpl = fetch, now = new Date() } = {}) {
  const fail = async msg => {
    await sc.from('channel_connections').update({ status: 'error', last_error: String(msg).slice(0, 300), last_synced_at: now.toISOString() }).eq('id', conn.id);
    return { days: 0, error: msg };
  };
  const { data: secret, error: se } = await sc.rpc('channel_connection_secret', { p_id: conn.id });
  if (se || !secret) return fail('The connection could not be read. Disconnect and connect Instagram again.');
  let token = secret;
  if (conn.token_expires_at && new Date(conn.token_expires_at) <= now) return fail('Instagram access expired. Connect Instagram again.');
  token = await refreshIfDue(sc, conn, token, { fetchImpl, now });
  const me = await profile(token, { fetchImpl });
  if (me.error) return fail(me.error);
  const today = startOfDay(now);
  const from = conn.synced_through
    ? new Date(Math.max(new Date(conn.synced_through + 'T00:00:00Z').getTime() - OVERLAP_DAYS * 86400000, today.getTime() - 90 * 86400000))
    : new Date(today.getTime() - FIRST_DAYS * 86400000);
  const rows = [], skip = new Set();
  let lastGood = null, error = null;
  for (let d = new Date(from); d < today; d = new Date(d.getTime() + 86400000)) {
    const got = await dayInsights(fetchImpl, token, me.id, d, skip);
    if (got.error) { error = got.error; break; }
    rows.push({ connection_id: conn.id, day: dayKey(d), views: got.values.views ?? null, reach: got.values.reach ?? null, link_taps: got.values.profile_links_taps ?? null, updated_at: now.toISOString() });
    lastGood = dayKey(d);
  }
  if (me.followers != null) rows.push({ connection_id: conn.id, day: dayKey(today), followers_total: me.followers, updated_at: now.toISOString() });
  // Today's row only carries the follower count; days already read keep their numbers.
  for (let i = 0; i < rows.length; i += 200) {
    const part = rows.slice(i, i + 200);
    const full = part.filter(r => r.followers_total == null), snap = part.filter(r => r.followers_total != null);
    if (full.length) { const { error: e1 } = await sc.from('channel_connection_days').upsert(full, { onConflict: 'connection_id,day' }); if (e1) return fail('Could not save the numbers from Instagram. We will try again later.'); }
    if (snap.length) { const { error: e2 } = await sc.from('channel_connection_days').upsert(snap, { onConflict: 'connection_id,day', ignoreDuplicates: false }); if (e2) return fail('Could not save the numbers from Instagram. We will try again later.'); }
  }
  const patch = { status: error && !rows.length ? 'error' : 'active', last_error: error ? String(error).slice(0, 300) : null, last_synced_at: now.toISOString(), account_name: me.username ? '@' + me.username : conn.account_name };
  if (lastGood) patch.synced_through = lastGood;
  await sc.from('channel_connections').update(patch).eq('id', conn.id);
  return { days: rows.length, error };
}

// Meta's deauthorize and data-deletion callbacks send a signed_request:
// base64url(signature).base64url(json), signed with the app secret.
function parseSignedRequest(signed, secret = process.env.INSTAGRAM_APP_SECRET) {
  if (!signed || !secret) return null;
  const [sig, payload] = String(signed).split('.');
  if (!sig || !payload) return null;
  const expected = crypto.createHmac('sha256', secret).update(payload).digest();
  const given = Buffer.from(sig.replace(/-/g, '+').replace(/_/g, '/'), 'base64');
  if (given.length !== expected.length || !crypto.timingSafeEqual(given, expected)) return null;
  try { return JSON.parse(Buffer.from(payload.replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString('utf8')); } catch (_) { return null; }
}

module.exports = { configured, authUrl, exchange, profile, refreshIfDue, dayInsights, sync, parseSignedRequest, SCOPES, METRICS, FIRST_DAYS };
