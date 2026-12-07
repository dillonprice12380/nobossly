// Shared by the read-only social connectors that feed channels (Instagram,
// Facebook Pages, TikTok, LinkedIn Pages): saving daily rows and posts, and
// recording how a read went. Every connector writes the same two tables:
//   channel_connection_days  one row per day (views, likes... or snapshots)
//   channel_media            one row per post with its lifetime numbers

const dayKey = d => new Date(d).toISOString().slice(0, 10);
const startOfDay = d => new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
const n = v => (v == null || v === '' || !isFinite(Number(v)) ? null : Math.max(0, Math.round(Number(v))));

// Rows with different columns go in separate batches, so a snapshot row never
// blanks out a day's activity (and the other way round).
async function saveDays(sc, rows) {
  const groups = new Map();
  for (const r of rows) {
    const k = Object.keys(r).sort().join(',');
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k).push(r);
  }
  for (const list of groups.values()) {
    for (let i = 0; i < list.length; i += 200) {
      const { error } = await sc.from('channel_connection_days').upsert(list.slice(i, i + 200), { onConflict: 'connection_id,day' });
      if (error) return error;
    }
  }
  return null;
}

async function saveMedia(sc, rows) {
  const groups = new Map();
  for (const r of rows) {
    const k = Object.keys(r).sort().join(',');
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k).push(r);
  }
  for (const list of groups.values()) {
    for (let i = 0; i < list.length; i += 200) {
      const { error } = await sc.from('channel_media').upsert(list.slice(i, i + 200), { onConflict: 'connection_id,media_id' });
      if (error) return error;
    }
  }
  return null;
}

async function finish(sc, conn, { now, error = null, any = true, meta = {}, name = null, through = null }) {
  const patch = {
    status: error && !any ? 'error' : 'active', last_error: error ? String(error).slice(0, 300) : null, last_synced_at: now.toISOString(),
    meta: Object.assign({}, conn.meta || {}, meta, { read_at: now.toISOString() })
  };
  if (name) patch.account_name = String(name).slice(0, 100);
  if (through) patch.synced_through = through;
  await sc.from('channel_connections').update(patch).eq('id', conn.id);
}

async function fail(sc, conn, msg, now) {
  await sc.from('channel_connections').update({ status: 'error', last_error: String(msg).slice(0, 300), last_synced_at: now.toISOString() }).eq('id', conn.id);
  return { days: 0, error: msg };
}

const safeUrl = (u, host) => (u && /^https:\/\//.test(u) && String(u).length <= 2000 && (!host || host.test(String(u))) ? String(u) : null);
const snippet = t => (t ? String(t).replace(/\s+/g, ' ').trim().slice(0, 160) || null : null);

module.exports = { dayKey, startOfDay, n, saveDays, saveMedia, finish, fail, safeUrl, snippet };

// Connectors whose access runs out daily (TikTok) or every two months
// (LinkedIn) keep the access and refresh tokens together as one Vault secret.
const packPair = (access, refresh) => JSON.stringify({ a: access, r: refresh || null });
function unpackPair(secret) {
  if (!secret) return null;
  if (String(secret)[0] !== '{') return { access: String(secret), refresh: null };
  try { const o = JSON.parse(secret); return { access: o.a || null, refresh: o.r || null }; } catch (_) { return null; }
}
async function readPair(sc, conn) {
  const { data } = await sc.rpc('channel_connection_secret', { p_id: conn.id });
  return unpackPair(data);
}
async function savePair(sc, conn, access, refresh, expires) {
  await sc.rpc('channel_connection_update_secret', { p_id: conn.id, p_secret: packPair(access, refresh), p_expires: expires ? expires.toISOString() : null });
}
module.exports.packPair = packPair;
module.exports.unpackPair = unpackPair;
module.exports.readPair = readPair;
module.exports.savePair = savePair;
