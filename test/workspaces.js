// Workspaces, step 1 (docs/workspace-builder-plan.md, PR 1a): the path to
// template table agrees with the migration, every read and write names the
// workspace when one is known, and pages fall back to the old behavior while
// the migration has not run.
//
//   node test/workspaces.js

const fs = require('fs');
const path = require('path');
const ws = require('../src/workspaces');
const { scope, stamp, idOf, wsOf } = require('../src/engines/owner');
const { pipeline, metrics, checklists, registry } = require('../src/engines');

const ROOT = path.join(__dirname, '..');
const read = p => fs.readFileSync(path.join(ROOT, p), 'utf8');
let fail = 0;
const ok = (name, cond, detail) => {
  if (!cond) fail++;
  console.log(`  ${cond ? '✓' : '✗'} ${name}${detail ? '  (' + detail + ')' : ''}`);
};

// A query recorder: every filter and every written row, per table.
function recSb(answers = {}) {
  const log = [];
  const from = table => {
    const q = { table, op: 'select', eqs: {}, payload: null };
    log.push(q);
    const b = new Proxy({}, {
      get(_, k) {
        if (k === 'then') {
          const a = answers[table];
          const out = typeof a === 'function' ? a(q) : (a || { data: [], error: null });
          return (res, rej) => Promise.resolve(out).then(res, rej);
        }
        if (k === 'eq') return (c, v) => { q.eqs[c] = v; return b; };
        if (k === 'match') return o => { Object.assign(q.eqs, o); return b; };
        if (['insert', 'upsert', 'update'].includes(k)) return p => { q.op = k; q.payload = p; return b; };
        if (k === 'delete') return () => { q.op = 'delete'; return b; };
        return () => b;
      }
    });
    return b;
  };
  const rpcs = [];
  return { from, rpc: (fn, args) => { rpcs.push(fn); return Promise.resolve(answers['rpc:' + fn] || { data: null, error: null }); }, log, rpcs };
}

(async () => {
  console.log('The path to template table:');
  {
    const sql = read('migrations/2026-11-30_workspaces.sql');
    const rows = [...sql.matchAll(/\('([a-z_]+)',\s+(null(?:::text)?|'[a-z_]+'),\s+'([a-z_]+)',\s+'(fit|floor)',\s+'([^']+)'\)/g)]
      .map(m => ({ path: m[1], sub: m[2].startsWith('null') ? undefined : m[2].slice(1, -1), template: m[3], finish: m[4], name: m[5] }));
    const js = ws.FROM_PATH.map(t => ({ path: t.path, sub: t.sub, template: t.template, finish: t.finish, name: t.name }));
    ok('the SQL function and src/workspaces.js hold the same table', rows.length === js.length && rows.every((r, i) => JSON.stringify(r) === JSON.stringify(js[i])),
      rows.length + ' vs ' + js.length);
    ok('every path but exploring has a template', ['creator', 'freelancer', 'consultant', 'local_service', 'brick_mortar', 'online_store', 'physical_product', 'software']
      .every(p => ws.templateOf(p, null).template !== 'blank'));
    ok('exploring and no path start blank, finish line not chosen', ws.templateOf('exploring').template === 'blank' && ws.templateOf(null).finish === null);
    ok('the digital subpath picks Digital Products, others E-commerce',
      ws.templateOf('online_store', 'digital').template === 'digital_products' && ws.templateOf('online_store', 'handmade').template === 'ecommerce');
    const builders = ws.FROM_PATH.filter(t => t.finish === 'fit').map(t => t.template).sort().join();
    ok('builders aim at fit, earners at floor', builders === 'brick_mortar,ecommerce,physical_product,startup');
  }

  console.log('\nOwners:');
  {
    const o = { userId: 'u1', workspaceId: 'w1' };
    ok('a bare id is still an owner', idOf('u1') === 'u1' && wsOf('u1') === null);
    ok('stamp names the member and the workspace', JSON.stringify(stamp(o)) === '{"user_id":"u1","workspace_id":"w1"}');
    ok('stamp with a bare id leaves the workspace to the database', JSON.stringify(stamp('u1')) === '{"user_id":"u1"}');
    const sb = recSb();
    scope(sb.from('pipeline_items').select('*'), o);
    ok('scope filters on both', sb.log[0].eqs.user_id === 'u1' && sb.log[0].eqs.workspace_id === 'w1');
  }

  console.log('\nThe engines name the workspace:');
  {
    registry.defineBoard({ key: 'ws_test_board', label: 'Test', itemLabel: 'card', stages: [{ key: 'open', label: 'Open' }, { key: 'won', label: 'Won', done: true }] });
    registry.defineMetric({ key: 'ws_test_metric', label: 'Test', unit: 'count', period: 'month' });
    registry.defineChecklist({ key: 'ws_test_list', label: 'Test', items: [{ key: 'first', label: 'First' }] });
    const o = { userId: 'u1', workspaceId: 'w1' };
    const sb = recSb({ pipeline_items: q => (q.op === 'insert' ? { data: Object.assign({ id: 'i1' }, q.payload), error: null } : { data: [], error: null }) });
    await pipeline.create(sb, o, 'ws_test_board', { title: 'Card', stage: 'open' });
    await pipeline.list(sb, o, 'ws_test_board');
    await metrics.log(sb, o, 'ws_test_metric', '2026-11', 3);
    await metrics.series(sb, o, 'ws_test_metric', 3);
    await checklists.toggle(sb, o, 'ws_test_list', 'first', true);
    await checklists.progress(sb, o, 'ws_test_list');
    const writes = sb.log.filter(q => ['insert', 'upsert'].includes(q.op));
    const reads = sb.log.filter(q => q.op === 'select');
    ok('every new card, number and tick carries the workspace', writes.length === 3 && writes.every(q => q.payload.workspace_id === 'w1' && q.payload.user_id === 'u1'),
      writes.map(q => q.table + ':' + q.payload.workspace_id).join(' '));
    ok('every read is narrowed to it', reads.length >= 3 && reads.every(q => q.eqs.workspace_id === 'w1' && q.eqs.user_id === 'u1'));
    const old = recSb();
    await metrics.series(old, 'u1', 'ws_test_metric', 3);
    ok('a bare id reads as before', old.log[0].eqs.user_id === 'u1' && !('workspace_id' in old.log[0].eqs));
  }

  console.log('\nThe current workspace:');
  {
    const row = { id: 'w1', owner_id: 'u1', name: 'Startup / Software', settings: {} };
    let r = await ws.current(recSb({ workspaces: { data: row, error: null } }), 'u1');
    ok('the most recently opened one is used', r && r.id === 'w1');
    let n = 0;
    const sb = recSb({ workspaces: () => ({ data: n++ ? row : null, error: null }) });
    r = await ws.current(sb, 'u1');
    ok('with none, my_workspace() makes one from the path', r && r.id === 'w1' && sb.rpcs.includes('my_workspace'));
    r = await ws.current(recSb({ workspaces: { data: null, error: { code: '42P01', message: 'relation "workspaces" does not exist' } } }), 'u1');
    ok('before the migration there is none, quietly', r === null);

    const req = { user: { id: 'u1' }, sb: recSb({ workspaces: { data: null, error: { code: 'PGRST205', message: 'not found' } } }) };
    const res = { locals: {} };
    await ws.attach(req, res, () => {});
    ok('pages then get the bare member id, the old behavior', req.owner === 'u1' && req.workspace === null);
    const req2 = { user: { id: 'u1' }, sb: recSb({ workspaces: { data: row, error: null } }) };
    await ws.attach(req2, { locals: {} }, () => {});
    ok('otherwise the owner is the member in that workspace', req2.owner.userId === 'u1' && req2.owner.workspaceId === 'w1');
    ok('new rows are stamped with it', ws.inWorkspace(req2).workspace_id === 'w1' && !('workspace_id' in ws.inWorkspace(req)));
  }

  console.log('\nThe workspace follows the path:');
  {
    const made = { name: 'Freelance Service', settings: { answers: { stage: 'x' }, layout: { pinned: ['tool:notes'] } } };
    let p = ws.pathPatch(made, { path: 'software', subpath: 'saas', answers: { stage: 'Building' } });
    ok('switching path changes template, finish line, subpath and name', p.template_key === 'startup' && p.finish_line === 'fit' && p.subpath === 'saas' && p.name === 'Startup / Software');
    ok('new answers replace the old, the layout stays', p.settings.answers.stage === 'Building' && p.settings.layout.pinned[0] === 'tool:notes');
    p = ws.pathPatch({ name: 'Bee Dev Studio', settings: { answers: { stage: 'x' } } }, { path: 'software', subpath: null });
    ok('a name the member chose is kept, and answers left out stay', !('name' in p) && p.settings.answers.stage === 'x');
    p = ws.pathPatch(made, { path: 'exploring', subpath: 'unsure' });
    ok('exploring makes it blank with no subpath', p.template_key === 'blank' && p.subpath === null && p.finish_line === null);
  }

  console.log('\nWiring:');
  {
    const server = read('server.js');
    ok('pages with workspace rows get the workspace', ['/choose-path', '/dashboard', '/workspace', '/surveys'].every(m => new RegExp(`app\\.use\\('${m}', requireAuth, workspaces\\.attach`).test(server)));
    const wsRoutes = read('src/routes/workspace.js');
    ok('worksheet lists are narrowed to the workspace', (wsRoutes.match(/\.match\(inWorkspace\(req\)\)/g) || []).length === 3);
    ok('new worksheets and goals are filed in it', (wsRoutes.match(/insert\(\{ \.\.\.inWorkspace\(req\)/g) || []).length === 3);
    ok('new surveys are filed in it', /\.\.\.inWorkspace\(req\), creator_id/.test(read('src/routes/surveys.js')));
    ok('choosing a path updates the workspace', (read('src/routes/choose_path.js').match(/workspaces\.followPath/g) || []).length === 2);
    ok('boards, numbers and checklists use the workspace', !/req\.user\.id, def\.key/.test(read('src/routes/boards.js')));
  }

  console.log(fail ? `\n${fail} failed` : '\nAll good');
  process.exit(fail ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
