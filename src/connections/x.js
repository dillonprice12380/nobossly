// X (Twitter) → a channel's numbers, read-only, through OAuth 2.0 with PKCE.
// Asks for three scopes and refuses a token with any other:
//
//   tweet.read      the member's own posts with their public numbers
//   users.read      profile, followers, following, post count
//   offline.access  a refresh token, so the connection lasts past two hours
//
// X has no daily account insights, so each read saves a snapshot (followers,
// total posts) for the day, and recent posts with their totals so far:
// impressions, likes, replies, reposts, quotes and bookmarks.
//
// X bills every post and profile NoBossly reads (pay-per-use, see
// docs.x.com/x-api/getting-started/pricing). To keep that small, an account
// is read once a day, the first read brings at most X_FIRST_POSTS posts from
// the last 90 days, and later reads refresh only the last X_RECENT_DAYS days.
//
// Needs NoBossly's X app (OAuth 2.0, Web App / confidential client):
//   X_CLIENT_ID, X_CLIENT_SECRET
//   optional X_FIRST_POSTS (default 200), X_RECENT_DAYS (default 14)
//   callback URI  https://nobossly.com/app/channels/connect/x/callback

const crypto = require('crypto');
const { call, form, channelRedirectUri: redirectUri } = require('./common');
const S = require('./social_common');

const API = 'https://api.x.com/2';
const SCOPES = ['tweet.read', 'users.read', 'offline.access'];
const PKCE_COOKIE = 'nb_x_pkce';
const USER_FIELDS = 'id,name,username,profile_image_url,public_metrics,url';
const POST_FIELDS = 'id,created_at,text,public_metrics';
const READ_EVERY_HOURS = 20;

const clientId = () => process.env.X_CLIENT_ID || '';
const configured = () => !!(clientId() && process.env.X_CLIENT_SECRET);
const firstPosts = () => Math.min(Math.max(Number(process.env.X_FIRST_POSTS) || 200, 10), 1000);
const recentDays = () => Math.min(Math.max(Number(process.env.X_RECENT_DAYS) || 14, 1), 90);
const basic = () => 'Basic ' + Buffer.from(clientId() + ':' + (process.env.X_CLIENT_SECRET || '')).toString('base64');
const bearer = t => ({ Authorization: 'Bearer ' + t });
const explain = (status, body) => {
  const detail = body && (body.detail || body.title || (body.errors && body.errors[0] && body.errors[0].message));
  if (status === 0) return 'X did not answer. We will try again later.';
  if (status === 401) return 'X says NoBossly is not allowed in any more. Connect X again.';
  if (status === 402 || /credit|payment|spend/i.test(String(detail || ''))) return 'X paused reads because NoBossly\'s X API credits ran out. We will try again later.';
  if (status === 403) return 'X would not share these numbers.' + (detail ? ' X said: ' + String(detail).slice(0, 120) : '');
  if (status === 429) return 'X asked us to slow down. We will try again later.';
  return 'X did not answer properly (' + status + ').' + (detail ? ' X said: ' + String(detail).slice(0, 120) : ' We will try again later.');
};

// The PKCE verifier rides in its own short-lived cookie between start and callback.
function authUrl(state, { res } = {}) {
  const verifier = crypto.randomBytes(48).toString('base64url');
  if (res) res.cookie(PKCE_COOKIE, verifier, { httpOnly: true, secure: process.env.NODE_ENV === 'production', sameSite: 'lax', maxAge: 15 * 60 * 1000, path: '/' });
  const challenge = crypto.createHash('sha256').update(verifier).digest('base64url');
  return 'https://x.com/i/oauth2/authorize?' + form({ response_type: 'code', client_id: clientId(), redirect_uri: redirectUri('x'), scope: SCOPES.join(' '), state, code_challenge: challenge, code_challenge_method: 'S256' });
}

const tokenCall = (fetchImpl, params) => call(fetchImpl, API + '/oauth2/token', {
  method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded', Authorization: basic() }, body: form(Object.assign({ client_id: clientId() }, params))
});

const me = (fetchImpl, token) => call(fetchImpl, API + '/users/me?user.fields=' + USER_FIELDS, { headers: bearer(token) });

async function exchange(code, { fetchImpl = fetch, now = new Date(), req = null, res = null, verifier = null } = {}) {
  const v = verifier || (req && req.cookies && req.cookies[PKCE_COOKIE]);
  if (res) res.clearCookie(PKCE_COOKIE, { path: '/' });
  if (!v) return { error: 'That X connection took too long. Try again.' };
  const t = await tokenCall(fetchImpl, { grant_type: 'authorization_code', code, redirect_uri: redirectUri('x'), code_verifier: v });
  const b = t.body || {};
  if (t.status !== 200 || !b.access_token) return { error: 'X did not let NoBossly in. Try connecting again.' };
  const granted = String(b.scope || '').split(/[\s,]+/).filter(Boolean);
  if (granted.some(s => !SCOPES.includes(s))) return { error: 'X granted more access than NoBossly asked for, so nothing was saved. Try connecting again.' };
  if (!granted.includes('tweet.read') || !granted.includes('users.read')) return { error: 'NoBossly needs permission to read your posts and profile. Connect again and allow it.' };
  const u = await me(fetchImpl, b.access_token);
  const user = u.body && u.body.data;
  if (u.status !== 200 || !user || !user.id) return { error: explain(u.status, u.body) };
  const m = user.public_metrics || {};
  return {
    accounts: [{
      account_id: String(user.id), name: '@' + user.username, token: S.packPair(b.access_token, b.refresh_token),
      expires: new Date(now.getTime() + (Number(b.expires_in) || 7200) * 1000),
      meta: { name: user.name || null, followers: S.n(m.followers_count), following: S.n(m.following_count), posts: S.n(m.tweet_count), picture: S.safeUrl(user.profile_image_url), link: 'https://x.com/' + encodeURIComponent(user.username) }
    }]
  };
}

// A fresh access token. X's refresh tokens rotate, so the new pair is saved each time.
async function access(sc, conn, { fetchImpl = fetch, now = new Date() } = {}) {
  const pair = await S.readPair(sc, conn);
  if (!pair || !pair.access) return { error: 'The connection could not be read. Disconnect and connect X again.' };
  const exp = conn.token_expires_at ? new Date(conn.token_expires_at).getTime() : 0;
  if (exp - now.getTime() > 5 * 60000) return { token: pair.access };
  if (!pair.refresh) return { error: 'X says NoBossly is not allowed in any more. Connect X again.' };
  const r = await tokenCall(fetchImpl, { grant_type: 'refresh_token', refresh_token: pair.refresh });
  if (r.status !== 200 || !r.body || !r.body.access_token) return { error: 'X says NoBossly is not allowed in any more. Connect X again.' };
  const expires = new Date(now.getTime() + (Number(r.body.expires_in) || 7200) * 1000);
  await S.savePair(sc, conn, r.body.access_token, r.body.refresh_token || pair.refresh, expires);
  return { token: r.body.access_token };
}

function postRow(conn, p, now) {
  const m = p.public_metrics || {};
  const reposts = (Number(m.retweet_count) || 0) + (Number(m.quote_count) || 0);
  return {
    connection_id: conn.id, media_id: String(p.id).slice(0, 64), posted_at: new Date(p.created_at).toISOString(), media_type: 'POST', product_type: 'X',
    permalink: 'https://x.com/i/web/status/' + encodeURIComponent(p.id), caption: S.snippet(p.text), thumb_url: null,
    views: S.n(m.impression_count), likes: S.n(m.like_count), comments: S.n(m.reply_count), shares: S.n(reposts), saves: S.n(m.bookmark_count),
    interactions: (Number(m.like_count) || 0) + (Number(m.reply_count) || 0) + reposts + (Number(m.bookmark_count) || 0),
    insights_at: now.toISOString(), updated_at: now.toISOString()
  };
}

// Reads the member's own posts (no reposts or replies) since a day, newest first.
async function readPosts(fetchImpl, token, userId, since, max) {
  const out = [];
  let next = null;
  while (out.length < max) {
    const q = { max_results: Math.min(100, Math.max(5, max - out.length)), 'tweet.fields': POST_FIELDS, exclude: 'retweets,replies', start_time: since.toISOString() };
    if (next) q.pagination_token = next;
    const r = await call(fetchImpl, API + '/users/' + encodeURIComponent(userId) + '/tweets?' + form(q), { headers: bearer(token) });
    if (r.status !== 200 || !r.body) return { posts: out, error: explain(r.status, r.body) };
    out.push(...(r.body.data || []));
    next = r.body.meta && r.body.meta.next_token;
    if (!next) break;
  }
  return { posts: out.slice(0, max) };
}

async function sync(sc, conn, { fetchImpl = fetch, now = new Date(), force = false } = {}) {
  // X bills each read, so background reads run once a day.
  if (!force && conn.last_synced_at && now - new Date(conn.last_synced_at) < READ_EVERY_HOURS * 3600000) return { days: 0, posts: 0, skipped: true };
  const a = await access(sc, conn, { fetchImpl, now });
  if (a.error) return S.fail(sc, conn, a.error, now);
  const u = await me(fetchImpl, a.token);
  const user = u.body && u.body.data;
  if (u.status !== 200 || !user) return S.fail(sc, conn, explain(u.status, u.body), now);
  const m = user.public_metrics || {};
  const today = S.dayKey(S.startOfDay(now));
  const snap = { connection_id: conn.id, day: today, followers_total: S.n(m.followers_count), posts_total: S.n(m.tweet_count), updated_at: now.toISOString() };
  if (await S.saveDays(sc, [snap])) return S.fail(sc, conn, 'Could not save the numbers from X. We will try again later.', now);
  const first = !conn.synced_through;
  const since = new Date(now.getTime() - (first ? 90 : recentDays()) * 86400000);
  const got = await readPosts(fetchImpl, a.token, user.id, since, first ? firstPosts() : 100);
  const rows = got.posts.filter(p => p.id && p.created_at).map(p => postRow(conn, p, now));
  let error = got.error && !rows.length ? got.error : null;
  if (rows.length && await S.saveMedia(sc, rows)) error = 'Could not save your X posts. We will try again later.';
  await S.finish(sc, conn, {
    now, error, any: true, name: '@' + user.username, through: today,
    meta: { name: user.name || null, followers: S.n(m.followers_count), following: S.n(m.following_count), posts: S.n(m.tweet_count), picture: S.safeUrl(user.profile_image_url), link: 'https://x.com/' + encodeURIComponent(user.username), history_from: first ? S.dayKey(since) : (conn.meta && conn.meta.history_from) || null }
  });
  return { days: 1, posts: rows.length, media: rows.length, followers: S.n(m.followers_count), error };
}

async function revoke(sc, conn, { fetchImpl = fetch } = {}) {
  const pair = await S.readPair(sc, conn).catch(() => null);
  if (!pair || !pair.access) return;
  await call(fetchImpl, API + '/oauth2/revoke', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded', Authorization: basic() }, body: form({ token: pair.refresh || pair.access, client_id: clientId() }) });
}

module.exports = { configured, authUrl, exchange, access, sync, revoke, readPosts, postRow, SCOPES, READ_EVERY_HOURS, label: 'X' };
