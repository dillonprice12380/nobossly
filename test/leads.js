// Leads: what counts, how each one is known, "not tracked" instead of a false
// zero, and the lead link end to end against an in-memory database
// (src/routes/leads_public.js, src/routes/app.js).
//
//   node test/leads.js            PREVIEW=3200 node test/leads.js serves the pages

process.env.SUPABASE_SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY || 'test-service-key';
const path = require('path');
const http = require('http');
const crypto = require('crypto');
const express = require('express');
const P = require('../src/proof/numbers');
const { TEMPLATES } = require('../src/mailer');

let fail = 0;
const ok = (name, cond, detail) => { if (!cond) fail++; console.log(`  ${cond ? '✓' : '✗'} ${name}${!cond && detail !== undefined ? '  (' + detail + ')' : ''}`); };

console.log('\nknown or not tracked');
{
  const acct = { id: 'k', provider: 'instagram' };
  const one = (c, d) => P.channelImpact([Object.assign({ id: 'c', name: 'X' }, c)], Object.assign({ accounts: [acct] }, d)).rows[0];
  const ig = one({ connection_id: 'k' }, { connDays: [{ connection_id: 'k', day: '2026-12-01', views: 900, link_taps: 3 }] });
  ok('a social account knows reach and taps, not leads, customers or money', ig.known.reach && ig.known.clicks && !ig.known.leads && !ig.known.customers && !ig.known.revenue && !ig.known.spend);
  ok('a network that shares no link taps leaves clicks unknown', !one({ connection_id: 'k' }, { connDays: [{ connection_id: 'k', day: '2026-12-01', followers_total: 5 }] }).known.clicks);
  ok('key events make a zero a real zero', (r => r.known.leads && r.leads === 0)(one({ connection_id: 'k' }, { connDays: [{ connection_id: 'k', day: '2026-12-01', views: 9, conversions: 0 }] })));
  ok('so does an opened lead link', one({ lead_views: 2 }, {}).known.leads && !one({ lead_views: 0 }, {}).known.leads);
  ok('...a lead, a logged number or an app counter', one({}, { leads: [{ channel: 'x', stage: 'new' }] }).known.leads && one({}, { entries: [{ channel_id: 'c', leads: 0 }] }).known.leads && one({ tracker_ref: 'a:b', tracker_as: 'leads' }, {}).known.leads);
  ok('totals say whether any channel tracks a number', P.channelImpact([{ id: 'c', name: 'X' }], {}).totals.known.leads === false);
}
console.log('\nwhat counts, and how it is known');
ok('typed leads count; form leads count only once confirmed', P.leadCounts({}) && P.leadCounts({ source: 'manual' }) && !P.leadCounts({ source: 'form' }) && P.leadCounts({ source: 'form', confirmed_at: 'x' }) && !P.leadCounts({ source: 'form', accepted_at: 'x' }));
ok('paid beats confirmed beats typed', P.leadProof({ paid: { source: 'Stripe' }, confirmed_at: 'x' }).key === 'verified' && P.leadProof({ confirmed_at: 'x' }).key === 'attested' && P.leadProof({}).key === 'self');
ok('the emails escape what people type', (h => !h.includes('<b>') && h.includes('&lt;b&gt;'))(TEMPLATES.lead_new(null, { lead: '<b>x', email: 'a@b.co', note: '<b>', channel: '<b>', project: '<b>', link: 'https://x' }).html) && !TEMPLATES.lead_confirm('<b>', { project: '<b>' }).html.includes('<b>'));

// ------------------------------------------------------------- fake database
function client(db) {
  return {
    auth: { admin: { getUserById: async id => ({ data: { user: { id, email: id === ANA ? 'ana@bakes.test' : null } } }) } },
    rpc: async (fn, a) => { if (fn === 'lead_form_opened') db.channels.find(c => c.id === a.p_channel).lead_views++; if (fn === 'leads_waiting') { const by = {}; db.leads.filter(l => l.project_id === a.p_project && l.source === 'form' && !l.confirmed_at).forEach(l => { by[l.channel] = (by[l.channel] || 0) + 1; }); return { data: Object.keys(by).map(channel => ({ channel, waiting: by[channel] })), error: null }; } return { data: null, error: null }; },
    from(t) {
      const f = []; let upd = null, ins = null, del = false, head = false, n = null, lo = 0, ord = null;
      const run = () => {
        db[t] = db[t] || [];
        if (ins) { const made = [].concat(ins).map(r => Object.assign({ id: crypto.randomUUID(), created_at: new Date().toISOString(), came_in_at: new Date().toISOString(), stage: 'new', touches: 0, source: 'manual' }, r)); db[t].push(...made); return { data: made, error: null }; }
        let rows = db[t].filter(r => f.every(fn => fn(r)));
        if (del) { db[t] = db[t].filter(r => !rows.includes(r)); return { data: rows, error: null }; }
        if (upd) rows.forEach(r => Object.assign(r, upd));
        if (ord) rows = rows.slice().sort((a, b) => (String(a[ord[0]]) < String(b[ord[0]]) ? -1 : 1) * (ord[1] ? 1 : -1));
        const count = rows.length; rows = rows.slice(lo, n == null ? undefined : lo + n);
        return head ? { count, error: null, data: null } : { data: rows.map(r => Object.assign({}, r)), error: null, count };
      };
      const add = fn => { f.push(fn); return q; };
      const q = {
        select: (_, o) => { if (o && o.head) head = true; return q; }, insert: v => { ins = v; return q; }, update: v => { upd = v; return q; }, delete: () => { del = true; return q; },
        eq: (c, v) => add(r => r[c] === v), neq: (c, v) => add(r => r[c] !== v), is: (c, v) => add(r => (r[c] == null ? null : r[c]) === v), not: (c, _, v) => add(r => (r[c] == null ? null : r[c]) !== v),
        lt: (c, v) => add(r => r[c] != null && String(r[c]) < String(v)), gte: (c, v) => add(r => r[c] != null && String(r[c]) >= String(v)), in: (c, vs) => add(r => vs.includes(r[c])),
        order: (c, o) => { ord = ord || [c, !o || o.ascending !== false]; return q; }, limit: x => { n = x; return q; }, range: (a, b) => { lo = a; n = b - a + 1; return q; },
        maybeSingle: async () => { const r = run(); return { data: (r.data && r.data[0]) || null, error: r.error }; }, single: async () => { const r = run(); return { data: r.data[0], error: r.error }; },
        then: (a, b) => Promise.resolve(run()).then(a, b)
      };
      return q;
    }
  };
}
const id = n => `${String(n).repeat(8)}-1111-4111-8111-111111111111`;
const ANA = id(1), P1 = id(2), CH = id(3), TOK = 'a'.repeat(24);
const db = require('./fixtures/channels').build({ ANA, P1, CH, TOK });
const sb = client(db);
require.cache[require.resolve('../src/supabase')] = { id: 'sb', loaded: true, exports: { serviceClient: () => sb, anonClient: () => sb, userClient: () => sb } };
const mailer = require('../src/mailer');
const sent = [];
mailer.send = async (type, to, name, o) => { sent.push({ type, to, t: o.template }); return true; };
const payerKey = require('../src/connections/common').payerKey;

let who = null;
const app = express();
app.set('view engine', 'ejs'); app.set('views', path.join(__dirname, '..', 'views'));
Object.assign(app.locals, { P, K: require('../src/proof/kinds'), F: require('../src/features'), KIT: require('../src/proof/kits') });
app.use(express.static(path.join(__dirname, '..', 'public')));
app.use(express.urlencoded({ extended: true }));
app.use(require('cookie-parser')());
app.use((req, res, next) => { req.user = who; req.sb = sb; req.profile = who && { id: ANA, username: 'ana' }; Object.assign(res.locals, { user: who, profile: req.profile, currentPath: req.path, flags: {}, flashErr: null, pageGet: req.method === 'GET' }); next(); });
app.use('/app/channels', require('../src/routes/channel_connect'));
app.use('/app', require('../src/routes/app'));
app.use('/', require('../src/routes/leads_public'));
app.use('/', require('../src/routes/site'));
app.use((err, req, res, next) => { console.error(err); res.status(500).send('error: ' + err.message); });

const server = app.listen(Number(process.env.PREVIEW) || 0, '127.0.0.1', async () => {
  if (process.env.PREVIEW) { who = { id: ANA }; db.leads.push({ id: id(8), project_id: P1, user_id: ANA, name: 'Kim', email: 'kim@x.co', channel: 'Instagram', source: 'form', created_at: new Date().toISOString() }); return console.log('http://127.0.0.1:' + process.env.PREVIEW + '/app/p/' + P1 + '/channels'); }
  const call = (method, url, body, ip) => new Promise((resolve, reject) => {
    const data = body ? new URLSearchParams(body).toString() : '';
    const r = http.request({ host: '127.0.0.1', port: server.address().port, path: url, method, headers: Object.assign({ 'User-Agent': 'Mozilla/5.0' }, body ? { 'Content-Type': 'application/x-www-form-urlencoded', 'Content-Length': Buffer.byteLength(data) } : {}) }, res => { let s = ''; res.on('data', c => (s += c)); res.on('end', () => resolve({ status: res.statusCode, body: s, to: res.headers.location })); });
    r.on('error', reject); r.end(data);
  });
  try {
    const chan = db.channels.find(c => c.id === CH), page = '/app/p/' + P1 + '/channels/' + CH, before = db.leads.length;
    console.log('\nthe lead link');
    who = { id: ANA };
    let r = await call('GET', page);
    ok('a channel nobody counts leads on says so, and offers its link', r.status === 200 && r.body.includes("can't see leads from Instagram yet") && r.body.includes('/l/' + TOK) && />Leads<\/span><strong class="chd-v chd-none">Not tracked/.test(r.body), r.body.slice(0, 200));
    r = await call('GET', '/l/' + TOK);
    ok('the member\'s own visit is a preview and is not counted', r.body.includes("Your own visits aren't counted") && chan.lead_views === 0);
    who = null;
    r = await call('GET', '/l/' + TOK);
    ok('a visitor sees the form, and the visit is counted', r.status === 200 && r.body.includes('name="email"') && r.body.includes('Ana Bakes') && /noindex/.test(r.body) && !r.body.includes('googletagmanager') && chan.lead_views === 1);
    ok('a wrong link is a 404', (await call('GET', '/l/' + 'b'.repeat(24))).status === 404 && (await call('GET', '/l/confirm/nope')).status === 404);
    ok('a name and a real email are needed', (await call('POST', '/l/' + TOK, { name: '', email: 'x@y.co' })).status === 400 && (await call('POST', '/l/' + TOK, { name: 'X', email: 'nope' })).status === 400 && db.leads.length === before);
    r = await call('POST', '/l/' + TOK, { name: 'Bot', email: 'bot@y.co', website: 'x' });
    ok('a filled honeypot looks like it worked and saves nothing', r.body.includes('Check your email') && db.leads.length === before && !sent.length);
    r = await call('POST', '/l/' + TOK, { name: 'Ana', email: 'Ana@Bakes.test' });
    ok('...and so does the member\'s own email', r.body.includes('Check your email') && db.leads.length === before);
    r = await call('POST', '/l/' + TOK, { name: 'Lee <Park>', email: 'Lee@Oak.test', note: 'Weekly bread for 12' });
    const lead = db.leads.find(l => l.email === 'lee@oak.test'), mail = sent.find(m => m.type === 'lead_confirm');
    ok('a message is saved on its channel, unconfirmed, and the person gets an email', lead && lead.channel === 'Instagram' && lead.source === 'form' && !lead.confirmed_at && mail && mail.to === 'lee@oak.test' && !sent.some(m => m.type === 'lead_new'));
    const code = mail.t.link.split('/').pop();
    ok('the saved row never holds the code from the email', !JSON.stringify(lead).includes(code) && /^[0-9a-f]{64}$/.test(lead.confirm_hash));
    who = { id: ANA };
    r = await call('GET', page);
    ok('until they confirm, the member sees that one is waiting', r.body.includes('<strong>1 person</strong> filled in your form') && !r.body.includes('Email confirmed</span><') && r.body.includes('Nobody yet through your lead link'));
    const secret = s => !/Lee &lt;Park|Lee <Park|oak\.test|Weekly bread/.test(s);
    const pages = await Promise.all([page, '/app/p/' + P1 + '/channels', '/app/p/' + P1 + '/channels/leads', '/app/p/' + P1 + '/export.json'].map(u => call('GET', u)));
    ok('...but not who or what, on any page or in the export', pages.every(x => x.status === 200 && secret(x.body)), pages.map(x => x.status + ' ' + secret(x.body)).join());
    await call('POST', '/app/p/' + P1 + '/leads/' + lead.id, { action: 'delete', back: page });
    await call('POST', '/app/p/' + P1 + '/leads/' + lead.id, { action: 'stage', stage: 'won', back: page });
    ok('...and cannot change or delete it', db.leads.find(l => l.id === lead.id).stage === 'new');
    db.leads.find(l => l.id === lead.id).came_in_at = '2026-12-01T00:00:00Z';
    who = null;
    r = await call('GET', '/l/confirm/' + code);
    ok('opening the email link does not confirm by itself', r.body.includes('Yes, send it') && !db.leads.find(l => l.id === lead.id).confirmed_at);
    r = await call('POST', '/l/confirm/' + code, {});
    ok('pressing the button does, and the member hears about it once', r.body.includes('Sent') && !!db.leads.find(l => l.id === lead.id).confirmed_at && sent.filter(m => m.type === 'lead_new' && m.to === 'ana@bakes.test').length === 1);
    ok('their reply time starts when it reaches them', db.leads.find(l => l.id === lead.id).came_in_at === db.leads.find(l => l.id === lead.id).confirmed_at);
    await call('POST', '/l/confirm/' + code, {});
    ok('...even if they press it twice', sent.filter(m => m.type === 'lead_new').length === 1);
    who = { id: ANA };
    r = await call('GET', page);
    ok('now it counts, labeled Email confirmed', r.body.includes('pv-attested" title') && r.body.includes('1 on your list (1 confirmed by email)'));

    console.log('\npayments and the member\'s own changes');
    db.revenue_entries.push({ user_id: ANA, payer_key: payerKey(ANA, 'lee@oak.test'), amount: 120, currency: 'USD', source: 'stripe', from_owner: false });
    r = await call('GET', page);
    ok('a payment from the same email marks the lead Paid', /pv-verified" title="A payment from this email address came in through Stripe\.">Paid/.test(r.body) && r.body.includes('1 payment through Stripe, $120'), r.body.match(/pv-verified"[^<]*<?[^<]*/g));
    r = await call('POST', '/app/p/' + P1 + '/leads/' + lead.id, { action: 'won', value: '120', back: page });
    ok('...and one click marks it won, back on the leads tab with a message', lead.stage === 'won' || db.leads.find(l => l.id === lead.id).stage === 'won', r.to);
    ok('the message comes before the #section', r.to === page + '?msg=Lead%20updated.#leads', r.to);
    const old = d => new Date(Date.now() - d * 86400000).toISOString();
    db.leads.push({ id: id(8), source: 'form', created_at: old(8) }, { id: id(6), source: 'form', created_at: old(6) }, { id: id(5), source: 'form', confirmed_at: 'x', created_at: old(90) }, { id: id(4), source: 'manual', created_at: old(90) });
    const swept = await require('../src/lead_cleanup').run(sb);
    ok('only unconfirmed form messages over 7 days old are deleted', swept.deleted === 1 && !db.leads.some(l => l.id === id(8)) && [6, 5, 4].every(n => db.leads.some(l => l.id === id(n))));
    db.leads = db.leads.filter(l => ![id(6), id(5), id(4)].includes(l.id));
    await call('POST', page, { name: 'Instagram bio', kind: 'social' });
    ok('leads follow their channel when it is renamed', db.leads.filter(l => l.channel === 'Instagram').length === 0 && db.leads.find(l => l.id === lead.id).channel === 'Instagram bio');
    r = await call('GET', '/app/p/' + P1 + '/channels/leads');
    ok('the all-leads page lists them with their channel and a link per channel', r.status === 200 && r.body.includes('Instagram bio') && r.body.includes('Lead links, one per channel'));

    console.log('\nevery channel page, and Connections');
    for (const c of db.channels.filter(x => !x.archived_at)) for (const w of ['1', '30', 'all']) { r = await call('GET', '/app/p/' + P1 + '/channels/' + c.id + '?w=' + w); if (r.status !== 200) ok(c.name + ' ' + w, false, r.body.slice(0, 300)); }
    r = await call('GET', '/app/p/' + P1 + '/channels');
    ok('the channels page marks what is not tracked with a question mark', r.status === 200 && /<b>\?<\/b> leads/.test(r.body) && r.body.includes('data-back'));
    r = await call('GET', '/connections');
    ok('Connections has what is connected and an Add a connector section', r.status === 200 && r.body.includes('Add a connector') && r.body.includes('data-find'), r.body.slice(0, 200));
    db.channel_connections.push({ id: id(9), user_id: ANA, provider: 'youtube', account_name: 'Second channel', status: 'active' });
    r = await call('POST', '/app/channels/use', { connection_id: id(9), project: P1 });
    ok('an account can be put on a project from there', /\/channels\/[0-9a-f-]{36}\?msg=/.test(r.to) && db.channels.some(c => c.connection_id === id(9) && c.kind === 'video'), r.to);
    r = await call('POST', '/app/channels/use', { connection_id: id(9), project: id(7) });
    ok('...but not on someone else\'s', r.to.startsWith('/connections?msg='));
  } catch (e) { fail++; console.error(e); }
  server.close();
  console.log(fail ? `\n${fail} failed` : '\nAll good');
  process.exit(fail ? 1 : 0);
});
