// Google Analytics 4 → a channel's numbers, read-only, through Google sign-in.
// Asks for one scope and refuses a token with any other Google access:
//
//   analytics.readonly  the member's GA4 properties and their reports
//
// Each GA4 property becomes its own connection, picked on the next screen.
// Each read brings daily visits (sessions), visitors (users), engaged visits
// and key events (up to 14 months on the first read), plus where visits came
// from over the last 28 days: by channel group and by source.
//
// Uses NoBossly's Google OAuth client (the same one as YouTube), with the
// Google Analytics Admin API and Google Analytics Data API switched on:
//   GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET, or YOUTUBE_CLIENT_ID / YOUTUBE_CLIENT_SECRET
//   redirect URI  https://nobossly.com/app/channels/connect/google_analytics/callback

const { call, form, channelRedirectUri: redirectUri } = require('./common');
const S = require('./social_common');

const SCOPE = 'https://www.googleapis.com/auth/analytics.readonly';
const ALLOWED = new Set([SCOPE, 'openid', 'email', 'profile', 'https://www.googleapis.com/auth/userinfo.email', 'https://www.googleapis.com/auth/userinfo.profile']);
const ADMIN = 'https://analyticsadmin.googleapis.com/v1beta';
const DATA = 'https://analyticsdata.googleapis.com/v1beta';
const METRICS = ['sessions', 'totalUsers', 'engagedSessions', 'keyEvents'];
const HISTORY_DAYS = 425, TOP = 12;

const clientId = () => process.env.GOOGLE_CLIENT_ID || process.env.YOUTUBE_CLIENT_ID || '';
const clientSecret = () => process.env.GOOGLE_CLIENT_SECRET || process.env.YOUTUBE_CLIENT_SECRET || '';
const configured = () => !!(clientId() && clientSecret());
const bearer = t => ({ Authorization: 'Bearer ' + t });
const explain = (status, body) => {
  const e = body && body.error;
  if (status === 0) return 'Google Analytics did not answer. We will try again later.';
  if (status === 401) return 'Google says NoBossly is not allowed in any more. Connect Google Analytics again.';
  if (status === 429 || (e && e.status === 'RESOURCE_EXHAUSTED')) return 'Google Analytics asked us to slow down. We will try again later.';
  if (status === 403) return 'Google Analytics would not share this property\'s numbers. You need at least Viewer access.' + (e && e.message ? ' Google said: ' + String(e.message).slice(0, 120) : '');
  return 'Google Analytics did not answer properly (' + status + ').' + (e && e.message ? ' Google said: ' + String(e.message).slice(0, 120) : ' We will try again later.');
};

function authUrl(state) {
  return 'https://accounts.google.com/o/oauth2/v2/auth?' + form({
    client_id: clientId(), redirect_uri: redirectUri('google_analytics'), response_type: 'code', scope: SCOPE,
    access_type: 'offline', prompt: 'consent select_account', include_granted_scopes: 'false', state
  });
}

const tokenCall = (fetchImpl, params) => call(fetchImpl, 'https://oauth2.googleapis.com/token', {
  method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
  body: form(Object.assign({ client_id: clientId(), client_secret: clientSecret() }, params))
});

async function exchange(code, { fetchImpl = fetch, now = new Date() } = {}) {
  const t = await tokenCall(fetchImpl, { grant_type: 'authorization_code', code, redirect_uri: redirectUri('google_analytics') });
  const b = t.body || {};
  if (t.status !== 200 || !b.access_token) return { error: 'Google did not let NoBossly in. Try connecting again.' };
  const granted = String(b.scope || '').split(/\s+/).filter(Boolean);
  if (granted.some(s => !ALLOWED.has(s))) return { error: 'Google granted more access than NoBossly asked for, so nothing was saved. Try connecting again.' };
  if (!granted.includes(SCOPE)) return { error: 'NoBossly needs permission to read your Google Analytics data. Connect again and tick the box.' };
  if (!b.refresh_token) return { error: 'Google did not give NoBossly lasting access. Connect again.' };
  const props = [];
  let page = null;
  for (let i = 0; i < 5; i++) {
    const r = await call(fetchImpl, ADMIN + '/accountSummaries?' + form(page ? { pageSize: 200, pageToken: page } : { pageSize: 200 }), { headers: bearer(b.access_token) });
    if (r.status !== 200) return { error: explain(r.status, r.body) };
    ((r.body && r.body.accountSummaries) || []).forEach(a => (a.propertySummaries || []).forEach(p => props.push({ id: String(p.property || '').replace(/^properties\//, ''), name: p.displayName, account: a.displayName })));
    page = r.body && r.body.nextPageToken;
    if (!page) break;
  }
  const list = props.filter(p => /^\d+$/.test(p.id)).slice(0, 50);
  if (!list.length) return { error: 'That Google account has no Google Analytics 4 properties. Pick the account that owns your site\'s Analytics, then connect again.' };
  const token = S.packPair(b.access_token, b.refresh_token), expires = new Date(now.getTime() + (Number(b.expires_in) || 3600) * 1000);
  return { accounts: list.map(p => ({ account_id: p.id, name: String(p.name || 'GA4 property ' + p.id).slice(0, 100), token, expires, meta: { property: p.id, account: p.account || null, link: 'https://analytics.google.com/analytics/web/#/p' + p.id + '/reports/intelligenthome' } })) };
}

async function access(sc, conn, { fetchImpl = fetch, now = new Date() } = {}) {
  const pair = await S.readPair(sc, conn);
  if (!pair || !pair.access) return { error: 'The connection could not be read. Disconnect and connect Google Analytics again.' };
  const exp = conn.token_expires_at ? new Date(conn.token_expires_at).getTime() : 0;
  if (exp - now.getTime() > 5 * 60000) return { token: pair.access };
  if (!pair.refresh) return { error: 'Google says NoBossly is not allowed in any more. Connect Google Analytics again.' };
  const r = await tokenCall(fetchImpl, { grant_type: 'refresh_token', refresh_token: pair.refresh });
  if (r.status !== 200 || !r.body || !r.body.access_token) return { error: 'Google says NoBossly is not allowed in any more. Connect Google Analytics again.' };
  const expires = new Date(now.getTime() + (Number(r.body.expires_in) || 3600) * 1000);
  await S.savePair(sc, conn, r.body.access_token, r.body.refresh_token || pair.refresh, expires);
  return { token: r.body.access_token };
}

const report = (fetchImpl, token, property, body) => call(fetchImpl, DATA + '/properties/' + encodeURIComponent(property) + ':runReport', {
  method: 'POST', headers: Object.assign({ 'Content-Type': 'application/json' }, bearer(token)), body: JSON.stringify(body)
});

// Turns a runReport answer into plain objects: { dimension values..., metric values... }.
function rowsOf(body) {
  const dims = ((body && body.dimensionHeaders) || []).map(h => h.name), mets = ((body && body.metricHeaders) || []).map(h => h.name);
  return ((body && body.rows) || []).map(r => {
    const o = {};
    (r.dimensionValues || []).forEach((v, i) => { o[dims[i]] = v.value; });
    (r.metricValues || []).forEach((v, i) => { o[mets[i]] = Number(v.value); });
    return o;
  });
}

const gaDay = d => (/^\d{8}$/.test(d) ? d.slice(0, 4) + '-' + d.slice(4, 6) + '-' + d.slice(6, 8) : null);

function dayRow(conn, o, now) {
  return {
    connection_id: conn.id, day: gaDay(o.date), views: S.n(o.sessions), reach: S.n(o.totalUsers), interactions: S.n(o.engagedSessions),
    conversions: S.n(o.keyEvents), updated_at: now.toISOString()
  };
}

const top = (list, key) => list.sort((a, b) => (b.sessions || 0) - (a.sessions || 0)).slice(0, TOP)
  .map(o => ({ k: String(o[key] || '(not set)').slice(0, 120), sessions: S.n(o.sessions), users: S.n(o.totalUsers), conversions: S.n(o.keyEvents) }));

async function sync(sc, conn, { fetchImpl = fetch, now = new Date() } = {}) {
  const a = await access(sc, conn, { fetchImpl, now });
  if (a.error) return S.fail(sc, conn, a.error, now);
  const property = (conn.meta && conn.meta.property) || conn.account_id;
  const today = S.startOfDay(now);
  const from = conn.synced_through ? new Date(Math.max(new Date(conn.synced_through + 'T00:00:00Z').getTime() - 3 * 86400000, today.getTime() - HISTORY_DAYS * 86400000)) : new Date(today.getTime() - HISTORY_DAYS * 86400000);
  const end = new Date(today.getTime() - 86400000);
  const metrics = METRICS.map(name => ({ name }));
  const daily = await report(fetchImpl, a.token, property, { dateRanges: [{ startDate: S.dayKey(from), endDate: S.dayKey(end) }], dimensions: [{ name: 'date' }], metrics, limit: 1000 });
  if (daily.status !== 200) return S.fail(sc, conn, explain(daily.status, daily.body), now);
  const rows = rowsOf(daily.body).filter(o => gaDay(o.date)).map(o => dayRow(conn, o, now));
  if (await S.saveDays(sc, rows)) return S.fail(sc, conn, 'Could not save the numbers from Google Analytics. We will try again later.', now);
  // Where visits came from over the last 28 days.
  const range = [{ startDate: S.dayKey(new Date(today.getTime() - 28 * 86400000)), endDate: S.dayKey(end) }];
  const [byGroup, bySource] = await Promise.all([
    report(fetchImpl, a.token, property, { dateRanges: range, dimensions: [{ name: 'sessionDefaultChannelGroup' }], metrics, limit: 50 }),
    report(fetchImpl, a.token, property, { dateRanges: range, dimensions: [{ name: 'sessionSource' }], metrics, limit: 50 })
  ]);
  const last = rows.length ? rows.map(r => r.day).sort().pop() : null;
  await S.finish(sc, conn, {
    now, error: null, any: true, through: last,
    meta: {
      property, history_from: S.dayKey(new Date(today.getTime() - HISTORY_DAYS * 86400000)), top_since: range[0].startDate,
      top_channels: byGroup.status === 200 ? top(rowsOf(byGroup.body), 'sessionDefaultChannelGroup') : (conn.meta && conn.meta.top_channels) || [],
      top_sources: bySource.status === 200 ? top(rowsOf(bySource.body), 'sessionSource') : (conn.meta && conn.meta.top_sources) || []
    }
  });
  return { days: rows.length, followers: null, posts: null, error: null };
}

async function revoke(sc, conn, { fetchImpl = fetch } = {}) {
  // One Google grant can cover several properties; revoke only with the last one.
  const { count } = await sc.from('channel_connections').select('id', { count: 'exact', head: true }).eq('user_id', conn.user_id).eq('provider', 'google_analytics');
  if (count && count > 1) return;
  const pair = await S.readPair(sc, conn).catch(() => null);
  if (!pair) return;
  await call(fetchImpl, 'https://oauth2.googleapis.com/revoke', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: form({ token: pair.refresh || pair.access }) });
}

module.exports = { configured, authUrl, exchange, access, sync, revoke, rowsOf, dayRow, top, gaDay, SCOPE, label: 'Google Analytics' };
