// The weekly check-in email (src/weekly.js), its template and the link that
// turns it off (src/routes/email_prefs.js).
//
//   node test/weekly.js

process.env.SUPABASE_SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY || 'test-service-key';
const fs = require('fs');
const path = require('path');
const ejs = require('ejs');
const W = require('../src/weekly');
const { TEMPLATES } = require('../src/mailer');

let fail = 0;
const ok = (name, cond, detail) => {
  if (!cond) fail++;
  console.log(`  ${cond ? '✓' : '✗'} ${name}${detail !== undefined ? '  — ' + detail : ''}`);
};

// An in-memory stand-in for the service client: filters, limit, update.
function fakeSc(db) {
  return {
    from(t) {
      const f = []; let upd = null, n = null;
      const q = {
        select: () => q, order: () => q,
        update: v => { upd = v; return q; },
        eq: (c, v) => { f.push(r => r[c] === v); return q; },
        is: (c, v) => { f.push(r => (r[c] == null ? null : r[c]) === v); return q; },
        gt: (c, v) => { f.push(r => r[c] != null && String(r[c]) > v); return q; },
        gte: (c, v) => { f.push(r => r[c] != null && String(r[c]) >= v); return q; },
        in: (c, vs) => { f.push(r => vs.includes(r[c])); return q; },
        limit: x => { n = x; return q; },
        range: (a, b) => { q._r = [a, b]; return q; },
        then: (res, rej) => {
          let rows = (db[t] || []).filter(r => f.every(fn => fn(r)));
          if (upd) rows.forEach(r => Object.assign(r, upd));
          else if (q._r) rows = rows.slice(q._r[0], q._r[1] + 1);
          else if (n) rows = rows.slice(0, n);
          return Promise.resolve({ data: rows.map(r => Object.assign({}, r)), error: null }).then(res, rej);
        }
      };
      return q;
    }
  };
}

const NOW = new Date('2026-12-14T14:00:00Z');   // a Monday
const at = s => new Date(s);

console.log('\nwhen it goes out');
ok('not before Monday 13:00 UTC', !W.due(at('2026-12-14T12:59:00Z')) && W.due(at('2026-12-14T13:00:00Z')));
ok('...until the end of Tuesday, not later in the week', W.due(at('2026-12-15T23:59:00Z')) && !W.due(at('2026-12-16T00:00:00Z')) && !W.due(at('2026-12-20T15:00:00Z')));

console.log('\nthe off link');
const U = '11111111-1111-4111-8111-111111111111';
ok('a signed link checks out for its member only', W.checkToken(U, W.token(U)) && !W.checkToken('22222222-2222-4222-8222-222222222222', W.token(U)) && !W.checkToken(U, 'x'.repeat(32)) && !W.checkToken('not-an-id', W.token('not-an-id')));

console.log('\none project\'s week');
const proj = { id: 'p1', name: 'Ana Bakes', income_sources: null };
const data = {
  checkins: [
    { project_id: 'p1', week_start: '2026-12-07', goal: 'Get 3 new leads', goal_measure: 'leads', goal_target: 3 },
    { project_id: 'p1', week_start: '2026-12-14', goal: 'Call 5 offices', goal_measure: 'none' },
    { project_id: 'p2', week_start: '2026-12-07', goal: 'Other project', goal_measure: 'none', goal_done: true }
  ],
  leads: [
    { project_id: 'p1', stage: 'new', came_in_at: '2026-12-08' }, { project_id: 'p1', stage: 'new', came_in_at: '2026-12-09' },
    { project_id: 'p1', stage: 'new', came_in_at: '2026-12-14' }, { project_id: 'p2', stage: 'new', came_in_at: '2026-12-08' }
  ],
  evidence: [{ project_id: 'p1', created_at: '2026-12-10T10:00:00Z' }],
  testimonials: [{ project_id: 'p1', created_at: '2026-12-11T10:00:00Z' }],
  experiments: [],
  income: [
    { entry_type: 'revenue', amount: 120, entry_date: '2026-12-08' }, { entry_type: 'revenue', amount: 80.5, entry_date: '2026-12-13' },
    { entry_type: 'revenue', amount: 999, entry_date: '2026-12-14' }, { entry_type: 'revenue', amount: 50, entry_date: '2026-12-06' }
  ]
};
const sum = W.summarize(proj, data, { week: '2026-12-14', site: 'https://nobossly.com' });
ok('last week\'s goal is counted from the project', sum.lastGoal && sum.lastGoal.text === 'Get 3 new leads' && sum.lastGoal.value === 2 && sum.lastGoal.target === 3 && !sum.lastGoal.done, JSON.stringify(sum.lastGoal));
ok('last week\'s numbers count only last week and this project', sum.last.income === 200.5 && sum.last.leads === 2 && sum.last.testimonials === 1 && sum.last.notes === 1, JSON.stringify(sum.last));
ok('this week\'s goal, and a link to the project', sum.thisGoal === 'Call 5 offices' && sum.url === 'https://nobossly.com/app/p/p1');

console.log('\nthe email');
const none = W.summarize({ id: 'p2', name: '<b>Shop</b>' }, { checkins: [] }, { week: '2026-12-14', site: 'https://nobossly.com' });
const mail = TEMPLATES.weekly_checkin('Ana', { projects: [sum, none], off: 'https://nobossly.com/email/weekly-off?u=x&t=y' });
ok('it asks for a goal where there is none', mail.subject === 'Your week: set a goal for <b>Shop</b>' && mail.html.includes('No goal yet this week') && mail.html.includes("Set this week's goal"));
ok('...shows last week\'s goal, numbers and this week\'s goal', mail.html.includes('2 of 3') && mail.html.includes('$200.5 income, 2 new leads, 1 testimonial, 1 note.') && mail.html.includes('Call 5 offices'));
ok('...escapes what members typed, and links the off switch', mail.html.includes('&lt;b&gt;Shop&lt;/b&gt;') && !mail.html.includes('<b>Shop</b>') && mail.html.includes('/email/weekly-off?u=x&amp;t=y'));
ok('...and says nothing was logged when nothing was', mail.html.includes('Last week: nothing logged.'));

(async () => {
  console.log('\nwho gets it');
  const recent = '2026-12-10T00:00:00Z';
  const prof = (id, extra) => Object.assign({ id, username: id, onboarding_completed: true, last_active_at: recent }, extra);
  const db = {
    profiles: [prof('a', { last_active_at: null }), prof('arch'), prof('off', { weekly_digest_enabled: false }), prof('unsub', { unsubscribed_all: true }), prof('gone', { account_status: 'deactivated' }),
      prof('deleting', { delete_requested_at: recent }), prof('idle', { last_active_at: '2026-09-01T00:00:00Z' }), prof('new', { onboarding_completed: false }),
      prof('noproj'), prof('done'), prof('b')],
    projects: ['a', 'off', 'unsub', 'gone', 'deleting', 'idle', 'new', 'done', 'b'].map(u => ({ id: 'p-' + u, user_id: u, name: 'P ' + u, archived_at: null, opened_at: u === 'idle' ? '2026-09-01T00:00:00Z' : recent }))
      .concat([{ id: 'p-noproj', user_id: 'noproj', name: 'Archived', archived_at: recent, opened_at: recent },
        { id: 'p-arch1', user_id: 'arch', name: 'Archived today', archived_at: recent, opened_at: recent },
        { id: 'p-arch2', user_id: 'arch', name: 'Still open', archived_at: null, opened_at: '2026-08-01T00:00:00Z' }]),
    email_log: [{ user_id: 'done', email_type: 'weekly_checkin', created_at: '2026-12-14T13:30:00Z' }, { user_id: 'b', email_type: 'weekly_checkin', created_at: '2026-12-08T13:30:00Z' }],
    checkins: [], leads: [], evidence: [], testimonials: [], experiments: [], revenue_entries: []
  };
  const sent = [];
  const mailer = {
    enabled: () => true, SITE: 'https://nobossly.com', emailOf: async (sc, id) => id + '@example.com',
    send: async (type, to, name, opts) => { sent.push({ type, to, opts }); db.email_log.push({ user_id: opts.userId, email_type: type, created_at: NOW.toISOString() }); return true; }
  };
  const sc = fakeSc(db);
  const r = await W.run(sc, { now: NOW, mailer });
  ok('sent to opted-in members who opened a project in 60 days with a project who have not had it this week', r.sent === 3 && sent.map(s => s.opts.userId).sort().join(',') === 'a,arch,b', JSON.stringify(sent.map(s => s.opts.userId)));
  ok('...with a one-click unsubscribe header', /^<https:\/\/nobossly\.com\/email\/weekly-off\?u=a&t=[0-9a-f]{32}>$/.test(sent.find(s => s.opts.userId === 'a').opts.headers['List-Unsubscribe']) && sent[0].opts.headers['List-Unsubscribe-Post'] === 'List-Unsubscribe=One-Click');
  const again = await W.run(sc, { now: new Date('2026-12-14T14:30:00Z'), mailer });
  ok('the next pass sends nothing more', again.sent === 0 && sent.length === 3);
  ok('not due, nothing is read', (await W.run({ from: () => { throw new Error('read'); } }, { now: at('2026-12-17T14:00:00Z'), mailer })).skipped === 'not due');
  ok('without the Resend key, nothing is sent', (await W.run(sc, { now: NOW, mailer: Object.assign({}, mailer, { enabled: () => false }) })).skipped === 'RESEND_API_KEY unset');
  const capped = { profiles: ['x1', 'x2', 'x3'].map(id => prof(id)), projects: ['x1', 'x2', 'x3'].map(u => ({ id: 'p-' + u, user_id: u, name: u, archived_at: null, opened_at: recent })), email_log: [] };
  const c = await W.run(fakeSc(capped), { now: NOW, mailer: Object.assign({}, mailer, { send: async (t, to, n, o) => { capped.email_log.push({ user_id: o.userId, email_type: t, created_at: NOW.toISOString() }); return true; } }), perPass: 2 });
  ok('a pass sends at most perPass, the rest go next pass', c.sent === 2);
  const many = { profiles: [], projects: [], email_log: [] };
  for (let i = 0; i < 1500; i++) {
    const id = 'm' + String(i).padStart(4, '0');
    many.profiles.push(prof(id));
    many.projects.push({ id: 'p-' + id, user_id: id, name: id, archived_at: null, opened_at: recent });
    if (i < 1200) many.email_log.push({ user_id: id, email_type: 'weekly_checkin', created_at: '2026-12-14T13:10:00Z' });
  }
  const got = [];
  await W.run(fakeSc(many), { now: NOW, perPass: 1000, mailer: Object.assign({}, mailer, { send: async (t, to, n, o) => { got.push(o.userId); return true; } }) });
  ok('past 1,000 rows: no repeats, and members on later pages still get it', got.length === 300 && got.every(id => id >= 'm1200'), got.length);

  console.log('\nthe off link page');
  const view = d => ejs.render(fs.readFileSync(path.join(__dirname, '..', 'views', 'email_off.ejs'), 'utf8'), Object.assign({ user: null, title: 'Weekly emails', currentPath: '/email/weekly-off' }, d), { filename: path.join(__dirname, '..', 'views', 'email_off.ejs') });
  let html;
  try { html = view({ u: U, t: W.token(U), done: false }); } catch (e) { html = 'ERR ' + e.message; }
  ok('asks before turning it off', html.includes('Turn off weekly emails') && html.includes('method="post"') && html.includes(W.token(U)), html.slice(0, 120));
  try { html = view({ u: U, t: W.token(U), done: true }); } catch (e) { html = 'ERR ' + e.message; }
  ok('...then says it is off', html.includes('Weekly emails are off'));
  const app = require('../server');
  const server = app.listen(0);
  const base = 'http://127.0.0.1:' + server.address().port;
  const bad = await fetch(base + '/email/weekly-off?u=' + U + '&t=nope');
  const good = await fetch(base + '/email/weekly-off?u=' + U + '&t=' + W.token(U));
  const badPost = await fetch(base + '/email/weekly-off?u=' + U + '&t=nope', { method: 'POST' });
  ok('a link with a wrong signature is refused, a right one asks to confirm, without analytics', bad.status === 400 && badPost.status === 400 && good.status === 200 && (h => h.includes('Turn off weekly emails') && !h.includes('googletagmanager'))(await good.text()), bad.status + ' ' + badPost.status + ' ' + good.status);
  server.close();

  console.log(fail ? `\n${fail} failed` : '\nAll good');
  process.exit(fail ? 1 : 0);
})();
