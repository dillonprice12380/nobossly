// The revenue goal: $1,000,000 a year unless the member changes it, measured
// over the last 12 months of the income log (src/goal.js).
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

console.log('\nProgress over the last 12 months:');
{
  const p = goal.progress([], undefined, NOW);
  ok('nothing logged: $0 of $1,000,000, all of it to go', p.earned === 0 && p.pct === 0 && p.left === 1000000 && !p.reached && p.pace === null);
  ok('the goal spread over a year', p.perMonth === 83333.33);
  ok('the window starts a year ago tomorrow', p.from === '2025-12-01', p.from);
}
{
  const rows = [
    pay('2025-11-30', 9999),    // a year and a day ago: outside
    pay('2025-12-01', 1000),    // first day counted
    pay('2026-08-15', 20000), pay('2026-09-10', 30000), pay('2026-10-05', 40000),
    pay('2026-11-29', 9000),
    pay('2026-12-02', 5000),    // dated in the future: not yet income
    { entry_date: '2026-10-01', amount: -50 }
  ];
  const p = goal.progress(rows, 1000000, NOW);
  ok('only the last 12 months count', p.earned === 100000, p.earned);
  ok('10% of a million', p.pct === 10 && p.left === 900000, p.pct);
  ok('pace: the last 3 complete months, as a year', p.pace === (20000 + 30000 + 40000) / 3 * 12, p.pace);
  const small = goal.progress([pay('2026-11-01', 1234)], 1000000, NOW);
  ok('small progress still shows (one decimal under 10%)', small.pct === 0.1, small.pct);
  const hit = goal.progress(rows, 50000, NOW);
  ok('a smaller goal can be reached, capped at 100%', hit.reached && hit.pct === 100 && hit.left === 0);
}

console.log('\nOn the dashboard:');
{
  const L = layout.resolve(null, {});
  ok('the goal is the first card across the top', L.top[0] === 'goal', L.top.join(','));
  const render = locals => ejs.render(fs.readFileSync(path.join(ROOT, 'views/dashboard/sections/goal.ejs'), 'utf8'), locals,
    { filename: path.join(ROOT, 'views/dashboard/sections/goal.ejs') });
  let h = render({ goal: Object.assign(goal.progress([], 1000000, NOW), { canChange: true }) });
  ok('a new member sees $1,000,000 a year, and how to fill it in', h.includes('$1,000,000 a year') && h.includes('the starting goal') && h.includes('href="/budget/import"'));
  ok('...and can change it', h.includes('action="/dashboard/goal"') && h.includes('name="goal"') && !h.includes('Back to $1,000,000'));
  h = render({ goal: Object.assign(goal.progress([pay('2026-10-01', 60000)], 250000, NOW), { canChange: true }) });
  ok('a changed goal shows its own number and a way back', h.includes('$250,000 a year') && h.includes('$60,000') && h.includes('24%') && h.includes('Back to $1,000,000'));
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
