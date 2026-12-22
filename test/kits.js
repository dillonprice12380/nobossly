// Portfolio work, media and press kits (src/proof/kits.js, src/routes/kits.js):
// what a kit shows and hides, the PDF, every page rendering, and the whole
// client confirmation against an in-memory database.
//
//   node test/kits.js

const http = require('http');
const path = require('path');
const fs = require('fs');
const ejs = require('ejs');
process.env.SUPABASE_URL = 'https://db.example'; process.env.SUPABASE_ANON_KEY = 'anon';
const ROOT = path.join(__dirname, '..');
let bad = 0;
const ok = (name, cond, d) => { if (!cond) bad++; console.log(`  ${cond ? '✓' : '✗'} ${name}${!cond && d !== undefined ? '  — ' + d : ''}`); };

// ------------------------------------------------------ a tiny database
const U = '00000000-0000-4000-8000-00000000000a', PID = '11111111-1111-4111-8111-111111111111', WID = '22222222-2222-4222-8222-222222222222', TOKEN = 'abcdefabcdefabcdefabcdef';
const DB = {
  projects: [{ id: PID, user_id: U, name: 'Trail Co', kind: 'creator', slug: 'trail-co-1', one_liner: 'Camp food', proof_settings: {}, proof_published: false, archived_at: null, created_at: '2026-01-01' }],
  profiles: [{ id: U, display_name: 'Sam', account_status: 'active' }],
  work_items: [{ id: WID, project_id: PID, user_id: U, title: 'Stove video', kind: 'ugc_video', client_name: 'Ridge', result: '200 views', displayed: true, sort: 0, confirm_token: TOKEN, confirmed_at: null, created_at: '2026-12-01', updated_at: 'v1' },
    { id: '3', project_id: PID, user_id: U, title: 'Hidden job', kind: 'photo', displayed: false, created_at: '2026-12-01' }],
  work_confirmations: [], metrics: [], metric_values: [], claims: [], experiments: [], revenue_entries: [], payment_connections: [], data_connections: [],
  testimonials: [{ id: 't1', project_id: PID, source: 'form', author_name: 'Dana', author_email: 'dana@ridge.example', quote: 'Great to work with.', relationship: 'client', consent_public: true, displayed: true, email_confirmed_at: '2026-12-01', created_at: '2026-12-01' }],
  channels: [{ id: '44444444-4444-4444-8444-444444444444', project_id: PID, name: 'Insta', connection_id: 'ig', archived_at: null }, { id: '55555555-5555-4555-8555-555555555555', project_id: PID, name: 'Secret channel', connection_id: 'tt', archived_at: null }],
  channel_connections: [{ id: 'ig', user_id: U, provider: 'instagram', account_name: '@trail' }, { id: 'tt', user_id: U, provider: 'tiktok', account_name: '@secret' }],
  channel_connection_days: [{ connection_id: 'ig', day: new Date(Date.now() - 86400000).toISOString().slice(0, 10), views: 500, followers_total: 1234 }],
  kits: [{ id: 'k1', project_id: PID, kind: 'media', published: false, content: { headline: 'Camp food', show_work: true, show_quotes: true, show_rates: false, rates: [{ name: 'Video', price: '$777' }], channels: ['44444444-4444-4444-8444-444444444444'] } }]
};
const from = table => {
  let rows = () => DB[table] || (DB[table] = []), tests = [], op = null, one = false, head = false;
  const run = () => {
    const hit = rows().filter(r => tests.every(f => f(r)));
    if (op && op.insert) { const n = [].concat(op.insert).map(r => Object.assign({ created_at: new Date().toISOString() }, r)); rows().push(...n); return { data: n, error: null }; }
    if (op && op.update) hit.forEach(r => Object.assign(r, op.update));
    if (head) return { count: hit.length, error: null };
    return { data: one ? (hit[0] ? { ...hit[0] } : null) : hit.map(r => ({ ...r })), error: null };
  };
  const q = { select: (_, o) => { head = !!(o && o.head); return q; }, insert: v => { op = { insert: v }; return q; }, update: v => { op = { update: v }; return q; },
    eq: (k, v) => { tests.push(r => r[k] === v); return q; }, in: (k, v) => { tests.push(r => v.includes(r[k])); return q; }, gte: (k, v) => { tests.push(r => r[k] >= v); return q; },
    is: (k, v) => { tests.push(r => (r[k] == null ? null : r[k]) === v); return q; }, not: (k, o, v) => { tests.push(r => r[k] != v); return q; },
    order: () => q, limit: () => q, maybeSingle: () => { one = true; return q; }, then: (a, b) => Promise.resolve().then(run).then(a, b) };
  return q;
};
const fake = { from };
const SB = require('../src/supabase'); SB.serviceClient = () => fake;
const mailer = require('../src/mailer');
const mails = []; let mailUp = true;
mailer.send = async (type, to, name, o) => { if (!mailUp) return false; mails.push({ type, to, link: o.template.link }); return true; };
mailer.emailOf = async () => 'sam@trail.example';

const KIT = require('../src/proof/kits'), K = require('../src/proof/kinds'), P = require('../src/proof/numbers');
const EX = require('../src/proof/kit_examples');

console.log('\nWhat a kit saves:');
const c = KIT.contentFrom('media', { headline: 'H', rate_name: ['A', '', 'C'], rate_price: ['$1', '$2', '$3'], rate_detail: ['x', 'y', 'z'], website: 'javascript:alert(1)', contact_email: 'nope', channel: ['../../x'], show_rates: '1' }, { assets: [{ url: 'u' }] });
ok('rate rows stay lined up when one is blank', c.rates.length === 2 && c.rates[1].name === 'C' && c.rates[1].price === '$3', JSON.stringify(c.rates));
ok('script links, bad emails and bad ids are dropped, files are kept', c.website === null && c.contact_email === null && !c.channels.length && c.assets.length === 1);
ok('one row on its own is read too', KIT.contentFrom('press', { fact_label: 'Team', fact_value: '2' }).facts[0].value === '2');
ok('a company address shows its domain, a personal one does not', KIT.companyDomain('a@Ridge.example') === 'ridge.example' && KIT.companyDomain('a@gmail.com') === null && KIT.companyDomain('a@yahoo.co.uk') === null);
ok('only files in the member\'s own upload folder count as theirs', KIT.isUpload('https://db.example/storage/v1/object/public/uploads/' + U + '/a.png', U) && !KIT.isUpload('https://db.example/storage/v1/object/public/uploads/other/a.png', U) && !KIT.isUpload('http://169.254.169.254/x.png'));

console.log('\nPages render:');
const render = (f, d) => { const file = path.join(ROOT, 'views', f); try { return ejs.render(fs.readFileSync(file, 'utf8'), Object.assign({ title: 'T', user: { id: U }, profile: { username: 'sam' }, currentPath: '/app', F: require('../src/features'), P, K, KIT, msg: null }, d), { filename: file }); } catch (e) { return 'ERR ' + e.message; } };
const proj = { project: DB.projects[0], kind: K.get('creator') };
const wp = render('app/work.ejs', Object.assign({}, proj, { tab: 'work', work: [DB.work_items[0], Object.assign({}, DB.work_items[1], { confirmed_at: '2026-12-02', confirmed_name: 'Dana' })], site: 'https://nobossly.com' }));
ok('the portfolio tab, with a confirmation link and a confirmed piece', wp.includes('/w/' + TOKEN) && wp.includes('Confirmed by Dana') && wp.includes('Editing removes'), wp.slice(0, 200));
for (const kind of ['media', 'press']) for (const kit of [null, { kind, published: true, content: { rates: [{ name: 'V' }], facts: [{ label: 'a' }], assets: [{ url: 'https://x/a.png', caption: 'Logo' }] } }]) {
  const h = render('app/kits.ejs', Object.assign({}, proj, { tab: 'kits', kindOf: 1, kit, kits: kit ? [kit] : [], c: kit ? kit.content : {}, metrics: [{ id: 'm', label: 'List' }], accounts: [{ id: 'c', name: 'Insta', account: '@x' }], work: [], tcounts: P.testimonialCounts([]), kitUrl: 'https://nobossly.com/x' }, { kind }));
  ok('the ' + kind + ' kit editor, ' + (kit ? 'saved' : 'new'), h.includes(kit ? 'Save changes' : 'Save draft') && h.includes('aria-current="page"'), h.slice(0, 200));
}

(async () => {
  for (const kind of ['media', 'press']) {
    const b = await KIT.pdf(EX[kind](), 'https://nobossly.com/x', { compress: false });
    const t = (b.toString('latin1').match(/<[0-9a-f]+>/g) || []).map(h => Buffer.from(h.slice(1, -1), 'hex').toString('latin1')).join('');
    ok('the ' + kind + ' kit PDF has its work, quotes and labels', b.slice(0, 5).toString() === '%PDF-' && t.includes('ATTESTED') && t.includes(kind === 'media' ? 'Three-video bundle' : 'Maya Ortiz'), t.slice(0, 200));
  }
  const server = http.createServer(require('../server')); await new Promise(r => server.listen(0, r));
  const { port } = server.address();
  const req = (method, url, body) => new Promise(done => { const d = body ? new URLSearchParams(body).toString() : ''; const r = http.request({ port, method, path: url, headers: d ? { 'content-type': 'application/x-www-form-urlencoded', 'content-length': d.length } : {} }, x => { let b = ''; x.on('data', y => { b += y; }); x.on('end', () => done({ status: x.statusCode, body: b, headers: x.headers })); }); r.end(d); });

  console.log('\nA public kit:');
  ok('a draft is not found', (await req('GET', '/media-kit/trail-co-1')).status === 404 && (await req('GET', '/media-kit/trail-co-1.pdf')).status === 404);
  DB.kits[0].published = true;
  const k = await req('GET', '/media-kit/trail-co-1');
  ok('a published one shows, with audience read from the account as Verified', k.status === 200 && k.body.includes('1,234') && k.body.includes('Verified'), k.status);
  ok('private rates are never sent, only "on request"', !k.body.includes('$777') && /on request/.test(k.body));
  ok('accounts the owner did not pick, and hidden work, are left out', !k.body.includes('@secret') && !k.body.includes('Hidden job') && k.body.includes('Stove video'));
  ok('customer email addresses are not on the page', !k.body.includes('dana@ridge.example'));
  ok('the press kit was never made, so it is not found', (await req('GET', '/press-kit/trail-co-1')).status === 404);
  ok('the PDF downloads', (await req('GET', '/media-kit/trail-co-1.pdf')).headers['content-type'] === 'application/pdf');

  console.log('\nA client confirms work:');
  const form = await req('GET', '/w/' + TOKEN);
  const seen = (/name="seen" value="([0-9a-f]{64})"/.exec(form.body) || [])[1];
  ok('the link shows the work and asks', form.status === 200 && !!seen && form.body.includes('Stove video') && !form.body.includes('googletagmanager'));
  ok('a wrong link does not', (await req('GET', '/w/' + 'f'.repeat(24))).status === 404);
  const good = { seen, name: 'Dana R', role: 'Ridge', email: 'dana@ridge.example', agree: '1' };
  ok('it needs a name, an email and the box ticked', (await req('POST', '/w/' + TOKEN, { ...good, name: '' })).status === 400 && (await req('POST', '/w/' + TOKEN, { ...good, email: 'x' })).status === 400 && (await req('POST', '/w/' + TOKEN, { ...good, agree: '' })).status === 400);
  await req('POST', '/w/' + TOKEN, { ...good, email: 'sam@trail.example' });
  ok('the owner\'s own email confirms nothing', mails.length === 0 && DB.work_confirmations.length === 0);
  mailUp = false; const down = await req('POST', '/w/' + TOKEN, good); mailUp = true;
  ok('it says so when the email could not be sent', down.status === 502 && /could not be sent/.test(down.body));
  await req('POST', '/w/' + TOKEN, good);
  const link = mails[0] && mails[0].link.replace(/^https?:\/\/[^/]+/, '');
  ok('the client is emailed a link', mails.length === 1 && mails[0].to === 'dana@ridge.example' && /^\/w\/confirm\//.test(link));
  const opened = await req('GET', link);
  ok('opening the link alone confirms nothing', opened.status === 200 && opened.body.includes('Yes, confirm it') && !DB.work_items[0].confirmed_at);
  DB.work_items[0].result = '9 million views';
  ok('a version the client did not read is refused', (await req('POST', link)).status === 409 && !DB.work_items[0].confirmed_at);
  DB.work_items[0].result = '200 views';
  await req('POST', link);
  ok('pressing the button does, with the company domain', !!DB.work_items[0].confirmed_at && DB.work_items[0].confirmed_domain === 'ridge.example');
  const after = await req('GET', '/media-kit/trail-co-1');
  ok('the kit now shows who confirmed it', after.body.includes('Confirmed by Dana R, Ridge, from a ridge.example email'));
  DB.projects[0].proof_published = true;
  const proof = await req('GET', '/proof/trail-co-1');
  ok('so does the proof page', proof.status === 200 && proof.body.includes('Confirmed by Dana R'), proof.status);
  DB.profiles[0].account_status = 'deactivated';
  ok('a closed account has no kit and no confirmation page', (await req('GET', '/media-kit/trail-co-1')).status === 404 && (await req('GET', '/w/' + TOKEN)).status === 404);

  console.log('\nThe line around the product:');
  const pub = [];
  for (const u of ['/', '/for/startup', '/for/creator', '/pricing', '/how-it-works', '/media-kit-example', '/press-kit-example']) pub.push((await req('GET', u)).body);
  ok('public pages offer no cohorts, coaching programs, funding or investor matching', !pub.some(b => /accelerator|cohort|get funded|meet investors|the blox|betablox|bootcamp/i.test(b)));
  server.close();
  console.log(bad ? `\n${bad} failed` : '\nAll good'); process.exit(bad ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
