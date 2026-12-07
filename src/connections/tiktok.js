// TikTok → a channel's numbers, read-only, through TikTok Login Kit and the
// Display API. Asks for four read scopes and refuses a token with any other:
//
//   user.info.basic    open id, display name, avatar
//   user.info.profile  username and profile link
//   user.info.stats    followers, following, total likes, video count
//   video.list         public videos with views, likes, comments and shares
//
// TikTok has no daily account insights for outside apps, so each read saves a
// snapshot (followers, total likes, videos) for the day, and every public
// video with its lifetime numbers. Windows are built from when videos went up.
//
// Access tokens last a day and refresh with a refresh token (a year).
// Needs NoBossly's TikTok app: TIKTOK_CLIENT_KEY, TIKTOK_CLIENT_SECRET.
//   redirect URI  https://nobossly.com/app/channels/connect/tiktok/callback

const { call, form, channelRedirectUri: redirectUri } = require('./common');
const S = require('./social_common');

const API = 'https://open.tiktokapis.com/v2';
const SCOPES = ['user.info.basic', 'user.info.profile', 'user.info.stats', 'video.list'];
const USER_FIELDS = 'open_id,union_id,display_name,avatar_url,username,profile_deep_link,follower_count,following_count,likes_count,video_count';
const VIDEO_FIELDS = 'id,create_time,title,video_description,share_url,cover_image_url,like_count,comment_count,share_count,view_count';
const MAX_VIDEOS = 1000;

const key = () => process.env.TIKTOK_CLIENT_KEY || '';
const configured = () => !!(key() && process.env.TIKTOK_CLIENT_SECRET);
const bearer = t => ({ Authorization: 'Bearer ' + t });
const explain = (status, body) => {
  const code = body && body.error && (body.error.code || body.error);
  if (status === 0) return 'TikTok did not answer. We will try again later.';
  if (status === 401 || code === 'access_token_invalid' || code === 'invalid_grant') return 'TikTok says NoBossly is not allowed in any more. Connect TikTok again.';
  if (code === 'scope_not_authorized') return 'TikTok needs permission to read your stats and videos. Connect TikTok again and leave those ticked.';
  if (status === 429 || code === 'rate_limit_exceeded') return 'TikTok asked us to slow down. We will try again shortly.';
  return 'TikTok did not answer properly (' + (status || 'no response') + '). We will try again later.';
};

function authUrl(state) {
  return 'https://www.tiktok.com/v2/auth/authorize/?' + form({ client_key: key(), scope: SCOPES.join(','), response_type: 'code', redirect_uri: redirectUri('tiktok'), state });
}

const tokenCall = (fetchImpl, params) => call(fetchImpl, API + '/oauth/token/', {
  method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'Cache-Control': 'no-cache' },
  body: form(Object.assign({ client_key: key(), client_secret: process.env.TIKTOK_CLIENT_SECRET }, params))
});

async function userInfo(fetchImpl, token) {
  return call(fetchImpl, API + '/user/info/?fields=' + USER_FIELDS, { headers: bearer(token) });
}

async function exchange(code, { fetchImpl = fetch, now = new Date() } = {}) {
  const t = await tokenCall(fetchImpl, { code, grant_type: 'authorization_code', redirect_uri: redirectUri('tiktok') });
  const b = t.body || {};
  if (t.status !== 200 || !b.access_token) return { error: 'TikTok did not let NoBossly in. Try connecting again.' };
  const granted = String(b.scope || '').split(/[,\s]+/).filter(Boolean);
  if (granted.some(s => !SCOPES.includes(s))) return { error: 'TikTok granted more access than NoBossly asked for, so nothing was saved. Try connecting again.' };
  if (!granted.includes('video.list') || !granted.includes('user.info.stats')) return { error: 'NoBossly needs permission to read your stats and videos. Connect again and leave those ticked.' };
  const u = await userInfo(fetchImpl, b.access_token);
  const user = u.body && u.body.data && u.body.data.user;
  if (u.status !== 200 || !user || !(user.open_id || b.open_id)) return { error: explain(u.status, u.body) };
  return {
    accounts: [{
      account_id: String(user.open_id || b.open_id), name: user.username ? '@' + user.username : (user.display_name || 'TikTok'),
      token: S.packPair(b.access_token, b.refresh_token), expires: new Date(now.getTime() + (Number(b.expires_in) || 86400) * 1000),
      meta: { name: user.display_name || null, followers: S.n(user.follower_count), picture: S.safeUrl(user.avatar_url), refresh_until: b.refresh_expires_in ? new Date(now.getTime() + Number(b.refresh_expires_in) * 1000).toISOString() : null }
    }]
  };
}

// A fresh access token, refreshing when the old one has under an hour left.
async function access(sc, conn, { fetchImpl = fetch, now = new Date() } = {}) {
  const pair = await S.readPair(sc, conn);
  if (!pair || !pair.access) return { error: 'The connection could not be read. Disconnect and connect TikTok again.' };
  const exp = conn.token_expires_at ? new Date(conn.token_expires_at).getTime() : 0;
  if (exp - now.getTime() > 3600000) return { token: pair.access };
  if (!pair.refresh) return { error: 'TikTok says NoBossly is not allowed in any more. Connect TikTok again.' };
  const r = await tokenCall(fetchImpl, { grant_type: 'refresh_token', refresh_token: pair.refresh });
  if (r.status !== 200 || !r.body || !r.body.access_token) return { error: explain(r.status === 200 ? 401 : r.status, r.body) };
  const expires = new Date(now.getTime() + (Number(r.body.expires_in) || 86400) * 1000);
  await S.savePair(sc, conn, r.body.access_token, r.body.refresh_token || pair.refresh, expires);
  return { token: r.body.access_token };
}

async function sync(sc, conn, { fetchImpl = fetch, now = new Date() } = {}) {
  const a = await access(sc, conn, { fetchImpl, now });
  if (a.error) return S.fail(sc, conn, a.error, now);
  const u = await userInfo(fetchImpl, a.token);
  const user = u.body && u.body.data && u.body.data.user;
  if (u.status !== 200 || !user) return S.fail(sc, conn, explain(u.status, u.body), now);
  const today = S.dayKey(S.startOfDay(now));
  const snap = { connection_id: conn.id, day: today, followers_total: S.n(user.follower_count), likes_total: S.n(user.likes_count), posts_total: S.n(user.video_count), updated_at: now.toISOString() };
  if (await S.saveDays(sc, [snap])) return S.fail(sc, conn, 'Could not save the numbers from TikTok. We will try again later.', now);
  const videos = [];
  let cursor = null, error = null;
  for (let page = 0; page < 60 && videos.length < MAX_VIDEOS; page++) {
    const r = await call(fetchImpl, API + '/video/list/?fields=' + VIDEO_FIELDS, {
      method: 'POST', headers: Object.assign({ 'Content-Type': 'application/json' }, bearer(a.token)), body: JSON.stringify(cursor ? { max_count: 20, cursor } : { max_count: 20 })
    });
    const d = r.body && r.body.data;
    if (r.status !== 200 || !d || !Array.isArray(d.videos)) { if (!videos.length) error = explain(r.status, r.body); break; }
    videos.push(...d.videos);
    if (!d.has_more || d.cursor == null) break;
    cursor = d.cursor;
  }
  const rows = videos.filter(v => v.id && v.create_time).map(v => ({
    connection_id: conn.id, media_id: String(v.id).slice(0, 64), posted_at: new Date(Number(v.create_time) * 1000).toISOString(), media_type: 'VIDEO', product_type: 'TIKTOK',
    permalink: S.safeUrl(v.share_url, /^https:\/\/(www\.|vm\.)?tiktok\.com\//), caption: S.snippet(v.title || v.video_description), thumb_url: S.safeUrl(v.cover_image_url),
    likes: S.n(v.like_count), comments: S.n(v.comment_count), shares: S.n(v.share_count), views: S.n(v.view_count),
    interactions: (Number(v.like_count) || 0) + (Number(v.comment_count) || 0) + (Number(v.share_count) || 0), insights_at: now.toISOString(), updated_at: now.toISOString()
  }));
  if (rows.length && await S.saveMedia(sc, rows)) error = 'Could not save your TikTok videos. We will try again later.';
  const name = user.username ? '@' + user.username : (user.display_name || null);
  await S.finish(sc, conn, {
    now, error, any: true, name, through: today,
    meta: { name: user.display_name || null, followers: S.n(user.follower_count), following: S.n(user.following_count), likes_total: S.n(user.likes_count), posts: S.n(user.video_count), picture: S.safeUrl(user.avatar_url), link: S.safeUrl(user.profile_deep_link) }
  });
  return { days: 1, posts: rows.length, media: rows.length, followers: S.n(user.follower_count), error };
}

// Tells TikTok to forget NoBossly's access (used on disconnect).
async function revoke(sc, conn, { fetchImpl = fetch } = {}) {
  const pair = await S.readPair(sc, conn).catch(() => null);
  if (!pair || !pair.access) return;
  await call(fetchImpl, API + '/oauth/revoke/', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: form({ client_key: key(), client_secret: process.env.TIKTOK_CLIENT_SECRET, token: pair.access }) });
}

module.exports = { configured, authUrl, exchange, access, sync, revoke, SCOPES, label: 'TikTok' };
