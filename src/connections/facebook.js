// Facebook Pages → a channel's numbers, read-only, through Facebook Login.
// Asks for three permissions and refuses a token with anything that could post:
//
//   pages_show_list        which Pages the member manages
//   pages_read_engagement  the Page's posts, with reactions, comments and shares
//   pages_read_user_content  needed by Facebook to list a Page's posts
//   read_insights          the Page's daily views, engagement and follows
//
// Each Page the member picks becomes its own connection. Page tokens made from
// a long-lived user token don't expire unless the member removes NoBossly.
//
// Needs NoBossly's Meta app (the same app as Instagram, with Facebook Login for
// Business added): FACEBOOK_APP_ID, FACEBOOK_APP_SECRET, and optionally
// FACEBOOK_LOGIN_CONFIG_ID (a Facebook Login for Business configuration).
//   redirect URI  https://nobossly.com/app/channels/connect/facebook/callback

const { call, form, channelRedirectUri: redirectUri } = require('./common');
const S = require('./social_common');

const GRAPH = 'https://graph.facebook.com';
const VERSION = 'v25.0';
const SCOPES = ['pages_show_list', 'pages_read_engagement', 'pages_read_user_content', 'read_insights'];
const ALLOWED = new Set(SCOPES.concat(['public_profile', 'business_management']));
const DAY_METRICS = ['page_media_view', 'page_total_media_view_unique', 'page_post_engagements', 'page_daily_follows_unique'];
const POST_METRICS = ['post_media_view', 'post_total_media_view_unique', 'post_clicks'];
const HISTORY_DAYS = 90, MAX_POSTS = 1000, POST_INSIGHTS_PER_READ = 100;

const appId = () => process.env.FACEBOOK_APP_ID || '';
const configured = () => !!(appId() && process.env.FACEBOOK_APP_SECRET);
const g = (path, params) => GRAPH + '/' + VERSION + path + '?' + form(params);
const explain = (status, body) => {
  const e = body && body.error;
  if (status === 0) return 'Facebook did not answer. We will try again later.';
  if (e && (e.code === 190 || e.code === 102)) return 'Facebook says NoBossly is not allowed in any more. Connect Facebook again.';
  if (e && (e.code === 4 || e.code === 17 || e.code === 32 || e.code === 613)) return 'Facebook asked us to slow down. We will try again shortly.';
  if (e && (e.error_subcode === 2874008 || /at least 100/i.test(e.message || ''))) return 'Facebook only shares insights for Pages with at least 100 likes or follows. Posts still come through.';
  const said = e && e.message ? ' Facebook said: ' + String(e.message).replace(/\s+/g, ' ').slice(0, 140) : '';
  if (e && e.code === 10) return 'Facebook would not share part of this Page\'s numbers.' + said;
  return 'Facebook did not answer properly (' + (status || 'no response') + ').' + (said || ' We will try again later.');
};

function authUrl(state) {
  const p = { client_id: appId(), redirect_uri: redirectUri('facebook'), state, response_type: 'code' };
  if (process.env.FACEBOOK_LOGIN_CONFIG_ID) p.config_id = process.env.FACEBOOK_LOGIN_CONFIG_ID;
  else p.scope = SCOPES.join(',');
  // Always show the screen where the member ticks which Pages NoBossly may read.
  p.auth_type = 'rerequest';
  return 'https://www.facebook.com/' + VERSION + '/dialog/oauth?' + form(p);
}

async function exchange(code, { fetchImpl = fetch } = {}) {
  const t = await call(fetchImpl, g('/oauth/access_token', { client_id: appId(), client_secret: process.env.FACEBOOK_APP_SECRET, redirect_uri: redirectUri('facebook'), code }));
  if (t.status !== 200 || !t.body || !t.body.access_token) return { error: 'Facebook did not let NoBossly in. Try connecting again.' };
  const l = await call(fetchImpl, g('/oauth/access_token', { grant_type: 'fb_exchange_token', client_id: appId(), client_secret: process.env.FACEBOOK_APP_SECRET, fb_exchange_token: t.body.access_token }));
  const userToken = (l.status === 200 && l.body && l.body.access_token) || t.body.access_token;
  const perms = await call(fetchImpl, g('/me/permissions', { access_token: userToken }));
  const granted = ((perms.body && perms.body.data) || []).filter(p => p.status === 'granted').map(p => p.permission);
  if (granted.some(p => !ALLOWED.has(p))) return { error: 'Facebook granted more access than NoBossly asked for, so nothing was saved. Try connecting again.' };
  if (!granted.includes('read_insights') || !granted.includes('pages_read_engagement')) return { error: 'NoBossly needs permission to read your Page\'s posts and insights. Connect again and leave those ticked.' };
  const me = await call(fetchImpl, g('/me', { fields: 'id,name', access_token: userToken }));
  const pages = await call(fetchImpl, g('/me/accounts', { fields: 'id,name,access_token,followers_count,fan_count,picture{url},tasks,link', limit: 100, access_token: userToken }));
  const list = ((pages.body && pages.body.data) || []).filter(p => p.id && p.access_token);
  if (!list.length) return { error: 'No Facebook Pages came through. Connect again and pick the Page (or Pages) you want NoBossly to read.' };
  return {
    accounts: list.map(p => ({
      account_id: String(p.id), name: p.name || 'Facebook Page', token: p.access_token, expires: null,
      meta: { fb_user: me.body && me.body.id ? String(me.body.id) : null, followers: S.n(p.followers_count != null ? p.followers_count : p.fan_count), picture: S.safeUrl(p.picture && p.picture.data && p.picture.data.url), link: S.safeUrl(p.link) }
    }))
  };
}

// The Page's daily metrics between two days, metric by metric if the group fails.
async function dailyInsights(fetchImpl, token, pageId, from, to, skip) {
  const ask = metrics => call(fetchImpl, g('/' + encodeURIComponent(pageId) + '/insights', { metric: metrics.join(','), period: 'day', since: Math.floor(from.getTime() / 1000), until: Math.floor(to.getTime() / 1000), access_token: token }));
  const byDay = {};
  const read = body => ((body && body.data) || []).forEach(m => (m.values || []).forEach(v => {
    if (!v.end_time) return;
    const day = S.dayKey(new Date(new Date(v.end_time).getTime() - 86400000));
    (byDay[day] = byDay[day] || {})[m.name] = typeof v.value === 'object' && v.value ? Object.values(v.value).reduce((s, x) => s + (Number(x) || 0), 0) : Number(v.value);
  }));
  const want = DAY_METRICS.filter(m => !skip.has(m));
  if (!want.length) return { byDay };
  const r = await ask(want);
  if (r.status === 200) { read(r.body); return { byDay }; }
  if (r.status !== 400) return { error: explain(r.status, r.body), byDay };
  for (const m of want) {
    const one = await ask([m]);
    if (one.status === 200) read(one.body);
    else if (one.status === 400 && !(one.body && one.body.error && one.body.error.code === 190)) skip.add(m);
    else return { error: explain(one.status, one.body), byDay };
  }
  return { byDay };
}

async function sync(sc, conn, { fetchImpl = fetch, now = new Date() } = {}) {
  const { data: token } = await sc.rpc('channel_connection_secret', { p_id: conn.id });
  if (!token) return S.fail(sc, conn, 'The connection could not be read. Disconnect and connect Facebook again.', now);
  const id = conn.account_id;
  const page = await call(fetchImpl, g('/' + encodeURIComponent(id), { fields: 'name,followers_count,fan_count,picture{url},link', access_token: token }));
  if (page.status !== 200 || !page.body) return S.fail(sc, conn, explain(page.status, page.body), now);
  const today = S.startOfDay(now);
  const from = conn.synced_through ? new Date(Math.max(new Date(conn.synced_through + 'T00:00:00Z').getTime() - 3 * 86400000, today.getTime() - HISTORY_DAYS * 86400000)) : new Date(today.getTime() - HISTORY_DAYS * 86400000);
  const skip = new Set();
  let error = null;
  const byDay = {};
  // Insights take at most about 90 days per request.
  for (let a = new Date(from); a < today; a = new Date(a.getTime() + 90 * 86400000)) {
    const b = new Date(Math.min(a.getTime() + 90 * 86400000, today.getTime()));
    const got = await dailyInsights(fetchImpl, token, id, a, b, skip);
    Object.assign(byDay, got.byDay);
    if (got.error) { error = got.error; break; }
  }
  const rows = Object.keys(byDay).filter(d => d >= S.dayKey(from) && d < S.dayKey(today)).map(d => ({
    connection_id: conn.id, day: d, views: S.n(byDay[d].page_media_view), interactions: S.n(byDay[d].page_post_engagements),
    reach: S.n(byDay[d].page_total_media_view_unique), updated_at: now.toISOString()
  }));
  const followers = S.n(page.body.followers_count != null ? page.body.followers_count : page.body.fan_count);
  if (followers != null) rows.push({ connection_id: conn.id, day: S.dayKey(today), followers_total: followers, updated_at: now.toISOString() });
  if (await S.saveDays(sc, rows)) return S.fail(sc, conn, 'Could not save the numbers from Facebook. We will try again later.', now);
  const posts = error ? { posts: 0 } : await syncPosts(sc, conn, token, { fetchImpl, now });
  if (posts.error) error = posts.error;
  await S.finish(sc, conn, {
    now, error, any: rows.length > 0, name: page.body.name, through: rows.length ? S.dayKey(new Date(today.getTime() - 86400000)) : null,
    meta: { followers, picture: S.safeUrl(page.body.picture && page.body.picture.data && page.body.picture.data.url), link: S.safeUrl(page.body.link), posts: posts.posts, history_from: S.dayKey(new Date(today.getTime() - HISTORY_DAYS * 86400000)) }
  });
  return { days: rows.length, posts: posts.posts || 0, media: posts.posts, followers, error };
}

async function syncPosts(sc, conn, token, { fetchImpl = fetch, now = new Date() } = {}) {
  const list = [];
  let url = g('/' + encodeURIComponent(conn.account_id) + '/posts', { fields: 'id,created_time,permalink_url,message,full_picture,shares,reactions.summary(total_count).limit(0),comments.summary(total_count).limit(0)', limit: 100, access_token: token });
  while (url && list.length < MAX_POSTS) {
    const r = await call(fetchImpl, url);
    if (r.status !== 200 || !r.body || !Array.isArray(r.body.data)) return { posts: list.length, error: list.length ? null : explain(r.status, r.body) };
    list.push(...r.body.data);
    url = r.body.paging && r.body.paging.next && /^https:\/\/graph\.facebook\.com\//.test(r.body.paging.next) ? r.body.paging.next : null;
  }
  const rows = list.filter(p => p.id && p.created_time).map(p => ({
    connection_id: conn.id, media_id: String(p.id).slice(0, 64), posted_at: new Date(p.created_time).toISOString(), media_type: 'POST', product_type: 'FACEBOOK',
    permalink: S.safeUrl(p.permalink_url, /^https:\/\/(www\.)?facebook\.com\//), caption: S.snippet(p.message), thumb_url: S.safeUrl(p.full_picture),
    likes: S.n(p.reactions && p.reactions.summary && p.reactions.summary.total_count), comments: S.n(p.comments && p.comments.summary && p.comments.summary.total_count),
    shares: S.n(p.shares ? p.shares.count : 0), updated_at: now.toISOString()
  }));
  if (await S.saveMedia(sc, rows)) return { posts: rows.length, error: 'Could not save your Facebook posts. We will try again later.' };
  const recent = now.getTime() - 60 * 86400000;
  const skip = new Set();
  for (const p of rows.filter(r => new Date(r.posted_at).getTime() > recent).slice(0, POST_INSIGHTS_PER_READ)) {
    const want = POST_METRICS.filter(m => !skip.has(m));
    if (!want.length) break;
    let r = await call(fetchImpl, g('/' + encodeURIComponent(p.media_id) + '/insights', { metric: want.join(','), access_token: token }));
    const vals = {};
    const read = body => ((body && body.data) || []).forEach(m => { const v = m.values && m.values[0] ? Number(m.values[0].value) : null; if (v != null && isFinite(v)) vals[m.name] = v; });
    if (r.status === 200) read(r.body);
    else if (r.status === 400) for (const m of want) { const one = await call(fetchImpl, g('/' + encodeURIComponent(p.media_id) + '/insights', { metric: m, access_token: token })); if (one.status === 200) read(one.body); else skip.add(m); }
    else break;
    await sc.from('channel_media').update({ views: S.n(vals.post_media_view), reach: S.n(vals.post_total_media_view_unique), interactions: S.n(vals.post_clicks), insights_at: now.toISOString() }).eq('connection_id', conn.id).eq('media_id', p.media_id);
  }
  return { posts: rows.length };
}

module.exports = { configured, authUrl, exchange, sync, dailyInsights, SCOPES, DAY_METRICS, label: 'Facebook Page' };
