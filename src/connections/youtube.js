// YouTube → a channel's numbers, read-only, through Google sign-in.
// Asks for two read-only scopes and refuses a token with any other YouTube access:
//
//   youtube.readonly       the channel, its subscriber count and its videos
//   yt-analytics.readonly  YouTube Analytics: daily views, likes, comments,
//                          shares, subscribers gained and lost
//
// Google's account screen lets the member pick which channel (or Brand
// Account) to share; NoBossly reads that one. Both APIs are free within
// Google's daily quota.
//
// Needs a Google Cloud OAuth client (Web application) with the YouTube Data
// API v3 and YouTube Analytics API switched on:
//   YOUTUBE_CLIENT_ID, YOUTUBE_CLIENT_SECRET
//   redirect URI  https://nobossly.com/app/channels/connect/youtube/callback

const { call, form, channelRedirectUri: redirectUri } = require('./common');
const S = require('./social_common');

const SCOPE_URLS = ['https://www.googleapis.com/auth/youtube.readonly', 'https://www.googleapis.com/auth/yt-analytics.readonly'];
// Google may add these identity scopes on its own; anything else is refused.
const ALLOWED = new Set(SCOPE_URLS.concat(['openid', 'email', 'profile', 'https://www.googleapis.com/auth/userinfo.email', 'https://www.googleapis.com/auth/userinfo.profile']));
const DATA = 'https://www.googleapis.com/youtube/v3';
const ANALYTICS = 'https://youtubeanalytics.googleapis.com/v2/reports';
const DAY_METRICS = ['views', 'likes', 'comments', 'shares', 'subscribersGained', 'subscribersLost', 'estimatedMinutesWatched'];
const HISTORY_DAYS = 365, MAX_VIDEOS = 500;

const clientId = () => process.env.YOUTUBE_CLIENT_ID || '';
const configured = () => !!(clientId() && process.env.YOUTUBE_CLIENT_SECRET);
const bearer = t => ({ Authorization: 'Bearer ' + t });
const explain = (status, body) => {
  const e = body && body.error, reason = e && e.errors && e.errors[0] && e.errors[0].reason;
  if (status === 0) return 'YouTube did not answer. We will try again later.';
  if (status === 401) return 'Google says NoBossly is not allowed in any more. Connect YouTube again.';
  if (reason === 'quotaExceeded' || reason === 'rateLimitExceeded' || status === 429) return 'YouTube asked us to slow down. We will try again later.';
  if (status === 403) return 'YouTube would not share these numbers.' + (e && e.message ? ' YouTube said: ' + String(e.message).replace(/<[^>]+>/g, '').slice(0, 140) : '');
  return 'YouTube did not answer properly (' + status + ').' + (e && e.message ? ' YouTube said: ' + String(e.message).replace(/<[^>]+>/g, '').slice(0, 140) : ' We will try again later.');
};

function authUrl(state) {
  return 'https://accounts.google.com/o/oauth2/v2/auth?' + form({
    client_id: clientId(), redirect_uri: redirectUri('youtube'), response_type: 'code', scope: SCOPE_URLS.join(' '),
    access_type: 'offline', prompt: 'consent select_account', include_granted_scopes: 'false', state
  });
}

const tokenCall = (fetchImpl, params) => call(fetchImpl, 'https://oauth2.googleapis.com/token', {
  method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
  body: form(Object.assign({ client_id: clientId(), client_secret: process.env.YOUTUBE_CLIENT_SECRET }, params))
});

const myChannel = (fetchImpl, token) => call(fetchImpl, DATA + '/channels?part=snippet,statistics,contentDetails&mine=true', { headers: bearer(token) });

function channelMeta(ch) {
  const st = ch.statistics || {}, sn = ch.snippet || {};
  const pic = sn.thumbnails && (sn.thumbnails.medium || sn.thumbnails.default);
  return {
    name: sn.title || null, followers: st.hiddenSubscriberCount ? null : S.n(st.subscriberCount), posts: S.n(st.videoCount), views_total: S.n(st.viewCount),
    picture: S.safeUrl(pic && pic.url), link: sn.customUrl ? 'https://www.youtube.com/' + encodeURIComponent(sn.customUrl).replace(/%40/g, '@') : 'https://www.youtube.com/channel/' + encodeURIComponent(ch.id),
    uploads: ch.contentDetails && ch.contentDetails.relatedPlaylists && ch.contentDetails.relatedPlaylists.uploads || null
  };
}

async function exchange(code, { fetchImpl = fetch, now = new Date() } = {}) {
  const t = await tokenCall(fetchImpl, { grant_type: 'authorization_code', code, redirect_uri: redirectUri('youtube') });
  const b = t.body || {};
  if (t.status !== 200 || !b.access_token) return { error: 'Google did not let NoBossly in. Try connecting again.' };
  const granted = String(b.scope || '').split(/\s+/).filter(Boolean);
  if (granted.some(s => !ALLOWED.has(s))) return { error: 'Google granted more access than NoBossly asked for, so nothing was saved. Try connecting again.' };
  if (!SCOPE_URLS.every(s => granted.includes(s))) return { error: 'NoBossly needs both YouTube permissions (your channel and its analytics). Connect again and tick both boxes.' };
  if (!b.refresh_token) return { error: 'Google did not give NoBossly lasting access. Connect again.' };
  const c = await myChannel(fetchImpl, b.access_token);
  const ch = c.body && c.body.items && c.body.items[0];
  if (c.status !== 200) return { error: explain(c.status, c.body) };
  if (!ch) return { error: 'That Google account has no YouTube channel. Connect again and pick the account (or Brand Account) that owns your channel.' };
  return {
    accounts: [{
      account_id: String(ch.id), name: (ch.snippet && ch.snippet.title) || 'YouTube channel', token: S.packPair(b.access_token, b.refresh_token),
      expires: new Date(now.getTime() + (Number(b.expires_in) || 3600) * 1000), meta: channelMeta(ch)
    }]
  };
}

// Google access tokens last an hour; the refresh token keeps working until revoked.
async function access(sc, conn, { fetchImpl = fetch, now = new Date() } = {}) {
  const pair = await S.readPair(sc, conn);
  if (!pair || !pair.access) return { error: 'The connection could not be read. Disconnect and connect YouTube again.' };
  const exp = conn.token_expires_at ? new Date(conn.token_expires_at).getTime() : 0;
  if (exp - now.getTime() > 5 * 60000) return { token: pair.access };
  if (!pair.refresh) return { error: 'Google says NoBossly is not allowed in any more. Connect YouTube again.' };
  const r = await tokenCall(fetchImpl, { grant_type: 'refresh_token', refresh_token: pair.refresh });
  if (r.status !== 200 || !r.body || !r.body.access_token) return { error: 'Google says NoBossly is not allowed in any more. Connect YouTube again.' };
  const expires = new Date(now.getTime() + (Number(r.body.expires_in) || 3600) * 1000);
  await S.savePair(sc, conn, r.body.access_token, r.body.refresh_token || pair.refresh, expires);
  return { token: r.body.access_token };
}

// Daily channel numbers from YouTube Analytics, as rows keyed by day.
async function dailyReport(fetchImpl, token, from, to) {
  const q = { ids: 'channel==MINE', startDate: S.dayKey(from), endDate: S.dayKey(to), metrics: DAY_METRICS.join(','), dimensions: 'day', sort: 'day' };
  const r = await call(fetchImpl, ANALYTICS + '?' + form(q), { headers: bearer(token) });
  if (r.status !== 200 || !r.body) return { error: explain(r.status, r.body), byDay: {} };
  const cols = (r.body.columnHeaders || []).map(h => h.name);
  const byDay = {};
  (r.body.rows || []).forEach(row => { const o = {}; cols.forEach((c, i) => { o[c] = row[i]; }); if (o.day) byDay[o.day] = o; });
  return { byDay };
}

function videoRow(conn, v, now) {
  const st = v.statistics || {}, sn = v.snippet || {};
  const th = sn.thumbnails && (sn.thumbnails.medium || sn.thumbnails.default);
  return {
    connection_id: conn.id, media_id: String(v.id).slice(0, 64), posted_at: new Date(sn.publishedAt).toISOString(), media_type: 'VIDEO', product_type: 'YOUTUBE',
    permalink: 'https://www.youtube.com/watch?v=' + encodeURIComponent(v.id), caption: S.snippet(sn.title), thumb_url: S.safeUrl(th && th.url, /^https:\/\/i\d?\.ytimg\.com\//),
    views: S.n(st.viewCount), likes: S.n(st.likeCount), comments: S.n(st.commentCount),
    interactions: (Number(st.likeCount) || 0) + (Number(st.commentCount) || 0), insights_at: now.toISOString(), updated_at: now.toISOString()
  };
}

async function syncVideos(sc, conn, token, uploads, { fetchImpl = fetch, now = new Date() } = {}) {
  if (!uploads) return { videos: 0 };
  const ids = [];
  let page = null;
  while (ids.length < MAX_VIDEOS) {
    const q = { part: 'contentDetails', playlistId: uploads, maxResults: 50 };
    if (page) q.pageToken = page;
    const r = await call(fetchImpl, DATA + '/playlistItems?' + form(q), { headers: bearer(token) });
    if (r.status === 404) break; // a channel with no uploads has no playlist yet
    if (r.status !== 200 || !r.body) return { videos: 0, error: explain(r.status, r.body) };
    (r.body.items || []).forEach(it => { if (it.contentDetails && it.contentDetails.videoId) ids.push(it.contentDetails.videoId); });
    page = r.body.nextPageToken;
    if (!page) break;
  }
  const rows = [];
  for (let i = 0; i < ids.length; i += 50) {
    const r = await call(fetchImpl, DATA + '/videos?' + form({ part: 'snippet,statistics', id: ids.slice(i, i + 50).join(',') }), { headers: bearer(token) });
    if (r.status !== 200 || !r.body) break;
    (r.body.items || []).forEach(v => { if (v.id && v.snippet && v.snippet.publishedAt) rows.push(videoRow(conn, v, now)); });
  }
  if (rows.length && await S.saveMedia(sc, rows)) return { videos: rows.length, error: 'Could not save your YouTube videos. We will try again later.' };
  return { videos: rows.length };
}

async function sync(sc, conn, { fetchImpl = fetch, now = new Date() } = {}) {
  const a = await access(sc, conn, { fetchImpl, now });
  if (a.error) return S.fail(sc, conn, a.error, now);
  const c = await myChannel(fetchImpl, a.token);
  const ch = c.body && c.body.items && c.body.items[0];
  if (c.status !== 200 || !ch) return S.fail(sc, conn, c.status === 200 ? 'YouTube no longer shows this channel. Connect YouTube again.' : explain(c.status, c.body), now);
  const meta = channelMeta(ch);
  const today = S.startOfDay(now);
  const from = conn.synced_through ? new Date(Math.max(new Date(conn.synced_through + 'T00:00:00Z').getTime() - 3 * 86400000, today.getTime() - HISTORY_DAYS * 86400000)) : new Date(today.getTime() - HISTORY_DAYS * 86400000);
  const rep = await dailyReport(fetchImpl, a.token, from, new Date(today.getTime() - 86400000));
  const rows = Object.keys(rep.byDay).map(d => {
    const o = rep.byDay[d];
    return {
      connection_id: conn.id, day: d, views: S.n(o.views), likes: S.n(o.likes), comments: S.n(o.comments), shares: S.n(o.shares),
      interactions: (Number(o.likes) || 0) + (Number(o.comments) || 0) + (Number(o.shares) || 0), updated_at: now.toISOString()
    };
  });
  // Subscribers at the end of each day, worked back from today's count with the
  // daily gains and losses, so follower change works for any period.
  if (meta.followers != null) {
    let running = meta.followers;
    rows.sort((x, y) => (x.day < y.day ? 1 : -1)).forEach(r => {
      r.followers_total = Math.max(0, running);
      const o = rep.byDay[r.day];
      running -= (Number(o.subscribersGained) || 0) - (Number(o.subscribersLost) || 0);
    });
    rows.push({ connection_id: conn.id, day: S.dayKey(today), followers_total: meta.followers, posts_total: meta.posts, updated_at: now.toISOString() });
  }
  if (await S.saveDays(sc, rows)) return S.fail(sc, conn, 'Could not save the numbers from YouTube. We will try again later.', now);
  const vids = await syncVideos(sc, conn, a.token, meta.uploads, { fetchImpl, now });
  const gained = Object.values(rep.byDay).reduce((s, o) => s + (Number(o.subscribersGained) || 0) - (Number(o.subscribersLost) || 0), 0);
  const minutes = Object.values(rep.byDay).reduce((s, o) => s + (Number(o.estimatedMinutesWatched) || 0), 0);
  const error = rep.error || vids.error || null;
  await S.finish(sc, conn, {
    now, error, any: rows.length > 0 || vids.videos > 0, name: meta.name, through: Object.keys(rep.byDay).length ? S.dayKey(new Date(today.getTime() - 86400000)) : null,
    meta: Object.assign({}, meta, { history_from: S.dayKey(new Date(today.getTime() - HISTORY_DAYS * 86400000)), read_window: { from: S.dayKey(from), subscribers_net: gained, minutes_watched: minutes } })
  });
  return { days: rows.length, posts: vids.videos, media: vids.videos, followers: meta.followers, error };
}

async function revoke(sc, conn, { fetchImpl = fetch } = {}) {
  const pair = await S.readPair(sc, conn).catch(() => null);
  if (!pair) return;
  await call(fetchImpl, 'https://oauth2.googleapis.com/revoke', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: form({ token: pair.refresh || pair.access }) });
}

module.exports = { configured, authUrl, exchange, access, sync, revoke, dailyReport, videoRow, channelMeta, SCOPE_URLS, label: 'YouTube' };
