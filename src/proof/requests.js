// Proof requests: a reader (landlord, lender, sponsor, client) asks a member
// for proof, and the member answers with a snapshot (src/proof/snapshot.js).
// The member is found by an HMAC of their email (never stored in the clear)
// or by the proof page the reader started from. Pure: tested in
// test/requests.js. Routes: src/routes/requests.js.

const crypto = require('crypto');

const PURPOSES = {
  rental: 'Renting a home or space',
  loan: 'A loan or financing',
  sponsor: 'A sponsorship or brand deal',
  client: 'Hiring them for work',
  investor: 'Investing or a program',
  other: 'Something else'
};
const MONTHS = [3, 6, 12];
const OPEN_DAYS = 30;
const PER_READER_DAY = 5;
const PER_MEMBER_DAY = 3;
const DAY = 86400000;

const key = () => process.env.SUPABASE_SERVICE_ROLE_KEY || '';
const hmac = s => crypto.createHmac('sha256', key()).update(s).digest('hex');
const normEmail = v => String(v == null ? '' : v).trim().toLowerCase();
const isEmail = v => /^[^\s@]{1,64}@[^\s@]+\.[^\s@]{2,}$/.test(v) && v.length <= 254;
const isCode = c => /^[A-Za-z0-9_-]{16}$/.test(String(c || ''));
const newCode = () => crypto.randomBytes(12).toString('base64url');

/** Who a request is for, as stored: an HMAC of the email. */
const toHash = email => (key() ? hmac('proof-request:' + normEmail(email)) : null);

// The reader's confirm link carries the request id and, sealed so only the
// server can read it, the email of the member they asked. The email is needed
// once, to tell the member, and is never written to the database.
const sealKey = () => crypto.createHash('sha256').update('proof-request-seal:' + key()).digest();
function seal(o) {
  if (!key()) return '';
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv('aes-256-gcm', sealKey(), iv);
  const body = Buffer.concat([c.update(JSON.stringify(o), 'utf8'), c.final()]);
  return Buffer.concat([iv, c.getAuthTag(), body]).toString('base64url');
}
function unseal(t) {
  try {
    if (!key()) return null;
    const b = Buffer.from(String(t || ''), 'base64url');
    if (b.length < 29) return null;
    const d = crypto.createDecipheriv('aes-256-gcm', sealKey(), b.subarray(0, 12));
    d.setAuthTag(b.subarray(12, 28));
    return JSON.parse(Buffer.concat([d.update(b.subarray(28)), d.final()]).toString('utf8'));
  } catch (_) { return null; }
}
/** The confirm token for a request: { i: id, e: member email or null }. */
const confirmToken = (id, to) => seal({ i: id, e: to || null });
function checkConfirm(id, t) {
  const o = unseal(t);
  return o && o.i === String(id || '') ? { ok: true, to: o.e || null } : { ok: false, to: null };
}

const str = (v, n) => String(v == null ? '' : v).replace(/\s+/g, ' ').trim().slice(0, n);
const text = (v, n) => String(v == null ? '' : v).replace(/\r\n/g, '\n').trim().slice(0, n);

/** The form, checked. Returns { row } ready to insert, or { error }. */
function fromForm(b, { project = null } = {}) {
  const reader_name = str(b.reader_name, 80);
  const reader_email = normEmail(b.reader_email);
  const to = normEmail(b.to_email);
  if (!reader_name) return { error: 'Add your name, so they know who is asking.' };
  if (!isEmail(reader_email)) return { error: 'Add your email. We send the proof there.' };
  if (!Object.prototype.hasOwnProperty.call(PURPOSES, b.purpose)) return { error: 'Choose what the proof is for.' };
  const months = Number(b.months);
  if (!MONTHS.includes(months)) return { error: 'Choose how many months of income you need.' };
  if (!project && !isEmail(to)) return { error: 'Add the email of the person you are asking.' };
  if (!project && to === reader_email) return { error: 'That is your own email. Add the email of the person you are asking.' };
  const h = project ? null : toHash(to);
  if (!project && !h) return { error: 'Requests are not available right now. Please try again later.' };
  return {
    row: {
      id: crypto.randomUUID(), code: newCode(), reader_name, reader_org: str(b.reader_org, 120) || null, reader_email,
      purpose: b.purpose, months, note: text(b.note, 600) || null,
      to_hash: h, to_project: project ? project.id : null, status: 'unconfirmed'
    },
    to: project ? null : to
  };
}

/** open | fulfilled | declined | expired | unconfirmed */
function state(r, now = new Date()) {
  // Its page was deleted and it had no email: nobody can answer it.
  if ((r.status === 'open' || r.status === 'unconfirmed') && !r.to_hash && !r.to_project) return 'expired';
  if (r.status === 'open' && now - new Date(r.confirmed_at || r.created_at) > OPEN_DAYS * DAY) return 'expired';
  if (r.status === 'unconfirmed' && now - new Date(r.created_at) > DAY) return 'expired';
  return r.status;
}

/** How far back a snapshot's verified income goes, against what was asked. */
function coverage(model, months) {
  const inc = model && model.income;
  if (!inc) return { has: false, months: 0, meets: false, since: null };
  const since = inc.firstVerified || null;
  if (!since) return { has: true, months: 0, meets: false, since: null };
  const t = new Date(model.taken), f = new Date(since + 'T00:00:00Z');
  const monthEnd = new Date(Date.UTC(t.getUTCFullYear(), t.getUTCMonth() + 1, 0)).getUTCDate();
  const n = Math.max(0, (t.getUTCFullYear() - f.getUTCFullYear()) * 12 + t.getUTCMonth() - f.getUTCMonth() - (t.getUTCDate() < Math.min(f.getUTCDate(), monthEnd) ? 1 : 0));
  return { has: true, months: Math.min(n, 12), meets: n >= months, since };
}

function coverageText(c, months) {
  if (!c.has) return 'This snapshot does not show income.';
  if (!c.since) return 'This snapshot has no verified income.';
  return 'Verified income goes back ' + c.months + ' month' + (c.months === 1 ? '' : 's') + ' (you asked for ' + months + ').';
}

module.exports = { PURPOSES, MONTHS, OPEN_DAYS, PER_READER_DAY, PER_MEMBER_DAY, isCode, isEmail, normEmail, toHash, seal, unseal, confirmToken, checkConfirm, fromForm, state, coverage, coverageText };
