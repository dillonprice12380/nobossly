// beehiiv → an email channel's numbers, through an API key the member pastes.
//
// beehiiv only offers sign-in (OAuth) to partners it registers by hand, so
// members create an API key in beehiiv (Settings → API) and paste it once.
// The key is kept in the Vault like any other token and NoBossly only sends
// GET requests with it.
//
// Each publication becomes its own connection, picked on the next screen.
// Each read brings active subscribers, and sent posts with email recipients,
// unique opens and clicks, plus web views; the days they went out add up
// into the channel's reach and clicks.
//
// Nothing to set up on NoBossly's side.

const { call, form } = require('./common');
const S = require('./social_common');
const E = require('./email_common');

const API = 'https://api.beehiiv.com/v2';
const MAX_POSTS = 200;

const configured = () => true;
const bearer = t => ({ Authorization: 'Bearer ' + t, Accept: 'application/json' });
const explain = (status, body) => {
  if (status === 0) return 'beehiiv did not answer. We will try again later.';
  if (status === 401 || status === 403) return 'beehiiv did not accept that API key. Make a new one in beehiiv under Settings → API and connect again.';
  if (status === 429) return 'beehiiv asked us to slow down. We will try again later.';
  const d = body && body.errors && body.errors[0] && (body.errors[0].message || body.errors[0]);
  return 'beehiiv did not answer properly (' + status + ').' + (d ? ' beehiiv said: ' + String(d).slice(0, 120) : ' We will try again later.');
};

// A pasted key looks like a long token with no spaces.
const keyLooksRight = k => /^[A-Za-z0-9_\-]{20,200}$/.test(String(k || '').trim());

async function fromKey(key, { fetchImpl = fetch } = {}) {
  const k = String(key || '').trim();
  if (!keyLooksRight(k)) return { error: 'That doesn\'t look like a beehiiv API key. Copy it again from beehiiv under Settings → API.' };
  const r = await call(fetchImpl, API + '/publications?' + form({ limit: 100, 'expand[]': 'stats' }), { headers: bearer(k) });
  if (r.status !== 200) return { error: explain(r.status, r.body) };
  const pubs = ((r.body && r.body.data) || []).filter(p => p.id);
  if (!pubs.length) return { error: 'That beehiiv key has no publications.' };
  return {
    accounts: pubs.map(p => ({
      account_id: String(p.id), name: String(p.name || 'beehiiv publication').slice(0, 100), token: k, expires: null,
      meta: { followers: S.n(p.stats && p.stats.active_subscriptions), link: 'https://app.beehiiv.com/' }
    }))
  };
}

async function sync(sc, conn, { fetchImpl = fetch, now = new Date() } = {}) {
  const { data: key } = await sc.rpc('channel_connection_secret', { p_id: conn.id });
  if (!key) return S.fail(sc, conn, 'The connection could not be read. Disconnect and connect beehiiv again.', now);
  const pub = encodeURIComponent(conn.account_id);
  const p = await call(fetchImpl, API + '/publications/' + pub + '?' + form({ 'expand[]': 'stats' }), { headers: bearer(key) });
  if (p.status !== 200 || !p.body || !p.body.data) return S.fail(sc, conn, explain(p.status, p.body), now);
  const st = p.body.data.stats || {};
  const followers = S.n(st.active_subscriptions);
  const posts = [];
  for (let page = 1; posts.length < MAX_POSTS && page <= 4; page++) {
    const r = await call(fetchImpl, API + '/publications/' + pub + '/posts?' + form({ status: 'confirmed', 'expand[]': 'stats', limit: 50, page, order_by: 'publish_date', direction: 'desc' }), { headers: bearer(key) });
    const data = r.status === 200 && r.body && r.body.data;
    if (!Array.isArray(data)) break;
    posts.push(...data);
    if (data.length < 50) break;
  }
  const emails = posts.filter(x => x.id && x.publish_date && x.publish_date * 1000 <= now.getTime()).map(x => {
    const em = (x.stats && x.stats.email) || {};
    return { id: x.id, sentAt: new Date(Number(x.publish_date) * 1000), subject: x.subject_line || x.title, url: x.web_url, thumb: x.thumbnail_url, recipients: em.recipients, opens: em.unique_opens ?? em.opens, clicks: em.unique_clicks ?? em.clicks, product: 'BEEHIIV' };
  });
  const today = S.dayKey(S.startOfDay(now));
  const rows = E.daysFromEmails(conn, emails, now);
  if (followers != null) rows.push({ connection_id: conn.id, day: today, followers_total: followers, updated_at: now.toISOString() });
  if (await S.saveDays(sc, rows)) return S.fail(sc, conn, 'Could not save the numbers from beehiiv. We will try again later.', now);
  const media = emails.map(e => E.emailRow(conn, e, now));
  let error = null;
  if (media.length && await S.saveMedia(sc, media)) error = 'Could not save your beehiiv posts. We will try again later.';
  await S.finish(sc, conn, { now, error, any: true, name: p.body.data.name, through: today, meta: { followers, posts: emails.length, open_rate: st.average_open_rate ?? null, click_rate: st.average_click_rate ?? null } });
  return { days: rows.length, posts: emails.length, followers, error };
}

module.exports = { configured, fromKey, sync, keyLooksRight, label: 'beehiiv', usesKey: true };
