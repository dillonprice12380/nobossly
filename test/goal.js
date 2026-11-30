// The revenue goal: $1,000,000 in total (all-time) revenue unless the member
// changes it (src/goal.js).
//
//   node test/goal.js

const fs = require('fs');
const path = require('path');
const ejs = require('ejs');
const goal = require('../src/goal');
const layout = require('../src/dashboard_layout');

const ROOT = path.join(__dirname, '..');
let fail = 0;
const ok = (name, cond, detail) => {
  if (!cond) fail++;
  console.log(`  ${cond ? '✓' : '✗'} ${name}${detail !== undefined ? '  (' + detail + ')' : ''}`);
};
const NOW = new Date('2026-11-30T15:00:00Z');
const pay = (d, amount) => ({ entry_date: d, amount });

console.log('The goal:');
ok('starts at $1,000,000', goal.DEFAULT_GOAL === 1000000 && goal.goalOf(null) === 1000000 && goal.goalOf({}) === 1000000);
ok('a workspace\'s own goal wins', goal.goalOf({ revenue_goal: '250000.00' }) === 250000);
ok('typed goals are read the way people write them',
  goal.parseGoal('250,000') === 250000 && goal.parseGoal('$1.5m') === 1500000 && goal.parseGoal('750k') === 750000 && goal.parseGoal(' 2B ') === 2e9,
  [goal.parseGoal('250,000'), goal.parseGoal('$1.5m'), goal.parseGoal('750k')].join(' '));
ok('nonsense, zero, negatives and huge numbers are refused',
  [null, '', 'lots', '0', '-5', '1e6', '2000b', '1,2,3x'].every(v => goal.parseGoal(v) === null));

console.log('\nProgress, all-time:');
{
  const p = goal.progress([], undefined, NOW);
  ok('nothing logged: $0 of $1,000,000, all of it to go', p.earned === 0 && p.pct === 0 && p.left === 1000000 && !p.reached && p.perMonth === null && p.toGo === null && p.first === null);
}
{
  const rows = [
    pay('2019-04-02', 50000),   // years ago: still counts
    pay('2025-11-30', 9999),
    pay('2026-08-15', 20000), pay('2026-09-10', 30000), pay('2026-10-05', 40000),
    pay('2026-11-29', 9000),
    pay('2026-12-02', 5000),    // dated in the future: not yet income
    { entry_date: '2026-10-01', amount: -50 }
  ];
  const p = goal.progress(rows, 1000000, NOW);
  ok('every payment ever counts, up to today', p.earned === 158999, p.earned);
  ok('15% of a million', p.pct === 15 && p.left === 841001, p.pct);
  ok('the pace is the last 3 complete months', p.perMonth === 30000, p.perMonth);
  ok('time to go at that pace, in plain words', p.toGo.months === 29 && p.toGo.label === '2 years 5 months', JSON.stringify(p.toGo));
  ok('it knows when the member started', p.first === '2019-04');
  const small = goal.progress([pay('2026-11-01', 1234)], 1000000, NOW);
  ok('small progress still shows (one decimal under 10%)', small.pct === 0.1, small.pct);
  ok('no pace in the last 3 months, no time estimate', small.perMonth === null && small.toGo === null);
  const hit = goal.progress(rows, 150000, NOW);
  ok('a smaller goal can be reached, capped at 100%', hit.reached && hit.pct === 100 && hit.left === 0 && hit.toGo === null);
  const slow = goal.progress([pay('2026-10-10', 10)], 1000000, NOW);
  ok('a pace that would take over 100 years gives no estimate', slow.toGo === null);
  ok('spans read naturally', goal.spanLabel(1) === '1 month' && goal.spanLabel(12) === '1 year' && goal.spanLabel(14) === '1 year 2 months');
}

console.log('\nOn the dashboard:');
{
  const L = layout.resolve(null, {});
  ok('the goal is the first card across the top', L.top[0] === 'goal', L.top.join(','));
  const render = locals => ejs.render(fs.readFileSync(path.join(ROOT, 'views/dashboard/sections/goal.ejs'), 'utf8'), locals,
    { filename: path.join(ROOT, 'views/dashboard/sections/goal.ejs') });
  let h = render({ goal: Object.assign(goal.progress([], 1000000, NOW), { canChange: true }) });
  ok('a new member sees $1,000,000 in revenue, and how to fill it in', h.includes('$1,000,000 in revenue') && h.includes('the starting goal') && h.includes('href="/budget/import"'));
  ok('...and can change it', h.includes('action="/dashboard/goal"') && h.includes('name="goal"') && !h.includes('Back to $1,000,000'));
  h = render({ goal: Object.assign(goal.progress([pay('2026-10-01', 60000)], 250000, NOW), { canChange: true }) });
  ok('a changed goal shows its own number and a way back', h.includes('$250,000 in revenue') && h.includes('$60,000') && h.includes('24%') && h.includes('to go at that pace') && h.includes('Back to $1,000,000'));
  h = render({ goal: Object.assign(goal.progress([], 1000000, NOW), { canChange: false }) });
  ok('before the workspace exists there is nothing to change', !h.includes('action="/dashboard/goal"'));
  ok('no goal data, no card', render({ goal: null }).trim() === '');
}

console.log('\nSaving it:');
{
  const src = fs.readFileSync(path.join(ROOT, 'src/routes/dashboard.js'), 'utf8');
  ok('the goal is saved on the member\'s own workspace only', /from\('workspaces'\)\.update\(\{ revenue_goal: amount \}\)\s*\.eq\('id', req\.workspace\.id\)\.eq\('owner_id', req\.user\.id\)/.test(src));
  ok('the reset goes back to $1,000,000', /reset \? goal\.DEFAULT_GOAL/.test(src));
  const sql = fs.readFileSync(path.join(ROOT, 'migrations/2026-11-30_workspaces.sql'), 'utf8');
  ok('the database default is $1,000,000 too', /revenue_goal\s+numeric\(14,2\) not null default 1000000/.test(sql) && sql.includes('check (revenue_goal > 0 and revenue_goal <= 1000000000000)'));
}

console.log(fail ? `\n${fail} failed` : '\nAll good');
process.exit(fail ? 1 : 0);
