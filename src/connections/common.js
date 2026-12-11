// Shared by the income-log connections (src/connections/*.js): calling an
// API, reading and storing a connection's secret, saving payments to the
// income log without counting one twice, and the OAuth "state" check.
//
// Everything here runs with the service-role client (sc): secrets are only
// readable through payment_connection_secret(), which only it may call.

const crypto = require('crypto');

// One HTTP call. Never throws: { status, body } with status 0 when the
// network failed and body null when the answer was not JSON.
async function call(fetchImpl, url, opts = {}) {
  let res;
  try { res = await fetchImpl(url, opts); } catch (_) { return { status: 0, body: null }; }
  let body = null;
  try { body = await res.json(); } catch (_) { /* not JSON */ }
  return { status: res.status, body };
}
const form = o => new URLSearchParams(Object.entries(o).filter(([, v]) => v !== undefined && v !== null).map(([k, v]) => [k, String(v)])).toString();

async function secretOf(sc, conn) {
  const { data, error } = await sc.rpc('payment_connection_secret', { p_id: conn.id });
  return error ? null : data || null;
}
const store = (sc, userId, provider, secret, label, meta) =>
  sc.rpc('payment_connection_store', { p_user: userId, p_provider: provider, p_secret: typeof secret === 'string' ? secret : JSON.stringify(secret), p_label: label || null, p_meta: meta || null });

async function fail(sc, conn, error, now = new Date()) {
  await sc.from('payment_connections').update({ status: 'error', last_error: String(error).slice(0, 300), last_synced_at: now.toISOString() }).eq('id', conn.id);
  return { imported: 0, skipped: 0, error };
}

/**
 * Save income rows ({ user_id, external_id, amount, entry_date, … }) for one
 * connection. A payment already logged by hand or from a CSV (no external_id,
 * same day and amount) is skipped rather than counted twice; one already
 * brought in (same external_id) is ignored by the unique constraint. Then the
 * connection's status, sync mark and count move on.
 * `through` is how far the read is complete (a Date), or null to keep the old mark.
 */
async function saveIncome(sc, conn, rows, { now = new Date(), through = now, error = null, provider = 'the service' } = {}) {
  const marked = await markOwner(sc, conn.user_id, rows);
  const from = recheckFrom(conn);
  rows = marked.rows;
  let skipped = 0, fresh = from ? rows.filter(r => r.entry_date >= from) : rows;
  if (rows.length) {
    const first = rows.reduce((m, r) => (r.entry_date < m ? r.entry_date : m), rows[0].entry_date);
    const { data: logged } = await sc.from('revenue_entries').select('entry_date, amount, external_id')
      .eq('user_id', conn.user_id).eq('entry_type', 'revenue').gte('entry_date', first).limit(20000);
    const byHand = new Map();
    for (const m of logged || []) {
      if (m.external_id) continue;
      const k = String(m.entry_date).slice(0, 10) + '|' + Math.round(Number(m.amount) * 100);
      byHand.set(k, (byHand.get(k) || 0) + 1);
    }
    fresh = fresh.filter(r => {
      const k = r.entry_date + '|' + Math.round(r.amount * 100);
      if (byHand.get(k)) { byHand.set(k, byHand.get(k) - 1); skipped++; return false; }
      return true;
    });
  }
  const up = await upsertIncome(sc, fresh);
  if (up.error) return fail(sc, conn, 'Could not save the payments from ' + provider + '. We will try again later.', now);
  const imported = up.imported;
  await flagOwner(sc, conn.user_id, marked.ownIds);
  if (conn.owner_recheck || !conn.synced_through) await tagPayers(sc, conn.user_id, rows);
  const prev = conn.synced_through ? new Date(conn.synced_through) : null;
  const mark = error ? prev : (through && (!prev || through > prev) ? through : prev);
  await sc.from('payment_connections').update({
    status: error ? 'error' : 'active', last_error: error ? String(error).slice(0, 300) : null,
    last_synced_at: now.toISOString(), synced_through: mark ? mark.toISOString() : null,
    imported_count: (conn.imported_count || 0) + imported,
    ...(conn.owner_recheck && !error ? { owner_recheck: false } : {})
  }).eq('id', conn.id);
  return { imported, skipped, error: error || null };
}

// A payment row for the income log.
function incomeRow(userId, { id, amount, currency, date, source, description, recurring, payer }) {
  const n = Math.round(Number(amount) * 100) / 100;
  if (!(n > 0) || n > 1e8 || !/^\d{4}-\d{2}-\d{2}/.test(String(date || ''))) return null;
  return {
    user_id: userId, entry_type: 'revenue', external_id: String(id).slice(0, 120), amount: n,
    currency: String(currency || 'USD').toUpperCase().slice(0, 3), entry_date: String(date).slice(0, 10),
    source: String(source || '').replace(/\s+/g, ' ').trim().slice(0, 80) || null,
    description: description ? String(description).replace(/\s+/g, ' ').trim().slice(0, 200) || null : null,
    is_recurring: !!recurring,
    _payer: payer ? String(payer).trim().toLowerCase() : null
  };
}

/**
 * Payments made from the owner's own email are read from the source but are
 * not arm's length, so they are marked from_owner (and labeled self-reported).
 * Strips the `_payer` helper field. `from_owner` is only sent when a batch has
 * one, so syncs keep working before the column exists. Returns the rows and
 * the external ids that came from the owner.
 */
async function markOwner(sc, userId, rows, emailOf = require('../mailer').emailOf) {
  const payers = rows.some(r => r._payer);
  const owner = payers ? String((await emailOf(sc, userId)) || '').toLowerCase() : '';
  const ownIds = owner ? rows.filter(r => r._payer === owner).map(r => r.external_id) : [];
  const out = rows.map(({ _payer, ...r }) => {
    if (ownIds.length) r.from_owner = _payer === owner;
    if (_payer) r.payer_key = payerKey(userId, _payer);
    return r;
  });
  return { rows: out, ownIds };
}

// Who paid, without storing their email: a hash salted with the member's id, so
// the same customer can be counted once but not matched across members.
const payerKey = (userId, email) => crypto.createHash('sha256').update(userId + ':' + String(email).trim().toLowerCase()).digest('hex').slice(0, 24);

// Saves new income rows, 500 at a time. Before the payer_key migration runs,
// a batch is saved again without it.
async function upsertIncome(sc, rows) {
  let imported = 0;
  for (let i = 0; i < rows.length; i += 500) {
    const batch = rows.slice(i, i + 500);
    const save = b => sc.from('revenue_entries').upsert(b, { onConflict: 'user_id,external_id', ignoreDuplicates: true }).select('id');
    let { data, error } = await save(batch);
    if (error && /payer_key/.test(error.message || '')) ({ data, error } = await save(batch.map(({ payer_key, ...r }) => r)));
    if (error) return { imported, error };
    imported += (data || []).length;
  }
  return { imported, error: null };
}

// On a recheck or a first sync (a reconnection), payments saved before
// payer_key existed get theirs.
async function tagPayers(sc, userId, rows) {
  const by = new Map();
  for (const r of rows) if (r.payer_key) by.set(r.payer_key, (by.get(r.payer_key) || []).concat(r.external_id));
  for (const [key, ids] of by) {
    for (let i = 0; i < ids.length; i += 200) {
      const { error } = await sc.from('revenue_entries').update({ payer_key: key }).eq('user_id', userId).in('external_id', ids.slice(i, i + 200));
      if (error) { console.error('[income] payer_key:', error.message); return; }
    }
  }
}

// Rows read again (already saved) can turn out to be the owner's.
async function flagOwner(sc, userId, ownIds) {
  for (let i = 0; i < ownIds.length; i += 200) {
    const { error } = await sc.from('revenue_entries').update({ from_owner: true }).eq('user_id', userId).in('external_id', ownIds.slice(i, i + 200));
    if (error) console.error('[income] from_owner:', error.message);
  }
}

// The first read goes back a year; later ones re-read a couple of days for
// payments that settle late.
const FIRST_DAYS = 365, OVERLAP_DAYS = 2;
// A one-time owner recheck re-reads a year but only adds payments from where the
// last sync got to, so payments the owner deleted are not added back.
function recheckFrom(conn) {
  if (!conn.owner_recheck || !conn.synced_through) return null;
  return new Date(new Date(conn.synced_through).getTime() - OVERLAP_DAYS * 86400000).toISOString().slice(0, 10);
}
function sinceOf(conn, now = new Date()) {
  return conn.synced_through && !conn.owner_recheck
    ? new Date(new Date(conn.synced_through).getTime() - OVERLAP_DAYS * 86400000)
    : new Date(now.getTime() - FIRST_DAYS * 86400000);
}

// OAuth: a random state in a short-lived cookie, checked on the way back.
const STATE_COOKIE = 'nb_oauth_state';
// Income-log connections keep theirs under /budget/connect; the channel
// connections pass { cookie: 'nb_ch_state', path: '/' } so it reaches both
// /app/channels/connect and Instagram's registered /budget/connect callback.
function newState(res, provider, { cookie = STATE_COOKIE, path = '/budget/connect' } = {}) {
  const state = provider + '.' + crypto.randomBytes(18).toString('base64url');
  res.cookie(cookie, state, { httpOnly: true, secure: process.env.NODE_ENV === 'production', sameSite: 'lax', maxAge: 15 * 60 * 1000, path });
  return state;
}
function checkState(req, res, provider, { cookie = STATE_COOKIE, path = '/budget/connect' } = {}) {
  const want = req.cookies && req.cookies[cookie];
  const got = String((req.query && req.query.state) || '');
  res.clearCookie(cookie, { path });
  if (!want || !got || !want.startsWith(provider + '.')) return false;
  const a = Buffer.from(want), b = Buffer.from(got);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

const SITE = (process.env.SITE_URL || 'https://nobossly.com').replace(/\/$/, '');
const redirectUri = provider => SITE + '/budget/connect/' + provider + '/callback';
// Connections that feed Channels & leads come back to the channels area.
const channelRedirectUri = provider => SITE + '/app/channels/connect/' + provider + '/callback';

module.exports = { call, form, secretOf, store, fail, saveIncome, incomeRow, sinceOf, newState, checkState, redirectUri, channelRedirectUri, SITE, FIRST_DAYS, markOwner, flagOwner, recheckFrom, payerKey, upsertIncome, tagPayers };
