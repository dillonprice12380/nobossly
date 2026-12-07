// Threads → a channel's numbers, read-only, through Threads' own sign-in.
// Asks for two permissions, neither of which can post:
//
//   threads_basic            profile and the member's own posts
//   threads_manage_insights  profile views, likes, replies, reposts and quotes,
//                            followers, and each post's numbers
//
// Each read saves the day's account numbers (profile views, likes, replies,
// reposts, quotes), the follower count, and recent posts with their views,
// likes, replies, reposts, quotes and shares. Long-lived tokens last 60 days
// and are refreshed before they run out.
//
// Needs NoBossly's Meta app with the Threads use case:
//   THREADS_APP_ID, THREADS_APP_SECRET (the Threads app ID and secret, not the Meta ones)
//   redirect URI   https://nobossly.com/app/channels/connect/threads/callback
//   uninstall      https://nobossly.com/webhooks/threads/uninstall
//   delete         https://nobossly.com/webhooks/threads/delete

const { call, form, channelRedirectUri: redirectUri } = require('./common');
const S = require('./social_common');

const GRAPH = 'https://graph.threads.net';
const VERSION = 'v1.0';
const SCOPES = ['threads_basic', 'threads_manage_insights'];
const DAY_METRICS = ['views', 'likes', 'replies', 'reposts', 'quotes'];
const POST_METRICS = ['views', 'likes', 'replies', 'reposts', 'quotes', 'shares'];
const FIRST_DAYS = 30, LATER_DAYS = 3, MAX_POSTS = 300, POST_INSIGHTS_PER_READ = 100;
// Threads has no user insights before this day (April 13, 2024).
const EARLIEST = Date.UTC(2024, 3, 13);

const appId = () => process.env.THREADS_APP_ID || '';
const configured = () => !!(appId() && process.env.THREADS_APP_SECRET);
const g = (path, params) => GRAPH + '/' + VERSION + path + '?' + form(params);
const explain = (status, body) => {
  const e = body && body.error;
  if (status === 0) return 'Threads did not answer. We will try again later.';
  if (e && (e.code === 190 || e.code === 102)) return 'Threads says NoBossly is not allowed in any more. Connect Threads again.';
  if (e && (e.code === 4 || e.code === 17 || e.code === 32 || e.code === 613)) return 'Threads asked us to slow down. We will try again shortly.';
  if (e && e.code === 10) return 'Threads needs the insights permission. Connect Threads again and leave it ticked.';
  return 'Threads did not answer properly (' + (status || 'no response') + ').' + (e && e.message ? ' Threads said: ' + String(e.message).slice(0, 120) : ' We will try again later.');
};

function authUrl(state) {
  return 'https://threads.net/oauth/authorize?' + form({ client_id: appId(), redirect_uri: redirectUri('threads'), scope: SCOPES.join(','), response_type: 'code', state });
}

const profile = (fetchImpl, token) => call(fetchImpl, g('/me', { fields: 'id,username,name,threads_profile_picture_url', access_token: token }));

async function followers(fetchImpl, token, userId) {
  const r = await call(fetchImpl, g('/' + encodeURIComponent(userId) + '/threads_insights', { metric: 'followers_count', access_token: token }));
  const m = r.status === 200 && r.body && (r.body.data || []).find(x => x.name === 'followers_count');
  return m && m.total_value ? S.n(m.total_value.value) : null;
}

async function exchange(code, { fetchImpl = fetch, now = new Date() } = {}) {
  const t = await call(fetchImpl, GRAPH + '/oauth/access_token', {
    method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: form({ client_id: appId(), client_secret: process.env.THREADS_APP_SECRET, grant_type: 'authorization_code', redirect_uri: redirectUri('threads'), code })
  });
  if (t.status !== 200 || !t.body || !t.body.access_token) return { error: 'Threads did not let NoBossly in. Try connecting again.' };
  // Granted permissions come back on the short token; refuse anything that could post or reply.
  const granted = Array.isArray(t.body.permissions) ? t.body.permissions : (t.body.scope ? String(t.body.scope).split(/[\s,]+/) : null);
  if (granted && granted.some(p => !SCOPES.includes(p))) return { error: 'Threads granted more access than NoBossly asked for, so nothing was saved. Try connecting again.' };
  if (granted && !granted.includes('threads_manage_insights')) return { error: 'NoBossly needs permission to read your Threads insights. Connect again and leave it ticked.' };
  const l = await call(fetchImpl, GRAPH + '/access_token?' + form({ grant_type: 'th_exchange_token', client_secret: process.env.THREADS_APP_SECRET, access_token: t.body.access_token }));
  const token = (l.status === 200 && l.body && l.body.access_token) || t.body.access_token;
  const expires = new Date(now.getTime() + ((l.status === 200 && l.body && Number(l.body.expires_in)) || 3600) * 1000);
  const p = await profile(fetchImpl, token);
  if (p.status !== 200 || !p.body || !p.body.id) return { error: explain(p.status, p.body) };
  const count = await followers(fetchImpl, token, p.body.id);
  return {
    accounts: [{
      account_id: String(p.body.id), name: p.body.username ? '@' + p.body.username : 'Threads', token, expires,
      meta: { name: p.body.name || null, followers: count, picture: S.safeUrl(p.body.threads_profile_picture_url), link: p.body.username ? 'https://www.threads.net/@' + encodeURIComponent(p.body.username) : null }
    }]
  };
}

// Long-lived tokens last 60 days; refresh once under 20 days are left (needs a token over a day old).
async function access(sc, conn, { fetchImpl = fetch, now = new Date() } = {}) {
  const { data: token } = await sc.rpc('channel_connection_secret', { p_id: conn.id });
  if (!token) return { error: 'The connection could not be read. Disconnect and connect Threads again.' };
  const exp = conn.token_expires_at ? new Date(conn.token_expires_at).getTime() : null;
  if (exp && exp < now.getTime()) return { error: 'Threads access ran out. Connect Threads again.' };
  if (exp && exp - now.getTime() > 20 * 86400000) return { token };
  const r = await call(fetchImpl, GRAPH + '/refresh_access_token?' + form({ grant_type: 'th_refresh_token', access_token: token }));
  if (r.status !== 200 || !r.body || !r.body.access_token) return { token };
  const next = new Date(now.getTime() + (Number(r.body.expires_in) || 60 * 86400) * 1000);
  await sc.rpc('channel_connection_update_secret', { p_id: conn.id, p_secret: r.body.access_token, p_expires: next.toISOString() });
  return { token: r.body.access_token };
}

// One day's account totals. Profile views come as a daily series; the rest as totals for the range.
async function dayInsights(fetchImpl, token, userId, day) {
  const since = Math.floor(day.getTime() / 1000), until = since + 86400;
  const r = await call(fetchImpl, g('/' + encodeURIComponent(userId) + '/threads_insights', { metric: DAY_METRICS.join(','), since, until, access_token: token }));
  if (r.status !== 200 || !r.body) return { error: explain(r.status, r.body) };
  const out = {};
  (r.body.data || []).forEach(m => {
    const v = m.total_value && m.total_value.value != null ? Number(m.total_value.value)
      : (Array.isArray(m.values) ? m.values.reduce((s, x) => s + (Number(x.value) || 0), 0) : null);
    if (v != null && isFinite(v)) out[m.name] = Math.max(0, Math.round(v));
  });
  return { values: out };
}

function dayRow(conn, day, v, now) {
  const shares = (v.reposts || 0) + (v.quotes || 0);
  return {
    connection_id: conn.id, day, views: S.n(v.views), likes: S.n(v.likes), comments: S.n(v.replies), shares: S.n(shares),
    interactions: (v.likes || 0) + (v.replies || 0) + shares, updated_at: now.toISOString()
  };
}

async function syncPosts(sc, conn, token, { fetchImpl = fetch, now = new Date() } = {}) {
  const list = [];
  let url = g('/me/threads', { fields: 'id,media_type,permalink,text,timestamp,thumbnail_url,is_quote_post', limit: 100, access_token: token });
  while (url && list.length < MAX_POSTS) {
    const r = await call(fetchImpl, url);
    if (r.status !== 200 || !r.body || !Array.isArray(r.body.data)) return { posts: list.length, error: list.length ? null : explain(r.status, r.body) };
    list.push(...r.body.data);
    url = r.body.paging && r.body.paging.next && /^https:\/\/graph\.threads\.net\//.test(r.body.paging.next) ? r.body.paging.next : null;
  }
  const rows = list.filter(p => p.id && p.timestamp && p.media_type !== 'REPOST_FACADE').map(p => ({
    connection_id: conn.id, media_id: String(p.id).slice(0, 64), posted_at: new Date(p.timestamp).toISOString(), media_type: String(p.media_type || 'TEXT_POST').slice(0, 30), product_type: 'THREADS',
    permalink: S.safeUrl(p.permalink, /^https:\/\/(www\.)?threads\.(net|com)\//), caption: S.snippet(p.text), thumb_url: S.safeUrl(p.thumbnail_url), updated_at: now.toISOString()
  }));
  if (rows.length && await S.saveMedia(sc, rows)) return { posts: rows.length, error: 'Could not save your Threads posts. We will try again later.' };
  // Lifetime numbers for the newest posts.
  for (const p of rows.slice(0, POST_INSIGHTS_PER_READ)) {
    const r = await call(fetchImpl, g('/' + encodeURIComponent(p.media_id) + '/insights', { metric: POST_METRICS.join(','), access_token: token }));
    if (r.status !== 200) { if (r.status === 400) continue; break; }
    const v = {};
    ((r.body && r.body.data) || []).forEach(m => { const x = m.values && m.values[0] ? Number(m.values[0].value) : (m.total_value ? Number(m.total_value.value) : null); if (x != null && isFinite(x)) v[m.name] = x; });
    const shares = (v.reposts || 0) + (v.quotes || 0) + (v.shares || 0);
    await sc.from('channel_media').update({
      views: S.n(v.views), likes: S.n(v.likes), comments: S.n(v.replies), shares: S.n(shares),
      interactions: (v.likes || 0) + (v.replies || 0) + shares, insights_at: now.toISOString()
    }).eq('connection_id', conn.id).eq('media_id', p.media_id);
  }
  return { posts: rows.length };
}

async function sync(sc, conn, { fetchImpl = fetch, now = new Date() } = {}) {
  const a = await access(sc, conn, { fetchImpl, now });
  if (a.error) return S.fail(sc, conn, a.error, now);
  const p = await profile(fetchImpl, a.token);
  if (p.status !== 200 || !p.body || !p.body.id) return S.fail(sc, conn, explain(p.status, p.body), now);
  const today = S.startOfDay(now);
  const days = conn.synced_through ? LATER_DAYS : FIRST_DAYS;
  const rows = [];
  let error = null;
  for (let i = days; i >= 1; i--) {
    const day = new Date(today.getTime() - i * 86400000);
    if (day.getTime() < EARLIEST) continue;
    const got = await dayInsights(fetchImpl, a.token, conn.account_id, day);
    if (got.error) { error = got.error; break; }
    rows.push(dayRow(conn, S.dayKey(day), got.values, now));
  }
  const count = await followers(fetchImpl, a.token, conn.account_id);
  if (count != null) rows.push({ connection_id: conn.id, day: S.dayKey(today), followers_total: count, updated_at: now.toISOString() });
  if (await S.saveDays(sc, rows)) return S.fail(sc, conn, 'Could not save the numbers from Threads. We will try again later.', now);
  const posts = error && !rows.length ? { posts: 0 } : await syncPosts(sc, conn, a.token, { fetchImpl, now });
  if (posts.error && !error) error = posts.error;
  await S.finish(sc, conn, {
    now, error, any: rows.length > 0 || posts.posts > 0, name: p.body.username ? '@' + p.body.username : null,
    through: rows.some(r => r.views !== undefined) ? S.dayKey(new Date(today.getTime() - 86400000)) : null,
    meta: { name: p.body.name || null, followers: count, posts: posts.posts, picture: S.safeUrl(p.body.threads_profile_picture_url), link: p.body.username ? 'https://www.threads.net/@' + encodeURIComponent(p.body.username) : null, history_from: conn.meta && conn.meta.history_from ? conn.meta.history_from : S.dayKey(new Date(today.getTime() - FIRST_DAYS * 86400000)) }
  });
  return { days: rows.length, posts: posts.posts, media: posts.posts, followers: count, error };
}

module.exports = { configured, authUrl, exchange, access, sync, dayInsights, dayRow, SCOPES, label: 'Threads' };
