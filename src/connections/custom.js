// Custom connections: any platform with a JSON API, set up by the member.
//
// The member gives an https address that answers a GET request with JSON,
// how to sign in to it (a bearer token, an API key in a header or the
// address, a username and password, or nothing), and then picks which
// numbers in the answer mean what:
//   - followers or subscribers (a count NoBossly snapshots each day);
//   - reach, clicks and leads, either from a list of days in the answer
//     (a date field plus number fields), or as running totals, where
//     NoBossly counts each day's growth itself.
// Secrets go to the Vault like any other token. NoBossly only ever sends GET
// requests, only to public https addresses on port 443 (private, local and
// cloud-metadata addresses are refused, checked at connection time so a name
// can't be pointed somewhere else later), follows no redirects, and reads at
// most 2 MB.
//
// The address may carry {from} and {to}: 90 days ago and today (YYYY-MM-DD).

const crypto = require('crypto');
const dns = require('dns');
const net = require('net');
const https = require('https');
const S = require('./social_common');

const MAX_BYTES = 2 * 1024 * 1024;
const TIMEOUT = 12000;
const AUTHS = { none: 'No sign-in', bearer: 'Bearer token', header: 'API key in a header', query: 'API key in the address', basic: 'Username and password' };
const METRICS = { reach: 'Reach (views, impressions, opens)', clicks: 'Clicks or visits', leads: 'Leads or sign-ups' };

const configured = () => true;

// ---------------------------------------------------------------- addresses
function privateIp(ip) {
  if (net.isIPv4(ip)) {
    const [a, b] = ip.split('.').map(Number);
    return a === 0 || a === 10 || a === 127 || (a === 100 && b >= 64 && b <= 127) || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31)
      || (a === 192 && b === 168) || (a === 192 && b === 0) || (a === 198 && (b === 18 || b === 19)) || a >= 224;
  }
  if (net.isIPv6(ip)) {
    const x = ip.toLowerCase();
    if (x.startsWith('::ffff:')) return privateIp(x.slice(7));
    return x === '::' || x === '::1' || /^f[cd]/.test(x) || /^fe[89ab]/.test(x) || x.startsWith('ff') || x.startsWith('64:ff9b') || x.startsWith('2001:db8');
  }
  return true;
}

// Checks a typed address; returns { url } or { error }.
function checkUrl(raw) {
  const s = String(raw || '').trim();
  if (!s) return { error: 'Add the address NoBossly should read.' };
  if (s.length > 500) return { error: 'That address is too long.' };
  let u;
  try { u = new URL(s.replace(/\{from\}|\{to\}/g, '2026-01-01')); } catch (_) { return { error: 'That doesn\'t look like a web address. It should start with https://' }; }
  if (u.protocol !== 'https:') return { error: 'The address has to start with https://, so the key travels encrypted.' };
  if (u.username || u.password) return { error: 'Put the username and password in the sign-in fields, not in the address.' };
  if (u.port && u.port !== '443') return { error: 'NoBossly only reads addresses on the standard https port.' };
  const host = u.hostname.replace(/^\[|\]$/g, '');
  if (net.isIP(host) ? privateIp(host) : /(^|\.)(localhost|local|internal|home|lan|intranet)$/i.test(host) || !host.includes('.')) return { error: 'That address points to a private network. NoBossly can only read public addresses.' };
  return { url: s };
}

// Fills {from} and {to}.
function fillUrl(url, now = new Date()) {
  const day = d => d.toISOString().slice(0, 10);
  return String(url).replace(/\{from\}/g, day(new Date(now.getTime() - 90 * 86400000))).replace(/\{to\}/g, day(now));
}

// The name is looked up once per request, and the connection goes to the
// address that was checked: no redirects, no private addresses.
function safeLookup(host, opts, cb) {
  dns.lookup(host, { all: true }, (err, list) => {
    if (err) return cb(err);
    const ok = (list || []).filter(a => !privateIp(a.address));
    if (!ok.length || ok.length !== list.length) return cb(Object.assign(new Error('private address'), { code: 'EPRIVATE' }));
    if (opts && opts.all) return cb(null, ok);
    cb(null, ok[0].address, ok[0].family);
  });
}

function safeGet(url, headers = {}) {
  return new Promise(resolve => {
    let u;
    try { u = new URL(url); } catch (_) { return resolve({ status: 0, error: 'bad address' }); }
    if (u.protocol !== 'https:') return resolve({ status: 0, error: 'not https' });
    const bare = u.hostname.replace(/^\[|\]$/g, '');
    if (net.isIP(bare) && privateIp(bare)) return resolve({ status: 0, error: 'private' }); // IP addresses skip the lookup
    const req = https.request({ method: 'GET', host: u.hostname, port: 443, path: u.pathname + u.search, lookup: safeLookup, timeout: TIMEOUT,
      headers: Object.assign({ Accept: 'application/json', 'User-Agent': 'NoBossly/1.0 (+https://nobossly.com)' }, headers) }, res => {
      const chunks = [];
      let size = 0;
      res.on('data', c => { size += c.length; if (size > MAX_BYTES) { req.destroy(); resolve({ status: res.statusCode, error: 'too big' }); } else chunks.push(c); });
      res.on('end', () => {
        if (size > MAX_BYTES) return;
        const text = Buffer.concat(chunks).toString('utf8');
        let body = null;
        try { body = JSON.parse(text); } catch (_) { /* not JSON */ }
        resolve({ status: res.statusCode, body, isJson: body !== null || text.trim() === 'null', location: res.headers.location || null });
      });
    });
    req.on('timeout', () => { req.destroy(); resolve({ status: 0, error: 'timeout' }); });
    req.on('error', e => resolve({ status: 0, error: e.code === 'EPRIVATE' ? 'private' : 'unreachable' }));
    req.end();
  });
}

// ---------------------------------------------------------------- sign-in
function checkAuth(b) {
  const auth = AUTHS[b.auth] ? b.auth : 'none';
  const name = String(b.key_name || '').trim();
  if (auth === 'header' && (!/^[A-Za-z0-9-]{1,60}$/.test(name) || /^(host|content-length|connection|transfer-encoding|cookie|user-agent|accept)$/i.test(name))) return { error: 'Add the header name the platform asks for, like X-API-Key.' };
  if (auth === 'query' && !/^[A-Za-z0-9_.-]{1,60}$/.test(name)) return { error: 'Add the name the key goes under in the address, like api_key.' };
  return { auth, key_name: auth === 'header' || auth === 'query' ? name : null };
}
const packSecret = o => JSON.stringify({ t: o.t || null, u: o.u || null, p: o.p || null });
function unpackSecret(s) { try { const o = JSON.parse(s || '{}'); return { t: o.t || null, u: o.u || null, p: o.p || null }; } catch (_) { return { t: null, u: null, p: null }; } }

function request(meta, secret, now) {
  const headers = {};
  let url = fillUrl(meta.url, now);
  if (meta.auth === 'bearer' && secret.t) headers.Authorization = 'Bearer ' + secret.t;
  if (meta.auth === 'header' && secret.t) headers[meta.key_name] = secret.t;
  if (meta.auth === 'basic') headers.Authorization = 'Basic ' + Buffer.from((secret.u || '') + ':' + (secret.p || '')).toString('base64');
  if (meta.auth === 'query' && secret.t) { const u = new URL(url); u.searchParams.set(meta.key_name, secret.t); url = u.toString(); }
  return { url, headers };
}

function explain(r) {
  if (r.error === 'private') return 'That address points to a private network. NoBossly can only read public addresses.';
  if (r.error === 'timeout') return 'The platform took too long to answer (over 12 seconds).';
  if (r.error === 'too big') return 'The answer was larger than 2 MB. Use an address that returns a summary or fewer rows.';
  if (r.status === 0) return 'NoBossly couldn\'t reach that address. Check it and try again.';
  if (r.status >= 300 && r.status < 400) return 'That address sends NoBossly somewhere else' + (r.location ? ' (' + String(r.location).slice(0, 120) + ')' : '') + '. Use the final address instead.';
  if (r.status === 401 || r.status === 403) return 'The platform turned the sign-in down (' + r.status + '). Check the key and how it is sent.';
  if (r.status === 404) return 'The platform says that address doesn\'t exist (404).';
  if (r.status === 429) return 'The platform asked NoBossly to slow down. Try again in a minute.';
  if (r.status >= 400) return 'The platform answered with an error (' + r.status + ').';
  if (!r.isJson) return 'The answer wasn\'t JSON. NoBossly needs an address from the platform\'s API, not a web page.';
  return null;
}

async function fetchJson(meta, secret, { get = safeGet, now = new Date() } = {}) {
  const { url, headers } = request(meta, secret, now);
  const r = await get(url, headers);
  const err = r.status === 200 || (r.status > 200 && r.status < 300) ? (r.isJson ? null : explain(r)) : explain(r);
  return err ? { error: err } : { body: r.body };
}

// ---------------------------------------------------------------- reading JSON
function getPath(obj, path) {
  if (!path) return undefined;
  return String(path).split('.').reduce((o, k) => (o == null ? undefined : o[/^\d+$/.test(k) && Array.isArray(o) ? Number(k) : k]), obj);
}
const numberOf = v => (typeof v === 'number' && isFinite(v) ? v : typeof v === 'string' && /^-?\d+(\.\d+)?$/.test(v.trim()) ? Number(v) : null);
function dayOf(v) {
  if (v == null) return null;
  if (typeof v === 'number' || /^\d{9,13}$/.test(String(v))) { const n = Number(v); const d = new Date(n < 1e11 ? n * 1000 : n); return isNaN(d) ? null : d.toISOString().slice(0, 10); }
  const s = String(v).trim();
  if (/^\d{8}$/.test(s)) return s.slice(0, 4) + '-' + s.slice(4, 6) + '-' + s.slice(6);
  if (/^\d{4}-\d{2}-\d{2}/.test(s)) return s.slice(0, 10);
  const d = new Date(s);
  return isNaN(d) || s.length < 6 ? null : d.toISOString().slice(0, 10);
}

// Every number in the answer (first item of each list), and every list of
// objects that has a date-looking field.
function discover(body) {
  const numbers = [], lists = [];
  const walk = (v, path, depth) => {
    if (depth > 7 || numbers.length > 300) return;
    if (Array.isArray(v)) {
      const first = v.find(x => x && typeof x === 'object' && !Array.isArray(x));
      if (first) {
        const keys = Object.keys(first);
        const dateFields = keys.filter(k => dayOf(first[k]) && (/date|day|time|period|_at$|^at$|week|month/i.test(k) || typeof first[k] === 'string'));
        const numberFields = keys.filter(k => numberOf(first[k]) != null && !dateFields.includes(k));
        if (dateFields.length && numberFields.length) lists.push({ path, rows: v.length, dateFields, numberFields, sample: first });
        walk(first, path ? path + '.0' : '0', depth + 1);
      }
      return;
    }
    if (v && typeof v === 'object') { Object.keys(v).slice(0, 200).forEach(k => walk(v[k], path ? path + '.' + k : k, depth + 1)); return; }
    const n = numberOf(v);
    if (n != null && path) numbers.push({ path, value: n });
  };
  walk(body, '', 0);
  return { numbers, lists };
}

// ---------------------------------------------------------------- mapping
const PATH = /^[A-Za-z0-9_$@-]+(\.[A-Za-z0-9_$@-]+){0,12}$/;
const FIELD = /^[A-Za-z0-9_$@-]{1,80}$/;
function checkMap(b) {
  const pick = (v, re) => (re.test(String(v || '')) ? String(v) : null);
  const map = { followers: pick(b.followers, PATH), list: pick(b.list, PATH) || (b.list === '.' ? '.' : null), date: pick(b.date, FIELD), fields: {}, totals: {} };
  Object.keys(METRICS).forEach(k => {
    const f = pick(b['list_' + k], FIELD), t = pick(b['total_' + k], PATH);
    if (f) map.fields[k] = f;
    if (t) map.totals[k] = t;
  });
  if (!map.list || !map.date) { map.list = null; map.date = null; map.fields = {}; }
  if (!map.followers && !Object.keys(map.fields).length && !Object.keys(map.totals).length) return { error: 'Pick at least one number for NoBossly to follow.' };
  return { map };
}
const COLUMN = { reach: 'views', clicks: 'link_taps', leads: 'conversions' };

// Turns one answer into day rows, and carries running totals forward in meta.
function rowsFrom(conn, body, map, meta, now) {
  const today = S.dayKey(S.startOfDay(now));
  const days = {};
  const row = d => (days[d] = days[d] || { connection_id: conn.id, day: d, updated_at: now.toISOString() });
  if (map.list && map.date) {
    const list = map.list === '.' ? body : getPath(body, map.list);
    const cut = new Date(now.getTime() - 731 * 86400000).toISOString().slice(0, 10);
    (Array.isArray(list) ? list.slice(0, 5000) : []).forEach(item => {
      const d = item && dayOf(item[map.date]);
      if (!d || d < cut || d > today) return;
      const r = row(d);
      Object.keys(map.fields).forEach(k => { const n = numberOf(item[map.fields[k]]); if (n != null) r[COLUMN[k]] = Math.max(0, Math.round((r[COLUMN[k]] || 0) + n)); });
    });
  }
  // Running totals: today's growth is now minus where the total stood when today began.
  const totals = {};
  Object.keys(map.totals).forEach(k => { if (map.fields[k]) return; const n = numberOf(getPath(body, map.totals[k])); if (n != null) totals[k] = n; });
  const last = meta.last_totals || null;
  let start = meta.day_start && meta.day_start.day === today ? meta.day_start.totals : (last || totals);
  const dayStart = { day: today, totals: Object.assign({}, totals, start) };
  if (Object.keys(totals).length) {
    const r = row(today);
    Object.keys(totals).forEach(k => { const base = numberOf(dayStart.totals[k]); r[COLUMN[k]] = base == null ? 0 : Math.max(0, Math.round(totals[k] - base)); });
  }
  const followers = map.followers ? numberOf(getPath(body, map.followers)) : null;
  if (followers != null) row(today).followers_total = Math.max(0, Math.round(followers));
  return { rows: Object.values(days), followers, carry: { last_totals: Object.keys(totals).length ? totals : null, day_start: Object.keys(totals).length ? dayStart : null } };
}

async function sync(sc, conn, { now = new Date(), get } = {}) {
  const meta = conn.meta || {};
  if (!meta.map) return { days: 0, error: null, notReady: true };
  const { data: raw } = await sc.rpc('channel_connection_secret', { p_id: conn.id });
  const r = await fetchJson(meta, unpackSecret(raw), { get, now });
  if (r.error) return S.fail(sc, conn, r.error.slice(0, 280), now);
  const out = rowsFrom(conn, r.body, meta.map, meta, now);
  if (out.rows.length && await S.saveDays(sc, out.rows)) return S.fail(sc, conn, 'Could not save the numbers. We will try again later.', now);
  await S.finish(sc, conn, { now, error: null, any: true, through: S.dayKey(S.startOfDay(now)), meta: Object.assign({ followers: out.followers }, out.carry) });
  return { days: out.rows.length, followers: out.followers, error: null };
}

const accountId = (userId, url, name) => 'custom-' + crypto.createHash('sha256').update(userId + '|' + url + '|' + name).digest('hex').slice(0, 40);

module.exports = { configured, sync, checkUrl, checkAuth, checkMap, fillUrl, privateIp, safeGet, safeLookup, request, fetchJson, discover, getPath, dayOf, rowsFrom, packSecret, unpackSecret, accountId, AUTHS, METRICS, label: 'Custom' };
