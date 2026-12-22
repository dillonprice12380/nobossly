// Reading the proof workspace from the database. Signed-in pages use the
// member's own client (row security does the rest); public proof pages and
// the testimonial form use the service client and read only what a
// published page shows.

const P = require('./numbers');

const PROJECT_COLS = 'id, user_id, name, kind, one_liner, slug, goal_monthly, goal_label, goal_by, income_sources, proof_published, proof_settings, collect_token, hour_value, hidden_tabs, archived_at, opened_at, created_at, updated_at';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const isId = s => UUID.test(String(s || ''));

// A missing table (the migration has not run yet) reads as empty, not as an error page.
const missing = e => !!e && (e.code === '42P01' || e.code === 'PGRST205' || /does not exist|schema cache/i.test(e.message || ''));

async function projects(sb, userId, { archived = false } = {}) {
  let q = sb.from('projects').select(PROJECT_COLS).eq('user_id', userId).order('opened_at', { ascending: false }).limit(100);
  q = archived ? q.not('archived_at', 'is', null) : q.is('archived_at', null);
  const { data, error } = await q;
  if (error) { if (missing(error)) return { list: [], notReady: true }; throw error; }
  return { list: data || [], notReady: false };
}

async function project(sb, userId, id) {
  if (!isId(id)) return null;
  const { data, error } = await sb.from('projects').select(PROJECT_COLS).eq('id', id).eq('user_id', userId).maybeSingle();
  if (error) { if (missing(error)) return null; throw error; }
  return data || null;
}

const rows = async q => { const { data, error } = await q; if (error && !missing(error)) throw error; return data || []; };

// Income rows for a member (the income log is per member; each project picks which sources count).

// The income log was made before `origin`, `from_owner` and `payer_key` existed;
// read without the newer ones if the database does not have them yet.
const INCOME_COLS = [
  'amount, entry_date, entry_type, external_id, origin, from_owner, payer_key, source, is_recurring',
  'amount, entry_date, entry_type, external_id, origin, from_owner, source, is_recurring',
  'amount, entry_date, entry_type, external_id, source, is_recurring'
];
async function incomeRowsSafe(sb, userId, since) {
  for (let i = 0; ; i++) {
    const { data, error } = await sb.from('revenue_entries').select(INCOME_COLS[i])
      .eq('user_id', userId).eq('entry_type', 'revenue').gte('entry_date', since).limit(20000);
    if (!error) return data || [];
    if (i < INCOME_COLS.length - 1 && /origin|from_owner|payer_key/.test(error.message || '')) continue;
    if (missing(error)) return [];
    throw error;
  }
}

const connections = async (sb, userId) => {
  const [pay, data] = await Promise.all([
    rows(sb.from('payment_connections').select('id, provider, status, last_synced_at, account_label, created_at').eq('user_id', userId)),
    rows(sb.from('data_connections').select('id, provider, label, host_label, status, last_synced_at, config, created_at').eq('user_id', userId))
  ]);
  return { pay, data };
};

// Latest counter values for metrics that read a connected app database.
async function trackerValues(sb, metrics) {
  const refs = (metrics || []).filter(m => m.source === 'app_tracker' && m.source_ref);
  if (!refs.length) return {};
  const ids = [...new Set(refs.map(m => String(m.source_ref).split(':')[0]).filter(isId))];
  if (!ids.length) return {};
  const since = new Date(Date.now() - 400 * 86400000).toISOString().slice(0, 10);
  const days = await rows(sb.from('app_tracker_days').select('connection_id, tracker, day, total').in('connection_id', ids).gte('day', since).not('total', 'is', null).order('day').limit(5000));
  const out = {};
  for (const m of refs) {
    const [cid, tk] = String(m.source_ref).split(':');
    const list = days.filter(d => d.connection_id === cid && d.tracker === tk).map(d => ({ metric_id: m.id, day: d.day, value: d.total }));
    out[m.id] = list;
  }
  return out;
}

const yearAgo = (now = new Date()) => new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 13, 1)).toISOString().slice(0, 10);

/**
 * Everything a published proof page shows, read with the service client.
 * Returns null unless the project exists and is published.
 */
// A published proof page. `ownerId` lets the owner see their own page before it
// is published (a preview); everyone else gets null for an unpublished page.
async function publicProof(sc, slug, { now = new Date(), ownerId = null } = {}) {
  if (!P.isSlug(slug)) return null;
  const { data: p, error } = await sc.from('projects').select(PROJECT_COLS).eq('slug', slug).is('archived_at', null).maybeSingle();
  if (error || !p) return null;
  if (!p.proof_published && !(ownerId && p.user_id === ownerId)) return null;
  const s = p.proof_settings || {};
  const [owner, inc, metrics, claims, experiments, testimonials, conns, work] = await Promise.all([
    sc.from('profiles').select('display_name, username, avatar_url, account_status, delete_requested_at').eq('id', p.user_id).maybeSingle().then(r => r.data || {}),
    s.show_income === false ? [] : incomeRowsSafe(sc, p.user_id, yearAgo(now)),
    rows(sc.from('metrics').select('*').eq('project_id', p.id).eq('public', true).order('sort').limit(30)),
    s.show_tests === false ? [] : rows(sc.from('claims').select('id, statement, kind, status, created_at').eq('project_id', p.id).limit(200)),
    s.show_tests === false ? [] : rows(sc.from('experiments').select('id, claim_id, title, status, outcome, learned, finished_at, created_at').eq('project_id', p.id).order('finished_at', { ascending: false, nullsFirst: false }).limit(200)),
    rows(sc.from('testimonials').select('id, source, author_name, author_email, author_context, relationship, quote, result, consent_public, email_confirmed_at, displayed, created_at').eq('project_id', p.id).order('created_at', { ascending: false }).limit(500)),
    connections(sc, p.user_id),
    s.show_work === false ? [] : rows(sc.from('work_items').select('*').eq('project_id', p.id).eq('displayed', true).limit(100))
  ]);
  // A deactivated account, or one being deleted, has no public pages.
  if (owner.account_status === 'deactivated' || owner.delete_requested_at) return null;
  const ownerEmail = String((await require('../mailer').emailOf(sc, p.user_id)) || '').toLowerCase();
  for (const t of testimonials) {
    t.from_owner = !!(ownerEmail && String(t.author_email || '').toLowerCase() === ownerEmail);
    delete t.author_email;
  }
  const values = metrics.length ? await rows(sc.from('metric_values').select('metric_id, day, value').in('metric_id', metrics.map(m => m.id)).order('day').limit(5000)) : [];
  const tracked = await trackerValues(sc, metrics);
  return { project: p, owner, incomeRows: inc, metrics, values, tracked, claims, experiments, testimonials, connections: conns, work };
}

module.exports = { PROJECT_COLS, isId, missing, projects, project, rows, incomeRows: incomeRowsSafe, connections, trackerValues, yearAgo, publicProof };
