// Pinterest → a channel's numbers, read-only, through Pinterest's sign-in (API v5).
// Asks for three read scopes and refuses a token with any write or ads access:
//
//   user_accounts:read  the profile, followers and account analytics
//   pins:read           the member's Pins
//   boards:read         needed by Pinterest to list Pins
//
// Pinterest keeps 90 days of organic analytics, so each read brings daily
// impressions, saves, Pin clicks and outbound clicks for up to 90 days, the
// follower count, the member's newest Pins, and the 90-day numbers of their
// top 50 Pins. Analytics need a Pinterest business account (free to switch).
//
// Access tokens last 30 days; the refresh token renews them.
// Needs NoBossly's Pinterest app: PINTEREST_APP_ID, PINTEREST_APP_SECRET
//   redirect URI  https://nobossly.com/app/channels/connect/pinterest/callback

const { call, form, channelRedirectUri: redirectUri } = require('./common');
const S = require('./social_common');

const API = 'https://api.pinterest.com/v5';
const SCOPES = ['user_accounts:read', 'pins:read', 'boards:read'];
const METRICS = ['IMPRESSION', 'SAVE', 'PIN_CLICK', 'OUTBOUND_CLICK'];
const HISTORY_DAYS = 90, MAX_PINS = 300;

const appId = () => process.env.PINTEREST_APP_ID || '';
const configured = () => !!(appId() && process.env.PINTEREST_APP_SECRET);
const basic = () => 'Basic ' + Buffer.from(appId() + ':' + (process.env.PINTEREST_APP_SECRET || '')).toString('base64');
const bearer = t => ({ Authorization: 'Bearer ' + t });
const explain = (status, body) => {
  const msg = body && (body.message || body.error_description);
  if (status === 0) return 'Pinterest did not answer. We will try again later.';
  if (status === 401) return 'Pinterest says NoBossly is not allowed in any more. Connect Pinterest again.';
  if (status === 429) return 'Pinterest asked us to slow down. We will try again later.';
  if (status === 403 && /business/i.test(String(msg || ''))) return 'Pinterest only shares analytics for business accounts. Switching is free in Pinterest\'s settings; then connect again.';
  return 'Pinterest did not answer properly (' + status + ').' + (msg ? ' Pinterest said: ' + String(msg).slice(0, 120) : ' We will try again later.');
};

function authUrl(state) {
  return 'https://www.pinterest.com/oauth/?' + form({ client_id: appId(), redirect_uri: redirectUri('pinterest'), response_type: 'code', scope: SCOPES.join(','), state });
}

const tokenCall = (fetchImpl, params) => call(fetchImpl, API + '/oauth/token', {
  method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded', Authorization: basic() }, body: form(params)
});

const account = (fetchImpl, token) => call(fetchImpl, API + '/user_account', { headers: bearer(token) });

function accountMeta(a) {
  return {
    name: a.business_name || null, followers: S.n(a.follower_count), following: S.n(a.following_count), posts: S.n(a.pin_count), monthly_views: S.n(a.monthly_views),
    account_type: a.account_type || null, picture: S.safeUrl(a.profile_image), link: a.username ? 'https://www.pinterest.com/' + encodeURIComponent(a.username) + '/' : null
  };
}

async function exchange(code, { fetchImpl = fetch, now = new Date() } = {}) {
  const t = await tokenCall(fetchImpl, { grant_type: 'authorization_code', code, redirect_uri: redirectUri('pinterest'), continuous_refresh: 'true' });
  const b = t.body || {};
  if (t.status !== 200 || !b.access_token) return { error: 'Pinterest did not let NoBossly in. Try connecting again.' };
  const granted = String(b.scope || '').split(/[\s,]+/).filter(Boolean);
  if (granted.some(s => !SCOPES.includes(s))) return { error: 'Pinterest granted more access than NoBossly asked for, so nothing was saved. Try connecting again.' };
  if (granted.length && !granted.includes('user_accounts:read')) return { error: 'NoBossly needs permission to read your Pinterest account. Connect again and allow it.' };
  const a = await account(fetchImpl, b.access_token);
  if (a.status !== 200 || !a.body || !a.body.username) return { error: explain(a.status, a.body) };
  return {
    accounts: [{
      account_id: String(a.body.id || a.body.username), name: '@' + a.body.username, token: S.packPair(b.access_token, b.refresh_token),
      expires: new Date(now.getTime() + (Number(b.expires_in) || 30 * 86400) * 1000), meta: accountMeta(a.body)
    }]
  };
}

// A fresh access token, refreshed a few days before the 30 days run out.
async function access(sc, conn, { fetchImpl = fetch, now = new Date() } = {}) {
  const pair = await S.readPair(sc, conn);
  if (!pair || !pair.access) return { error: 'The connection could not be read. Disconnect and connect Pinterest again.' };
  const exp = conn.token_expires_at ? new Date(conn.token_expires_at).getTime() : 0;
  if (exp - now.getTime() > 3 * 86400000) return { token: pair.access };
  if (!pair.refresh) return exp > now.getTime() ? { token: pair.access } : { error: 'Pinterest access ran out. Connect Pinterest again.' };
  const r = await tokenCall(fetchImpl, { grant_type: 'refresh_token', refresh_token: pair.refresh, scope: SCOPES.join(',') });
  if (r.status !== 200 || !r.body || !r.body.access_token) return exp > now.getTime() ? { token: pair.access } : { error: 'Pinterest access ran out. Connect Pinterest again.' };
  const expires = new Date(now.getTime() + (Number(r.body.expires_in) || 30 * 86400) * 1000);
  await S.savePair(sc, conn, r.body.access_token, r.body.refresh_token || pair.refresh, expires);
  return { token: r.body.access_token };
}

// Daily account analytics as rows keyed by day (Pinterest answers under "all").
async function dailyReport(fetchImpl, token, from, to) {
  const q = { start_date: S.dayKey(from), end_date: S.dayKey(to), metric_types: METRICS.join(',') };
  const r = await call(fetchImpl, API + '/user_account/analytics?' + form(q), { headers: bearer(token) });
  if (r.status !== 200 || !r.body) return { error: explain(r.status, r.body), byDay: {} };
  const all = r.body.all || r.body.ALL || {};
  const byDay = {};
  (all.daily_metrics || []).forEach(d => { if (d.date && d.data_status !== 'PROCESSING') byDay[d.date] = d.metrics || {}; });
  return { byDay };
}

function dayRow(conn, day, m, now) {
  const imp = m.IMPRESSION, save = m.SAVE, clk = m.PIN_CLICK, out = m.OUTBOUND_CLICK;
  return {
    connection_id: conn.id, day, views: S.n(imp), saves: S.n(save), link_taps: S.n(out),
    interactions: (Number(save) || 0) + (Number(clk) || 0) + (Number(out) || 0), updated_at: now.toISOString()
  };
}

function pinRow(conn, p, now) {
  const img = p.media && p.media.images && (p.media.images['400x300'] || p.media.images['600x'] || p.media.images['150x150']);
  return {
    connection_id: conn.id, media_id: String(p.id).slice(0, 64), posted_at: new Date(p.created_at).toISOString(), media_type: String((p.media && p.media.media_type) || 'image').toUpperCase().slice(0, 30), product_type: 'PINTEREST',
    permalink: 'https://www.pinterest.com/pin/' + encodeURIComponent(p.id) + '/', caption: S.snippet(p.title || p.description), thumb_url: S.safeUrl(img && img.url, /^https:\/\/i\.pinimg\.com\//), updated_at: now.toISOString()
  };
}

async function syncPins(sc, conn, token, from, to, { fetchImpl = fetch, now = new Date() } = {}) {
  const list = [];
  let bookmark = null;
  while (list.length < MAX_PINS) {
    const q = { page_size: 100 };
    if (bookmark) q.bookmark = bookmark;
    const r = await call(fetchImpl, API + '/pins?' + form(q), { headers: bearer(token) });
    if (r.status !== 200 || !r.body || !Array.isArray(r.body.items)) { if (!list.length) return { pins: 0, error: explain(r.status, r.body) }; break; }
    list.push(...r.body.items);
    bookmark = r.body.bookmark;
    if (!bookmark) break;
  }
  const rows = list.filter(p => p.id && p.created_at).map(p => pinRow(conn, p, now));
  if (rows.length && await S.saveMedia(sc, rows)) return { pins: rows.length, error: 'Could not save your Pins. We will try again later.' };
  // The top 50 Pins' numbers over the same 90 days, in one call.
  const q = { start_date: S.dayKey(from), end_date: S.dayKey(to), sort_by: 'IMPRESSION', metric_types: METRICS.join(','), num_of_pins: 50 };
  const t = await call(fetchImpl, API + '/user_account/analytics/top_pins?' + form(q), { headers: bearer(token) });
  for (const p of (t.status === 200 && t.body && t.body.pins) || []) {
    const m = p.metrics || {}, id = String(p.pin_id || '');
    if (!id) continue;
    await sc.from('channel_media').update({
      views: S.n(m.IMPRESSION), saves: S.n(m.SAVE), interactions: (Number(m.SAVE) || 0) + (Number(m.PIN_CLICK) || 0) + (Number(m.OUTBOUND_CLICK) || 0), insights_at: now.toISOString()
    }).eq('connection_id', conn.id).eq('media_id', id.slice(0, 64));
  }
  return { pins: rows.length };
}

async function sync(sc, conn, { fetchImpl = fetch, now = new Date() } = {}) {
  const a = await access(sc, conn, { fetchImpl, now });
  if (a.error) return S.fail(sc, conn, a.error, now);
  const acct = await account(fetchImpl, a.token);
  if (acct.status !== 200 || !acct.body) return S.fail(sc, conn, explain(acct.status, acct.body), now);
  const meta = accountMeta(acct.body);
  const today = S.startOfDay(now), yesterday = new Date(today.getTime() - 86400000);
  const from = new Date(today.getTime() - HISTORY_DAYS * 86400000);
  const rep = meta.account_type === 'PINNER' ? { error: 'Pinterest only shares analytics for business accounts. Switching is free in Pinterest\'s settings; Pins and followers still come through.', byDay: {} } : await dailyReport(fetchImpl, a.token, from, yesterday);
  const rows = Object.keys(rep.byDay).map(d => dayRow(conn, d, rep.byDay[d], now));
  if (meta.followers != null) rows.push({ connection_id: conn.id, day: S.dayKey(today), followers_total: meta.followers, posts_total: meta.posts, updated_at: now.toISOString() });
  if (await S.saveDays(sc, rows)) return S.fail(sc, conn, 'Could not save the numbers from Pinterest. We will try again later.', now);
  const pins = await syncPins(sc, conn, a.token, from, yesterday, { fetchImpl, now });
  const error = rep.error || pins.error || null;
  await S.finish(sc, conn, {
    now, error, any: rows.length > 0 || pins.pins > 0, name: acct.body.username ? '@' + acct.body.username : null,
    through: Object.keys(rep.byDay).length ? S.dayKey(yesterday) : null, meta: Object.assign({}, meta, { history_from: S.dayKey(from) })
  });
  return { days: rows.length, posts: pins.pins, media: pins.pins, followers: meta.followers, error };
}

module.exports = { configured, authUrl, exchange, access, sync, dailyReport, dayRow, pinRow, SCOPES, label: 'Pinterest' };
