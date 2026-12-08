// Google Search Console → a channel's numbers, read-only, through Google sign-in.
// Asks for one scope and refuses a token with any other Google access:
//
//   webmasters.readonly  the member's Search Console properties and their
//                        search performance: clicks, impressions and position
//
// Each property (a domain or a URL prefix) the member can see becomes its own
// connection, picked on the next screen. Each read brings daily clicks and
// impressions (up to 16 months on the first read), plus the top searches and
// top pages for the last 28 days.
//
// Uses NoBossly's Google OAuth client (the same one as YouTube), with the
// Google Search Console API switched on in that Google Cloud project:
//   GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET, or YOUTUBE_CLIENT_ID / YOUTUBE_CLIENT_SECRET
//   redirect URI  https://nobossly.com/app/channels/connect/search_console/callback

const { call, form, channelRedirectUri: redirectUri } = require('./common');
const S = require('./social_common');

const SCOPE = 'https://www.googleapis.com/auth/webmasters.readonly';
const ALLOWED = new Set([SCOPE, 'openid', 'email', 'profile', 'https://www.googleapis.com/auth/userinfo.email', 'https://www.googleapis.com/auth/userinfo.profile']);
const API = 'https://www.googleapis.com/webmasters/v3';
const HISTORY_DAYS = 480, TOP = 15;

const clientId = () => process.env.GOOGLE_CLIENT_ID || process.env.YOUTUBE_CLIENT_ID || '';
const clientSecret = () => process.env.GOOGLE_CLIENT_SECRET || process.env.YOUTUBE_CLIENT_SECRET || '';
const configured = () => !!(clientId() && clientSecret());
const bearer = t => ({ Authorization: 'Bearer ' + t });
const explain = (status, body) => {
  const e = body && body.error;
  if (status === 0) return 'Search Console did not answer. We will try again later.';
  if (status === 401) return 'Google says NoBossly is not allowed in any more. Connect Search Console again.';
  if (status === 429) return 'Search Console asked us to slow down. We will try again later.';
  if (status === 403) return 'Search Console would not share this site\'s numbers. You need at least restricted access to the property.' + (e && e.message ? ' Google said: ' + String(e.message).slice(0, 120) : '');
  return 'Search Console did not answer properly (' + status + ').' + (e && e.message ? ' Google said: ' + String(e.message).slice(0, 120) : ' We will try again later.');
};

// "sc-domain:nobossly.com" → "nobossly.com"; "https://nobossly.com/" → "nobossly.com"
const siteName = u => String(u).replace(/^sc-domain:/, '').replace(/^https?:\/\//, '').replace(/\/$/, '');
const siteLink = u => (/^sc-domain:/.test(u) ? 'https://' + siteName(u) + '/' : S.safeUrl(u));

function authUrl(state) {
  return 'https://accounts.google.com/o/oauth2/v2/auth?' + form({
    client_id: clientId(), redirect_uri: redirectUri('search_console'), response_type: 'code', scope: SCOPE,
    access_type: 'offline', prompt: 'consent select_account', include_granted_scopes: 'false', state
  });
}

const tokenCall = (fetchImpl, params) => call(fetchImpl, 'https://oauth2.googleapis.com/token', {
  method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
  body: form(Object.assign({ client_id: clientId(), client_secret: clientSecret() }, params))
});

async function exchange(code, { fetchImpl = fetch, now = new Date() } = {}) {
  const t = await tokenCall(fetchImpl, { grant_type: 'authorization_code', code, redirect_uri: redirectUri('search_console') });
  const b = t.body || {};
  if (t.status !== 200 || !b.access_token) return { error: 'Google did not let NoBossly in. Try connecting again.' };
  const granted = String(b.scope || '').split(/\s+/).filter(Boolean);
  if (granted.some(s => !ALLOWED.has(s))) return { error: 'Google granted more access than NoBossly asked for, so nothing was saved. Try connecting again.' };
  if (!granted.includes(SCOPE)) return { error: 'NoBossly needs permission to read your Search Console data. Connect again and tick the box.' };
  if (!b.refresh_token) return { error: 'Google did not give NoBossly lasting access. Connect again.' };
  const r = await call(fetchImpl, API + '/sites', { headers: bearer(b.access_token) });
  if (r.status !== 200) return { error: explain(r.status, r.body) };
  const sites = ((r.body && r.body.siteEntry) || []).filter(s => s.siteUrl && s.permissionLevel !== 'siteUnverifiedUser')
    .sort((x, y) => (/^sc-domain:/.test(y.siteUrl) - /^sc-domain:/.test(x.siteUrl)) || x.siteUrl.localeCompare(y.siteUrl)).slice(0, 25);
  if (!sites.length) return { error: 'That Google account has no verified Search Console sites. Add your site at search.google.com/search-console, then connect again.' };
  const token = S.packPair(b.access_token, b.refresh_token), expires = new Date(now.getTime() + (Number(b.expires_in) || 3600) * 1000);
  return { accounts: sites.map(s => ({ account_id: String(s.siteUrl).slice(0, 300), name: siteName(s.siteUrl), token, expires, meta: { site: s.siteUrl, link: siteLink(s.siteUrl), permission: s.permissionLevel } })) };
}

async function access(sc, conn, { fetchImpl = fetch, now = new Date() } = {}) {
  const pair = await S.readPair(sc, conn);
  if (!pair || !pair.access) return { error: 'The connection could not be read. Disconnect and connect Search Console again.' };
  const exp = conn.token_expires_at ? new Date(conn.token_expires_at).getTime() : 0;
  if (exp - now.getTime() > 5 * 60000) return { token: pair.access };
  if (!pair.refresh) return { error: 'Google says NoBossly is not allowed in any more. Connect Search Console again.' };
  const r = await tokenCall(fetchImpl, { grant_type: 'refresh_token', refresh_token: pair.refresh });
  if (r.status !== 200 || !r.body || !r.body.access_token) return { error: 'Google says NoBossly is not allowed in any more. Connect Search Console again.' };
  const expires = new Date(now.getTime() + (Number(r.body.expires_in) || 3600) * 1000);
  await S.savePair(sc, conn, r.body.access_token, r.body.refresh_token || pair.refresh, expires);
  return { token: r.body.access_token };
}

const query = (fetchImpl, token, site, body) => call(fetchImpl, API + '/sites/' + encodeURIComponent(site) + '/searchAnalytics/query', {
  method: 'POST', headers: Object.assign({ 'Content-Type': 'application/json' }, bearer(token)), body: JSON.stringify(body)
});

function dayRow(conn, r, now) {
  return { connection_id: conn.id, day: r.keys[0], views: S.n(r.impressions), link_taps: S.n(r.clicks), updated_at: now.toISOString() };
}

const top = rows => (rows || []).slice(0, TOP).map(r => ({ k: String(r.keys[0]).slice(0, 200), clicks: S.n(r.clicks), impressions: S.n(r.impressions), position: r.position != null ? Math.round(Number(r.position) * 10) / 10 : null }));

async function sync(sc, conn, { fetchImpl = fetch, now = new Date() } = {}) {
  const a = await access(sc, conn, { fetchImpl, now });
  if (a.error) return S.fail(sc, conn, a.error, now);
  const site = (conn.meta && conn.meta.site) || conn.account_id;
  const today = S.startOfDay(now);
  const from = conn.synced_through ? new Date(Math.max(new Date(conn.synced_through + 'T00:00:00Z').getTime() - 4 * 86400000, today.getTime() - HISTORY_DAYS * 86400000)) : new Date(today.getTime() - HISTORY_DAYS * 86400000);
  const end = new Date(today.getTime() - 86400000);
  const daily = await query(fetchImpl, a.token, site, { startDate: S.dayKey(from), endDate: S.dayKey(end), dimensions: ['date'], rowLimit: 25000, dataState: 'all' });
  if (daily.status !== 200) return S.fail(sc, conn, explain(daily.status, daily.body), now);
  const rows = ((daily.body && daily.body.rows) || []).filter(r => r.keys && r.keys[0]).map(r => dayRow(conn, r, now));
  if (await S.saveDays(sc, rows)) return S.fail(sc, conn, 'Could not save the numbers from Search Console. We will try again later.', now);
  // Top searches and pages over the last 28 days.
  const since28 = S.dayKey(new Date(today.getTime() - 28 * 86400000));
  const [q, pg] = await Promise.all([
    query(fetchImpl, a.token, site, { startDate: since28, endDate: S.dayKey(end), dimensions: ['query'], rowLimit: TOP, dataState: 'all' }),
    query(fetchImpl, a.token, site, { startDate: since28, endDate: S.dayKey(end), dimensions: ['page'], rowLimit: TOP, dataState: 'all' })
  ]);
  const last = rows.length ? rows.map(r => r.day).sort().pop() : null;
  await S.finish(sc, conn, {
    now, error: null, any: true, name: siteName(site), through: last,
    meta: {
      site, link: siteLink(site), history_from: S.dayKey(new Date(today.getTime() - HISTORY_DAYS * 86400000)),
      top_queries: q.status === 200 ? top(q.body && q.body.rows) : (conn.meta && conn.meta.top_queries) || [],
      top_pages: pg.status === 200 ? top(pg.body && pg.body.rows) : (conn.meta && conn.meta.top_pages) || [], top_since: since28
    }
  });
  return { days: rows.length, followers: null, posts: null, error: null };
}

async function revoke(sc, conn, { fetchImpl = fetch } = {}) {
  // The same Google grant can cover several sites; only revoke when this is the last one using it.
  const { count } = await sc.from('channel_connections').select('id', { count: 'exact', head: true }).eq('user_id', conn.user_id).eq('provider', 'search_console');
  if (count && count > 1) return;
  const pair = await S.readPair(sc, conn).catch(() => null);
  if (!pair) return;
  await call(fetchImpl, 'https://oauth2.googleapis.com/revoke', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: form({ token: pair.refresh || pair.access }) });
}

module.exports = { configured, authUrl, exchange, access, sync, revoke, siteName, siteLink, dayRow, top, SCOPE, label: 'Google Search Console' };
