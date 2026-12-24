// Finishing an account deletion (src/account_deletion.js): the member's files
// go first, from every bucket, and nobody else's are touched.
//
//   node test/account_deletion.js

const D = require('../src/account_deletion');
let fail = 0;
const ok = (name, cond, detail) => { if (!cond) fail++; console.log(`  ${cond ? '✓' : '✗'} ${name}${!cond && detail !== undefined ? '  (' + detail + ')' : ''}`); };

const A = '11111111-1111-4111-8111-111111111111', B = '22222222-2222-4222-8222-222222222222';
const NOW = new Date('2027-01-20T12:00:00Z');

// A service client over in-memory buckets { bucket: [paths] }.
function fake({ due, buckets, failRemove = null, failList = false }) {
  const calls = { purge: 0, cutoff: null, folders: [] };
  const bucket = id => ({
    list: async (folder, { limit, offset }) => {
      calls.folders.push(folder);
      if (failList) return { data: null, error: { message: 'storage down' } };
      const seen = new Map();
      for (const p of buckets[id]) {
        if (!p.startsWith(folder + '/')) continue;
        const [head, ...rest] = p.slice(folder.length + 1).split('/');
        seen.set(head, { name: head, id: rest.length ? null : 'file' });
      }
      return { data: [...seen.values()].sort((x, y) => (x.name < y.name ? -1 : 1)).slice(offset, offset + limit), error: null };
    },
    remove: async paths => {
      if (failRemove && paths.some(p => p.startsWith(failRemove))) return { data: null, error: { message: 'no' } };
      buckets[id] = buckets[id].filter(p => !paths.includes(p));
      return { data: [], error: null };
    }
  });
  const q = { select: () => q, lt: (c, v) => { calls.cutoff = v; return q; }, order: () => q, limit: async () => ({ data: due.map(id => ({ id })), error: null }) };
  return { calls, buckets, sc: {
    from: () => q, storage: { listBuckets: async () => ({ data: Object.keys(buckets).map(id => ({ id })), error: null }), from: bucket },
    rpc: async () => { calls.purge++; return { data: due.length, error: null }; }
  } };
}

(async () => {
  const errors = [], log = { error: (...a) => errors.push(a.join(' ')), log: () => {} };

  let f = fake({ due: [A], buckets: { uploads: [A + '/a.png', A + '/deep/er/b.pdf', B + '/keep.png'], avatars: [A + '/me.jpg'], empty: [] } });
  let r = await D.run(f.sc, { now: NOW, log });
  ok('removes files from every bucket, in subfolders too', r.files === 3 && !f.buckets.avatars.length, JSON.stringify(r));
  ok('leaves other members\' files alone', f.buckets.uploads.join() === B + '/keep.png', f.buckets.uploads.join());
  ok('then purges the accounts', f.calls.purge === 1 && r.deleted === 1);
  ok('only accounts asked for seven days ago', f.calls.cutoff === '2027-01-13T12:00:00.000Z', f.calls.cutoff);

  f = fake({ due: [A], buckets: { uploads: Array.from({ length: 250 }, (_, i) => A + '/' + String(i).padStart(3, '0') + '.png') } });
  r = await D.run(f.sc, { now: NOW, log });
  ok('handles more files than one page', r.files === 250 && !f.buckets.uploads.length, JSON.stringify(r));

  f = fake({ due: [A, B], failRemove: A, buckets: { uploads: [A + '/a.png', B + '/b.png'] } });
  r = await D.run(f.sc, { now: NOW, log });
  ok('one failure is logged and does not stop the next member', r.failed === 1 && f.buckets.uploads.join() === A + '/a.png' && errors.some(e => e.includes(A)));

  f = fake({ due: [], buckets: { uploads: [B + '/keep.png'] } });
  r = await D.run(f.sc, { now: NOW, log });
  ok('does nothing when nobody is due', r.due === 0 && f.calls.purge === 0 && !f.calls.folders.length);

  for (const bad of ['', null, undefined, '/', '..', A + '/x']) {
    f = fake({ due: [], buckets: { uploads: [B + '/keep.png'] } });
    const threw = await D.removeFiles(f.sc, bad).then(() => false, () => true);
    ok('refuses an id that is not a member id: ' + JSON.stringify(bad), threw && f.buckets.uploads.length === 1);
  }

  console.log(fail ? `\n${fail} failed` : '\nAll good');
  process.exit(fail ? 1 : 0);
})();
