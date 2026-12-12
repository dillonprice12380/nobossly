// Proof requests: the rules (src/proof/requests.js), the emails, and the
// routes end to end against an in-memory service client
// (src/routes/requests.js).
//
//   node test/requests.js

process.env.SUPABASE_SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY || 'test-service-key';
const path = require('path');
const http = require('http');
const express = require('express');
const R = require('../src/proof/requests');
const { TEMPLATES } = require('../src/mailer');

let fail = 0;
const ok = (name, cond, detail) => {
  if (!cond) fail++;
  console.log(`  ${cond ? '✓' : '✗'} ${name}${detail !== undefined ? '  — ' + detail : ''}`);
};

console.log('\nthe form');
const good = { reader_name: ' Lee  Park ', reader_org: 'Oak Rentals', reader_email: 'Lee@Oak.test', purpose: 'rental', months: '6', note: 'Unit 4B', to_email: 'Ana@Bakes.test' };
{
  const v = R.fromForm(good);
  ok('a good request is cleaned up for saving', v.row && v.row.reader_name === 'Lee Park' && v.row.reader_email === 'lee@oak.test' && v.row.months === 6 && v.row.status === 'unconfirmed' && R.isCode(v.row.code), JSON.stringify(v.row));
  ok('...and stores only a hash of who it is for', v.row.to_hash === R.toHash('ana@bakes.test') && /^[0-9a-f]{64}$/.test(v.row.to_hash) && !JSON.stringify(v.row).includes('bakes') && v.to === 'ana@bakes.test');
  ok('the hash ignores case and spaces', R.toHash(' ANA@bakes.test ') === R.toHash('ana@bakes.test'));
}
ok('a name, an email, a purpose and a length are required', ['reader_name', 'reader_email', 'purpose', 'months'].every(k => R.fromForm(Object.assign({}, good, { [k]: '' })).error));
ok('only 3, 6 or 12 months', R.fromForm(Object.assign({}, good, { months: '24' })).error && !R.fromForm(Object.assign({}, good, { months: '12' })).error);
ok('a request by email needs their email, and not your own', R.fromForm(Object.assign({}, good, { to_email: 'nope' })).error && /your own/.test(R.fromForm(Object.assign({}, good, { to_email: 'lee@oak.test' })).error));
ok('a request from a proof page goes to that project, with no email', (v => v.row.to_project === 'p1' && v.row.to_hash === null && v.to === null)(R.fromForm(Object.assign({}, good, { to_email: '' }), { project: { id: 'p1' } })));

console.log('\nthe confirm link');
{
  const t = R.confirmToken('r1', 'ana@bakes.test');
  ok('it opens for its request and carries who it is for', (c => c.ok && c.to === 'ana@bakes.test')(R.checkConfirm('r1', t)));
  ok('...but not for another request, or edited', !R.checkConfirm('r2', t).ok && !R.checkConfirm('r1', t.slice(0, -2) + (t.endsWith('AA') ? 'BB' : 'AA')).ok && !R.checkConfirm('r1', '').ok);
  ok('the email is not readable in the link', !Buffer.from(t, 'base64url').toString('latin1').includes('bakes'));
}

console.log('\nexpiry');
const NOW = new Date('2026-12-20T12:00:00Z');
ok('an open request closes after ' + R.OPEN_DAYS + ' days', R.state({ status: 'open', to_hash: 'h', confirmed_at: '2026-11-21T13:00:00Z' }, NOW) === 'open' && R.state({ status: 'open', to_hash: 'h', confirmed_at: '2026-11-19T12:00:00Z' }, NOW) === 'expired');
ok('an unconfirmed one after a day', R.state({ status: 'unconfirmed', to_project: 'p', created_at: '2026-12-19T13:00:00Z' }, NOW) === 'unconfirmed' && R.state({ status: 'unconfirmed', to_project: 'p', created_at: '2026-12-19T11:00:00Z' }, NOW) === 'expired');
ok('an open request whose page was deleted is closed', R.state({ status: 'open', confirmed_at: '2026-12-19T13:00:00Z', to_hash: null, to_project: null }, NOW) === 'expired');
ok('answered ones stay answered', R.state({ status: 'fulfilled', confirmed_at: '2026-01-01' }, NOW) === 'fulfilled');

console.log('\nhow far back a snapshot goes');
{
  const m = (first, taken = '2026-12-20T12:00:00.000Z') => ({ taken, income: { firstVerified: first } });
  ok('verified income from 7 months back covers 6', (c => c.months === 7 && c.meets)(R.coverage(m('2026-05-15'), 6)));
  ok('...but not 12', !R.coverage(m('2026-05-15'), 12).meets);
  ok('a month ending early still counts whole', R.coverage(m('2026-03-31', '2026-09-30T09:00:00.000Z'), 6).meets && !R.coverage(m('2026-03-31', '2026-09-29T09:00:00.000Z'), 6).meets);
  ok('whole calendar months count, even short ones', R.coverage(m('2026-02-12', '2026-05-12T09:00:00.000Z'), 3).meets && !R.coverage(m('2026-02-12', '2026-05-11T09:00:00.000Z'), 3).meets);
  ok('no verified income, or no income shown, covers nothing', !R.coverage(m(null), 3).meets && !R.coverage({ taken: NOW.toISOString(), income: null }, 3).has);
  ok('the reader is told plainly', R.coverageText(R.coverage(m('2026-05-15'), 6), 6) === 'Verified income goes back 7 months (you asked for 6).' && /does not show income/.test(R.coverageText({ has: false }, 3)));
}

console.log('\nthe emails');
{
  const c = TEMPLATES.proof_request_confirm('Lee', { to: 'ana@bakes.test', link: 'https://x/c' });
  ok('the reader confirms first', /Confirm/.test(c.subject) && c.html.includes('https://x/c'));
  const m = TEMPLATES.proof_request(null, { reader: 'Lee <Park>', org: 'Oak', readerEmail: 'lee@oak.test', purpose: R.PURPOSES.rental, months: 6, note: 'Unit <4B>', link: 'https://x/app/requests' });
  ok('the member sees who asked, for what, and can sign up', m.subject.startsWith('Lee <Park> asked') && m.html.includes('Lee &lt;Park&gt;') && m.html.includes('Unit &lt;4B&gt;') && m.html.includes('6 months') && /Sign up free/.test(m.html) && m.html.includes('lee@oak.test'));
  const a = TEMPLATES.proof_request_answered('Lee', { from: 'Ana Bakes', taken: 'Dec 20, 2026', coverage: 'Verified income goes back 7 months (you asked for 6).', link: 'https://x/r/abc' });
  ok('the reader gets the snapshot', /sent you a proof snapshot/.test(a.subject) && a.html.includes('7 months') && a.html.includes('https://x/r/abc'));
  ok('...or hears it was declined', /declined/.test(TEMPLATES.proof_request_answered('Lee', { declined: true, from: 'Ana' }).subject));
}

// ---------------------------------------------------------------- routes
function fakeSc(db) {
  return {
    from(t) {
      const f = []; let upd = null, ins = null, n = null, head = false;
      const run = () => {
        if (ins) { (db[t] = db[t] || []).push(...[].concat(ins).map(r => Object.assign({ created_at: new Date().toISOString() }, r))); return { data: null, error: null }; }
        let rows = (db[t] || []).filter(r => f.every(fn => fn(r)));
        if (q._del) { db[t] = (db[t] || []).filter(r => !rows.includes(r)); return { data: null, error: null }; }
        if (upd) rows.forEach(r => Object.assign(r, upd));
        if (n) rows = rows.slice(0, n);
        return head ? { count: rows.length, error: null } : { data: rows.map(r => Object.assign({}, r)), error: null };
      };
      const q = {
        select: (_, o) => { if (o && o.head) head = true; return q; }, order: () => q,
        insert: v => { ins = v; return q; }, update: v => { upd = v; return q; }, delete: () => { q._del = true; return q; },
        eq: (c, v) => { f.push(r => r[c] === v); return q; },
        neq: (c, v) => { f.push(r => r[c] !== v); return q; },
        is: (c, v) => { f.push(r => (r[c] == null ? null : r[c]) === v); return q; },
        gte: (c, v) => { f.push(r => r[c] != null && String(r[c]) >= v); return q; },
        in: (c, vs) => { f.push(r => vs.includes(r[c])); return q; },
        or: s => {
          const parts = s.match(/[a-z_]+\.(eq\.[^,]+|in\.\([^)]*\))/g);
          f.push(r => parts.some(p => { const [c, op, ...rest] = p.split('.'); const v = rest.join('.'); return op === 'eq' ? r[c] === v : v.slice(1, -1).split(',').includes(r[c]); }));
          return q;
        },
        limit: x => { n = x; return q; },
        maybeSingle: () => Promise.resolve(run()).then(r => ({ data: r.data ? r.data[0] || null : null, error: r.error })),
        then: (res, rej) => Promise.resolve(run()).then(res, rej)
      };
      return q;
    }
  };
}

const ANA = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', BO = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const P1 = '11111111-1111-4111-8111-111111111111', P2 = '22222222-2222-4222-8222-222222222222';
const SID = '33333333-3333-4333-8333-333333333333';
const db = {
  projects: [{ id: P1, user_id: ANA, name: 'Ana Bakes', slug: 'ana-bakes', proof_published: true, archived_at: null }, { id: P2, user_id: BO, name: 'Bo Builds', slug: 'bo-builds', proof_published: false, archived_at: null }],
  profiles: [{ id: ANA, display_name: 'Ana' }, { id: BO, display_name: 'Bo' }],
  proof_snapshots: [{ id: SID, project_id: P1, user_id: ANA, code: 'snapsnapsnapsnap', taken_at: '2026-12-01T10:00:00.000Z', sha256: 'f'.repeat(64), model: { name: 'Ana Bakes', taken: '2026-12-01T10:00:00.000Z', income: { firstVerified: '2026-03-01' } } }],
  proof_requests: []
};
require.cache[require.resolve('../src/supabase')] = { id: 'sb', loaded: true, exports: { serviceClient: () => fakeSc(db) } };
const mailer = require('../src/mailer');
const sent = [];
let mailDown = false;
mailer.send = async (type, to, name, o) => { if (mailDown) return false; sent.push({ type, to, o }); return true; };
mailer.emailOf = async (_, id) => (id === ANA ? 'ana@bakes.test' : 'bo@builds.test');
const SNAP = require('../src/proof/snapshot');
SNAP.take = async (_, p, userId) => {
  const s = { id: '44444444-4444-4444-8444-444444444444', project_id: p.id, user_id: userId, code: 'newnewnewnewnew1', taken_at: new Date().toISOString(), sha256: 'e'.repeat(64), model: { name: p.name, taken: new Date().toISOString(), income: null } };
  db.proof_snapshots.push(s);
  return { snapshot: s };
};
const routes = require('../src/routes/requests');

let who = null;
const app = express();
app.set('view engine', 'ejs');
app.set('views', path.join(__dirname, '..', 'views'));
Object.assign(app.locals, { P: require('../src/proof/numbers'), K: require('../src/proof/kinds'), F: require('../src/features') });
app.use(express.urlencoded({ extended: false }));
app.use((req, res, next) => { req.user = who; Object.assign(res.locals, { user: who, profile: null, currentPath: req.path, flags: {}, flashErr: null }); next(); });
app.use('/app/requests', (req, res, next) => (req.user ? next() : res.redirect('/login')), routes.ws);
app.use('/', routes.pub);
app.use((err, req, res, next) => { console.error(err); res.status(500).send('error: ' + err.message); });

function call(server, method, url, body) {
  return new Promise((resolve, reject) => {
    const data = body ? new URLSearchParams(body).toString() : '';
    const r = http.request({ host: '127.0.0.1', port: server.address().port, path: url, method, headers: body ? { 'Content-Type': 'application/x-www-form-urlencoded', 'Content-Length': Buffer.byteLength(data) } : {} }, res => {
      let s = ''; res.on('data', c => (s += c)); res.on('end', () => resolve({ status: res.statusCode, body: s, headers: res.headers }));
    });
    r.on('error', reject); r.end(data);
  });
}
const linkOf = type => { const m = sent.filter(x => x.type === type).pop(); return m && m.o.template.link; };

(async () => {
  const server = http.createServer(app);
  await new Promise(r => server.listen(0, r));
  try {
    console.log('\nthe reader asks by email');
    let r = await call(server, 'GET', '/request');
    ok('the form opens, private and without analytics', r.status === 200 && r.body.includes('name="to_email"') && /noindex/.test(r.body) && !r.body.includes('googletagmanager'));
    r = await call(server, 'POST', '/request', Object.assign({}, good, { purpose: '' }));
    ok('a missing field is explained', r.status === 400 && r.body.includes('Choose what the proof is for') && r.body.includes('value="Lee@Oak.test"'));
    r = await call(server, 'POST', '/request', good);
    const req1 = db.proof_requests[0];
    ok('a good one is saved unconfirmed, and the reader is asked to confirm', r.status === 200 && /Check your email/.test(r.body) && req1 && req1.status === 'unconfirmed' && sent.length === 1 && sent[0].type === 'proof_request_confirm' && sent[0].to === 'lee@oak.test');
    ok('...with no member email stored anywhere', !JSON.stringify(db.proof_requests).includes('bakes.test'));
    const confirm = new URL(linkOf('proof_request_confirm')).pathname + new URL(linkOf('proof_request_confirm')).search;
    r = await call(server, 'GET', confirm);
    ok('the confirm link asks before sending (mail scanners open links)', r.status === 200 && /Confirm and send/.test(r.body) && req1.status === 'unconfirmed');
    r = await call(server, 'POST', '/request/confirm/' + req1.id, { t: 'forged' });
    ok('a forged token sends nothing', /doesn&#39;t work|doesn't work/.test(r.body) && req1.status === 'unconfirmed');
    r = await call(server, 'POST', '/request/confirm/' + req1.id, { t: new URL(linkOf('proof_request_confirm')).searchParams.get('t') });
    const toMember = sent.filter(x => x.type === 'proof_request').pop();
    ok('confirming opens it and emails the member', req1.status === 'open' && req1.confirmed_at && toMember && toMember.to === 'ana@bakes.test' && toMember.o.template.months === 6 && /\/app\/requests$/.test(toMember.o.template.link));
    ok('...and gives the reader their status page', r.body.includes('/r/' + req1.code));
    const n = sent.length;
    await call(server, 'POST', '/request/confirm/' + req1.id, { t: new URL(linkOf('proof_request_confirm')).searchParams.get('t') });
    ok('confirming twice emails once', sent.length === n);
    r = await call(server, 'GET', '/r/' + req1.code);
    ok('the status page says it is waiting', r.status === 200 && /Waiting for an answer/.test(r.body) && r.headers['cache-control'] === 'private, no-store' && !r.body.includes('googletagmanager'));
    ok('...and never sends its link on as a referrer', r.headers['referrer-policy'] === 'no-referrer');

    console.log('\nfrom a proof page');
    r = await call(server, 'GET', '/request?to=ana-bakes');
    ok('the form names the page and asks for no email', r.body.includes('Ask Ana for proof') && r.body.includes('value="ana-bakes"') && !r.body.includes('name="to_email"'));
    r = await call(server, 'POST', '/request', Object.assign({}, good, { to_email: '', to: 'bo-builds' }));
    ok('an unpublished page can\'t be asked', r.status === 400 && db.proof_requests.length === 1);
    await call(server, 'POST', '/request', Object.assign({}, good, { reader_email: 'kim@bank.test', reader_name: 'Kim', purpose: 'loan', months: '12', to_email: '', to: 'ana-bakes' }));
    const req2 = db.proof_requests[1];
    await call(server, 'POST', '/request/confirm/' + req2.id, { t: new URL(linkOf('proof_request_confirm')).searchParams.get('t') });
    ok('confirming finds the owner\'s email from the project', req2.status === 'open' && req2.to_project === P1 && sent.filter(x => x.type === 'proof_request').pop().o.template.project === 'Ana Bakes');

    console.log('\nlimits');
    {
      const before = db.proof_requests.length;
      db.proof_requests.push({ id: 'x1', code: 'x', status: 'open', to_hash: R.toHash('ana@bakes.test'), confirmed_at: new Date().toISOString(), created_at: new Date().toISOString(), reader_email: 'q@q.test' });
      await call(server, 'POST', '/request', Object.assign({}, good, { reader_email: 'sam@x.test', reader_name: 'Sam', to_email: '', to: 'ana-bakes' }));
      const req3 = db.proof_requests[db.proof_requests.length - 1];
      r = await call(server, 'POST', '/request/confirm/' + req3.id, { t: new URL(linkOf('proof_request_confirm')).searchParams.get('t') });
      ok('a member\'s daily limit counts requests to their email and their pages together', /Try again tomorrow/.test(r.body) && req3.status === 'unconfirmed');
      db.proof_requests.splice(before);
    }
    for (let i = 0; i < 4; i++) await call(server, 'POST', '/request', Object.assign({}, good, { to_email: 'x' + i + '@y.test' }));
    r = await call(server, 'POST', '/request', Object.assign({}, good, { to_email: 'z@y.test' }));
    ok('a reader can send ' + R.PER_READER_DAY + ' a day', r.status === 429 && db.proof_requests.filter(x => x.reader_email === 'lee@oak.test').length === R.PER_READER_DAY);

    console.log('\nwhen email fails');
    {
      mailDown = true;
      const before = db.proof_requests.length;
      r = await call(server, 'POST', '/request', Object.assign({}, good, { reader_email: 'mo@x.test', reader_name: 'Mo' }));
      ok('the reader is told, and nothing is left waiting', r.status === 503 && /could not send/.test(r.body) && db.proof_requests.length === before);
      mailDown = false;
      await call(server, 'POST', '/request', Object.assign({}, good, { reader_email: 'mo@x.test', reader_name: 'Mo' }));
      const rq = db.proof_requests[db.proof_requests.length - 1];
      const t = new URL(linkOf('proof_request_confirm')).searchParams.get('t');
      mailDown = true;
      r = await call(server, 'POST', '/request/confirm/' + rq.id, { t });
      ok('if the member can\'t be emailed, the request goes back to unconfirmed', /couldn&#39;t reach them|couldn't reach them/.test(r.body) && rq.status === 'unconfirmed' && rq.confirmed_at === null);
      mailDown = false;
      r = await call(server, 'POST', '/request/confirm/' + rq.id, { t });
      ok('...and the same link tries again', rq.status === 'open');
      db.proof_requests.splice(before);
    }

    console.log('\nthe member answers');
    who = { id: BO, email: 'bo@builds.test' };
    r = await call(server, 'GET', '/app/requests');
    ok('another member sees none of them', r.status === 200 && /No open requests/.test(r.body));
    r = await call(server, 'POST', '/app/requests/' + req1.id + '/answer', { snapshot: 'new:' + P2 });
    ok('...and can\'t answer them', /closed or has expired/.test(decodeURIComponent(r.headers.location)) && req1.status === 'open');
    who = { id: ANA, email: 'Ana@Bakes.test' };
    r = await call(server, 'GET', '/app/requests');
    ok('the member sees both: by email and by page', r.body.includes('Lee Park') && r.body.includes('Kim') && r.body.includes('Unit 4B') && r.body.includes('value="' + SID + '"') && r.body.includes('value="new:' + P1 + '"'));
    ok('...with how far back each snapshot goes', r.body.includes('9 months verified'));
    ok('the open count finds them', (await routes.openCount(who)) === 2 && (await routes.openCount({ id: BO, email: 'bo@builds.test' })) === 0);
    r = await call(server, 'POST', '/app/requests/' + req1.id + '/answer', { snapshot: SID });
    const ans = sent.filter(x => x.type === 'proof_request_answered').pop();
    ok('sending a snapshot closes the request and emails the reader', req1.status === 'fulfilled' && req1.snapshot_id === SID && req1.user_id === ANA && req1.project_id === P1 && ans.to === 'lee@oak.test' && /9 months \(you asked for 6\)/.test(ans.o.template.coverage));
    r = await call(server, 'POST', '/app/requests/' + req1.id + '/answer', { snapshot: SID });
    ok('it can\'t be answered twice', /closed/.test(decodeURIComponent(r.headers.location)) && sent.filter(x => x.type === 'proof_request_answered').length === 1);
    r = await call(server, 'GET', '/r/' + req1.code);
    ok('the reader\'s page links the snapshot and says how far back it goes', r.body.includes('/snapshot/snapsnapsnapsnap') && r.body.includes('/snapshot/snapsnapsnapsnap.pdf') && r.body.includes('Verified income goes back 9 months'));
    r = await call(server, 'POST', '/app/requests/' + req2.id + '/answer', { snapshot: 'new:' + P2 });
    ok('a member can\'t send another member\'s project', /Choose one of your projects/.test(decodeURIComponent(r.headers.location)) && req2.status === 'open');
    r = await call(server, 'POST', '/app/requests/' + req2.id + '/answer', { snapshot: 'new:' + P1 });
    ok('a new snapshot can be taken to answer', req2.status === 'fulfilled' && req2.snapshot_id === '44444444-4444-4444-8444-444444444444');
    const own = db.proof_requests.find(x => x.status === 'unconfirmed');
    own.status = 'open'; own.confirmed_at = new Date().toISOString(); own.to_hash = R.toHash('ana@bakes.test');
    await call(server, 'POST', '/app/requests/' + own.id + '/decline', {});
    ok('declining closes it and tells the reader', own.status === 'declined' && sent.filter(x => x.type === 'proof_request_answered').pop().o.template.declined === true);
    r = await call(server, 'GET', '/app/requests');
    ok('answered requests are listed', /Answered/.test(r.body) && /Declined/.test(r.body));
    ok('...on a page with no analytics and no referrer, since it shows readers\' emails and links', !r.body.includes('googletagmanager') && r.headers['referrer-policy'] === 'no-referrer');
    db.projects[0].archived_at = '2026-12-02T00:00:00Z';
    r = await call(server, 'GET', '/r/' + req1.code);
    ok('archiving the project hides the snapshot from the reader too', /no longer available/.test(r.body) && !r.body.includes('snapsnapsnapsnap'));
    r = await call(server, 'GET', '/app/requests');
    ok('...and its snapshots can\'t be sent', !r.body.includes('value="' + SID + '"'));
    db.projects[0].archived_at = null;
    db.proof_snapshots = db.proof_snapshots.filter(s => s.id !== SID);
    r = await call(server, 'GET', '/r/' + req1.code);
    ok('a deleted snapshot is reported to the reader', /no longer available/.test(r.body));
    db.proof_requests.push({ id: '55555555-5555-4555-8555-555555555555', code: 'oldoldoldoldold1', reader_name: 'Old', reader_email: 'o@o.test', purpose: 'other', months: 3, to_hash: R.toHash('ana@bakes.test'), status: 'open', confirmed_at: '2026-01-01T00:00:00Z', created_at: '2026-01-01T00:00:00Z' });
    r = await call(server, 'POST', '/app/requests/55555555-5555-4555-8555-555555555555/answer', { snapshot: 'new:' + P1 });
    ok('an expired request can\'t be answered', /expired/.test(decodeURIComponent(r.headers.location)));
    r = await call(server, 'GET', '/r/' + db.proof_requests.find(x => x.status === 'unconfirmed').code);
    ok('an unconfirmed request has no status page', r.status === 404);
  } finally { server.close(); }
  console.log(fail ? `\n${fail} failed` : '\nall passed');
  process.exit(fail ? 1 : 0);
})();
