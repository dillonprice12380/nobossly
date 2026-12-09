// Resend → an email channel's numbers, through Resend's sign-in (OAuth 2.1
// with PKCE) or a pasted API key.
//
// Resend's OAuth has two scopes: emails:send (sending only) and full_access.
// Reading needs full_access, so NoBossly asks for it and only ever sends GET
// requests: it never sends an email, changes a contact or touches a domain.
//
// Each read brings:
//   - the emails the team sent, grouped by day: sent, opened, clicked (from
//     each email's latest status, so an email that was clicked counts as
//     opened too). Resend keeps sent emails only for the plan's retention
//     window, so NoBossly keeps each day once it has read it; the oldest day
//     in a read may be cut short by that window and is not rewritten.
//   - subscribed contacts (counted, never stored), up to 2,000;
//   - sent broadcasts, with delivered, opens and clicks where the account has
//     Resend's broadcast metrics.
// Contact and recipient email addresses are never stored.
//
// Access tokens last 15 minutes; refresh tokens rotate and last 60 days.
// Needs NoBossly's pre-registered Resend client (a confidential client made
// once with POST https://api.resend.com/oauth/register):
//   RESEND_CLIENT_ID, RESEND_CLIENT_SECRET
//   redirect URI  https://nobossly.com/app/channels/connect/resend/callback
// Without them members can still paste a full-access API key.

const crypto = require('crypto');
const { form, channelRedirectUri: redirectUri } = require('./common');
const S = require('./social_common');
const E = require('./email_common');

const API = 'https://api.resend.com';
const PKCE = 'nb_rs_pkce';
const MAX_EMAIL_PAGES = 20, MAX_CONTACT_PAGES = 20, MAX_BROADCASTS = 30;

const clientId = () => process.env.RESEND_CLIENT_ID || '';
const configured = () => !!(clientId() && process.env.RESEND_CLIENT_SECRET);
const keyLooksRight = k => /^re_[A-Za-z0-9_]{10,200}$/.test(String(k || '').trim());
const sleep = ms => new Promise(r => setTimeout(r, ms));
const explain = (status, body) => {
  if (status === 0) return 'Resend did not answer. We will try again later.';
  if (status === 401) return 'Resend says NoBossly is not allowed in any more. Connect Resend again.';
  if (status === 403) return 'Resend only lets NoBossly send with this access, not read. Connect again with full access (or paste a full-access API key).';
  if (status === 429) return 'Resend asked us to slow down. We will try again later.';
  const d = body && (body.message || body.error_description);
  return 'Resend did not answer properly (' + status + ').' + (d ? ' Resend said: ' + String(d).slice(0, 120) : ' We will try again later.');
};

// Resend allows a few requests a second per team: space calls out, and wait
// once when it says to slow down.
function reader(fetchImpl, token, { gap = 260 } = {}) {
  let last = 0;
  return async function get(path) {
    for (let attempt = 0; attempt < 2; attempt++) {
      const wait = last + gap - Date.now();
      if (wait > 0 && gap) await sleep(wait);
      last = Date.now();
      let res;
      try { res = await fetchImpl(API + path, { headers: { Authorization: 'Bearer ' + token, Accept: 'application/json' } }); } catch (_) { return { status: 0, body: null }; }
      let body = null;
      try { body = await res.json(); } catch (_) { /* not JSON */ }
      if (res.status === 429 && attempt === 0 && gap) {
        const after = Number(res.headers && res.headers.get && res.headers.get('retry-after')) || 1;
        await sleep(Math.min(after, 5) * 1000);
        continue;
      }
      return { status: res.status, body };
    }
    return { status: 429, body: null };
  };
}

async function tokenCall(fetchImpl, params) {
  let res;
  try {
    res = await fetchImpl(API + '/oauth/token', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' },
      body: form(Object.assign({ client_id: clientId(), client_secret: process.env.RESEND_CLIENT_SECRET }, params)) });
  } catch (_) { return { status: 0, body: null }; }
  let body = null;
  try { body = await res.json(); } catch (_) { /* not JSON */ }
  return { status: res.status, body };
}

// PKCE: the verifier waits in a short-lived cookie between the two legs.
function authUrl(state, { res } = {}) {
  const verifier = crypto.randomBytes(48).toString('base64url');
  if (res) res.cookie(PKCE, verifier, { httpOnly: true, secure: process.env.NODE_ENV === 'production', sameSite: 'lax', maxAge: 15 * 60 * 1000, path: '/' });
  const challenge = crypto.createHash('sha256').update(verifier).digest('base64url');
  return API + '/oauth/authorize?' + form({ client_id: clientId(), response_type: 'code', redirect_uri: redirectUri('resend'), scope: 'full_access', state, code_challenge: challenge, code_challenge_method: 'S256' });
}

// Who the account is: its sending domains name it.
async function identify(get, token) {
  const d = await get('/domains');
  if (d.status !== 200) return { error: explain(d.status, d.body) };
  const domains = ((d.body && d.body.data) || []).slice().sort((a, b) => String(a.created_at).localeCompare(String(b.created_at)));
  let team = null;
  try { const p = JSON.parse(Buffer.from(String(token).split('.')[1] || '', 'base64url').toString()); team = p.team_id || p.tid || null; } catch (_) { /* an API key, not a JWT */ }
  const id = team || (domains[0] && domains[0].id) || crypto.createHash('sha256').update(String(token)).digest('hex').slice(0, 32);
  const names = domains.map(x => x.name).filter(Boolean);
  return { account_id: String(id).slice(0, 64), name: (names.slice(0, 2).join(', ') + (names.length > 2 ? ' +' + (names.length - 2) : '')) || 'Resend', domains: names.length };
}

async function exchange(code, { fetchImpl = fetch, now = new Date(), req, res } = {}) {
  const verifier = req && req.cookies && req.cookies[PKCE];
  if (res) res.clearCookie(PKCE, { path: '/' });
  if (!verifier) return { error: 'That Resend connection did not finish. Try again.' };
  const t = await tokenCall(fetchImpl, { grant_type: 'authorization_code', code, redirect_uri: redirectUri('resend'), code_verifier: verifier });
  const b = t.body || {};
  if (t.status !== 200 || !b.access_token) return { error: 'Resend did not let NoBossly in. Try connecting again.' };
  if (!/full_access/.test(String(b.scope || 'full_access'))) return { error: 'Resend only gave NoBossly sending access, which can\'t read anything. Connect again and allow full access; NoBossly will still only read.' };
  const who = await identify(reader(fetchImpl, b.access_token, { gap: 0 }), b.access_token);
  if (who.error) return { error: who.error };
  return { accounts: [{ account_id: who.account_id, name: who.name, token: S.packPair(b.access_token, b.refresh_token), expires: new Date(now.getTime() + (Number(b.expires_in) || 900) * 1000), meta: { link: 'https://resend.com/emails', via: 'oauth' } }] };
}

async function fromKey(key, { fetchImpl = fetch } = {}) {
  const k = String(key || '').trim();
  if (!keyLooksRight(k)) return { error: 'That doesn\'t look like a Resend API key (they start with re_). Copy it again from Resend under API Keys.' };
  const who = await identify(reader(fetchImpl, k, { gap: 0 }), k);
  if (who.error) return { error: who.error.startsWith('Resend only lets NoBossly send') ? 'That key can only send email. Make a key with Full access in Resend under API Keys; NoBossly will still only read.' : who.error.replace('Connect Resend again.', 'Check the key and try again.') };
  return { accounts: [{ account_id: who.account_id, name: who.name, token: S.packPair(k, null), expires: null, meta: { link: 'https://resend.com/emails', via: 'key' } }] };
}

async function access(sc, conn, { fetchImpl = fetch, now = new Date() } = {}) {
  const pair = await S.readPair(sc, conn);
  if (!pair || !pair.access) return { error: 'The connection could not be read. Disconnect and connect Resend again.' };
  const exp = conn.token_expires_at ? new Date(conn.token_expires_at).getTime() : Infinity;
  if (exp - now.getTime() > 60000) return { token: pair.access };
  if (!pair.refresh || !configured()) return { error: 'Resend access ran out. Connect Resend again.' };
  const r = await tokenCall(fetchImpl, { grant_type: 'refresh_token', refresh_token: pair.refresh });
  if (r.status !== 200 || !r.body || !r.body.access_token) return { error: 'Resend says NoBossly is not allowed in any more. Connect Resend again.' };
  // Refresh tokens rotate: keep the new one straight away.
  await S.savePair(sc, conn, r.body.access_token, r.body.refresh_token || pair.refresh, new Date(now.getTime() + (Number(r.body.expires_in) || 900) * 1000));
  return { token: r.body.access_token };
}

// Every page of a Resend list, newest first, up to a cap.
async function pages(get, path, max) {
  const out = [];
  let after = null, done = false;
  for (let i = 0; i < max; i++) {
    const r = await get(path + (path.includes('?') ? '&' : '?') + form(after ? { limit: 100, after } : { limit: 100 }));
    if (r.status !== 200 || !r.body || !Array.isArray(r.body.data)) return { items: out, status: r.status, body: r.body, done: false };
    out.push(...r.body.data);
    if (!r.body.has_more || !r.body.data.length) { done = true; break; }
    after = r.body.data[r.body.data.length - 1].id;
  }
  return { items: out, status: 200, done };
}

// Emails by the day they were created: sent, opened (or clicked), clicked.
function daysFromSent(conn, emails, now) {
  const by = {};
  emails.forEach(e => {
    if (!e.created_at) return;
    const t = new Date(String(e.created_at).replace(' ', 'T').replace(/\+00$/, 'Z'));
    if (isNaN(t)) return;
    const d = S.dayKey(t), ev = String(e.last_event || '');
    const o = by[d] = by[d] || { sent: 0, opened: 0, clicked: 0 };
    o.sent++;
    if (ev === 'opened' || ev === 'clicked') o.opened++;
    if (ev === 'clicked') o.clicked++;
  });
  const keys = Object.keys(by).sort();
  return keys.map(day => ({ connection_id: conn.id, day, reach: by[day].sent, views: by[day].opened, link_taps: by[day].clicked, updated_at: now.toISOString() }));
}

async function sync(sc, conn, { fetchImpl = fetch, now = new Date(), gap } = {}) {
  const a = await access(sc, conn, { fetchImpl, now });
  if (a.error) return S.fail(sc, conn, a.error, now);
  const get = reader(fetchImpl, a.token, gap == null ? {} : { gap });
  // Sent emails. The oldest day read may be cut short by Resend's retention
  // (or our page cap), so it is left as it was saved before.
  const sent = await pages(get, '/emails', MAX_EMAIL_PAGES);
  if (sent.status !== 200 && !sent.items.length) return S.fail(sc, conn, explain(sent.status, sent.body), now);
  const allDays = daysFromSent(conn, sent.items, now);
  const rows = allDays.length > 1 ? allDays.slice(1) : allDays;
  // Subscribed contacts, counted only.
  const contacts = await pages(get, '/contacts', MAX_CONTACT_PAGES);
  const followers = contacts.status === 200 && contacts.done ? contacts.items.filter(c => !c.unsubscribed).length : null;
  const followersAtLeast = contacts.status === 200 && !contacts.done ? contacts.items.filter(c => !c.unsubscribed).length : null;
  const today = S.dayKey(S.startOfDay(now));
  if (followers != null) rows.push({ connection_id: conn.id, day: today, followers_total: followers, updated_at: now.toISOString() });
  if (await S.saveDays(sc, rows)) return S.fail(sc, conn, 'Could not save the numbers from Resend. We will try again later.', now);
  // Sent broadcasts, with metrics where Resend offers them to this account.
  const bl = await get('/broadcasts');
  const broadcasts = bl.status === 200 && bl.body && Array.isArray(bl.body.data)
    ? bl.body.data.filter(b => b.id && b.status === 'sent' && b.sent_at).sort((x, y) => String(y.sent_at).localeCompare(String(x.sent_at))).slice(0, MAX_BROADCASTS) : [];
  let metrics = true;
  const emails = [];
  for (const b of broadcasts) {
    let m = null;
    if (metrics) {
      const r = await get('/broadcasts/' + encodeURIComponent(b.id) + '/metrics');
      if (r.status === 200 && r.body) m = r.body; else metrics = false; // not in the beta: stop asking
    }
    const tot = k => (m && m[k] && m[k].total != null ? m[k].total : null);
    emails.push({ id: b.id, sentAt: String(b.sent_at).replace(' ', 'T').replace(/\+00$/, 'Z'), subject: b.subject || b.name, url: null, recipients: tot('delivered') ?? (m ? m.sent : null), opens: tot('opened'), clicks: tot('clicked'), product: 'RESEND' });
  }
  const media = emails.filter(e => !isNaN(new Date(e.sentAt))).map(e => E.emailRow(conn, e, now));
  let error = null;
  if (media.length && await S.saveMedia(sc, media)) error = 'Could not save your Resend broadcasts. We will try again later.';
  await S.finish(sc, conn, { now, error, any: true, through: today, meta: { followers: followers ?? null, followers_at_least: followersAtLeast, posts: broadcasts.length, emails_read: sent.items.length, broadcast_metrics: metrics && broadcasts.length > 0 } });
  return { days: rows.length, posts: broadcasts.length, emails: sent.items.length, followers, error };
}

async function revoke(sc, conn, { fetchImpl = fetch } = {}) {
  if (!configured() || (conn.meta && conn.meta.via === 'key')) return;
  const pair = await S.readPair(sc, conn);
  if (!pair || !pair.refresh) return;
  try {
    await fetchImpl(API + '/oauth/revoke', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: form({ token: pair.refresh, token_type_hint: 'refresh_token', client_id: clientId(), client_secret: process.env.RESEND_CLIENT_SECRET }) });
  } catch (_) { /* access is deleted on our side either way */ }
}

module.exports = { configured, authUrl, exchange, fromKey, access, sync, revoke, daysFromSent, keyLooksRight, label: 'Resend', usesKey: true, keyToo: true };
