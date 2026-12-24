// The proof workspace: the arithmetic (src/proof/numbers.js), what a proof
// page shows (src/proof/page.js), every new page rendering with real-shaped
// data, and the public site answering.
//
//   node test/proof.js

const fs = require('fs');
const path = require('path');
const http = require('http');
const ejs = require('ejs');
const P = require('../src/proof/numbers');
const K = require('../src/proof/kinds');
const page = require('../src/proof/page');

let fail = 0;
const ok = (name, cond, detail) => {
  if (!cond) fail++;
  console.log(`  ${cond ? '✓' : '✗'} ${name}${detail !== undefined ? '  — ' + detail : ''}`);
};
const NOW = new Date('2026-12-03T15:00:00Z');

console.log('\nWhere income came from:');
ok('a connector row is verified, named by its provider', P.originOf({ external_id: 'stripe:ch_1' }).provenance === 'verified' && P.originOf({ external_id: 'impact:9' }).provider === 'impact');
ok('a CSV row is imported', P.originOf({ origin: 'csv' }).provenance === 'imported');
ok('a connector row paid from the owner\'s own email is self-reported, not verified', (o => o.provenance === 'self' && o.provider === 'stripe' && o.owner)(P.originOf({ external_id: 'stripe:ch_2', from_owner: true })));
ok('...and is listed apart from that provider\'s other income', (inc => { const own = inc.providers.find(p => /paid by the owner/.test(p.label)); return own && own.provenance === 'self' && own.amount === 40 && inc.allTime.verified === 60 && inc.verifiedShare === 60; })(P.income([{ entry_type: 'revenue', amount: 60, entry_date: '2026-11-01', external_id: 'stripe:a' }, { entry_type: 'revenue', amount: 40, entry_date: '2026-11-02', external_id: 'stripe:b', from_owner: true }], { now: new Date('2026-12-01T12:00:00Z') })));
const badge = (verified, imported, self) => P.incomeLabel({ allTime: { total: verified + imported + self, verified, imported }, verifiedShare: Math.round(100 * verified / (verified + imported + self || 1)) });
ok('the income badge looks verified only from ' + P.VERIFIED_BADGE_MIN + '% verified', badge(80, 0, 20) === 'verified' && badge(79, 0, 21) === 'mixed' && badge(79.6, 0, 20.4) === 'mixed' && badge(5, 95, 0) === 'mixed');
ok('...otherwise it is labeled by where the rest came from', badge(0, 50, 50) === 'imported' && badge(0, 0, 10) === 'self' && badge(0, 0, 0) === 'self');
{
  const pay = (amount, date, key, extra) => Object.assign({ entry_type: 'revenue', amount, entry_date: date, external_id: 'stripe:' + Math.random(), payer_key: key }, extra);
  const cu = P.customers([pay(600, '2026-11-01', 'a'), pay(300, '2026-10-01', 'b'), pay(100, '2026-09-01', 'b'), pay(500, '2026-11-02', 'own', { from_owner: true }), pay(1000, '2026-11-03', null), pay(999, '2025-06-01', 'old'), { amount: 50, entry_date: '2026-11-01', payer_key: 'typed' }], { now: new Date('2026-12-01T12:00:00Z') });
  ok('customers: counted by payer, owner, typed and older payments left out', cu.count === 2 && cu.topShare === 60 && cu.knownShare === 50, JSON.stringify(cu));
  ok('...and nothing is claimed without a known payer', P.customers([pay(100, '2026-11-01', null)], { now: new Date('2026-12-01T12:00:00Z') }) === null);
}
ok('anything else is self-reported', P.originOf({}).provenance === 'self' && P.originOf({ origin: 'manual' }).provider === 'manual');
ok('a project can count only some sources', P.counts({ external_id: 'stripe:1' }, ['stripe']) && !P.counts({ external_id: 'stripe:1' }, ['shopify']) && P.counts({}, null));

console.log('\nIncome toward the goal:');
const rows = [
  { amount: 1000, entry_date: '2026-09-10', external_id: 'stripe:a' },
  { amount: 1200, entry_date: '2026-10-10', external_id: 'stripe:b' },
  { amount: 300, entry_date: '2026-10-20', origin: 'csv' },
  { amount: 1100, entry_date: '2026-11-05' },
  { amount: 500, entry_date: '2026-12-01', external_id: 'stripe:c' },
  { amount: 999, entry_date: '2026-11-05', entry_type: 'expense' },
  { amount: -50, entry_date: '2026-11-06' }
];
const inc = P.income(rows, { goal: 4500, now: NOW });
ok('12 months, ending this month', inc.series.length === 12 && inc.series[11].key === '2026-12' && inc.series[0].key === '2026-01');
ok('the pace is the average of the last three full months', inc.pace === 1200, inc.pace);
ok('this month is shown separately', inc.current.total === 500 && inc.current.verified === 500);
ok('progress and gap come from the pace', inc.progress === 27 && inc.gap === 3300, inc.progress + ' ' + inc.gap);
ok('expenses and negative amounts are left out', inc.allTime.total === 4100, inc.allTime.total);
ok('the verified share is honest', inc.verifiedShare === Math.round(100 * 2700 / 4100), inc.verifiedShare);
ok('sources are listed with their labels', inc.providers[0].provider === 'stripe' && inc.providers.find(p => p.provider === 'csv').provenance === 'imported' && inc.providers.find(p => p.provider === 'manual').provenance === 'self');
ok('no goal means no progress bar, not 0%', P.income(rows, { now: NOW }).progress === null);
ok('counting only Stripe drops the rest', P.income(rows, { sources: ['stripe'], now: NOW }).allTime.total === 2700);
ok('a range hides the exact amount', P.band(1200) === '$1,000 to $2,500' && P.band(0) === '$0' && P.band(400000) === 'over $250,000');

console.log('\nTracked numbers:');
const m = { id: 'm1', baseline: 10, target: 30, direction: 'up' };
const ms = P.metricSummary(m, [{ metric_id: 'm1', day: '2026-11-01', value: 12 }, { metric_id: 'm1', day: '2026-12-01', value: 20 }, { metric_id: 'x', day: '2026-12-01', value: 999 }]);
ok('latest value, change from baseline and progress to target', ms.latest === 20 && ms.change === 10 && ms.progress === 50 && ms.improving === true);
ok('lower-is-better numbers improve going down', P.metricSummary({ id: 'm', baseline: 10, direction: 'down' }, [{ metric_id: 'm', day: '2026-12-01', value: 6 }]).improving === true);
ok('no values: nothing made up', P.metricSummary(m, []).latest === null && P.metricSummary(m, []).progress === null);
ok('units format', P.fmtUnit(1234.5, 'money') === '$1,235' && P.fmtUnit(38, 'percent') === '38%' && P.fmtUnit(null, 'number') === '-');

console.log('\nChannel tests:');
const ct = P.channelResults({ hourly_rate: 30, channels: [
  { name: 'Flyers', cash: 100, hours: 10, leads: 8, customers: 4 },
  { name: 'Instagram', cash: 300, hours: 2, leads: 20, customers: 3 },
  { name: 'Cold email', cash: 0, hours: 12, leads: 6, customers: 0 }
] });
ok('time is counted at the hourly rate', ct.rows[0].cost === 400 && ct.rows[2].cost === 360);
ok('cost per lead and per customer', ct.rows[0].perLead === 50 && ct.rows[0].perCustomer === 100 && ct.rows[2].perCustomer === null);
ok('the cheapest per customer wins', ct.best === 'Flyers' && ct.basis === 'customer');
ok('with no customers yet, cheapest per lead leads', P.channelResults({ hourly_rate: 0, channels: [{ name: 'A', cash: 10, leads: 1 }, { name: 'B', cash: 10, leads: 5 }] }).best === 'B');

console.log('\nLeads:');
// Channels: entries, link clicks, the lead list and app data add up per channel.
const imp = P.channelImpact([{ id: 'a', name: 'Instagram' }, { id: 'b', name: 'Events', tracker_ref: 'k:t', tracker_as: 'leads' }, { id: 'z', name: 'Gone', archived_at: '2026-01-01' }], {
  entries: [{ channel_id: 'a', period_start: '2026-11-01', spend: 100, reach: 5000, customers: 2, source: 'csv' }, { channel_id: 'b', period_start: '2026-11-01', hours: 10, customers: 4, revenue: 400, source: 'manual' }, { channel_id: 'b', period_start: '2025-01-01', customers: 50, source: 'manual' }],
  links: [{ id: 'L', channel_id: 'a' }], linkDays: [{ link_id: 'L', day: '2026-11-10', clicks: 30 }],
  leads: [{ channel: 'instagram ', stage: 'won', value: 50, came_in_at: '2026-11-05' }, { channel: 'Events', stage: 'new', came_in_at: '2026-11-06' }],
  trackerDays: [{ connection_id: 'k', tracker: 't', day: '2026-11-07', new_items: 6 }], since: '2026-10-01', hourValue: 20 });
const ia = imp.rows.find(r => r.name === 'Instagram'), ib = imp.rows.find(r => r.name === 'Events');
ok('channels: as many as you like, archived ones left out', imp.rows.length === 2);
ok('channels: entries, link clicks and won leads add up', ia.customers === 3 && ia.clicks === 30 && ia.revenue === 50 && ia.cost === 100 && ia.perCustomer === 33.33);
ok('channels: hours count at your rate, app sign-ups count as leads, old entries stay outside the period', ib.cost === 200 && ib.leads === 7 && ib.customers === 4 && ib.perCustomer === 50);
ok('channels: ranked by impact, with the top one named', imp.rows[0].name === 'Events' && imp.top === 'Events' && imp.rows[0].bar === 100);
ok('a channel fed by a custom connection is sourced as custom, not as a verified connector', (r => r.sources.includes('custom') && !r.sources.includes('connector'))(P.channelImpact([{ id: 'c', name: 'My API', connection_id: 'k' }], { accounts: [{ id: 'k', provider: 'custom' }] }).rows[0]) && P.channelImpact([{ id: 'c', name: 'IG', connection_id: 'k' }], { accounts: [{ id: 'k', provider: 'instagram' }] }).rows[0].sources.includes('connector'));
ok('channels: ranking by lowest cost per customer flips the order', P.channelImpact([{ id: 'a', name: 'A' }, { id: 'b', name: 'B' }], { entries: [{ channel_id: 'a', period_start: '2026-11-01', spend: 100, customers: 1 }, { channel_id: 'b', period_start: '2026-11-01', spend: 100, customers: 4 }], rankBy: 'perCustomer' }).rows[0].name === 'B');
const csvRows = [['2026-11-03', '$12.50', '1,000', '20'], ['2026-11-20', '7.5', '500', '5'], ['2026-12-01', '10', '300', '3'], ['Total', '30', '1800', '28']];
const cplan = P.channelCsvPlan(csvRows, { date: '0', spend: '1', reach: '2', clicks: '3' }, { dateOf: require('../src/csv_import').dateOf, amountOf: v => require('../src/csv_import').amountOf(v) });
ok('channel CSV imports become one row per month, and the totals row is skipped', cplan.months.length === 2 && cplan.months[0].spend === 20 && cplan.months[0].reach === 1500 && cplan.months[1].clicks === 3 && cplan.skipped === 1);
const g = P.channelCsvGuess(['Reporting starts', 'Amount spent (USD)', 'Impressions', 'Link clicks', 'Results', 'Purchases conversion value']);
ok('channel CSV columns are guessed from common export headers', g.date === '0' && g.spend === '1' && g.reach === '2' && g.clicks === '3' && g.leads === '4' && g.revenue === '5');

const ls = P.leadStats([
  { stage: 'won', channel: 'Flyers', came_in_at: '2026-12-01T10:00:00Z', first_reply_at: '2026-12-01T10:30:00Z', value: 500 },
  { stage: 'lost', channel: 'Flyers', came_in_at: '2026-12-01T10:00:00Z', first_reply_at: '2026-12-01T13:00:00Z' },
  { stage: 'won', channel: 'Ads', came_in_at: '2026-12-01T10:00:00Z', first_reply_at: '2026-12-02T10:00:00Z', value: 200 },
  { stage: 'new', channel: null, came_in_at: '2026-12-02T10:00:00Z' }
]);
ok('close rate counts only decided leads', ls.closeRate === 67 && ls.open === 1);
ok('typical first reply is the median', ls.medianReplyHours === 3 && ls.within1h === 33, ls.medianReplyHours);
ok('won value and by-channel counts', ls.wonValue === 700 && ls.byChannel[0].channel === 'Flyers' && ls.byChannel[0].won === 1);
ok('reply times read plainly', P.hoursText(.25) === '15 min' && P.hoursText(3) === '3 h' && P.hoursText(72) === '3 days');

console.log('\nClaims, testimonials, weeks and links:');
const claims = [{ status: 'supported', risk: 5 }, { status: 'untested', risk: 2, created_at: 'b' }, { status: 'untested', risk: 5, created_at: 'a' }, { status: 'testing', risk: 4 }];
ok('untested and riskiest first', P.byRisk(claims)[0].risk === 5 && P.byRisk(claims)[0].status === 'untested' && P.byRisk(claims)[2].status === 'testing');
const ts = [
  { source: 'form', email_confirmed_at: 'x', consent_public: true, displayed: true },
  { source: 'form', consent_public: true, displayed: true },
  { source: 'form', email_confirmed_at: 'x', consent_public: false, displayed: true },
  { source: 'self', displayed: false }
];
ok('a confirmed customer testimonial is attested; unconfirmed or typed is self-reported', P.testimonialLabel(ts[0]) === 'attested' && P.testimonialLabel(ts[1]) === 'self' && P.testimonialLabel(ts[3]) === 'self');
ok('a testimonial written from the owner\'s own email is self-reported, even confirmed', P.testimonialLabel({ source: 'form', email_confirmed_at: 'x', from_owner: true }) === 'self' && P.testimonialCounts([{ source: 'form', email_confirmed_at: 'x', from_owner: true }]).attested === 0);
ok('collected counts every one; shown only those allowed and displayed', (c => c.collected === 4 && c.displayed === 2 && c.attested === 2 && c.waiting === 1)(P.testimonialCounts(ts)));
ok('weeks start on Monday', P.weekStart(new Date('2026-12-03T12:00:00Z')) === '2026-11-30' && P.weekStart(new Date('2026-12-06T12:00:00Z')) === '2026-11-30');
ok('slugs are simple and unique-ish', P.newSlug("Ana's Bakery & Café", () => 'ab12') === 'ana-s-bakery-cafe-ab12' && P.isSlug(P.newSlug('!!', () => 'zz99')) && !P.isSlug('Bad Slug'));
const steps = P.firstSteps({ id: 'p1', goal_monthly: 100, proof_published: false }, { claims: 1, evidence: 0, connections: 0, incomeRows: 3 });
ok('first steps come from the data, without the claims step while Claims & tests is shelved', steps.map(s => s.done).join(',') === 'true,false,true,false' && !steps.some(s => s.key === 'claim'));


console.log('\nBuilder types:');
ok('seven types plus blank', K.LIST.length === 8 && K.isKind('creator') && K.isKind('income') && !K.isKind('nope') && K.get('nope').key === 'other');
delete process.env.PLAID_CLIENT_ID;
ok('the bank connection is coming soon until the Plaid keys are set', K.CONNECT.bank.soon === true && K.get('income').connect.includes('bank'));
ok('the income type names its tabs for income and hides channels and feedback', K.tabsFor({ id: 'p', kind: 'income' }).filter(t => !t.hidden).map(t => t.label).join(',') === 'Income,Income statement');
ok('every suggested connection has a page', K.LIST.every(k => k.connect.every(c => K.CONNECT[c] && K.CONNECT[c].href)));
ok('templates hold short labels, not lessons', K.LIST.every(k => k.metrics.every(x => x.label.length <= 40) && k.claimHints.every(h => h.length <= 70)));

console.log('\nIncome statement:');
{
  const now = new Date('2026-12-15T12:00:00Z');
  const st = P.statement([
    { amount: 1000, entry_date: '2026-11-03', external_id: 'plaid:1' }, { amount: 500, entry_date: '2026-05-03', origin: 'csv' },
    { amount: 9, entry_date: '2026-12-03', external_id: 'stripe:x' }, { amount: 7, entry_date: '2025-11-30', external_id: 'stripe:y' },
    { amount: 3, entry_date: '2025-12-01' }, { amount: 50, entry_date: '2026-10-01', entry_type: 'refund' }
  ], { now });
  ok('covers the 12 full months before this one, oldest first', st.months.length === 12 && st.months[0].label === 'Dec 2025' && st.months[11].label === 'Nov 2026');
  ok('averages over 3, 6 and 12 months, leaving out the current month and non-income', st.avg3 === 333.33 && st.avg6 === 166.67 && st.avg12 === 125.25 && st.total === 1503);
  ok('counts months with income and finds the lowest and highest', st.withIncome === 3 && st.low.label === 'Jan 2026' && st.low.total === 0 && st.high.label === 'Nov 2026');
  ok('knows when bank deposits are in it', st.bank && !P.statement([{ amount: 5, entry_date: '2026-11-03', external_id: 'stripe:z' }], { now }).bank);
  ok('labels each month by where its income came from', P.shareLabel(st.months[11]) === 'verified' && P.shareLabel(st.months[5]) === 'imported' && P.shareLabel(st.months[0]) === 'self' && P.shareLabel({ verified: 1, imported: 0, self: 1, total: 2 }) === 'mixed');
}

console.log('\nA proof page shows what the owner chose, honestly:');
const data = {
  project: { name: 'Test Co', kind: 'local', slug: 'test-co-1x2y', goal_monthly: 4500, created_at: '2026-01-01T00:00:00Z', proof_settings: { income_exact: false } },
  owner: { display_name: 'Ana' }, incomeRows: rows,
  metrics: [{ id: 'm1', label: 'Orders', unit: 'number' }, { id: 'm2', label: 'Empty', unit: 'number' }, { id: 'm3', label: 'Users', unit: 'number', source: 'app_tracker' }],
  values: [{ metric_id: 'm1', day: '2026-12-01', value: 7 }], tracked: { m3: [{ metric_id: 'm3', day: '2026-12-01', value: 120 }] },
  claims: [{ status: 'supported' }, { status: 'refuted' }],
  experiments: [{ status: 'done', outcome: 'supported', title: 'T', learned: 'L', finished_at: 'x' }, { status: 'done', outcome: 'refuted', title: 'U' }],
  testimonials: [
    { source: 'form', author_name: 'A', relationship: 'paid_customer', quote: 'Great work, really.', consent_public: true, displayed: true, email_confirmed_at: 'x', created_at: '2' },
    { source: 'self', author_name: 'B', relationship: 'friend_family', quote: 'My friend is great.', displayed: true, created_at: '3' },
    { source: 'form', author_name: 'C', relationship: 'client', quote: 'Hidden one, still counted.', consent_public: true, displayed: false, created_at: '1' },
    { source: 'form', author_name: 'D', relationship: 'client', quote: 'Private, not for public use.', consent_public: false, displayed: true, created_at: '1' }
  ],
  connections: { pay: [{ provider: 'stripe', status: 'active', created_at: '2026-02-01T00:00:00Z' }, { provider: 'shopify', status: 'error', created_at: '2026-03-01' }], data: [] }
};
const pm = page.build(data, { now: NOW });
const SNAPSHOT_FREEZE = m => require('../src/proof/snapshot').freeze(m, NOW);
ok('income shows as a range unless exact is chosen', pm.income.pace === '$1,000 to $2,500' && !pm.income.exact);
ok('exact amounts when chosen', page.build(Object.assign({}, data, { project: Object.assign({}, data.project, { proof_settings: { income_exact: true } }) }), { now: NOW }).income.pace === '$1,200');
ok('numbers with no value are left off; ones read from the owner\'s app are connected, not verified', pm.metrics.length === 2 && pm.metrics.find(x => x.label === 'Users').provenance === 'connected' && pm.metrics.find(x => x.label === 'Orders').provenance === 'self');
ok('tests stay off the proof page while Claims & tests is shelved', pm.tests === null);
ok('testimonials: attested first, hidden and private ones left off', pm.testimonials.length === 2 && pm.testimonials[0].provenance === 'attested' && pm.testimonials[1].relationship === 'Friend or family');
ok('...but every one stays in the collected count', pm.tcounts.collected === 4 && pm.tcounts.displayed === 2);
ok('a broken connection is not listed as a source', pm.sources.length === 1 && pm.sources[0].label === 'Stripe');
ok('verified since is the earliest connection or verified payment', pm.verifiedSince === '2026-02-01T00:00:00Z');
const incData = Object.assign({}, data, { project: Object.assign({}, data.project, { kind: 'income', proof_settings: { income_exact: true } }) });
const incPm = page.build(incData, { now: NOW });
const incRanged = page.build(Object.assign({}, incData, { project: Object.assign({}, incData.project, { proof_settings: { income_exact: false } }) }), { now: NOW });
ok('a Self-employed income page carries an income statement; other types do not', !!incPm.income.statement && incPm.income.statement.months.length === 12 && !pm.income.statement);
ok('exact amounts, and the rent check numbers, only when the owner shows exact amounts', typeof incPm.income.statement.raw.avg12 === 'number' && incRanged.income.statement.raw === null && / to /.test(incRanged.income.statement.months.find(m => m.total !== '$0').total || ' to '));
{
  const old = page.build(Object.assign({}, incData, { incomeRows: [{ amount: 900, entry_date: '2024-03-01', external_id: 'stripe:old' }, { amount: 100, entry_date: '2026-11-02' }] }), { now: NOW });
  ok('the statement\'s label counts only its own 12 months', old.income.label === 'verified' && old.income.statement.label === 'self' && old.income.statement.verifiedShare === 0);
}
ok('a snapshot keeps the statement', !!SNAPSHOT_FREEZE(incRanged).income.statement && SNAPSHOT_FREEZE(incRanged).income.statement.raw === null);
const hidden = page.build(Object.assign({}, data, { project: Object.assign({}, data.project, { proof_settings: { show_income: false, show_tests: false, show_testimonials: false, show_connections: false } }) }), { now: NOW });
ok('sections the owner turns off are not built at all', hidden.income === null && hidden.tests === null && hidden.testimonials.length === 0 && hidden.sources.length === 0);
ok('...yet the collected count is still known', hidden.tcounts.collected === 4);

// Instagram: read-only, and refuses a token with more than it asked for.
(async () => {
  const IG = require('../src/connections/instagram');
  process.env.INSTAGRAM_APP_ID = 'app'; process.env.INSTAGRAM_APP_SECRET = 'shh';
  const u = new URL(IG.authUrl('st'));
  ok('Instagram asks only for basic and insights permissions', u.searchParams.get('scope') === 'instagram_business_basic,instagram_business_manage_insights' && u.searchParams.get('state') === 'st' && /\/budget\/connect\/instagram\/callback$/.test(u.searchParams.get('redirect_uri')));
  const fake = (perms, type = 'MEDIA_CREATOR') => async (url) => ({
    status: 200, json: async () => /oauth\/access_token/.test(url) ? { data: [{ access_token: 'short', user_id: 1, permissions: perms }] }
      : /ig_exchange_token/.test(url) ? { access_token: 'long', expires_in: 5184000 } : { user_id: '1784', username: 'northside', followers_count: 230, account_type: type }
  });
  const good = await IG.exchange('abc#_', { fetchImpl: fake('instagram_business_basic,instagram_business_manage_insights') });
  const extra = await IG.exchange('abc', { fetchImpl: fake('instagram_business_basic,instagram_business_manage_insights,instagram_business_content_publish') });
  const personal = await IG.exchange('abc', { fetchImpl: fake('instagram_business_basic,instagram_business_manage_insights', 'PERSONAL') });
  ok('Instagram: a read-only token becomes a long-lived one with the account', good.token === 'long' && good.account.username === 'northside' && good.account.id === '1784');
  ok('Instagram: a token that could post is refused', !!extra.error && !extra.token);
  ok('Instagram: a personal account is turned away with how to switch', !!personal.error && /professional/.test(personal.error));
  // One day's insights: if the group is refused, metrics are asked one by one.
  const calls = [];
  const dayFetch = async (url) => { const m = new URL(url).searchParams.get('metric'); calls.push(m); return m.includes(',') ? { status: 400, json: async () => ({ error: { code: 100, message: 'bad metric' } }) }
    : m === 'profile_links_taps' ? { status: 400, json: async () => ({ error: { code: 100 } }) } : { status: 200, json: async () => ({ data: [{ name: m, total_value: { value: m === 'views' ? 410 : 120 } }] }) }; };
  const skip = new Set();
  const day = await IG.dayInsights(dayFetch, 'tok', '1784', new Date('2026-11-20T00:00:00Z'), skip);
  ok('Instagram: a metric the account lacks is skipped, the rest still count', day.values.views === 410 && day.values.reach === 120 && day.values.profile_links_taps === undefined && skip.has('profile_links_taps'));
  // Meta's signed_request is checked against the app secret.
  const payload = Buffer.from(JSON.stringify({ user_id: '1784', algorithm: 'HMAC-SHA256' })).toString('base64url');
  const sig = require('crypto').createHmac('sha256', 'shh').update(payload).digest('base64url');
  ok('Instagram: Meta\'s deletion requests are verified before anything is deleted', IG.parseSignedRequest(sig + '.' + payload).user_id === '1784' && IG.parseSignedRequest('AAAA.' + payload) === null);
  delete process.env.INSTAGRAM_APP_ID; delete process.env.INSTAGRAM_APP_SECRET;
})();
// Facebook, TikTok and LinkedIn: read-only, and each refuses a token with more.
(async () => {
  const FB = require('../src/connections/facebook'), TT = require('../src/connections/tiktok'), LI = require('../src/connections/linkedin');
  const SC = require('../src/connections/social_common');
  Object.assign(process.env, { FACEBOOK_APP_ID: 'fa', FACEBOOK_APP_SECRET: 'fs', TIKTOK_CLIENT_KEY: 'tk', TIKTOK_CLIENT_SECRET: 'ts', LINKEDIN_CLIENT_ID: 'li', LINKEDIN_CLIENT_SECRET: 'ls' });
  const fu = new URL(FB.authUrl('s1')), tu = new URL(TT.authUrl('s2')), lu = new URL(LI.authUrl('s3'));
  ok('Facebook asks only to list Pages and read their posts and insights', fu.searchParams.get('scope') === 'pages_show_list,pages_read_engagement,pages_read_user_content,read_insights' && /\/app\/channels\/connect\/facebook\/callback$/.test(fu.searchParams.get('redirect_uri')));
  ok('TikTok asks only for profile, stats and video list scopes', tu.searchParams.get('scope') === 'user.info.basic,user.info.profile,user.info.stats,video.list' && tu.searchParams.get('client_key') === 'tk');
  ok('LinkedIn asks for Page reporting only', lu.searchParams.get('scope') === 'r_organization_social rw_organization_admin' && /\/app\/channels\/connect\/linkedin\/callback$/.test(lu.searchParams.get('redirect_uri')));
  const j = (status, body) => ({ status, json: async () => body });
  const fbFetch = perms => async url => /oauth\/access_token/.test(url) ? j(200, { access_token: /fb_exchange_token/.test(url) ? 'long' : 'short' })
    : /\/me\/permissions/.test(url) ? j(200, { data: perms.map(p => ({ permission: p, status: 'granted' })) })
    : /\/me\/accounts/.test(url) ? j(200, { data: [{ id: '55', name: 'Northside Bakes', access_token: 'pagetok', followers_count: 812 }, { id: '56', name: 'Second', access_token: 'p2' }] })
    : j(200, { id: '900', name: 'Ana' });
  const fbGood = await FB.exchange('c', { fetchImpl: fbFetch(['pages_show_list', 'pages_read_engagement', 'read_insights', 'public_profile']) });
  const fbExtra = await FB.exchange('c', { fetchImpl: fbFetch(['pages_show_list', 'pages_read_engagement', 'read_insights', 'pages_manage_posts']) });
  ok('Facebook: each Page comes back with its own token and the member\'s id for deletion requests', fbGood.accounts.length === 2 && fbGood.accounts[0].token === 'pagetok' && fbGood.accounts[0].meta.fb_user === '900' && fbGood.accounts[0].meta.followers === 812);
  ok('Facebook: a token that could post is refused', !!fbExtra.error && !fbExtra.accounts);
  const ttFetch = scope => async url => /oauth\/token/.test(url) ? j(200, { access_token: 'a1', refresh_token: 'r1', expires_in: 86400, open_id: 'o1', scope })
    : j(200, { data: { user: { open_id: 'o1', username: 'northside', display_name: 'Northside', follower_count: 4100, likes_count: 52000, video_count: 61 } } });
  const ttGood = await TT.exchange('c', { fetchImpl: ttFetch('user.info.basic,user.info.profile,user.info.stats,video.list') });
  const ttExtra = await TT.exchange('c', { fetchImpl: ttFetch('user.info.basic,user.info.stats,video.list,video.publish') });
  ok('TikTok: the account comes back with both tokens kept together', ttGood.accounts[0].name === '@northside' && SC.unpackPair(ttGood.accounts[0].token).refresh === 'r1' && ttGood.accounts[0].meta.followers === 4100);
  ok('TikTok: a token that could post is refused', !!ttExtra.error);
  // An expired TikTok token is refreshed and the new pair saved.
  const saved = [];
  const sc = { rpc: async (fn, args) => { if (fn === 'channel_connection_secret') return { data: SC.packPair('old', 'r1') }; saved.push(args); return { data: null }; } };
  const acc = await TT.access(sc, { id: 'x', token_expires_at: '2026-12-01T00:00:00Z' }, { now: new Date('2026-12-02T00:00:00Z'), fetchImpl: async () => j(200, { access_token: 'new', refresh_token: 'r2', expires_in: 86400 }) });
  ok('TikTok: an expired access token is refreshed and saved', acc.token === 'new' && SC.unpackPair(saved[0].p_secret).refresh === 'r2');
  const liFetch = scope => async url => /accessToken/.test(url) ? j(200, { access_token: 'la', refresh_token: 'lr', expires_in: 5184000, scope })
    : /organizationAcls/.test(url) ? j(200, { elements: [{ organization: 'urn:li:organization:123' }] }) : j(200, { localizedName: 'Northside Co', vanityName: 'northside' });
  const liGood = await LI.exchange('c', { fetchImpl: liFetch('r_organization_social,rw_organization_admin') });
  const liExtra = await LI.exchange('c', { fetchImpl: liFetch('r_organization_social,rw_organization_admin,w_organization_social') });
  ok('LinkedIn: the Pages the member administers come back by name', liGood.accounts[0].account_id === '123' && liGood.accounts[0].name === 'Northside Co' && /company\/northside/.test(liGood.accounts[0].meta.link));
  ok('LinkedIn: a token that could post is refused', !!liExtra.error);
  // Facebook's daily insights: a day's value ends at end_time, so it belongs to the day before.
  const fbDays = await FB.dailyInsights(async () => j(200, { data: [{ name: 'page_media_view', values: [{ value: 300, end_time: '2026-11-21T08:00:00+0000' }] }] }), 't', '55', new Date('2026-11-20T00:00:00Z'), new Date('2026-11-21T00:00:00Z'), new Set());
  ok('Facebook: daily views land on the right day', fbDays.byDay['2026-11-20'] && fbDays.byDay['2026-11-20'].page_media_view === 300);
  ['FACEBOOK_APP_ID', 'FACEBOOK_APP_SECRET', 'TIKTOK_CLIENT_KEY', 'TIKTOK_CLIENT_SECRET', 'LINKEDIN_CLIENT_ID', 'LINKEDIN_CLIENT_SECRET'].forEach(k => delete process.env[k]);
})();
// YouTube: read-only Google scopes, a picked channel, a year of daily analytics.
(async () => {
  const YT = require('../src/connections/youtube');
  Object.assign(process.env, { YOUTUBE_CLIENT_ID: 'yid', YOUTUBE_CLIENT_SECRET: 'ys' });
  const yu = new URL(YT.authUrl('st'));
  ok('YouTube asks only to read the channel and its analytics, offline, with an account picker', yu.searchParams.get('scope') === 'https://www.googleapis.com/auth/youtube.readonly https://www.googleapis.com/auth/yt-analytics.readonly'
    && yu.searchParams.get('access_type') === 'offline' && /select_account/.test(yu.searchParams.get('prompt')) && /\/app\/channels\/connect\/youtube\/callback$/.test(yu.searchParams.get('redirect_uri')));
  const j = (status, body) => ({ status, json: async () => body });
  const ch = { id: 'UC1', snippet: { title: 'EnRoute Jobs', customUrl: '@enroutejobs', thumbnails: { medium: { url: 'https://yt3.ggpht.com/a.jpg' } } }, statistics: { subscriberCount: '1200', videoCount: '45', viewCount: '90000' }, contentDetails: { relatedPlaylists: { uploads: 'UU1' } } };
  const yf = (scope, items, refresh = 'r') => async url => /oauth2\.googleapis\.com\/token/.test(url) ? j(200, { access_token: 'ga', refresh_token: refresh, expires_in: 3599, scope }) : j(200, { items });
  const both = 'https://www.googleapis.com/auth/youtube.readonly https://www.googleapis.com/auth/yt-analytics.readonly';
  const good = await YT.exchange('c', { fetchImpl: yf(both, [ch]) });
  const extra = await YT.exchange('c', { fetchImpl: yf(both + ' https://www.googleapis.com/auth/youtube.upload', [ch]) });
  const half = await YT.exchange('c', { fetchImpl: yf('https://www.googleapis.com/auth/youtube.readonly', [ch]) });
  const none = await YT.exchange('c', { fetchImpl: yf(both, []) });
  ok('YouTube: the channel comes back with subscribers, videos and its handle', good.accounts[0].account_id === 'UC1' && good.accounts[0].meta.followers === 1200 && good.accounts[0].meta.posts === 45 && good.accounts[0].meta.link === 'https://www.youtube.com/@enroutejobs');
  ok('YouTube: extra access, a missing analytics box, or no channel each stop the connection', !!extra.error && /both/.test(half.error) && /no YouTube channel/.test(none.error));
  const rep = await YT.dailyReport(async () => j(200, { columnHeaders: [{ name: 'day' }, { name: 'views' }, { name: 'likes' }], rows: [['2026-12-01', 300, 12], ['2026-12-02', 280, 9]] }), 't', new Date('2026-12-01'), new Date('2026-12-02'));
  ok('YouTube: the analytics report becomes rows by day', rep.byDay['2026-12-02'].views === 280 && rep.byDay['2026-12-01'].likes === 12);
  const vr = YT.videoRow({ id: 'c' }, { id: 'v1', snippet: { title: 'Tour', publishedAt: '2026-11-30T10:00:00Z', thumbnails: { medium: { url: 'https://i.ytimg.com/vi/v1/mq.jpg' } } }, statistics: { viewCount: '900', likeCount: '40', commentCount: '6' } }, new Date());
  ok('YouTube: a video keeps its views, likes, comments and thumbnail', vr.views === 900 && vr.interactions === 46 && vr.thumb_url === 'https://i.ytimg.com/vi/v1/mq.jpg' && vr.permalink === 'https://www.youtube.com/watch?v=v1');
  delete process.env.YOUTUBE_CLIENT_ID; delete process.env.YOUTUBE_CLIENT_SECRET;
})();
// Threads: read-only scopes, a long-lived token, daily account totals.
(async () => {
  const TH = require('../src/connections/threads');
  Object.assign(process.env, { THREADS_APP_ID: 'tid', THREADS_APP_SECRET: 'ts' });
  const tu = new URL(TH.authUrl('st'));
  ok('Threads asks only for the profile and insights', tu.searchParams.get('scope') === 'threads_basic,threads_manage_insights' && /\/app\/channels\/connect\/threads\/callback$/.test(tu.searchParams.get('redirect_uri')));
  const j = (status, body) => ({ status, json: async () => body });
  const tf = perms => async url => /oauth\/access_token/.test(url) ? j(200, { access_token: 'short', user_id: 77, permissions: perms })
    : /th_exchange_token/.test(url) ? j(200, { access_token: 'long', expires_in: 5184000 })
    : /threads_insights/.test(url) ? j(200, { data: [{ name: 'followers_count', total_value: { value: 220 } }] })
    : j(200, { id: '77', username: 'enroutejobs', name: 'EnRoute Jobs' });
  const good = await TH.exchange('c', { fetchImpl: tf(['threads_basic', 'threads_manage_insights']) });
  const extra = await TH.exchange('c', { fetchImpl: tf(['threads_basic', 'threads_manage_insights', 'threads_content_publish']) });
  ok('Threads: the account comes back with the long-lived token and followers', good.accounts[0].token === 'long' && good.accounts[0].name === '@enroutejobs' && good.accounts[0].meta.followers === 220);
  ok('Threads: a token that could post is refused', !!extra.error);
  const di = await TH.dayInsights(async () => j(200, { data: [{ name: 'views', values: [{ value: 40 }, { value: 2 }] }, { name: 'likes', total_value: { value: 9 } }, { name: 'reposts', total_value: { value: 2 } }, { name: 'quotes', total_value: { value: 1 } }, { name: 'replies', total_value: { value: 3 } }] }), 't', '77', new Date('2026-12-01T00:00:00Z'));
  const row = TH.dayRow({ id: 'c' }, '2026-12-01', di.values, new Date());
  ok('Threads: a day keeps profile views, and reposts plus quotes count as shares', row.views === 42 && row.likes === 9 && row.comments === 3 && row.shares === 3 && row.interactions === 15);
  delete process.env.THREADS_APP_ID; delete process.env.THREADS_APP_SECRET;
})();
// Pinterest: read-only scopes, 90 days of daily analytics, Pins.
(async () => {
  const PI = require('../src/connections/pinterest'), SC = require('../src/connections/social_common');
  Object.assign(process.env, { PINTEREST_APP_ID: 'pid', PINTEREST_APP_SECRET: 'ps' });
  const pu = new URL(PI.authUrl('st'));
  ok('Pinterest asks only to read the account, Pins and boards', pu.searchParams.get('scope') === 'user_accounts:read,pins:read,boards:read' && /\/app\/channels\/connect\/pinterest\/callback$/.test(pu.searchParams.get('redirect_uri')));
  const j = (status, body) => ({ status, json: async () => body });
  let auth = null;
  const pf = scope => async (url, opts) => { if (/oauth\/token/.test(url)) { auth = opts.headers.Authorization; return j(200, { access_token: 'pa', refresh_token: 'pr', expires_in: 2592000, scope }); }
    return j(200, { id: '9', username: 'enroutejobs', account_type: 'BUSINESS', follower_count: 88, pin_count: 140, monthly_views: 5000, profile_image: 'https://i.pinimg.com/a.jpg' }); };
  const good = await PI.exchange('c', { fetchImpl: pf('user_accounts:read,pins:read,boards:read') });
  const extra = await PI.exchange('c', { fetchImpl: pf('user_accounts:read,pins:read,boards:read,pins:write') });
  ok('Pinterest: the account comes back with both tokens, sent with the app\'s Basic auth', good.accounts[0].name === '@enroutejobs' && SC.unpackPair(good.accounts[0].token).refresh === 'pr' && good.accounts[0].meta.followers === 88 && auth === 'Basic ' + Buffer.from('pid:ps').toString('base64'));
  ok('Pinterest: a token that could create Pins is refused', !!extra.error);
  const rep = await PI.dailyReport(async () => j(200, { all: { daily_metrics: [{ date: '2026-12-01', data_status: 'READY', metrics: { IMPRESSION: 900, SAVE: 12, PIN_CLICK: 30, OUTBOUND_CLICK: 8 } }, { date: '2026-12-07', data_status: 'PROCESSING', metrics: { IMPRESSION: 1 } }] } }), 't', new Date('2026-12-01'), new Date('2026-12-07'));
  const row = PI.dayRow({ id: 'c' }, '2026-12-01', rep.byDay['2026-12-01'], new Date());
  ok('Pinterest: a day keeps impressions, saves and outbound clicks, and skips days still processing', row.views === 900 && row.saves === 12 && row.link_taps === 8 && row.interactions === 50 && !rep.byDay['2026-12-07']);
  delete process.env.PINTEREST_APP_ID; delete process.env.PINTEREST_APP_SECRET;
})();
// Google Search Console: one read-only scope, each site its own connection.
(async () => {
  const GS = require('../src/connections/search_console');
  Object.assign(process.env, { YOUTUBE_CLIENT_ID: 'gid', YOUTUBE_CLIENT_SECRET: 'gs' });
  const gu = new URL(GS.authUrl('st'));
  ok('Search Console asks only to read search data, reusing the Google client', gu.searchParams.get('scope') === 'https://www.googleapis.com/auth/webmasters.readonly' && gu.searchParams.get('client_id') === 'gid' && /\/app\/channels\/connect\/search_console\/callback$/.test(gu.searchParams.get('redirect_uri')));
  const j = (status, body) => ({ status, json: async () => body });
  const gf = scope => async url => /oauth2\.googleapis\.com\/token/.test(url) ? j(200, { access_token: 'ga', refresh_token: 'gr', expires_in: 3599, scope })
    : j(200, { siteEntry: [{ siteUrl: 'https://nobossly.com/', permissionLevel: 'siteOwner' }, { siteUrl: 'sc-domain:enroutejobs.com', permissionLevel: 'siteFullUser' }, { siteUrl: 'https://other.com/', permissionLevel: 'siteUnverifiedUser' }] });
  const good = await GS.exchange('c', { fetchImpl: gf('https://www.googleapis.com/auth/webmasters.readonly') });
  const extra = await GS.exchange('c', { fetchImpl: gf('https://www.googleapis.com/auth/webmasters') });
  ok('Search Console: each verified site comes back, domain properties first, unverified ones left out', good.accounts.length === 2 && good.accounts[0].name === 'enroutejobs.com' && good.accounts[0].meta.link === 'https://enroutejobs.com/' && good.accounts[1].account_id === 'https://nobossly.com/');
  ok('Search Console: full (writable) access is refused', !!extra.error);
  const row = GS.dayRow({ id: 'c' }, { keys: ['2026-12-01'], clicks: 14, impressions: 820, ctr: 0.017, position: 18.2 }, new Date());
  const top = GS.top([{ keys: ['seasonal jobs abroad'], clicks: 9, impressions: 300, position: 7.46 }]);
  ok('Search Console: a day keeps impressions and clicks, and top searches keep their spot', row.views === 820 && row.link_taps === 14 && top[0].k === 'seasonal jobs abroad' && top[0].position === 7.5);
  delete process.env.YOUTUBE_CLIENT_ID; delete process.env.YOUTUBE_CLIENT_SECRET;
})();
// Google Analytics: one read-only scope, each GA4 property its own connection.
(async () => {
  const GA = require('../src/connections/google_analytics');
  Object.assign(process.env, { YOUTUBE_CLIENT_ID: 'gid', YOUTUBE_CLIENT_SECRET: 'gs' });
  const gu = new URL(GA.authUrl('st'));
  ok('Google Analytics asks only to read reports, reusing the Google client', gu.searchParams.get('scope') === 'https://www.googleapis.com/auth/analytics.readonly' && gu.searchParams.get('client_id') === 'gid' && /\/app\/channels\/connect\/google_analytics\/callback$/.test(gu.searchParams.get('redirect_uri')));
  const j = (status, body) => ({ status, json: async () => body });
  const gf = scope => async url => /oauth2\.googleapis\.com\/token/.test(url) ? j(200, { access_token: 'ga', refresh_token: 'gr', expires_in: 3599, scope })
    : j(200, { accountSummaries: [{ displayName: 'NoBossly', propertySummaries: [{ property: 'properties/111', displayName: 'nobossly.com' }, { property: 'properties/222', displayName: 'enroutejobs.com' }] }] });
  const good = await GA.exchange('c', { fetchImpl: gf('https://www.googleapis.com/auth/analytics.readonly') });
  const extra = await GA.exchange('c', { fetchImpl: gf('https://www.googleapis.com/auth/analytics.readonly https://www.googleapis.com/auth/analytics.edit') });
  ok('Google Analytics: each property comes back by name, and edit access is refused', good.accounts.length === 2 && good.accounts[1].account_id === '222' && good.accounts[1].name === 'enroutejobs.com' && !!extra.error);
  const rows = GA.rowsOf({ dimensionHeaders: [{ name: 'date' }], metricHeaders: [{ name: 'sessions' }, { name: 'totalUsers' }, { name: 'engagedSessions' }, { name: 'keyEvents' }], rows: [{ dimensionValues: [{ value: '20261201' }], metricValues: [{ value: '120' }, { value: '95' }, { value: '60' }, { value: '4' }] }] });
  const row = GA.dayRow({ id: 'c' }, rows[0], new Date());
  ok('Google Analytics: a day keeps visits, visitors, engaged visits and key events', row.day === '2026-12-01' && row.views === 120 && row.reach === 95 && row.interactions === 60 && row.conversions === 4);
  delete process.env.YOUTUBE_CLIENT_ID; delete process.env.YOUTUBE_CLIENT_SECRET;
})();
// Email platforms: Mailchimp and Kit by sign-in, beehiiv by a pasted API key; all read-only.
(async () => {
  const j = (status, body) => ({ status, json: async () => body });
  const MC = require('../src/connections/mailchimp');
  Object.assign(process.env, { MAILCHIMP_CLIENT_ID: 'mid', MAILCHIMP_CLIENT_SECRET: 'ms' });
  const mu = new URL(MC.authUrl('st'));
  ok('Mailchimp signs in with its own client and comes back to Channels & leads', mu.host === 'login.mailchimp.com' && mu.searchParams.get('client_id') === 'mid' && /\/app\/channels\/connect\/mailchimp\/callback$/.test(mu.searchParams.get('redirect_uri')));
  const calls = [];
  const mf = async (url, o = {}) => { calls.push([(o.method || 'GET'), url]); return /oauth2\/token/.test(url) ? j(200, { access_token: 'mt' }) : /oauth2\/metadata/.test(url) ? j(200, { dc: 'us21', accountname: 'EnRoute Jobs' }) : j(200, { lists: [{ id: 'L1', name: 'Newsletter', stats: { member_count: 1200 } }, { id: 'L2', name: 'Employers', stats: { member_count: 80 } }] }); };
  const m = await MC.exchange('c', { fetchImpl: mf });
  ok('Mailchimp: each audience comes back on its data center, and NoBossly only reads lists', m.accounts.length === 2 && m.accounts[0].account_id === 'us21:L1' && m.accounts[0].meta.followers === 1200 && calls.filter(c => /api\.mailchimp\.com/.test(c[1])).every(c => c[0] === 'GET') && MC.apiBase('us21') === 'https://us21.api.mailchimp.com/3.0');
  delete process.env.MAILCHIMP_CLIENT_ID; delete process.env.MAILCHIMP_CLIENT_SECRET;
  ok('Mailchimp and Kit stay switched off until their keys are added', !MC.configured() && !require('../src/connections/kit').configured());
  const KT = require('../src/connections/kit');
  const st = KT.statsOf({ recipients: 500, open_rate: 42.5, click_rate: 3.2 });
  const st2 = KT.statsOf({ recipients: 500, emails_opened: 210, total_clicks: 17 });
  ok('Kit: broadcast stats read whichever fields Kit sends', st.opens === 213 && st.clicks === 16 && st2.opens === 210 && st2.clicks === 17);
  const BH = require('../src/connections/beehiiv');
  ok('beehiiv: a pasted key that looks wrong is turned away before anything is sent', !!(await BH.fromKey('not a key', { fetchImpl: async () => { throw new Error('sent'); } })).error && BH.keyLooksRight('abcdefghijklmnopqrstuvwxyz0123456789'));
  const bh = await BH.fromKey(' abcdefghijklmnopqrstuvwxyz0123456789 ', { fetchImpl: async (url, o) => (o.headers.Authorization === 'Bearer abcdefghijklmnopqrstuvwxyz0123456789' ? j(200, { data: [{ id: 'pub_1', name: 'Seasonal Letters', stats: { active_subscriptions: 640 } }] }) : j(401, {})) });
  const bad = await BH.fromKey('abcdefghijklmnopqrstuvwxyz0123456789', { fetchImpl: async () => j(401, {}) });
  ok('beehiiv: a good key brings each publication; a refused one says how to make a new key', bh.accounts[0].account_id === 'pub_1' && bh.accounts[0].meta.followers === 640 && /Settings → API/.test(bad.error));
  const E = require('../src/connections/email_common');
  const days = E.daysFromEmails({ id: 'e' }, [{ sentAt: '2026-12-01T09:00:00Z', recipients: 100, opens: 40, clicks: 5 }, { sentAt: '2026-12-01T18:00:00Z', recipients: 50, opens: 20, clicks: 1 }], new Date());
  ok('emails sent on one day add up: recipients as reach, opens as views, clicks as link taps', days.length === 1 && days[0].reach === 150 && days[0].views === 60 && days[0].link_taps === 6);
})();
// Resend: OAuth 2.1 with PKCE and full access (needed to read), or a pasted key.
(async () => {
  const j = (status, body) => ({ status, json: async () => body, headers: { get: () => null } });
  const RS = require('../src/connections/resend');
  Object.assign(process.env, { RESEND_CLIENT_ID: 'rid', RESEND_CLIENT_SECRET: 'rsec' });
  const jar = {};
  const fakeRes = { cookie: (k, v) => { jar[k] = v; }, clearCookie: k => { delete jar[k]; } };
  const u = new URL(RS.authUrl('st', { res: fakeRes }));
  const challenge = require('crypto').createHash('sha256').update(jar.nb_rs_pkce || '').digest('base64url');
  ok('Resend asks for full access with a PKCE challenge kept in a cookie', u.host === 'api.resend.com' && u.searchParams.get('scope') === 'full_access' && u.searchParams.get('code_challenge') === challenge && u.searchParams.get('code_challenge_method') === 'S256' && /\/app\/channels\/connect\/resend\/callback$/.test(u.searchParams.get('redirect_uri')));
  const sentBodies = [];
  const rf = scope => async (url, o = {}) => { if (o.body) sentBodies.push(String(o.body)); return /oauth\/token/.test(url) ? j(200, { access_token: 'h.' + Buffer.from(JSON.stringify({ team_id: 'team_9' })).toString('base64url') + '.s', refresh_token: 'rt', expires_in: 900, scope }) : j(200, { data: [{ id: 'd2', name: 'mail.nobossly.com', created_at: '2026-02-01' }, { id: 'd1', name: 'nobossly.com', created_at: '2026-01-01' }] }); };
  const good = await RS.exchange('c', { fetchImpl: rf('full_access'), req: { cookies: { nb_rs_pkce: 'ver' } }, res: fakeRes });
  const sendOnly = await RS.exchange('c', { fetchImpl: rf('emails:send'), req: { cookies: { nb_rs_pkce: 'ver' } }, res: fakeRes });
  const noCookie = await RS.exchange('c', { fetchImpl: rf('full_access'), req: { cookies: {} }, res: fakeRes });
  ok('Resend: the verifier goes back with the code, the team names the account, and send-only access is turned away', good.accounts[0].account_id === 'team_9' && good.accounts[0].name === 'nobossly.com, mail.nobossly.com' && /code_verifier=ver/.test(sentBodies[0]) && !!sendOnly.error && !!noCookie.error);
  delete process.env.RESEND_CLIENT_ID; delete process.env.RESEND_CLIENT_SECRET;
  const keyed = await RS.fromKey('re_abcdefghij1234567890', { fetchImpl: async () => j(200, { data: [] }) });
  const sendKey = await RS.fromKey('re_abcdefghij1234567890', { fetchImpl: async () => j(403, { message: 'restricted' }) });
  ok('Resend: a full-access key connects; a send-only key is told to use Full access; a non-key is refused unsent', keyed.accounts[0].name === 'Resend' && /Full access/.test(sendKey.error) && !!(await RS.fromKey('sk_nope')).error);
  const days = RS.daysFromSent({ id: 'r' }, [{ created_at: '2026-12-07 10:00:00.1+00', last_event: 'clicked' }, { created_at: '2026-12-07 11:00:00+00', last_event: 'opened' }, { created_at: '2026-12-07 12:00:00+00', last_event: 'delivered' }, { created_at: '2026-12-08 09:00:00+00', last_event: 'bounced' }], new Date());
  ok('Resend: emails add up by day, and a clicked email counts as opened too', days.length === 2 && days[0].reach === 3 && days[0].views === 2 && days[0].link_taps === 1 && days[1].reach === 1 && days[1].views === 0);
})();
// Custom connections: any JSON API the member points at, read-only and kept off private networks.
(async () => {
  const C = require('../src/connections/custom');
  ok('custom: only public https addresses on the normal port are taken', !C.checkUrl('https://api.example.com/v1/stats?from={from}').error && !!C.checkUrl('http://api.example.com/x').error && !!C.checkUrl('https://localhost/x').error && !!C.checkUrl('https://10.0.0.5/x').error && !!C.checkUrl('https://169.254.169.254/latest').error && !!C.checkUrl('https://api.example.com:8080/x').error && !!C.checkUrl('https://me:pw@api.example.com/').error);
  ok('custom: private, loopback, link-local and mapped addresses are refused', ['127.0.0.1', '10.1.2.3', '172.20.0.1', '192.168.1.1', '169.254.169.254', '100.64.0.1', '::1', 'fd00::1', 'fe80::1', '::ffff:127.0.0.1'].every(C.privateIp) && !C.privateIp('93.184.216.34') && !C.privateIp('2606:4700::1111'));
  const viaDns = await C.safeGet('https://localhost/x'), viaIp = await C.safeGet('https://127.0.0.1/x'), viaV6 = await C.safeGet('https://[::1]/x');
  ok('custom: a name or address that leads to a private network is refused when connecting', [viaDns, viaIp, viaV6].every(r => r.status === 0 && r.error === 'private'));
  const rq = C.request({ url: 'https://api.example.com/s?d={from}', auth: 'query', key_name: 'api_key' }, { t: 'k1' }, new Date('2026-12-09T12:00:00Z'));
  const bq = C.request({ url: 'https://api.example.com/s', auth: 'basic' }, { u: 'me', p: 'pw' });
  ok('custom: {from} is filled, and keys go where the platform asks', /d=2026-09-10/.test(rq.url) && /api_key=k1/.test(rq.url) && bq.headers.Authorization === 'Basic ' + Buffer.from('me:pw').toString('base64') && C.request({ url: 'https://a.example.com', auth: 'header', key_name: 'X-API-Key' }, { t: 'z' }).headers['X-API-Key'] === 'z');
  ok('custom: a header that would change the request itself is refused', !!C.checkAuth({ auth: 'header', key_name: 'Host' }).error && !C.checkAuth({ auth: 'header', key_name: 'X-API-Key' }).error);
  const body = { account: { subscribers: '1520', clicks_all_time: 900 }, daily: [{ date: '2026-12-07', opens: 40, clicks: 5, signups: 2 }, { date: '2026-12-08T00:00:00Z', opens: 50, clicks: 6, signups: 1 }, { date: '2026-12-08', opens: 1, clicks: 0, signups: 0 }] };
  const found = C.discover(body);
  ok('custom: every number and each dated list in the answer is found', found.numbers.some(n => n.path === 'account.subscribers' && n.value === 1520) && found.lists.length === 1 && found.lists[0].path === 'daily' && found.lists[0].dateFields[0] === 'date' && found.lists[0].numberFields.join() === 'opens,clicks,signups');
  const m = C.checkMap({ followers: 'account.subscribers', list: 'daily', date: 'date', list_reach: 'opens', list_clicks: 'clicks', list_leads: 'signups', total_clicks: 'account.clicks_all_time' });
  const now = new Date('2026-12-09T15:00:00Z');
  const out = C.rowsFrom({ id: 'k' }, body, m.map, {}, now);
  const d8 = out.rows.find(r => r.day === '2026-12-08');
  ok('custom: dated rows add up by day as reach, clicks and leads, and followers are saved for today', d8.views === 51 && d8.link_taps === 6 && d8.conversions === 1 && out.rows.find(r => r.day === '2026-12-09').followers_total === 1520 && out.followers === 1520);
  const tm = C.checkMap({ total_clicks: 'account.clicks_all_time' }).map;
  const first = C.rowsFrom({ id: 'k' }, body, tm, {}, now);
  const later = C.rowsFrom({ id: 'k' }, { account: { clicks_all_time: 960 } }, tm, Object.assign({}, first.carry), new Date('2026-12-09T21:00:00Z'));
  const nextDay = C.rowsFrom({ id: 'k' }, { account: { clicks_all_time: 1000 } }, tm, Object.assign({}, later.carry), new Date('2026-12-10T03:00:00Z'));
  ok('custom: a running total counts its growth per day from the first read', first.rows[0].link_taps === 0 && later.rows[0].link_taps === 60 && nextDay.rows[0].day === '2026-12-10' && nextDay.rows[0].link_taps === 40);
  ok('custom: picking nothing is refused, and bad paths are dropped', !!C.checkMap({}).error && !!C.checkMap({ followers: 'a b;c' }).error);
  ok('custom: dates come in many shapes', C.dayOf('20261207') === '2026-12-07' && C.dayOf(1765065600) === '2025-12-07' && C.dayOf('2026-12-07T23:00:00Z') === '2026-12-07' && C.dayOf('nope') === null);
})();
ok('key events read from Google Analytics count as leads on the channel', (() => { const imp = P.channelImpact([{ id: 'w', name: 'Website', kind: 'content', connection_id: 'g' }], { connDays: [{ connection_id: 'g', day: new Date(Date.now() - 2 * 86400000).toISOString().slice(0, 10), views: 100, conversions: 3 }] }); const r = imp.rows.find(x => x.id === 'w'); return r.leads === 3 && r.reach === 100; })());
// TikTok over windows: no daily activity, so gains come from the daily snapshots.
const tts = P.instagramSummary({ id: 't', provider: 'tiktok', account_name: '@n', meta: { posts: 2, followers: 4100, likes_total: 52000 } },
  [{ connection_id: 't', media_id: 'v1', posted_at: '2026-12-01T10:00:00Z', likes: 300, comments: 12, shares: 8, views: 9000 }],
  [{ connection_id: 't', day: '2026-11-28', followers_total: 4000, likes_total: 50000 }, { connection_id: 't', day: '2026-12-04', followers_total: 4100, likes_total: 52000 }], { now: new Date('2026-12-04T22:00:00Z') });
ok('TikTok windows: followers and likes gained come from the daily snapshots', tts.provider === 'tiktok' && tts.likesTotal === 52000 && tts.windows.find(x => x.key === '7').account.likesGained === 2000 && tts.windows.find(x => x.key === '7').account.followersGained === 100 && tts.windows.find(x => x.key === '7').posts.views === 9000);
// A connected account's views, link taps and follower change add to the channel.
const igImp = P.channelImpact([{ id: 'a', name: 'Instagram', connection_id: 'k' }], { connDays: [{ connection_id: 'k', day: '2026-11-01', views: 100, link_taps: 3 }, { connection_id: 'k', day: '2026-11-02', views: 50, link_taps: 1, followers_total: 200 }, { connection_id: 'k', day: '2026-11-09', followers_total: 230 }] }).rows[0];
ok('channels: a connected Instagram adds views as reach, link taps as clicks, and followers gained', igImp.reach === 150 && igImp.clicks === 4 && igImp.followers === 30 && igImp.sources.includes('connector'));

// Instagram over windows: posts by when they were published, account activity by day.
const NOW_IG = new Date('2026-12-04T22:00:00Z');
const igs = P.instagramSummary({ id: 'k', account_name: '@a', meta: { posts: 3, followers: 133 } }, [
  { connection_id: 'k', media_id: '1', posted_at: '2026-12-04T10:00:00Z', likes: 10, comments: 2, saves: 1, views: 300 },
  { connection_id: 'k', media_id: '2', posted_at: '2026-11-20T10:00:00Z', likes: 40, comments: 5, views: 900 },
  { connection_id: 'k', media_id: '3', posted_at: '2026-01-10T10:00:00Z', likes: 100, comments: 9 }],
  [{ connection_id: 'k', day: '2026-11-15', views: 50, likes: 4, followers_total: 120 }, { connection_id: 'k', day: '2026-12-03', views: 70, likes: 6 }, { connection_id: 'k', day: '2026-12-04', followers_total: 133 }], { now: NOW_IG });
const w = k => igs.windows.find(x => x.key === k);
ok('Instagram windows: posts count by when they were published', w('1').posts.count === 1 && w('7').posts.likes === 10 && w('30').posts.likes === 50 && w('365').posts.count === 3 && w('all').posts.comments === 16);
ok('Instagram windows: account activity sums full days, and followers gained comes from the daily count', w('1').account.views === 70 && w('30').account.likes === 10 && w('30').account.followersGained === 13 && w('90').account.partial === true);
ok('Instagram windows: the card knows posts and followers', igs.posts === 3 && igs.followers === 133 && igs.windows.length === 8);

// publicProof: unpublished pages exist only for their owner.
const fakeDb = proj => ({ from: table => { const q = new Proxy({}, { get: (t, k) => k === 'maybeSingle' ? () => Promise.resolve({ data: table === 'projects' ? proj : {}, error: null }) : k === 'then' ? (res => res({ data: [], error: null })) : () => q }); return q; } });
const draft = { id: 'p9', user_id: 'owner', slug: 'draft-abcd', proof_published: false, proof_settings: {}, created_at: '2026-01-01' };
(async () => {
  const anon = await require('../src/proof/store').publicProof(fakeDb(draft), 'draft-abcd', {});
  const own = await require('../src/proof/store').publicProof(fakeDb(draft), 'draft-abcd', { ownerId: 'owner' });
  const other = await require('../src/proof/store').publicProof(fakeDb(draft), 'draft-abcd', { ownerId: 'someone-else' });
  ok('an unpublished proof page is hidden from visitors and other members, and open to its owner', anon === null && other === null && own && own.project.id === 'p9');
})();
console.log('\nSnapshots:');
const SNAP = require('../src/proof/snapshot');
const snapRow = SNAP.make(pm, { projectId: 'p1', userId: 'u', now: NOW });
ok('a snapshot gets a 16-character code, a SHA-256 fingerprint and its date', SNAP.isCode(snapRow.code) && /^[0-9a-f]{64}$/.test(snapRow.sha256) && snapRow.model.taken === NOW.toISOString());
ok('...and checks out, whatever order the database returns keys in', SNAP.verify(snapRow) && SNAP.verify(Object.assign({}, snapRow, { model: (function flip(v) { return Array.isArray(v) ? v.map(flip) : v && typeof v === 'object' ? Object.keys(v).reverse().reduce((o, k) => Object.assign(o, { [k]: flip(v[k]) }), {}) : v; })(snapRow.model) })));
ok('...but not once anything in it changes', !SNAP.verify(Object.assign({}, snapRow, { model: Object.assign({}, snapRow.model, { name: 'Other' }) })) && !SNAP.verify(Object.assign({}, snapRow, { code: SNAP.newCode() })));
{
  const ranged = SNAP.freeze(Object.assign({}, pm, { income: Object.assign({}, pm.income || {}, { exact: false, paceRaw: 1234, series: [{ total: 1 }], max: 9 }) }), NOW);
  const exact = SNAP.freeze(Object.assign({}, pm, { income: Object.assign({}, pm.income || {}, { exact: true, paceRaw: 1234, series: [{ total: 1 }], max: 9 }) }), NOW);
  ok('a page showing income as a range keeps exact amounts out of its snapshot', !('paceRaw' in ranged.income) && !('series' in ranged.income) && !('max' in ranged.income) && !!exact.income.series && !('paceRaw' in exact.income));
  ok('...and the builder type is just its name', JSON.stringify(ranged.kind) === JSON.stringify({ key: pm.kind.key, label: pm.kind.label }));
}
ok('the PDF keeps to characters its fonts have', SNAP.safe('“Hi” — it’s ✓ 😀') === '"Hi" - it\'s ? ?');

console.log('\nEvery new page renders:');
const ROOT = path.join(__dirname, '..');
const base = {
  title: 'T', user: { id: 'u', email: 'a@b.c' }, profile: { username: 'ana', display_name: 'Ana', is_admin: false }, currentPath: '/app',
  flags: require('../src/features').FLAGS, F: require('../src/features'), msg: 'Saved.', P, K, canonicalUrl: 'https://nobossly.com/x', metaDescription: 'd'
};
const render = (f, d) => {
  try { return ejs.render(fs.readFileSync(path.join(ROOT, 'views', f), 'utf8'), Object.assign({}, base, d), { filename: path.join(ROOT, 'views', f) }); }
  catch (e) { return 'ERR ' + e.message; }
};
const project = { id: '11111111-1111-1111-1111-111111111111', user_id: 'u', name: 'Ana Bakes', kind: 'local', slug: 'ana-bakes-ab12', one_liner: 'Bread', goal_monthly: 4500, goal_label: 'Monthly income goal', income_sources: null, proof_published: true, proof_settings: {}, collect_token: 'abcdefabcdefabcdefabcdef', created_at: '2026-01-01' };
const proj = { project, kind: K.get('local'), tab: 'overview' };
const pages = {
  'app/projects.ejs': { list: [project], archived: [Object.assign({}, project, { id: '2' })] },
  'app/new.ejs': { kind: 'creator', err: 'x', first: true },
  'app/not_ready.ejs': {},
  'app/overview.ejs': Object.assign({}, proj, { income: inc, steps, claims: P.byRisk([{ statement: 'S', status: 'testing', risk: 3 }]), counts: P.claimCounts([]), due: [{ id: 'e', title: 'E', status: 'running', deadline: '2026-11-01' }], today: '2026-12-03', tcounts: P.testimonialCounts(ts), evidenceCount: 2, nConn: 1, checkin: { learned: 'L', goal: 'Get 5 new leads from Instagram', goal_measure: 'leads', goal_target: 5, week_start: '2026-11-30', next_step: 'Post the offer' }, week: '2026-11-30', goal: P.goalProgress({ goal: 'Get 5 new leads from Instagram', goal_measure: 'leads', goal_target: 5, week_start: '2026-11-30' }, { leads: [{ came_in_at: '2026-12-01T10:00:00Z' }, { came_in_at: '2026-12-02T10:00:00Z' }] }), glance: { income: 1200, goal: 3000, claims: 3, held: 1, openTests: 2, evidence: 4, testimonials: 2, metrics: 3, channels: 5, openLeads: 2, leads: 9, published: false }, editGoal: false, recentCheckins: [{ week_start: '2026-11-23', learned: 'Earlier', next_step: 'N', goal: 'Call 10 offices', goal_measure: 'count', goal_target: 10, progress: P.goalProgress({ goal: 'Call 10 offices', goal_measure: 'count', goal_target: 10, goal_progress: 10, week_start: '2026-11-23' }) }] }),
  'app/tests.ejs': Object.assign({}, proj, { claims: [{ id: 'c1', statement: 'People pay', kind: 'price', risk: 4, status: 'testing' }], experiments: [], ev: { c1: { for: 1, against: 0, total: 1 } }, counts: P.claimCounts([]), edit: { id: 'e1', title: 'Flyers', status: 'running', threshold: '3 orders' }, forClaim: null, open: [{ id: 'e1', title: 'Flyers', status: 'planned', claim_id: 'c1', change: 'C', measure: 'M', sample_target: 20 }], done: [{ id: 'e2', title: 'Old', outcome: 'refuted', learned: 'No', finished_at: '2026-11-01', result_value: 2 }] }),
  'app/evidence.ejs': Object.assign({}, proj, { evidence: [{ id: 'v', kind: 'interview', title: 'Call', body: 'B', source_name: 'Jo', occurred_on: '2026-12-01', url: 'https://x.y', claim_id: 'c1', signal: 'for' }], claims: [{ id: 'c1', statement: 'People pay' }], testimonials: [Object.assign({ id: 't', author_name: 'A', quote: 'Q is long enough', relationship: 'client', created_at: '2026-12-01' }, ts[1])], tcounts: P.testimonialCounts(ts), surveys: [{ id: 's', title: 'S', response_count: 3 }], otherSurveys: [{ id: 's2', title: 'S2' }], collectUrl: 'https://nobossly.com/t/x', filter: '' }),
  'app/numbers.ejs': Object.assign({}, proj, { income: inc, metrics: [Object.assign({ label: 'Orders', unit: 'number', public: true, source: 'manual' }, m), { id: 'm9', label: 'Users', unit: 'number', source: 'app_tracker', public: false }], sums: { m1: ms, m9: P.metricSummary({ id: 'm9' }, []) }, values: [], allSources: ['stripe', 'csv'], trackers: [{ ref: 'c:t1', label: 'App: Users' }], today: '2026-12-03' }),
  'app/channels.ejs': Object.assign({}, proj, (() => {
    const chs = [{ id: 'c1', name: 'Instagram', kind: 'social' }, { id: 'c2', name: 'Events', kind: 'events', tracker_ref: 'k:t1', tracker_as: 'leads' }, { id: 'c3', name: 'Old', kind: 'other', archived_at: '2026-11-01' }];
    const dd = { channels: chs, entries: [{ id: 'e1', channel_id: 'c1', period_start: '2026-11-01', period_end: '2026-11-30', spend: 100, hours: 2, reach: 5000, clicks: 40, customers: 2, source: 'csv' }], links: [{ id: 'l1', channel_id: 'c1', code: 'abc1234', target_url: 'https://x.y/z', clicks: 7 }], linkDays: [{ link_id: 'l1', day: '2026-11-20', clicks: 7 }], leads: [{ id: 'l', name: 'Acme', stage: 'won', channel: 'events', value: 300, came_in_at: '2026-11-21T10:00:00Z', touches: 1 }], trackerDays: [{ connection_id: 'k', tracker: 't1', day: '2026-11-22', new_items: 5 }], trackers: [{ ref: 'k:t1', label: 'App: Users' }], accounts: [{ id: 'ig1', provider: 'instagram', account_name: '@northside', status: 'active', last_synced_at: '2026-12-04T10:00:00Z' }], connDays: [{ connection_id: 'ig1', day: '2026-11-20', views: 900, link_taps: 12 }] };
    dd.igSummaries = { ig1: P.instagramSummary(Object.assign({ meta: { posts: 45, followers: 133, picture: 'https://x.y/p.jpg' } }, dd.accounts[0]), [{ connection_id: 'ig1', media_id: 'm1', posted_at: new Date(Date.now() - 3 * 86400000).toISOString(), likes: 20, comments: 3, saves: 2, views: 400, permalink: 'https://www.instagram.com/p/x/', thumb_url: 'https://x.y/t.jpg' }], dd.connDays) };
    chs[0].connection_id = 'ig1';
    return { d: dd, impact: P.channelImpact(chs, Object.assign({}, dd, { hourValue: 20 })), win: '90', WINDOWS: { 30: 'Last 30 days', 90: 'Last 90 days' }, rankBy: 'customers', site: 'https://nobossly.com', igReady: true, nets: [{ key: 'instagram', label: 'Instagram', badge: 'ig', posts: 'posts', note: 'IG note.', ready: true }, { key: 'facebook', label: 'Facebook', badge: 'fb', posts: 'posts', note: 'FB note.', ready: true }, { key: 'tiktok', label: 'TikTok', badge: 'tt', posts: 'videos', note: 'TT note.', ready: true }, { key: 'linkedin', label: 'LinkedIn', badge: 'li', posts: 'posts', note: 'LI note.', ready: false }, { key: 'youtube', label: 'YouTube', badge: 'yt', posts: 'videos', note: 'YT note.', ready: true }, { key: 'threads', label: 'Threads', badge: 'th', posts: 'posts', note: 'TH note.', ready: true }, { key: 'pinterest', label: 'Pinterest', badge: 'pi', posts: 'Pins', note: 'PI note.', ready: true }, { key: 'search_console', label: 'Google Search Console', short: 'Search Console', badge: 'gs', posts: 'pages', also: ['google search', 'seo'], note: 'GS note.', ready: true }, { key: 'google_analytics', label: 'Google Analytics', short: 'Analytics', badge: 'ga', posts: 'pages', also: ['website'], note: 'GA note.', ready: true }, { key: 'mailchimp', label: 'Mailchimp', badge: 'mc', posts: 'campaigns', group: 'email', also: ['email', 'newsletter'], note: 'MC note.', ready: true }, { key: 'kit', label: 'Kit', badge: 'kt', posts: 'broadcasts', group: 'email', also: ['convertkit'], note: 'KT note.', ready: false }, { key: 'beehiiv', label: 'beehiiv', badge: 'bh', posts: 'posts', group: 'email', byKey: true, note: 'BH note.', ready: true }, { key: 'resend', label: 'Resend', badge: 'rs', posts: 'broadcasts', group: 'email', byKey: true, keyToo: true, note: 'RS note.', ready: false }, { key: 'custom', label: 'Another platform (custom)', short: 'Custom', badge: 'cu', posts: 'items', custom: true, note: 'CU note.', ready: true }], archived: [chs[2]], leads: dd.leads, stats: P.leadStats(dd.leads), stage: '', open: 'c1', project: Object.assign({}, project, { hour_value: 20 }) };
  })()),
  'app/channel_import.ejs': Object.assign({}, proj, { channel: { id: 'c1', name: 'Instagram' }, headers: ['Date', 'Impressions', 'Link clicks'], sample: [['2026-11-01', '100', '4']], map: { date: '0', reach: '1', clicks: '2' }, plan: { months: [{ period_start: '2026-11-01', rows: 1, reach: 100, clicks: 4 }], used: 1, skipped: 0 }, csv: 'Date,Impressions\n', filename: 'x.csv' }),
  'app/proof.ejs': Object.assign({}, proj, { metrics: [{ id: 'm1', label: 'Orders', public: true }], tcounts: P.testimonialCounts(ts), s: {}, proofUrl: 'https://nobossly.com/proof/x', site: 'https://nobossly.com' }),
  'app/settings.ejs': Object.assign({}, proj, { err: null }),
  'proof/page.ejs': { m: pm, bare: true, user: null },
  'proof/page.ejs#snapshot': { m: Object.assign({}, snapRow.model, { income: Object.assign({}, snapRow.model.income, { customers: { count: 3, topShare: 50, knownShare: 80 } }) }), bare: true, user: null, snap: { taken: snapRow.model.taken, matches: true, sha256: snapRow.sha256, short: SNAP.short(snapRow.sha256), pdf: '/snapshot/x.pdf', json: '/snapshot/x.json', live: '/proof/x' } },
  'proof/testimonial_form.ejs': { p: { name: 'Ana Bakes', owner: 'Ana', one_liner: 'x' }, err: 'Add your name.', values: {}, sent: false, user: null },
  'proof/confirmed.ejs': { ok: true, name: 'Ana Bakes', user: null },
  'site/connections.ejs': { pay: [{ provider: 'stripe', status: 'error', last_error: 'Bad key', imported_count: 3 }], data: [{ label: 'Supabase', status: 'active', last_error: 'x' }], projects: [{ id: 'p1', name: 'Ana Bakes' }, { id: 'p2', name: 'Two' }], used: [{ id: 'c9', project_id: 'p1', name: 'News', connection_id: 'k2' }], groups: require('../src/connector_catalog').groups({ pay: [{ provider: 'stripe' }], chans: [{ provider: 'mailchimp' }] }), chans: [{ id: 'k1', provider: 'custom', account_name: 'Substack', status: 'active' }, { id: 'k2', provider: 'mailchimp', account_name: 'Newsletter', status: 'error', last_error: 'Mailchimp says no' }], msg: null },
  'account.ejs': { p: { username: 'ana', display_name: 'Ana' }, msg: null, err: null }
};
ok('every page gets the number helpers, even when its route forgets to pass them', /app\.locals\.P = /.test(fs.readFileSync(path.join(ROOT, 'server.js'), 'utf8')) && /render\('app\/projects', \{[^}]*\bP\b/.test(fs.readFileSync(path.join(ROOT, 'src', 'routes', 'app.js'), 'utf8')));
for (const [f, d] of Object.entries(pages)) {
  const html = render(f.split('#')[0], d);
  ok(f, !html.startsWith('ERR') && html.includes('</html>'), html.startsWith('ERR') ? html.slice(0, 300) : undefined);
}
// The channels page, plus each channel's own page, as one string to search.
const channelPage = (cp, dd, chan) => render('app/channel.ejs', Object.assign({}, cp, { d: dd, chan, row: P.channelImpact([chan], dd).rows[0], leads: dd.leads.filter(l => String(l.channel || '').toLowerCase() === chan.name.toLowerCase()), waiting: [], stats: P.leadStats(dd.leads), stage: '' }));
const allChannelPages = (cp, dd) => [render('app/channels.ejs', Object.assign({}, cp, { d: dd, impact: P.channelImpact(dd.channels, dd), leads: dd.leads, stats: P.leadStats(dd.leads), stage: '' }))].concat(dd.channels.filter(c => !c.archived_at).map(c => channelPage(cp, dd, c))).join('\n');
// The channel card speaks the connected network's language.
{
  const cp = pages['app/channels.ejs'], dd = Object.assign({}, cp.d);
  dd.accounts = [{ id: 'tt1', provider: 'tiktok', account_name: '@northside', status: 'active', last_synced_at: '2026-12-04T10:00:00Z' }, { id: 'fb1', provider: 'facebook', account_name: 'Northside Bakes', status: 'active' }];
  dd.channels = dd.channels.map((c, i) => (i === 0 ? Object.assign({}, c, { name: 'TikTok', connection_id: 'tt1' }) : i === 1 ? Object.assign({}, c, { name: 'Facebook', kind: 'social', connection_id: null }) : c));
  dd.igSummaries = { tt1: P.instagramSummary(Object.assign({ meta: { posts: 61, followers: 4100, likes_total: 52000 } }, dd.accounts[0]), [{ connection_id: 'tt1', media_id: 'v1', posted_at: new Date(Date.now() - 2 * 86400000).toISOString(), likes: 300, comments: 12, shares: 8, views: 9000 }], [{ connection_id: 'tt1', day: '2026-12-01', followers_total: 4000, likes_total: 50000 }]) };
  const html = allChannelPages(cp, dd);
  if (process.env.DUMP_CHANNELS) { fs.writeFileSync(process.env.DUMP_CHANNELS, html.split('\n<!DOCTYPE')[0]); fs.writeFileSync(process.env.DUMP_CHANNELS.replace('.html', '_one.html'), channelPage(cp, dd, dd.channels[0])); }
  ok('the channels page opens with an overview and a card per channel linking to its own page', html.includes('across 2 channels') && /class="chx-card[^"]*" href="\/app\/p\/[0-9a-f-]{36}\/channels\/c1"/.test(html) && html.includes('All inquiries (') && html.includes('<h1>Channels &amp; inquiries</h1>'));
  const one = channelPage(cp, dd, dd.channels[0]);
  ok('a channel page shows its numbers, its leads with a lead form that returns there, and its settings', one.includes('Inquiries from TikTok') && one.includes('Add an inquiry yourself') && /name="back" value="\/app\/p\/[0-9a-f-]{36}\/channels\/c1"/.test(one) && one.includes('id="manage-log"') && one.includes('Read from TikTok'));
  ok('a TikTok channel says videos and reads from TikTok', html.includes('/app/channels/connect/tiktok/pick?channel=') && html.includes('Read from TikTok') && html.includes('61</b> videos') && html.includes('52,000</b> likes in all') && html.includes('Videos published'));
  ok('an unconnected channel offers every network, and a network not set up yet says so', html.includes('/app/channels/connect/facebook/start') && html.includes('/app/channels/connect/tiktok/start') && !html.includes('/budget/connect') && html.includes('Connecting LinkedIn is being switched on') && html.includes('data-net-select') && /Network to connect for Facebook[\s\S]*?<option value="facebook" selected/.test(html) && html.includes('aria-label="Facebook account"'));
}
ok('social connections live under Channels & leads, not the budget', (() => { const r = require('../src/routes/channel_connect'); const b = fs.readFileSync(path.join(ROOT, 'src', 'routes', 'connect.js'), 'utf8'); return Object.keys(r.NETS).join() === 'instagram,facebook,tiktok,linkedin,youtube,threads,pinterest,search_console,google_analytics,mailchimp,kit,beehiiv,resend,custom' && typeof r.instagramCallback === 'function' && !/facebook|tiktok|linkedin/.test(b) && /app\.use\('\/app\/channels'/.test(fs.readFileSync(path.join(ROOT, 'server.js'), 'utf8')); })());
{
  const ph = render('app/channel_pick.ejs', { title: 'x', provider: 'facebook', label: 'Facebook', channel: { id: 'c1', name: 'Facebook', project_id: 'p', connection_id: 'b' }, back: '/app/p/p/channels', fresh: 2,
    accounts: [{ id: 'a', account_name: 'NoBossly', meta: { followers: 0 } }, { id: 'b', account_name: 'EnRoute Jobs', meta: { followers: 900, picture: 'https://scontent.example/x.jpg' } }] });
  ok('the Page picker lists every Page, marks the current one and explains personal profiles', ph.includes('NoBossly') && ph.includes('EnRoute Jobs') && /value="b" checked/.test(ph) && ph.includes('on this channel now') && ph.includes('personal profiles'));
}
{
  const cp = pages['app/channels.ejs'], dd = Object.assign({}, cp.d);
  dd.channels = dd.channels.map((c, i) => (i === 1 ? Object.assign({}, c, { name: 'Reddit', kind: 'social', connection_id: null }) : c));
  const html = allChannelPages(cp, dd);
  ok('a Reddit channel says there is no direct connection and offers a tracked link instead', html.includes('No direct connection for Reddit') && html.includes('Make a tracked link') && !html.includes('Network to connect for Reddit'));
}
{
  const cp = pages['app/channels.ejs'], dd = Object.assign({}, cp.d);
  dd.accounts = [{ id: 'gs1', provider: 'search_console', account_name: 'nobossly.com', status: 'active' }];
  dd.channels = dd.channels.map((c, i) => (i === 0 ? Object.assign({}, c, { name: 'Google search', kind: 'search', connection_id: 'gs1' }) : i === 1 ? Object.assign({}, c, { name: 'SEO', kind: 'search', connection_id: null }) : c));
  dd.igSummaries = { gs1: P.instagramSummary(Object.assign({ meta: { top_queries: [{ k: 'side business tracker', clicks: 12, impressions: 400, position: 6.1 }] } }, dd.accounts[0]), [], [{ connection_id: 'gs1', day: new Date(Date.now() - 3 * 86400000).toISOString().slice(0, 10), views: 400, link_taps: 12 }]) };
  const html = allChannelPages(cp, dd);
  if (process.env.DUMP_GS) fs.writeFileSync(process.env.DUMP_GS, html);
  ok('a Search Console card shows clicks, impressions, click rate and top searches, and an SEO channel offers Search Console first', html.includes('Read from Google Search Console') && html.includes('Click rate') && html.includes('side business tracker') && /Network to connect for SEO[\s\S]{0,200}<option value="search_console" selected/.test(html));
}
{
  const cp = pages['app/channels.ejs'], dd = Object.assign({}, cp.d);
  dd.accounts = [{ id: 'mc1', provider: 'mailchimp', account_name: 'Newsletter', status: 'active' }];
  const dayAgo = n => new Date(Date.now() - n * 86400000);
  dd.channels = dd.channels.map((c, i) => (i === 0 ? Object.assign({}, c, { name: 'Newsletter', kind: 'email', connection_id: 'mc1' }) : i === 1 ? Object.assign({}, c, { name: 'Weekly email', kind: 'email', connection_id: null }) : c));
  dd.igSummaries = { mc1: P.instagramSummary(Object.assign({ meta: { followers: 1200, posts: 1 } }, dd.accounts[0]),
    [{ connection_id: 'mc1', media_id: 'c1', posted_at: dayAgo(3).toISOString(), caption: 'December openings', reach: 1000, views: 450, interactions: 60 }],
    [{ connection_id: 'mc1', day: dayAgo(3).toISOString().slice(0, 10), reach: 1000, views: 450, link_taps: 60 }]) };
  const html = allChannelPages(cp, dd);
  ok('a Mailchimp card shows subscribers, opens, open and click rates and the best campaigns', html.includes('Read from Mailchimp') && html.includes('1,200</b> subscribers') && html.includes('Open rate') && html.includes('45%') && html.includes('December openings'));
  ok('an email channel offers the email platforms first, and beehiiv takes a pasted key', /Network to connect for Weekly email[\s\S]{0,200}<option value="mailchimp" selected/.test(html) && /action="\/app\/channels\/connect\/beehiiv\/key"[\s\S]{0,400}type="password" name="key"/.test(html));
  const ph = render('app/channel_pick.ejs', { title: 'x', provider: 'mailchimp', label: 'Mailchimp', channel: { id: 'c1', name: 'Newsletter', project_id: 'p', connection_id: null }, back: '/app/p/p/channels', fresh: 2, accounts: [{ id: 'a', account_name: 'Newsletter', meta: { followers: 1200 } }, { id: 'b', account_name: 'Employers', meta: { followers: 80 } }] });
  ok('Add a channel offers its own custom-connection path, no channel name needed first', /href="\/app\/channels\/custom\/new\?project=[0-9a-f-]{36}&amp;back=/.test(html) && html.includes('Add a custom connection') && !html.includes('name="custom"'));
  const conHtml = render('site/connections.ejs', pages['site/connections.ejs']);
  ok('Connections lists channel connections and offers a custom connection', conHtml.includes('Set up a custom connection') && conHtml.includes('href="/app/channels/custom/new?back=%2Fconnections"') && conHtml.includes('Substack') && conHtml.includes('cid=k1') && conHtml.includes('Mailchimp says no'));
  ok('...and has an Add a connector section with every network, payment source, affiliate network and app database', conHtml.includes('>Add a connector</h2>') && require('../src/routes/app').netsReady().every(n => conHtml.includes('data-name="' + n.label.toLowerCase())) && ['Stripe', 'Shopify', 'Gumroad', 'Square', 'Your bank', 'Supabase', 'Firebase', 'A CSV file'].every(n => conHtml.includes('<strong>' + n + '</strong>')));
  ok('an account on no project can be added to one, and one in use links to its channel', /name="connection_id" value="k1"/.test(conHtml) && !/name="connection_id" value="k2"/.test(conHtml) && conHtml.includes('href="/app/p/p1/channels/c9"') && conHtml.includes('Not on a project'));
  ok('every channel offers a custom connection for platforms NoBossly does not list', /data-net="custom"[\s\S]{0,300}href="\/app\/channels\/custom\/new\?back=/.test(html));
  ok('Resend without its sign-in switched on offers a pasted key, not a dead button', /data-net="resend"[\s\S]{0,300}action="\/app\/channels\/connect\/resend\/key"/.test(html));
  ok('the picker asks which Mailchimp audience, counting subscribers', ph.includes('Which Mailchimp audience') && ph.includes('1,200 subscribers'));
}
{
  const C = require('../src/connections/custom');
  const setup = render('app/channel_custom.ejs', { title: 'x', step: 'setup', error: null, C, back: '/app/p/p/channels', channel: 'c1', cid: '', f: { name: '', url: '', auth: 'bearer', key_name: '' }, hasSecret: false });
  const fresh = render('app/channel_custom.ejs', { title: 'x', step: 'setup', error: null, C, KINDS: P.CHANNEL_KINDS, project: '11111111-1111-1111-1111-111111111111', back: '/app/p/p/channels', channel: '', cid: '', f: { name: '', url: '', auth: 'bearer', key_name: '', kind: 'other' }, hasSecret: false });
  ok('a custom connection started from Add a channel names the channel and asks its type', fresh.includes('name="project" value="11111111-1111-1111-1111-111111111111"') && fresh.includes('This becomes the channel') && fresh.includes('name="kind"') && !setup.includes('name="kind"'));
  const body = { total: 12, daily: [{ day: '2026-12-01', visits: 30 }] };
  const map = render('app/channel_custom.ejs', { title: 'x', step: 'map', error: null, C, back: '/app/p/p/channels', channel: 'c1', cid: 'k1', conn: { account_name: 'Substack', meta: { link: 'https://api.example.com' } }, found: C.discover(body), map: {} });
  if (process.env.DUMP_CU) { fs.writeFileSync(process.env.DUMP_CU + '_setup.html', setup); fs.writeFileSync(process.env.DUMP_CU + '_map.html', map); }
  const rsMap = render('app/channel_custom.ejs', { title: 'x', step: 'map', error: null, C, back: '/app/p/p/channels', channel: 'c1', cid: 'k1', conn: { account_name: 'Resend', meta: { link: 'https://api.resend.com', url: 'https://api.resend.com/emails/metrics?start_date={from}&end_date={to}' } }, found: C.discover({ totals: { delivered: 6119, opened: 3732 } }), map: {} });
  ok('a dated address warns that its totals are not all-time, and tells Resend users how to get days', rsMap.includes('not all time') && rsMap.includes('dimensions=period&amp;granularity=daily'));
  ok('the custom setup page asks for the address and sign-in, and the next page lists the numbers it found', setup.includes('action="/app/channels/custom/save"') && setup.includes('type="password" name="token"') && map.includes('Which numbers should Substack bring in?') && map.includes('total (now 12)') && map.includes('value="daily"') && map.includes('visits (e.g. 30)'));
}
const proofHtml = render('proof/page.ejs', pages['proof/page.ejs']);
const previewHtml = render('proof/page.ejs', Object.assign({}, pages['proof/page.ejs'], { owner: { projectId: 'p1', published: false } }));
ok('the owner sees an unpublished page as a preview, with a way to publish it', previewHtml.includes('isn\'t published yet') && previewHtml.includes('/app/p/p1/proof/publish'));
ok('visitors never see the owner bar', !proofHtml.includes('owner-bar'));
const snapHtml = render('proof/page.ejs', pages['proof/page.ejs#snapshot']);
ok('a snapshot page says when it was taken, shows its fingerprint and offers the PDF', snapHtml.includes('Snapshot taken') && snapHtml.includes(snapRow.sha256) && snapHtml.includes(SNAP.short(snapRow.sha256)) && snapHtml.includes('/snapshot/x.pdf') && !snapHtml.includes('owner-bar-in">\n    <% '));
ok('...and the customer count', snapHtml.includes('3 paying customers in the last 12 months. The largest paid 50%') && snapHtml.includes('known for 80%'));
{
  const stHtml = render('proof/page.ejs', { m: incPm, bare: true, user: null });
  const stRanged = render('proof/page.ejs', { m: incRanged, bare: true, user: null });
  ok('the income statement layout renders, with a rent check when amounts are exact', stHtml.includes('Income statement') && stHtml.includes('data-rent') && stHtml.includes('How to read an income statement') && !stRanged.includes('data-rent') && stRanged.includes('shown as ranges'), stHtml.slice(0, 200));
  const req = (projects) => render('request/member.ejs', { title: 'Requests', noAnalytics: true, notReady: false, answered: [], snapshots: [], R: require('../src/proof/requests'), dayOf: d => String(d).slice(0, 10), msg: null, projects,
    open: [{ id: 'r1', code: 'abcdefghijklmnop', reader_name: 'Kim', reader_org: 'Bank', reader_email: 'k@b.c', purpose: 'rental', months: 12, confirmed_at: '2026-12-10T00:00:00Z' }] });
  ok('a rental request points a member with no income project to one', req([{ id: 'p1', name: 'Shop', kind: 'local' }]).includes('/app/new?kind=income') && !req([{ id: 'p2', name: 'Me', kind: 'income' }]).includes('/app/new?kind=income'));
}
ok('a snapshot that fails its fingerprint says not to rely on it', render('proof/page.ejs', Object.assign({}, pages['proof/page.ejs#snapshot'], { snap: Object.assign({}, pages['proof/page.ejs#snapshot'].snap, { matches: false }) })).includes('does not match its fingerprint'));
ok('the live page shows no snapshot bar', !proofHtml.includes('Snapshot taken'));
ok('a snapshot page, whose link is private, is not sent to analytics', !render('proof/page.ejs', Object.assign({}, pages['proof/page.ejs#snapshot'], { noAnalytics: true })).includes('googletagmanager') && proofHtml.includes('googletagmanager'));
const withSnaps = render('app/proof.ejs', Object.assign({}, pages['app/proof.ejs'], { snapshots: [{ id: 's1', code: snapRow.code, taken_at: '2026-12-03T15:00:00+00:00', sha256: snapRow.sha256 }] }));
ok('the proof tab takes snapshots and lists them with open, PDF and delete', withSnaps.includes('/proof/snapshot"') && withSnaps.includes('/snapshot/' + snapRow.code + '.pdf') && withSnaps.includes('/proof/snapshot/s1/delete') && withSnaps.includes('Dec 3, 2026'));
const appProof = render('app/proof.ejs', Object.assign({}, pages['app/proof.ejs'], { project: Object.assign({}, project, { proof_published: false }) }));
ok('an unpublished project says its link only works for the owner, and offers preview and publish', appProof.includes('Not published yet') && appProof.includes('Preview your page') && appProof.includes('/proof/publish'));
ok('the proof page states collected and shown counts', proofHtml.includes('4 collected, 2 shown here'));
ok('...and labels each testimonial', proofHtml.includes('pv-attested') && proofHtml.includes('pv-self'));
// NoBossly's own contact address is in the site footer on every page; any other address would be a customer's.
ok('...and never prints a customer email', !/[\w.-]+@[\w-]+\.\w+/.test(proofHtml.replace(/https?:\/\/\S+/g, '').split('hello@nobossly.com').join('')));
ok('the project bar shows on project pages', render('app/overview.ejs', pages['app/overview.ejs']).includes('aria-label="Project"'));
{
  const F = require('../src/features');
  const ovh = render('app/overview.ejs', pages['app/overview.ejs']);
  ok('Claims & tests is shelved: no tab, no claim card or tile, no tests goal, and the proof page skips tests', !F.on('claims') && !ovh.includes('>Claims &amp; tests<') && !ovh.includes('What you are proving') && !ovh.includes('glance-k">Claims') && !ovh.includes('Add a claim') && !ovh.includes('value="tests"') && !ovh.includes('Tests still open') && /if \(!require\('\.\.\/features'\)\.on\('claims'\)\) return res\.redirect/.test(fs.readFileSync(path.join(ROOT, 'src', 'routes', 'app.js'), 'utf8')));
  const evh = render('app/evidence.ejs', pages['app/evidence.ejs']);
  ok('evidence asks for a good or bad sign instead of a claim while shelved', !evh.includes('name="claim_id"') && evh.includes('Good or bad sign?'));
}
{
  const ov = pages['app/overview.ejs'];
  const h = render('app/overview.ejs', ov);
  if (process.env.DUMP_OV) { fs.writeFileSync(process.env.DUMP_OV, h); fs.writeFileSync(process.env.DUMP_OV.replace('.html', '_blank.html'), render('app/overview.ejs', Object.assign({}, ov, { checkin: null, goal: null }))); }
  ok('Overview opens with a glance at every section', ['Income this month', 'Reviews', 'Numbers tracked', 'Channels &amp; inquiries', 'Business snapshot'].every(k => h.includes('glance-k">' + k)) && h.includes('2 open inquiries of 9') && h.includes('of $3,000 goal'));
  ok('this week shows the goal, counted for you, with progress and the first step', h.includes("This week's goal") && h.includes('Get 5 new leads from Instagram') && h.includes('<strong>2</strong> of 5 inquiries') && h.includes('width:40%') && h.includes('Counted from your new inquiries') && h.includes('First step:') && h.includes('Reached'));
  const blank = render('app/overview.ejs', Object.assign({}, ov, { checkin: null, goal: null }));
  const creatorProj = Object.assign({}, ov.project, { kind: 'creator', hidden_tabs: null });
  const cr = render('app/overview.ejs', Object.assign({}, ov, { project: creatorProj, kind: K.get('creator'), checkin: null, goal: null }));
  const navOrder = (cr.match(/aria-label="Project">([\s\S]*?)<\/nav>/) || [])[1] || '';
  ok('a creator project starts with a Portfolio, Audience & deals and Kits, with Feedback hidden', /Overview[\s\S]*Portfolio[\s\S]*Audience &amp; deals[\s\S]*Numbers[\s\S]*Kits[\s\S]*Settings/.test(navOrder) && !navOrder.includes('Feedback') && cr.includes('glance-k">Media and press kits') && cr.includes('glance-k">Portfolio') && !cr.includes('glance-k">Feedback') && /<option value="leads" selected>New brand deals/.test(cr) && cr.includes('Pitch 5 brands'));
  const shown = render('app/overview.ejs', Object.assign({}, ov, { project: Object.assign({}, creatorProj, { hidden_tabs: ['proof'] }), kind: K.get('creator'), checkin: null, goal: null }));
  const navShown = (shown.match(/aria-label="Project">([\s\S]*?)<\/nav>/) || [])[1] || '';
  ok('a member can show a tab their path hides and hide one it shows', navShown.includes('Feedback') && !navShown.includes('Proof page') && !shown.includes('glance-k">Proof page'));
  const st = render('app/settings.ejs', Object.assign({}, ov, { project: creatorProj, kind: K.get('creator') }));
  ok('Settings lists the tabs with the path defaults marked', st.includes('name="action" value="tabs"') && /value="evidence"> Feedback <span class="small muted">\(hidden by default for content creator\)/.test(st) && /value="proof" checked> Proof page/.test(st));
  ok('first steps follow the path: the publish step names the page, and hidden tabs drop their step', P.firstSteps(creatorProj).some(x => x.text === 'Publish your proof page') && !P.firstSteps(creatorProj).some(x => x.key === 'evidence') && P.firstSteps(Object.assign({}, creatorProj, { hidden_tabs: [] })).some(x => x.key === 'evidence'));
  ok('every path names its tabs, its leads and a weekly goal', K.LIST.every(k => { const t = K.tabsFor({ id: 'x', kind: k.key }); return t.length === K.TAB_KEYS.length && t.every(x => x.label) && K.leadWord({ kind: k.key }) && P.GOAL_MEASURES[K.goalDefault({ kind: k.key })]; }));
  ok('with no goal yet, Overview asks what goal to set for the week', blank.includes('What goal would you like to set for this week?') && blank.includes('name="goal_measure"') && blank.includes('name="goal_target"') && !blank.includes('What did you learn this week?</label>') && blank.includes('Look back on the week'));
  const own = P.goalProgress({ goal: 'Write 3 posts', goal_measure: 'count', goal_target: 3, goal_progress: 3, week_start: '2026-12-07' });
  const tick = P.goalProgress({ goal: 'Launch the page', goal_measure: 'none', goal_done: true, week_start: '2026-12-07' });
  const money = P.goalProgress({ goal: 'Earn $500', goal_measure: 'income', goal_target: 500, week_start: '2026-12-07' }, { income: [{ amount: 120, entry_date: '2026-12-08', entry_type: 'revenue' }, { amount: 90, entry_date: '2026-12-06', entry_type: 'revenue' }] });
  const won = P.goalProgress({ goal: 'Close 1', goal_measure: 'customers', goal_target: 1, week_start: '2026-12-07' }, { leads: [{ stage: 'won', closed_at: '2026-12-09T10:00:00Z' }, { stage: 'won', closed_at: '2026-12-01T10:00:00Z' }] });
  ok('weekly goals count only this week: own counts, check-offs, income and customers won', own.done && own.pct === 100 && tick.done && money.value === 120 && money.pct === 24 && won.value === 1 && won.done && P.goalProgress(null) === null);
}
ok('signed out, the header offers Start free', render('proof/confirmed.ejs', pages['proof/confirmed.ejs']).includes('Start free'));

(async () => {
  console.log('\nThe public site answers:');
  process.env.SUPABASE_URL = process.env.SUPABASE_URL || 'https://example.invalid';
  process.env.SUPABASE_ANON_KEY = process.env.SUPABASE_ANON_KEY || 'anon';
  const app = require('../server');
  const server = http.createServer(app);
  await new Promise(r => server.listen(0, r));
  const port = server.address().port;
  const get = u => new Promise(res => http.get({ port, path: u }, r => { let b = ''; r.on('data', c => { b += c; }); r.on('end', () => res({ status: r.statusCode, loc: r.headers.location, body: b })); }));
  const site = require('../src/routes/site');
  const urls = ['/', '/how-it-works', '/for', '/proof-labels', '/pricing', '/about', '/what-we-dont-do', '/security', '/help', '/calculators', '/blog', '/proof-example', '/media-kit-example', '/press-kit-example', '/landlords-and-lenders', '/login', '/signup', '/sitemap.xml', '/blog.rss', '/robots.txt']
    .concat(K.LIST.filter(k => k.key !== 'other').map(k => '/for/' + k.key))
    .concat(Object.keys(site.CALCS).map(k => '/calculators/' + k))
    .concat(site.posts().map(p => '/blog/' + p.slug));
  const bad = [];
  for (const u of urls) { const r = await get(u); if (r.status !== 200) bad.push(u + ' ' + r.status); }
  ok('every public page returns 200 (' + urls.length + ')', !bad.length, bad.join(', '));
  ok('blog posts, if any, are newest first', site.posts().every((p, i, a) => !i || a[i - 1].publish >= p.publish));
  ok('scheduled posts stay hidden until their publish time', site.posts(0).length === 0 && site.allPosts().every(p => site.posts(new Date(p.publish).getTime()).some(x => x.slug === p.slug) && !site.posts(new Date(p.publish).getTime() - 1000).some(x => x.slug === p.slug)));
  ok('every post has a short answer, an FAQ and an outside source', site.allPosts().every(p => p.answer && p.faq && p.faq.length >= 3 && p.sources && p.sources.some(s => /^https:\/\//.test(s.url) && !/nobossly\.com/.test(s.url))));
  const redirects = { '/guides/x': '/calculators', '/dashboard': '/app', '/community/qa': '/app', '/paths/creator': '/for', '/tools/tax': '/calculators/tax-set-aside', '/blog/how-to-become-an-entrepreneur': '/blog' };
  const wrong = [];
  for (const [u, to] of Object.entries(redirects)) { const r = await get(u); if (r.status !== 301 || r.loc !== to) wrong.push(u + ' ' + r.status + ' ' + r.loc); }
  ok('old pages redirect somewhere useful', !wrong.length, wrong.join(', '));
  const app1 = await get('/app');
  ok('the workspace needs a login', app1.status === 302 && app1.loc === '/login');
  const deep = await get('/app/p/abc/overview?tab=goal');
  ok('...and a signed-out link into it comes back after login', deep.status === 302 && deep.loc === '/login?next=' + encodeURIComponent('/app/p/abc/overview?tab=goal'), deep.loc);
  const lp = await get('/login?next=' + encodeURIComponent('/app/p/abc'));
  ok('...the login form and social buttons carry it', lp.body.includes('name="next" value="/app/p/abc"') && lp.body.includes('href="/auth/oauth/google?next=%2Fapp%2Fp%2Fabc"'));
  ok('...without analytics, so a query string in it is not reported', !lp.body.includes('googletagmanager') && (await get('/login')).body.includes('googletagmanager'));
  const cancel = await new Promise(res => http.get({ port, path: '/auth/callback?error=access_denied', headers: { cookie: 'login_next=' + encodeURIComponent('/app/p/abc') } }, r => { r.resume(); res(r.headers.location); }));
  ok('...and a canceled social sign-in keeps it', /^\/login\?m=.*&next=%2Fapp%2Fp%2Fabc$/.test(cancel || ''), cancel);
  const evil = await get('/login?next=' + encodeURIComponent('//evil.example/x'));
  ok('...but never to another site', !evil.body.includes('name="next"') && !evil.body.includes('evil.example'));
  const oa = await new Promise(res => http.get({ port, path: '/auth/oauth/google?next=' + encodeURIComponent('/app/p/abc') }, r => { r.resume(); res(r.headers['set-cookie'] || []); }));
  ok('...and social sign-in remembers it until the callback', oa.some(c => /^login_next=%2Fapp%2Fp%2Fabc;/.test(c) && /HttpOnly/i.test(c)), oa.join(' | '));
  const go = await get('/go/old-link');
  ok('old /go/ links send people home', go.status === 301 && go.loc === '/');
  const home = await get('/');
  ok('the home page says what it is and what it is not', home.body.includes('Turn your work into proof people can check') && home.body.includes('A tool, not a course'));
  ok('...and shows all five labels', ['pv-verified', 'pv-imported', 'pv-attested', 'pv-connected', 'pv-self'].every(c => home.body.includes(c)));
  {
    const asked = [];
    const sb = { from: () => ({ select: cols => { asked.push(cols); const q = { eq: () => q, gte: () => q, limit: () => Promise.resolve(/payer_key/.test(cols) ? { data: null, error: { code: '42703', message: 'column revenue_entries.payer_key does not exist' } } : { data: [{ amount: 5 }], error: null }) }; return q; } }) };
    const got = await require('../src/proof/store').incomeRows(sb, 'u', '2026-01-01');
    ok('before the payer_key migration, income is read without it', got.length === 1 && asked.length === 2 && !/payer_key/.test(asked[1]));
  }
  const noSnap = await get('/snapshot/not-a-real-code');
  const noPdf = await get('/snapshot/not-a-real-code.pdf');
  ok('a snapshot link that does not exist is not an error page', [404, 503].includes(noSnap.status) && [404, 503].includes(noPdf.status), noSnap.status + ' ' + noPdf.status);
  const buf = await SNAP.pdf(snapRow.model, Object.assign({ url: 'https://nobossly.com/snapshot/' + snapRow.code }, snapRow), { compress: false });
  const txt = (buf.toString('latin1').match(/<[0-9a-f]+>/g) || []).map(h => Buffer.from(h.slice(1, -1), 'hex').toString('latin1')).join('');
  ok('the PDF is a PDF, with the fingerprint and the check link in it', buf.toString('latin1', 0, 5) === '%PDF-' && txt.includes(snapRow.sha256.slice(0, 20)) && txt.includes(snapRow.code));
  {
    const st = SNAP.freeze(incPm, NOW);
    const b = await SNAP.pdf(st, Object.assign({}, snapRow, { model: st, url: 'https://nobossly.com/snapshot/' + snapRow.code }), { compress: false });
    const t2 = (b.toString('latin1').match(/<[0-9a-f]+>/g) || []).map(h => Buffer.from(h.slice(1, -1), 'hex').toString('latin1')).join('');
    ok('the PDF of an income statement lists every month', t2.includes('Income statement') && incPm.income.statement.months.every(x => t2.includes(x.label)), t2.slice(0, 300));
    const rq = await get('/request?purpose=rental');
    ok('a request link can say what it is for', /value="rental" selected/.test(rq.body));
    const fi = await get('/for/income');
    ok('the renters and borrowers page offers the bank as coming next until Plaid is set up', fi.status === 200 && fi.body.includes('Your bank') && fi.body.includes('coming next'));
  }
  server.close();
  console.log(fail ? `\n${fail} failed` : '\nAll good');
  process.exit(fail ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
