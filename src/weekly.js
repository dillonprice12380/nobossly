// The weekly check-in email: on Monday, last week's goal and numbers for each
// active project, and this week's goal or a nudge to set one. Sent by the
// connector-sync cron (src/sync_runner.js), which runs every 30 minutes, so it
// does not depend on a long-lived process. Once a week per member at most:
// any email_log row for the week counts, sent or failed.
//
// Members turn it off in account settings or with the signed link in the
// email (/email/weekly-off). Uses profiles.weekly_digest_enabled.

const crypto = require('crypto');
const P = require('./proof/numbers');
const S = require('./proof/store');

const TYPE = 'weekly_checkin';
const MAX_PROJECTS = 3;
const PER_PASS = 50;
const ACTIVE_DAYS = 60;
const H = 3600000;

const addDays = (day, n) => { const d = new Date(day + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const inWeek = (v, week) => { if (!v) return false; const d = String(v).slice(0, 10); return d >= week && d < addDays(week, 7); };

// Monday 13:00 UTC (morning in the Americas, afternoon in Europe) to the end
// of Tuesday, so a missed pass is picked up but nobody gets it on a Friday.
function due(now = new Date()) {
  const ms = now.getTime() - Date.parse(P.weekStart(now) + 'T00:00:00Z');
  return ms >= 13 * H && ms < 48 * H;
}

// Signed so the link works without logging in and can't be made for someone else.
const key = () => process.env.SUPABASE_SERVICE_ROLE_KEY || '';
const token = uid => (key() ? crypto.createHmac('sha256', key()).update('weekly-off:' + uid).digest('hex').slice(0, 32) : null);
function checkToken(uid, t) {
  const want = token(uid);
  if (!want || !S.isId(uid)) return false;
  const a = Buffer.from(want), b = Buffer.from(String(t || ''));
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}
const offUrl = (site, uid) => site + '/email/weekly-off?u=' + uid + '&t=' + token(uid);

// One project's week. data: { checkins, leads, evidence, testimonials, experiments, income }
function summarize(p, data, { week, site }) {
  const last = addDays(week, -7);
  const byWeek = w => (data.checkins || []).find(c => c.project_id === p.id && c.week_start === w) || null;
  const mine = rows => (rows || []).filter(r => r.project_id === p.id);
  const goalData = { leads: mine(data.leads), evidence: mine(data.evidence), testimonials: mine(data.testimonials), experiments: mine(data.experiments), income: data.income, sources: p.income_sources };
  const lastCheckin = byWeek(last), thisCheckin = byWeek(week);
  const income = Math.round((data.income || []).filter(r => (!r.entry_type || r.entry_type === 'revenue') && P.counts(r, p.income_sources) && inWeek(r.entry_date, last))
    .reduce((a, r) => a + (Number(r.amount) > 0 ? Number(r.amount) : 0), 0) * 100) / 100;
  return {
    name: p.name,
    url: site + '/app/p/' + p.id,
    lastGoal: lastCheckin && lastCheckin.goal ? Object.assign({ text: lastCheckin.goal }, P.goalProgress(lastCheckin, goalData)) : null,
    thisGoal: thisCheckin && thisCheckin.goal ? thisCheckin.goal : null,
    last: {
      income,
      leads: goalData.leads.filter(l => inWeek(l.came_in_at || l.created_at, last)).length,
      testimonials: goalData.testimonials.filter(t => inWeek(t.created_at, last)).length,
      notes: goalData.evidence.filter(e => inWeek(e.created_at, last)).length
    }
  };
}

// Who can get it this week: active, opted in, not closing their account.
const wants = prof => prof.weekly_digest_enabled !== false && !prof.unsubscribed_all && prof.account_status !== 'deactivated' && !prof.delete_requested_at;

async function projectsWeek(sc, uid, { week, site }) {
  const { data: projects, error } = await sc.from('projects').select('id, name, income_sources, opened_at')
    .eq('user_id', uid).is('archived_at', null).order('opened_at', { ascending: false, nullsFirst: false }).limit(MAX_PROJECTS);
  if (error || !projects || !projects.length) return [];
  const ids = projects.map(p => p.id), last = addDays(week, -7);
  const since = last + 'T00:00:00Z';
  const [checkins, leads, evidence, testimonials, experiments, income] = await Promise.all([
    S.rows(sc.from('checkins').select('project_id, week_start, goal, goal_measure, goal_target, goal_progress, goal_done').in('project_id', ids).gte('week_start', last)),
    S.rows(sc.from('leads').select('project_id, stage, came_in_at, created_at, closed_at, updated_at, source, confirmed_at, accepted_at').in('project_id', ids).gte('updated_at', since).limit(5000)).then(l => l.filter(P.leadCounts)),
    S.rows(sc.from('evidence').select('project_id, created_at').in('project_id', ids).gte('created_at', since).limit(5000)),
    S.rows(sc.from('testimonials').select('project_id, created_at').in('project_id', ids).gte('created_at', since).limit(5000)),
    S.rows(sc.from('experiments').select('project_id, status, finished_at').in('project_id', ids).gte('finished_at', since).limit(5000)),
    S.incomeRows(sc, uid, last)
  ]);
  const data = { checkins, leads, evidence, testimonials, experiments, income };
  return projects.map(p => summarize(p, data, { week, site }));
}

// Every row of a query, 1,000 at a time (PostgREST caps a response at 1,000).
async function allRows(q, max = 50) {
  const out = [];
  for (let i = 0; i < max; i++) {
    const { data, error } = await q().range(i * 1000, i * 1000 + 999);
    if (error) throw error;
    out.push(...(data || []));
    if (!data || data.length < 1000) break;
  }
  return out;
}

/** One pass. Returns { sent, skipped? }. */
async function run(sc, { now = new Date(), mailer = require('./mailer'), perPass = PER_PASS } = {}) {
  if (!due(now)) return { skipped: 'not due' };
  if (!mailer.enabled()) return { skipped: 'RESEND_API_KEY unset' };
  const week = P.weekStart(now), site = mailer.SITE;
  // Active means a project opened in the last ACTIVE_DAYS: opening one stamps
  // projects.opened_at (src/routes/app.js); profiles.last_active_at is no longer kept up to date.
  // Archived projects count too: archiving one is a visit.
  const since = new Date(now.getTime() - ACTIVE_DAYS * 24 * H).toISOString();
  let active, already, profs = [];
  try {
    active = new Set((await allRows(() => sc.from('projects').select('user_id').gt('opened_at', since).order('id'))).map(r => r.user_id));
    already = new Set((await allRows(() => sc.from('email_log').select('user_id').eq('email_type', TYPE).gte('created_at', week + 'T00:00:00Z').order('id'))).map(r => r.user_id));
    const todo = [...active].filter(id => !already.has(id));
    for (let i = 0; i < todo.length; i += 200) {
      const { data, error } = await sc.from('profiles')
        .select('id, username, display_name, weekly_digest_enabled, unsubscribed_all, account_status, delete_requested_at')
        .eq('onboarding_completed', true).in('id', todo.slice(i, i + 200));
      if (error) throw error;
      profs.push(...(data || []));
    }
  } catch (e) { return { skipped: e.message }; }
  let sent = 0, tried = 0;
  for (const prof of (profs || []).filter(wants)) {
    if (already.has(prof.id) || tried >= perPass) continue;
    const projects = await projectsWeek(sc, prof.id, { week, site });
    if (!projects.length) continue;
    const email = await mailer.emailOf(sc, prof.id);
    if (!email) continue;
    tried++;
    const off = offUrl(site, prof.id);
    const ok = await mailer.send(TYPE, email, prof.display_name || prof.username, {
      sb: sc, userId: prof.id,
      template: { projects, week, off },
      headers: { 'List-Unsubscribe': '<' + off + '>', 'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click' }
    });
    if (ok) sent++;
  }
  return { sent };
}

module.exports = { TYPE, due, token, checkToken, offUrl, summarize, wants, run, addDays };
