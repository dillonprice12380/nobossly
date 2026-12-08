// Mailchimp → an email channel's numbers, through Mailchimp's sign-in (OAuth 2).
//
// Mailchimp's OAuth has no read-only option: a token can do what the member
// can do. NoBossly only ever sends GET requests with it, reads, and never
// changes an audience or sends anything.
//
// Each audience (list) becomes its own connection, picked on the next screen.
// Each read brings the audience's daily activity for up to 180 days (emails
// sent, unique opens, clicks, sign-ups and unsubscribes), its subscriber
// count, and its sent campaigns with recipients, opens and clicks.
//
// Tokens don't expire. Needs NoBossly's registered Mailchimp app:
//   MAILCHIMP_CLIENT_ID, MAILCHIMP_CLIENT_SECRET
//   redirect URI  https://nobossly.com/app/channels/connect/mailchimp/callback

const { call, form, channelRedirectUri: redirectUri } = require('./common');
const S = require('./social_common');
const E = require('./email_common');

const clientId = () => process.env.MAILCHIMP_CLIENT_ID || '';
const configured = () => !!(clientId() && process.env.MAILCHIMP_CLIENT_SECRET);
const bearer = t => ({ Authorization: 'Bearer ' + t });
const MAX_CAMPAIGNS = 300;
const explain = (status, body) => {
  if (status === 0) return 'Mailchimp did not answer. We will try again later.';
  if (status === 401) return 'Mailchimp says NoBossly is not allowed in any more. Connect Mailchimp again.';
  if (status === 429) return 'Mailchimp asked us to slow down. We will try again later.';
  const d = body && (body.detail || body.title);
  return 'Mailchimp did not answer properly (' + status + ').' + (d ? ' Mailchimp said: ' + String(d).slice(0, 120) : ' We will try again later.');
};

function authUrl(state) {
  return 'https://login.mailchimp.com/oauth2/authorize?' + form({ response_type: 'code', client_id: clientId(), redirect_uri: redirectUri('mailchimp'), state });
}

// Mailchimp keeps each account on a data center; the API lives at https://<dc>.api.mailchimp.com/3.0
const apiBase = dc => 'https://' + String(dc).replace(/[^a-z0-9]/gi, '') + '.api.mailchimp.com/3.0';

async function exchange(code, { fetchImpl = fetch } = {}) {
  const t = await call(fetchImpl, 'https://login.mailchimp.com/oauth2/token', {
    method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: form({ grant_type: 'authorization_code', client_id: clientId(), client_secret: process.env.MAILCHIMP_CLIENT_SECRET, redirect_uri: redirectUri('mailchimp'), code })
  });
  if (t.status !== 200 || !t.body || !t.body.access_token) return { error: 'Mailchimp did not let NoBossly in. Try connecting again.' };
  const token = t.body.access_token;
  const m = await call(fetchImpl, 'https://login.mailchimp.com/oauth2/metadata', { headers: { Authorization: 'OAuth ' + token } });
  const dc = m.body && m.body.dc;
  if (m.status !== 200 || !dc) return { error: 'Mailchimp did not say which account this is. Try connecting again.' };
  const l = await call(fetchImpl, apiBase(dc) + '/lists?' + form({ count: 100, fields: 'lists.id,lists.name,lists.stats.member_count' }), { headers: bearer(token) });
  if (l.status !== 200) return { error: explain(l.status, l.body) };
  const lists = ((l.body && l.body.lists) || []).filter(x => x.id);
  if (!lists.length) return { error: 'That Mailchimp account has no audiences yet.' };
  return {
    accounts: lists.map(x => ({
      account_id: dc + ':' + x.id, name: String(x.name || 'Mailchimp audience').slice(0, 100), token, expires: null,
      meta: { dc, list: x.id, account: (m.body && m.body.accountname) || null, followers: S.n(x.stats && x.stats.member_count), link: 'https://' + dc + '.admin.mailchimp.com/audience/' }
    }))
  };
}

async function sync(sc, conn, { fetchImpl = fetch, now = new Date() } = {}) {
  const { data: token } = await sc.rpc('channel_connection_secret', { p_id: conn.id });
  if (!token) return S.fail(sc, conn, 'The connection could not be read. Disconnect and connect Mailchimp again.', now);
  const meta = conn.meta || {}, dc = meta.dc || String(conn.account_id).split(':')[0], list = meta.list || String(conn.account_id).split(':')[1];
  const base = apiBase(dc);
  const info = await call(fetchImpl, base + '/lists/' + encodeURIComponent(list) + '?' + form({ fields: 'name,stats.member_count,stats.open_rate,stats.click_rate' }), { headers: bearer(token) });
  if (info.status !== 200 || !info.body) return S.fail(sc, conn, explain(info.status, info.body), now);
  const members = S.n(info.body.stats && info.body.stats.member_count);
  // Daily activity, newest first, up to 180 days.
  const act = await call(fetchImpl, base + '/lists/' + encodeURIComponent(list) + '/activity?' + form({ count: 180 }), { headers: bearer(token) });
  const days = act.status === 200 ? ((act.body && act.body.activity) || []).filter(a => /^\d{4}-\d{2}-\d{2}$/.test(a.day)) : [];
  const today = S.dayKey(S.startOfDay(now));
  let running = members;
  const rows = days.sort((a, b) => (a.day < b.day ? 1 : -1)).map(a => {
    const row = { connection_id: conn.id, day: a.day, reach: S.n(a.emails_sent), views: S.n(a.unique_opens), link_taps: S.n(a.recipient_clicks), followers_total: running != null ? Math.max(0, running) : null, updated_at: now.toISOString() };
    // Subscribers at the end of each earlier day, worked back from today's count.
    if (running != null) running -= (Number(a.subs) || 0) + (Number(a.other_adds) || 0) - (Number(a.unsubs) || 0) - (Number(a.other_removes) || 0);
    return row;
  }).filter(r => r.day < today);
  if (members != null) rows.push({ connection_id: conn.id, day: today, followers_total: members, updated_at: now.toISOString() });
  if (await S.saveDays(sc, rows)) return S.fail(sc, conn, 'Could not save the numbers from Mailchimp. We will try again later.', now);
  // Sent campaigns to this audience, newest first.
  const emails = [];
  for (let offset = 0; offset < MAX_CAMPAIGNS; offset += 100) {
    const c = await call(fetchImpl, base + '/campaigns?' + form({ list_id: list, status: 'sent', count: 100, offset, sort_field: 'send_time', sort_dir: 'DESC', fields: 'campaigns.id,campaigns.send_time,campaigns.archive_url,campaigns.emails_sent,campaigns.settings.subject_line,campaigns.settings.title,campaigns.report_summary' }), { headers: bearer(token) });
    const list2 = c.status === 200 && c.body && c.body.campaigns;
    if (!Array.isArray(list2)) break;
    list2.filter(x => x.id && x.send_time).forEach(x => {
      const r = x.report_summary || {};
      emails.push({ id: x.id, sentAt: x.send_time, subject: (x.settings && (x.settings.subject_line || x.settings.title)) || null, url: x.archive_url, recipients: x.emails_sent, opens: r.unique_opens, clicks: r.subscriber_clicks, product: 'MAILCHIMP' });
    });
    if (list2.length < 100) break;
  }
  const media = emails.map(e => E.emailRow(conn, e, now));
  let error = act.status === 200 ? null : explain(act.status, act.body);
  if (media.length && await S.saveMedia(sc, media)) error = 'Could not save your Mailchimp campaigns. We will try again later.';
  await S.finish(sc, conn, { now, error, any: true, name: info.body.name, through: rows.length ? today : null, meta: { followers: members, posts: emails.length, open_rate: info.body.stats && info.body.stats.open_rate, click_rate: info.body.stats && info.body.stats.click_rate } });
  return { days: days.length, posts: emails.length, followers: members, error };
}

module.exports = { configured, authUrl, exchange, sync, apiBase, label: 'Mailchimp' };
