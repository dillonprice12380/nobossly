// Kit (formerly ConvertKit) → an email channel's numbers, through Kit's sign-in
// (OAuth 2, API v4).
//
// Kit's OAuth has a single scope ("public") that covers the whole account, so
// there is no read-only option. NoBossly only sends GET requests with it: it
// never changes subscribers or sends a broadcast.
//
// Each read brings the active subscriber count, and the account's sent
// broadcasts with recipients, opens and clicks; the days they went out add up
// into the channel's reach and clicks.
//
// Access tokens expire and refresh with a refresh token.
// Needs NoBossly's Kit app (created in Kit's developer settings):
//   KIT_CLIENT_ID, KIT_CLIENT_SECRET
//   redirect URI  https://nobossly.com/app/channels/connect/kit/callback

const { call, form, channelRedirectUri: redirectUri } = require('./common');
const S = require('./social_common');
const E = require('./email_common');

const API = 'https://api.kit.com/v4';
const TOKEN_URLS = ['https://api.kit.com/v4/oauth/token', 'https://app.kit.com/oauth/token'];
const MAX_BROADCASTS = 100;

const clientId = () => process.env.KIT_CLIENT_ID || '';
const configured = () => !!(clientId() && process.env.KIT_CLIENT_SECRET);
const bearer = t => ({ Authorization: 'Bearer ' + t, Accept: 'application/json' });
const explain = (status, body) => {
  if (status === 0) return 'Kit did not answer. We will try again later.';
  if (status === 401) return 'Kit says NoBossly is not allowed in any more. Connect Kit again.';
  if (status === 429) return 'Kit asked us to slow down. We will try again later.';
  const d = body && body.errors && body.errors[0];
  return 'Kit did not answer properly (' + status + ').' + (d ? ' Kit said: ' + String(d).slice(0, 120) : ' We will try again later.');
};

function authUrl(state) {
  return 'https://app.kit.com/oauth/authorize?' + form({ client_id: clientId(), redirect_uri: redirectUri('kit'), response_type: 'code', state });
}

// Kit documents its token endpoint under both hosts; try the API host first.
async function tokenCall(fetchImpl, params) {
  let last = null;
  for (const url of TOKEN_URLS) {
    last = await call(fetchImpl, url, { method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json' }, body: JSON.stringify(Object.assign({ client_id: clientId(), client_secret: process.env.KIT_CLIENT_SECRET }, params)) });
    if (last.status !== 404) return last;
  }
  return last;
}

async function exchange(code, { fetchImpl = fetch, now = new Date() } = {}) {
  const t = await tokenCall(fetchImpl, { grant_type: 'authorization_code', code, redirect_uri: redirectUri('kit') });
  const b = t.body || {};
  if (t.status !== 200 || !b.access_token) return { error: 'Kit did not let NoBossly in. Try connecting again.' };
  const a = await call(fetchImpl, API + '/account', { headers: bearer(b.access_token) });
  const acct = a.body && (a.body.account || a.body);
  if (a.status !== 200 || !acct || !acct.id) return { error: explain(a.status, a.body) };
  return {
    accounts: [{
      account_id: String(acct.id), name: String(acct.name || (a.body.user && a.body.user.email) || 'Kit').slice(0, 100), token: S.packPair(b.access_token, b.refresh_token),
      expires: b.expires_in ? new Date(now.getTime() + Number(b.expires_in) * 1000) : null, meta: { link: 'https://app.kit.com/' }
    }]
  };
}

async function access(sc, conn, { fetchImpl = fetch, now = new Date() } = {}) {
  const pair = await S.readPair(sc, conn);
  if (!pair || !pair.access) return { error: 'The connection could not be read. Disconnect and connect Kit again.' };
  const exp = conn.token_expires_at ? new Date(conn.token_expires_at).getTime() : Infinity;
  if (exp - now.getTime() > 10 * 60000) return { token: pair.access };
  if (!pair.refresh) return { error: 'Kit access ran out. Connect Kit again.' };
  const r = await tokenCall(fetchImpl, { grant_type: 'refresh_token', refresh_token: pair.refresh });
  if (r.status !== 200 || !r.body || !r.body.access_token) return { error: 'Kit says NoBossly is not allowed in any more. Connect Kit again.' };
  const expires = r.body.expires_in ? new Date(now.getTime() + Number(r.body.expires_in) * 1000) : null;
  await S.savePair(sc, conn, r.body.access_token, r.body.refresh_token || pair.refresh, expires);
  return { token: r.body.access_token };
}

// Kit's stats objects have used a few field names; take whichever is there.
function statsOf(st, recipients) {
  const s = st || {};
  const rec = Number(s.recipients ?? recipients) || 0;
  const opens = s.emails_opened ?? s.open_count ?? s.opens ?? (s.open_rate != null && rec ? Math.round(Number(s.open_rate) / 100 * rec) : null);
  const clicks = s.total_clicks ?? s.click_count ?? s.clicks ?? (s.click_rate != null && rec ? Math.round(Number(s.click_rate) / 100 * rec) : null);
  return { recipients: s.recipients ?? recipients ?? null, opens, clicks };
}

async function sync(sc, conn, { fetchImpl = fetch, now = new Date() } = {}) {
  const a = await access(sc, conn, { fetchImpl, now });
  if (a.error) return S.fail(sc, conn, a.error, now);
  const subs = await call(fetchImpl, API + '/subscribers?' + form({ status: 'active', include_total_count: 'true', per_page: 1 }), { headers: bearer(a.token) });
  if (subs.status !== 200) return S.fail(sc, conn, explain(subs.status, subs.body), now);
  const followers = S.n(subs.body && subs.body.pagination && subs.body.pagination.total_count);
  const list = [];
  let after = null;
  while (list.length < MAX_BROADCASTS) {
    const r = await call(fetchImpl, API + '/broadcasts?' + form(after ? { per_page: 100, after } : { per_page: 100 }), { headers: bearer(a.token) });
    if (r.status !== 200 || !r.body || !Array.isArray(r.body.broadcasts)) break;
    list.push(...r.body.broadcasts);
    const p = r.body.pagination || {};
    if (!p.has_next_page || !p.end_cursor) break;
    after = p.end_cursor;
  }
  const sent = list.filter(b => b.id && (b.send_at || b.published_at) && new Date(b.send_at || b.published_at) <= now)
    .sort((x, y) => new Date(y.send_at || y.published_at) - new Date(x.send_at || x.published_at)).slice(0, MAX_BROADCASTS);
  const emails = [];
  for (const b of sent) {
    const s = await call(fetchImpl, API + '/broadcasts/' + encodeURIComponent(b.id) + '/stats', { headers: bearer(a.token) });
    const st = statsOf(s.status === 200 && s.body && s.body.broadcast ? s.body.broadcast.stats : null);
    emails.push({ id: b.id, sentAt: b.send_at || b.published_at, subject: b.subject, url: b.public_url || null, thumb: b.thumbnail_url || null, recipients: st.recipients, opens: st.opens, clicks: st.clicks, product: 'KIT' });
  }
  const today = S.dayKey(S.startOfDay(now));
  const rows = E.daysFromEmails(conn, emails, now);
  if (followers != null) rows.push({ connection_id: conn.id, day: today, followers_total: followers, updated_at: now.toISOString() });
  if (await S.saveDays(sc, rows)) return S.fail(sc, conn, 'Could not save the numbers from Kit. We will try again later.', now);
  const media = emails.map(e => E.emailRow(conn, e, now));
  let error = null;
  if (media.length && await S.saveMedia(sc, media)) error = 'Could not save your Kit broadcasts. We will try again later.';
  await S.finish(sc, conn, { now, error, any: true, through: today, meta: { followers, posts: emails.length } });
  return { days: rows.length, posts: emails.length, followers, error };
}

module.exports = { configured, authUrl, exchange, access, sync, statsOf, label: 'Kit' };
