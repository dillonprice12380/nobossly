// LinkedIn Pages → a channel's numbers, read-only, through LinkedIn's
// Community Management API (organization pages the member administers).
//
// LinkedIn puts Page reporting behind its page-admin permission, so the
// consent screen mentions managing the Page. NoBossly only ever sends GET
// requests with it: daily impressions, clicks, reactions, comments and
// reposts, follower gains, the follower count, and each post's totals.
//
// Needs NoBossly's LinkedIn app with the Community Management API product:
//   LINKEDIN_CLIENT_ID, LINKEDIN_CLIENT_SECRET
//   LINKEDIN_SCOPES (optional; default "r_organization_social rw_organization_admin")
//   redirect URI  https://nobossly.com/app/channels/connect/linkedin/callback
// Access lasts 60 days; with programmatic refresh on, a refresh token lasts a year.

const { call, form, channelRedirectUri: redirectUri } = require('./common');
const S = require('./social_common');

const API = 'https://api.linkedin.com/rest';
const VERSION = process.env.LINKEDIN_VERSION || '202511';
const DEFAULT_SCOPES = 'r_organization_social rw_organization_admin';
// Permissions NoBossly may hold. Anything that can post or message is refused.
const ALLOWED = new Set(['r_organization_social', 'rw_organization_admin', 'r_organization_admin', 'r_organization_followers', 'r_basicprofile', 'openid', 'profile', 'email']);
const HISTORY_DAYS = 90, MAX_POSTS = 500;

const scopes = () => (process.env.LINKEDIN_SCOPES || DEFAULT_SCOPES).split(/[\s,]+/).filter(Boolean);
const clientId = () => process.env.LINKEDIN_CLIENT_ID || '';
const configured = () => !!(clientId() && process.env.LINKEDIN_CLIENT_SECRET);
const head = t => ({ Authorization: 'Bearer ' + t, 'LinkedIn-Version': VERSION, 'X-Restli-Protocol-Version': '2.0.0' });
const urn = id => 'urn:li:organization:' + id;
const enc = encodeURIComponent;
const explain = (status, body) => {
  if (status === 0) return 'LinkedIn did not answer. We will try again later.';
  if (status === 401) return 'LinkedIn says NoBossly is not allowed in any more. Connect LinkedIn again.';
  if (status === 403) return 'LinkedIn would not share this Page\'s numbers. You need to be a Page admin, and NoBossly\'s LinkedIn access may still be in review.';
  if (status === 429) return 'LinkedIn asked us to slow down. We will try again shortly.';
  return 'LinkedIn did not answer properly (' + status + (body && body.message ? ': ' + String(body.message).slice(0, 80) : '') + '). We will try again later.';
};

function authUrl(state) {
  return 'https://www.linkedin.com/oauth/v2/authorization?' + form({ response_type: 'code', client_id: clientId(), redirect_uri: redirectUri('linkedin'), state, scope: scopes().join(' ') });
}

const tokenCall = (fetchImpl, params) => call(fetchImpl, 'https://www.linkedin.com/oauth/v2/accessToken', {
  method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
  body: form(Object.assign({ client_id: clientId(), client_secret: process.env.LINKEDIN_CLIENT_SECRET }, params))
});

async function exchange(code, { fetchImpl = fetch, now = new Date() } = {}) {
  const t = await tokenCall(fetchImpl, { grant_type: 'authorization_code', code, redirect_uri: redirectUri('linkedin') });
  const b = t.body || {};
  if (t.status !== 200 || !b.access_token) return { error: 'LinkedIn did not let NoBossly in. Try connecting again.' };
  const granted = String(b.scope || '').split(/[\s,]+/).filter(Boolean);
  if (granted.some(s => !ALLOWED.has(s))) return { error: 'LinkedIn granted more access than NoBossly asked for, so nothing was saved. Try connecting again.' };
  const acl = await call(fetchImpl, API + '/organizationAcls?q=roleAssignee&role=ADMINISTRATOR&state=APPROVED&count=50', { headers: head(b.access_token) });
  if (acl.status !== 200) return { error: explain(acl.status, acl.body) };
  const ids = [...new Set(((acl.body && acl.body.elements) || []).map(e => String(e.organization || e.organizationTarget || '').split(':').pop()).filter(x => /^\d+$/.test(x)))].slice(0, 20);
  if (!ids.length) return { error: 'No LinkedIn Pages came through. You need to be an admin of the Page you want NoBossly to read.' };
  const expires = new Date(now.getTime() + (Number(b.expires_in) || 5184000) * 1000);
  const accounts = [];
  for (const id of ids) {
    const o = await call(fetchImpl, API + '/organizations/' + id, { headers: head(b.access_token) });
    const org = (o.status === 200 && o.body) || {};
    accounts.push({
      account_id: id, name: org.localizedName || ('LinkedIn Page ' + id), token: S.packPair(b.access_token, b.refresh_token), expires,
      meta: { link: org.vanityName ? 'https://www.linkedin.com/company/' + enc(org.vanityName) + '/' : null, refresh_until: b.refresh_token_expires_in ? new Date(now.getTime() + Number(b.refresh_token_expires_in) * 1000).toISOString() : null }
    });
  }
  return { accounts };
}

async function access(sc, conn, { fetchImpl = fetch, now = new Date() } = {}) {
  const pair = await S.readPair(sc, conn);
  if (!pair || !pair.access) return { error: 'The connection could not be read. Disconnect and connect LinkedIn again.' };
  const exp = conn.token_expires_at ? new Date(conn.token_expires_at).getTime() : Infinity;
  if (exp - now.getTime() > 3 * 86400000) return { token: pair.access };
  if (!pair.refresh) return exp > now.getTime() ? { token: pair.access } : { error: 'LinkedIn access ran out after 60 days. Connect LinkedIn again.' };
  const r = await tokenCall(fetchImpl, { grant_type: 'refresh_token', refresh_token: pair.refresh });
  if (r.status !== 200 || !r.body || !r.body.access_token) return exp > now.getTime() ? { token: pair.access } : { error: 'LinkedIn access ran out. Connect LinkedIn again.' };
  const expires = new Date(now.getTime() + (Number(r.body.expires_in) || 5184000) * 1000);
  await S.savePair(sc, conn, r.body.access_token, r.body.refresh_token || pair.refresh, expires);
  return { token: r.body.access_token };
}

const range = (from, to) => '(timeRange:(start:' + from.getTime() + ',end:' + to.getTime() + '),timeGranularityType:DAY)';

async function sync(sc, conn, { fetchImpl = fetch, now = new Date() } = {}) {
  const a = await access(sc, conn, { fetchImpl, now });
  if (a.error) return S.fail(sc, conn, a.error, now);
  const id = conn.account_id, org = enc(urn(id));
  const today = S.startOfDay(now);
  const from = conn.synced_through ? new Date(Math.max(new Date(conn.synced_through + 'T00:00:00Z').getTime() - 3 * 86400000, today.getTime() - HISTORY_DAYS * 86400000)) : new Date(today.getTime() - HISTORY_DAYS * 86400000);
  const byDay = {};
  const put = (ms, k, v) => { if (v == null) return; const d = S.dayKey(new Date(Number(ms))); (byDay[d] = byDay[d] || {})[k] = v; };
  const shares = await call(fetchImpl, API + '/organizationalEntityShareStatistics?q=organizationalEntity&organizationalEntity=' + org + '&timeIntervals=' + range(from, today), { headers: head(a.token) });
  if (shares.status !== 200) return S.fail(sc, conn, explain(shares.status, shares.body), now);
  ((shares.body && shares.body.elements) || []).forEach(e => {
    const s = e.totalShareStatistics || {}, at = e.timeRange && e.timeRange.start;
    if (at == null) return;
    put(at, 'views', S.n(s.impressionCount)); put(at, 'reach', S.n(s.uniqueImpressionsCount)); put(at, 'link_taps', S.n(s.clickCount));
    put(at, 'likes', S.n(s.likeCount)); put(at, 'comments', S.n(s.commentCount)); put(at, 'shares', S.n(s.shareCount));
    put(at, 'interactions', (Number(s.clickCount) || 0) + (Number(s.likeCount) || 0) + (Number(s.commentCount) || 0) + (Number(s.shareCount) || 0));
  });
  const rows = Object.keys(byDay).filter(d => d < S.dayKey(today)).map(d => Object.assign({ connection_id: conn.id, day: d, views: null, reach: null, link_taps: null, likes: null, comments: null, shares: null, interactions: null }, byDay[d], { updated_at: now.toISOString() }));
  const size = await call(fetchImpl, API + '/networkSizes/' + org + '?edgeType=COMPANY_FOLLOWED_BY_MEMBER', { headers: head(a.token) });
  const followers = size.status === 200 && size.body ? S.n(size.body.firstDegreeSize) : null;
  if (followers != null) rows.push({ connection_id: conn.id, day: S.dayKey(today), followers_total: followers, updated_at: now.toISOString() });
  if (await S.saveDays(sc, rows)) return S.fail(sc, conn, 'Could not save the numbers from LinkedIn. We will try again later.', now);
  const posts = await syncPosts(sc, conn, a.token, { fetchImpl, now });
  const o = await call(fetchImpl, API + '/organizations/' + id, { headers: head(a.token) });
  const name = o.status === 200 && o.body ? o.body.localizedName : null;
  await S.finish(sc, conn, {
    now, error: posts.error || null, any: true, name, through: rows.length ? S.dayKey(new Date(today.getTime() - 86400000)) : null,
    meta: { followers, posts: posts.posts, history_from: S.dayKey(new Date(today.getTime() - HISTORY_DAYS * 86400000)) }
  });
  return { days: rows.length, posts: posts.posts, media: posts.posts, followers, error: posts.error || null };
}

async function syncPosts(sc, conn, token, { fetchImpl = fetch, now = new Date() } = {}) {
  const list = [];
  for (let start = 0; start < MAX_POSTS; start += 50) {
    const r = await call(fetchImpl, API + '/posts?q=author&author=' + enc(urn(conn.account_id)) + '&count=50&start=' + start + '&sortBy=LAST_MODIFIED', { headers: Object.assign(head(token), { 'X-RestLi-Method': 'FINDER' }) });
    const els = r.body && r.body.elements;
    if (r.status !== 200 || !Array.isArray(els)) { if (!list.length) return { posts: 0, error: explain(r.status, r.body) }; break; }
    list.push(...els);
    if (els.length < 50) break;
  }
  const rows = list.filter(p => p.id && (p.publishedAt || p.createdAt)).map(p => ({
    connection_id: conn.id, media_id: String(p.id).slice(0, 64), posted_at: new Date(Number(p.publishedAt || p.createdAt)).toISOString(), media_type: 'POST', product_type: 'LINKEDIN',
    permalink: 'https://www.linkedin.com/feed/update/' + enc(String(p.id)) + '/', caption: S.snippet(p.commentary), updated_at: now.toISOString()
  }));
  if (await S.saveMedia(sc, rows)) return { posts: rows.length, error: 'Could not save your LinkedIn posts. We will try again later.' };
  // Lifetime numbers per post, twenty at a time.
  const org = enc(urn(conn.account_id));
  for (let i = 0; i < Math.min(rows.length, 200); i += 20) {
    const part = rows.slice(i, i + 20);
    const shares = part.filter(p => p.media_id.startsWith('urn:li:share:')).map(p => enc(p.media_id));
    const ugc = part.filter(p => p.media_id.startsWith('urn:li:ugcPost:')).map(p => enc(p.media_id));
    if (!shares.length && !ugc.length) continue;
    const q = API + '/organizationalEntityShareStatistics?q=organizationalEntity&organizationalEntity=' + org + (shares.length ? '&shares=List(' + shares.join(',') + ')' : '') + (ugc.length ? '&ugcPosts=List(' + ugc.join(',') + ')' : '');
    const r = await call(fetchImpl, q, { headers: head(token) });
    if (r.status !== 200) break;
    for (const e of (r.body && r.body.elements) || []) {
      const s = e.totalShareStatistics || {}, mid = e.share || e.ugcPost;
      if (!mid) continue;
      await sc.from('channel_media').update({
        views: S.n(s.impressionCount), reach: S.n(s.uniqueImpressionsCount), likes: S.n(s.likeCount), comments: S.n(s.commentCount), shares: S.n(s.shareCount),
        interactions: (Number(s.clickCount) || 0) + (Number(s.likeCount) || 0) + (Number(s.commentCount) || 0) + (Number(s.shareCount) || 0), insights_at: now.toISOString()
      }).eq('connection_id', conn.id).eq('media_id', String(mid).slice(0, 64));
    }
  }
  return { posts: rows.length };
}

module.exports = { configured, authUrl, exchange, access, sync, scopes, label: 'LinkedIn Page' };
