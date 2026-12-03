// Connector syncs started by the Supabase cron (src/sync_runner.js), and the
// auth.users filter that counted nothing (src/app_data/trackers.js).
//
//   node test/sync_runner.js

let fail = 0;
const ok = (name, cond, detail) => {
  if (!cond) fail++;
  console.log(`  ${cond ? '✓' : '✗'} ${name}${detail !== undefined ? '  — ' + detail : ''}`);
};

const stripeSync = require('../src/stripe_sync');
const connections = require('../src/connections');
const appData = require('../src/app_data');
const R = require('../src/sync_runner');
const TR = require('../src/app_data/trackers');

// A fake service client that answers app_secrets.
const fakeSc = secret => ({
  from: table => ({
    select: () => ({ eq: () => ({ maybeSingle: async () => (table === 'app_secrets' && secret ? { data: { value: secret }, error: null } : { data: null, error: null }) }) })
  })
});
const fakeRes = () => {
  const r = { code: null, body: null };
  r.status = c => { r.code = c; return r; };
  r.json = b => { r.body = b; return r; };
  return r;
};
const quiet = { log: () => {}, error: () => {} };

(async () => {
  console.log('\nsync runner');
  const calls = [];
  const orig = { s: stripeSync.runAll, c: connections.runAll, a: appData.runAll };
  let release;
  stripeSync.runAll = async () => { calls.push('stripe'); await new Promise(r => { release = r; }); return { imported: 1 }; };
  connections.runAll = async () => { calls.push('connections'); throw new Error('boom'); };
  appData.runAll = async () => { calls.push('appData'); return { synced: 1 }; };

  R._reset();
  const first = R.runAll({}, { log: quiet });
  await new Promise(r => setImmediate(r));
  const second = await R.runAll({}, { log: quiet });
  ok('a second pass while one runs is skipped', second && second.skipped === 'already running');
  release();
  const out = await first;
  ok('runs Stripe, then the other connections, then app data', calls.join(',') === 'stripe,connections,appData', calls.join(','));
  ok('one failing step does not stop the others', out.connections.error === 'boom' && out.appData.synced === 1);

  // The endpoint.
  stripeSync.runAll = async () => ({ imported: 0 });
  connections.runAll = async () => ({ imported: 0 });
  R._reset();
  const h = R.handler({ service: () => fakeSc('s3cret-value'), log: quiet });
  let res = fakeRes();
  await h({ get: () => 'wrong-value!' }, res);
  ok('a wrong secret is refused', res.code === 401);
  res = fakeRes();
  await h({ get: () => undefined }, res);
  ok('no secret is refused', res.code === 401);
  res = fakeRes();
  await h({ get: k => (k === 'x-cron-secret' ? 's3cret-value' : undefined) }, res);
  ok('the right secret starts a pass and answers at once', res.code === 202 && res.body.started === true);
  R._reset();
  res = fakeRes();
  await R.handler({ service: () => fakeSc(null), log: quiet })({ get: () => 'anything' }, res);
  ok('with no secret saved in app_secrets, nothing runs', res.code === 401);
  res = fakeRes();
  await R.handler({ service: () => { throw new Error('no key'); }, log: quiet })({ get: () => 'x' }, res);
  ok('without the service key it says so', res.code === 503);
  Object.assign(stripeSync, { runAll: orig.s }); connections.runAll = orig.c; appData.runAll = orig.a;

  console.log('\nauth.users filters');
  const authUsers = { key: 'auth.users', schema: 'auth', table: 'users', columns: [
    { name: 'id', type: 'uuid' }, { name: 'role', type: 'character varying' }, { name: 'aud', type: 'character varying' },
    { name: 'is_anonymous', type: 'boolean' }, { name: 'created_at', type: 'timestamp with time zone' }] };
  const profiles = { key: 'public.profiles', schema: 'public', table: 'profiles', columns: [{ name: 'role', type: 'text' }, { name: 'created_at', type: 'timestamp with time zone' }] };
  const offered = TR.filterColumns(authUsers).map(c => c.name);
  ok('auth.users does not offer role or aud as filters', !offered.includes('role') && !offered.includes('aud') && offered.includes('is_anonymous'), offered.join(','));
  ok('a role column in the app\'s own tables still is', TR.filterColumns(profiles).some(c => c.name === 'role'));
  const bad = TR.fromForm({ t_table: 'auth.users', t_fcol: 'role', t_fval: 'Seeker' }, [authUsers, profiles]);
  ok('saving auth.users role = Seeker is refused with the reason', bad.error && /authenticated/.test(bad.error) && /profiles/.test(bad.error), bad.error);
  const good = TR.fromForm({ t_table: 'public.profiles', t_fcol: 'role', t_fval: 'Seeker' }, [authUsers, profiles]);
  ok('profiles role = Seeker is fine', !good.error && good.trackers[0].filter.value === 'Seeker');
  const saved = { key: 't1', label: 'Users', schema: 'auth', table: 'users', filter: { column: 'role', value: 'Seeker' } };
  ok('an already-saved auth.users role filter is reported, not counted as zero', /counts nothing/.test(TR.filterProblem(saved) || ''));
  ok('other filters are not', TR.filterProblem(good.trackers[0]) === null && TR.filterProblem({ label: 'x', schema: 'auth', table: 'users' }) === null);

  console.log(fail ? `\n${fail} failed` : '\nall passed');
  process.exit(fail ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
