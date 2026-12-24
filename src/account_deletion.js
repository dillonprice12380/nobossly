// Finishes account deletions once the seven days are up.
//
// Supabase only lets files be deleted through its Storage API, so this removes
// a member's files from every bucket and then calls purge_deleted_accounts(),
// which deletes the account, its rows and its stored connection keys
// (migrations/2026-12-24_account_deletion_cleanup.sql). The purge skips anyone
// who still has files, so a failure here is tried again on the next pass
// rather than leaving files with no owner.

const GRACE_MS = 7 * 86400000;
const PAGE = 100;
const MAX_ACCOUNTS = 50;   // a pass
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const must = ({ data, error }, what) => {
  if (error) throw new Error(what + ': ' + (error.message || error));
  return data;
};

// Every file under a folder. Storage lists one level at a time, and a folder is
// an entry with no id.
async function filesUnder(bucket, folder) {
  const files = [];
  for (let offset = 0; ; offset += PAGE) {
    const page = must(await bucket.list(folder, { limit: PAGE, offset, sortBy: { column: 'name', order: 'asc' } }), 'list files') || [];
    for (const entry of page) {
      const path = folder + '/' + entry.name;
      if (entry.id) files.push(path);
      else files.push(...await filesUnder(bucket, path));
    }
    if (page.length < PAGE) return files;
  }
}

async function removeFiles(sc, userId) {
  // Files live in a folder named after the member. Without a real id the folder
  // would be the whole bucket.
  if (!UUID.test(String(userId || ''))) throw new Error('not a member id');
  let removed = 0;
  for (const b of must(await sc.storage.listBuckets(), 'list buckets') || []) {
    const bucket = sc.storage.from(b.id);
    const files = await filesUnder(bucket, userId);
    for (let i = 0; i < files.length; i += PAGE) {
      const batch = files.slice(i, i + PAGE);
      must(await bucket.remove(batch), 'remove files');
      removed += batch.length;
    }
  }
  return removed;
}

async function run(sc, { now = new Date(), log = console } = {}) {
  const cutoff = new Date(now.getTime() - GRACE_MS).toISOString();
  const due = must(await sc.from('profiles').select('id').lt('delete_requested_at', cutoff)
    .order('delete_requested_at', { ascending: true }).limit(MAX_ACCOUNTS), 'accounts due for deletion') || [];
  const out = { due: due.length, files: 0, deleted: 0, failed: 0 };
  if (!due.length) return out;
  for (const { id } of due) {
    try { out.files += await removeFiles(sc, id); } catch (e) {
      out.failed++;
      log.error('[account deletion]', id, e && e.message);
    }
  }
  out.deleted = must(await sc.rpc('purge_deleted_accounts'), 'purge') || 0;
  return out;
}

module.exports = { run, removeFiles, GRACE_MS };
