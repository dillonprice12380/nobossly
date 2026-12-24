// The proof workspace, mounted at /app (signed in only).
//
//   /app                    your projects (or the new-project form)
//   /app/new                start a project
//   /app/p/:id              overview: goal, this week, first steps
//   /app/p/:id/tests        claims and experiments
//   /app/p/:id/evidence     interviews, notes, testimonials, surveys
//   /app/p/:id/numbers      income goal, income by source, tracked numbers
//   /app/p/:id/channels     channels (as many as you like) and leads
//   /app/p/:id/proof        what the public proof page shows
//   /app/p/:id/work         the portfolio (src/routes/kits.js)
//   /app/p/:id/kits         the media kit and press kit (src/routes/kits.js)
//   /app/p/:id/settings     name, type, link, archive, delete
//
// Every page reads with the member's own client, so row security keeps each
// member to their own projects. Forms post back and redirect with a message.

const express = require('express');
const { quiet } = require('../db');
const crypto = require('crypto');
const K = require('../proof/kinds');
const P = require('../proof/numbers');
const S = require('../proof/store');
const SNAP = require('../proof/snapshot');
const common = require('../connections/common');
const { serviceClient } = require('../supabase');

const router = express.Router();
const enc = encodeURIComponent;
const str = (v, n) => String(v == null ? '' : v).replace(/\s+/g, ' ').trim().slice(0, n);
const text = (v, n) => String(v == null ? '' : v).replace(/\r\n/g, '\n').trim().slice(0, n);
const numOrNull = v => { const s = String(v == null ? '' : v).replace(/[$,\s%]/g, ''); if (s === '') return null; const n = Number(s); return Number.isFinite(n) ? n : null; };
const dateOrNull = v => (/^\d{4}-\d{2}-\d{2}$/.test(String(v || '')) ? String(v) : null);
// The message goes before any #section, or the browser would read it as part of the section's name.
const back = (res, url, msg) => { const [u, hash] = url.split('#'); res.redirect(u + (msg ? (u.includes('?') ? '&' : '?') + 'msg=' + enc(msg) : '') + (hash ? '#' + hash : '')); };
const base = p => '/app/p/' + p.id;
const toWeek = (res, p, msg) => res.redirect(base(p) + (msg ? '?msg=' + enc(msg) : '') + '#week');
const pick = (v, allowed, dflt) => (Object.prototype.hasOwnProperty.call(allowed, v) ? v : dflt);

function fail(res, url, error, fallback) {
  console.error('[app]', error && (error.message || error));
  return back(res, url, fallback || 'That did not save. Please try again.');
}

// ------------------------------------------------------------ projects list
router.get('/', async (req, res, next) => {
  try {
    const { list, notReady } = await S.projects(req.sb, req.user.id);
    if (notReady) return res.render('app/not_ready', { title: 'Projects' });
    if (!list.length) return res.redirect('/app/new');
    const { list: archived } = await S.projects(req.sb, req.user.id, { archived: true });
    const requests = await require('./requests').openCount(req.user);
    res.render('app/projects', { title: 'Your projects', list, archived, requests, K, P, msg: req.query.msg || null });
  } catch (e) { next(e); }
});

router.get('/new', (req, res) => {
  res.render('app/new', { title: 'Start a project', K, kind: K.isKind(req.query.kind) ? req.query.kind : '', err: req.query.err || null, first: req.query.first === '1' });
});

router.post('/new', async (req, res, next) => {
  try {
    const name = str(req.body.name, 80);
    const kind = K.isKind(req.body.kind) ? req.body.kind : 'other';
    if (!name) return res.redirect('/app/new?kind=' + kind + '&err=' + enc('Give your project a name.'));
    const goal = numOrNull(req.body.goal_monthly);
    let made = null, error = null;
    for (let i = 0; i < 4 && !made; i++) {
      ({ data: made, error } = await req.sb.from('projects').insert({
        user_id: req.user.id, name, kind, slug: P.newSlug(name),
        one_liner: str(req.body.one_liner, 160) || null,
        goal_monthly: goal && goal > 0 ? goal : null,
        goal_label: goal && goal > 0 ? 'Monthly income goal' : null,
        proof_settings: { show_income: true, income_exact: kind === 'income', show_tests: true, show_testimonials: true }
      }).select('id').maybeSingle());
      if (error && !/duplicate|unique/i.test(error.message || '')) break;
    }
    if (error || !made) {
      if (S.missing(error)) return res.render('app/not_ready', { title: 'Projects' });
      return fail(res, '/app/new?kind=' + kind, error, 'Could not create the project. Please try again.');
    }
    if (req.profile && !req.profile.onboarding_completed) req.sb.from('profiles').update({ onboarding_completed: true }).eq('id', req.user.id).then(...quiet('app: onboarding done'));
    const starters = K.get(kind).metrics.map((m, i) => ({ project_id: made.id, user_id: req.user.id, label: m.label, unit: m.unit, sort: i }));
    if (starters.length) await req.sb.from('metrics').insert(starters);
    res.redirect('/app/p/' + made.id + '?msg=' + enc('Project created. Start with the first steps below.'));
  } catch (e) { next(e); }
});

// ----------------------------------------------------- a project's pages
router.use('/p/:id', async (req, res, next) => {
  try {
    const p = await S.project(req.sb, req.user.id, req.params.id);
    if (!p) return res.status(404).render('error', { title: 'Not found', message: 'That project was not found.' });
    req.project = p;
    res.locals.project = p;
    res.locals.kind = K.get(p.kind);
    res.locals.msg = req.query.msg || null;
    res.locals.P = P; res.locals.K = K;
    if (req.method === 'GET' && (!p.opened_at || Date.now() - new Date(p.opened_at) > 3600000)) {
      req.sb.from('projects').update({ opened_at: new Date().toISOString() }).eq('id', p.id).then(...quiet('app: opened_at'));
    }
    next();
  } catch (e) { next(e); }
});

// Overview
router.get('/p/:id', async (req, res, next) => {
  try {
    const p = req.project, sb = req.sb, uid = req.user.id;
    const week = P.weekStart();
    const since = new Date(Date.parse(week + 'T00:00:00Z') - 35 * 86400000).toISOString();
    const [claims, experiments, evidenceCount, testimonials, inc, conns, checkin, recentCheckins, metrics, leads, recentEvidence, channels, work, kits] = await Promise.all([
      S.rows(sb.from('claims').select('id, statement, kind, risk, status, created_at').eq('project_id', p.id)),
      S.rows(sb.from('experiments').select('id, title, status, deadline, outcome, finished_at, claim_id').eq('project_id', p.id).order('deadline', { ascending: true, nullsFirst: false })),
      sb.from('evidence').select('id', { count: 'exact', head: true }).eq('project_id', p.id).then(r => r.count || 0, () => 0),
      S.rows(sb.from('testimonials').select('id, source, email_confirmed_at, consent_public, displayed, created_at').eq('project_id', p.id)),
      S.incomeRows(sb, uid, S.yearAgo()),
      S.connections(sb, uid),
      sb.from('checkins').select('*').eq('project_id', p.id).eq('week_start', week).maybeSingle().then(r => r.data || null, () => null),
      S.rows(sb.from('checkins').select('week_start, learned, next_step, goal, goal_measure, goal_target, goal_progress, goal_done').eq('project_id', p.id).order('week_start', { ascending: false }).limit(5)),
      S.rows(sb.from('metrics').select('id').eq('project_id', p.id)),
      S.rows(sb.from('leads').select('id, stage, value, came_in_at, created_at, closed_at, updated_at, source, confirmed_at').eq('project_id', p.id).limit(5000)).then(l => l.filter(P.leadCounts)),
      S.rows(sb.from('evidence').select('id, created_at').eq('project_id', p.id).gte('created_at', since)),
      S.rows(sb.from('channels').select('id, archived_at').eq('project_id', p.id)),
      S.rows(sb.from('work_items').select('id, confirmed_at').eq('project_id', p.id)),
      S.rows(sb.from('kits').select('kind, published').eq('project_id', p.id))
    ]);
    const income = P.income(inc, { sources: p.income_sources, goal: p.goal_monthly });
    const nConn = conns.pay.length + conns.data.length;
    const steps = P.firstSteps(p, { claims: claims.length, evidence: evidenceCount + testimonials.length, connections: nConn, incomeRows: inc.length, metrics: metrics.length });
    const due = experiments.filter(x => x.status !== 'done').slice(0, 5);
    const today = new Date().toISOString().slice(0, 10);
    const goalData = { leads, evidence: recentEvidence, testimonials, experiments, income: inc, sources: p.income_sources };
    const goal = P.goalProgress(checkin, goalData);
    const earlier = recentCheckins.filter(c => c.week_start !== week).slice(0, 4).map(c => Object.assign({}, c, { progress: P.goalProgress(c, goalData) }));
    const openLeads = leads.filter(l => l.stage !== 'won' && l.stage !== 'lost').length;
    const glance = {
      income: income.current.total, goal: income.goal, claims: claims.length, held: P.claimCounts(claims).supported,
      openTests: experiments.filter(x => x.status !== 'done').length, evidence: evidenceCount, testimonials: P.testimonialCounts(testimonials).collected,
      metrics: metrics.length, channels: channels.filter(c => !c.archived_at).length, openLeads, leads: leads.length, published: !!p.proof_published,
      work: work.length, workConfirmed: work.filter(w => w.confirmed_at).length, kitsLive: kits.filter(k => k.published).length, kits: kits.length
    };
    res.render('app/overview', {
      title: p.name, tab: 'overview', income, steps, claims: P.byRisk(claims).slice(0, 5), counts: P.claimCounts(claims),
      due, today, tcounts: P.testimonialCounts(testimonials), evidenceCount, nConn, checkin, week, goal, glance, recentCheckins: earlier,
      editGoal: req.query.goal === 'edit'
    });
  } catch (e) { next(e); }
});

// The week's goal, its first step and what was learned. Only the fields a
// form sends are changed.
router.post('/p/:id/checkin', async (req, res) => {
  const p = req.project, b = req.body || {};
  const row = { project_id: p.id, user_id: req.user.id, week_start: P.weekStart() };
  if ('learned' in b) row.learned = text(b.learned, 1000) || null;
  if ('next_step' in b) row.next_step = str(b.next_step, 300) || null;
  if ('goal' in b) {
    row.goal = str(b.goal, 200) || null;
    row.goal_measure = P.GOAL_MEASURES[b.goal_measure] ? b.goal_measure : 'none';
    const t = Number(String(b.goal_target || '').replace(/[$,\s]/g, ''));
    row.goal_target = row.goal_measure !== 'none' && t > 0 && t <= 1e8 ? t : null;
    if (row.goal_measure !== 'count') row.goal_progress = 0;
    row.goal_done = false;
  }
  const { error } = await req.sb.from('checkins').upsert(row, { onConflict: 'project_id,week_start' });
  if (error) return fail(res, base(p), error);
  toWeek(res, p, 'goal' in b ? (row.goal ? 'Goal set for this week.' : 'Goal cleared.') : 'Saved.');
});

// Moves a goal along: +1 / -1 on the member's own count, or checks it off.
router.post('/p/:id/checkin/progress', async (req, res) => {
  const p = req.project, week = P.weekStart();
  const { data: c } = await req.sb.from('checkins').select('*').eq('project_id', p.id).eq('week_start', week).maybeSingle();
  if (!c || !c.goal) return toWeek(res, p);
  const a = req.body.action, upd = {};
  if (a === 'plus') upd.goal_progress = Math.min(1e8, (Number(c.goal_progress) || 0) + 1);
  else if (a === 'minus') upd.goal_progress = Math.max(0, (Number(c.goal_progress) || 0) - 1);
  else if (a === 'done') upd.goal_done = true;
  else if (a === 'undo') upd.goal_done = false;
  else return toWeek(res, p);
  const { error } = await req.sb.from('checkins').update(upd).eq('id', c.id);
  if (error) return fail(res, base(p), error);
  toWeek(res, p, a === 'done' ? 'Goal done. Nice work.' : null);
});

// --------------------------------------------------- claims and experiments
router.get('/p/:id/tests', async (req, res, next) => {
  try {
    if (!require('../features').on('claims')) return res.redirect(base(req.project));
    const p = req.project;
    const [claims, experiments, evidence] = await Promise.all([
      S.rows(req.sb.from('claims').select('*').eq('project_id', p.id)),
      S.rows(req.sb.from('experiments').select('*').eq('project_id', p.id).order('created_at', { ascending: false })),
      S.rows(req.sb.from('evidence').select('id, claim_id, signal').eq('project_id', p.id))
    ]);
    const ev = {};
    evidence.forEach(e => { if (!e.claim_id) return; ev[e.claim_id] = ev[e.claim_id] || { for: 0, against: 0, total: 0 }; ev[e.claim_id].total++; if (e.signal === 'for') ev[e.claim_id].for++; if (e.signal === 'against') ev[e.claim_id].against++; });
    const edit = experiments.find(x => x.id === req.query.edit) || null;
    res.render('app/tests', {
      title: 'Claims & tests', tab: 'tests', claims: P.byRisk(claims), experiments, ev, counts: P.claimCounts(claims), edit,
      forClaim: claims.find(c => c.id === req.query.claim) || null, open: experiments.filter(x => x.status !== 'done'), done: experiments.filter(x => x.status === 'done')
    });
  } catch (e) { next(e); }
});

router.post('/p/:id/claims', async (req, res) => {
  const p = req.project;
  const statement = str(req.body.statement, 300);
  if (statement.length < 3) return back(res, base(p) + '/tests', 'Write the claim in a few words.');
  const { error } = await req.sb.from('claims').insert({
    project_id: p.id, user_id: req.user.id, statement, kind: pick(req.body.kind, K.CLAIM_KINDS, 'other'),
    risk: Math.min(5, Math.max(1, parseInt(req.body.risk, 10) || 3))
  });
  if (error) return fail(res, base(p) + '/tests', error);
  back(res, base(p) + '/tests', 'Claim added.');
});

router.post('/p/:id/claims/:cid', async (req, res) => {
  const p = req.project;
  if (!S.isId(req.params.cid)) return back(res, base(p) + '/tests');
  if (req.body.action === 'delete') {
    const { error } = await req.sb.from('claims').delete().eq('id', req.params.cid).eq('project_id', p.id);
    if (error) return fail(res, base(p) + '/tests', error);
    return back(res, base(p) + '/tests', 'Claim deleted.');
  }
  const patch = {};
  if (req.body.status) patch.status = pick(req.body.status, { untested: 1, testing: 1, supported: 1, refuted: 1, mixed: 1 }, 'untested');
  if (req.body.statement) patch.statement = str(req.body.statement, 300);
  if (req.body.risk) patch.risk = Math.min(5, Math.max(1, parseInt(req.body.risk, 10) || 3));
  const { error } = await req.sb.from('claims').update(patch).eq('id', req.params.cid).eq('project_id', p.id);
  if (error) return fail(res, base(p) + '/tests', error);
  back(res, base(p) + '/tests', 'Claim updated.');
});

function experimentFields(body) {
  return {
    title: str(body.title, 140),
    change: text(body.change, 500) || null,
    measure: str(body.measure, 300) || null,
    keep_same: text(body.keep_same, 500) || null,
    sample_target: (n => (n && n > 0 ? Math.floor(n) : null))(numOrNull(body.sample_target)),
    threshold: str(body.threshold, 300) || null,
    deadline: dateOrNull(body.deadline)
  };
}

router.post('/p/:id/experiments', async (req, res) => {
  const p = req.project;
  const f = experimentFields(req.body);
  if (f.title.length < 2) return back(res, base(p) + '/tests', 'Give the test a short name.');
  const claimId = S.isId(req.body.claim_id) ? req.body.claim_id : null;
  const start = req.body.start === '1';
  const { error } = await req.sb.from('experiments').insert(Object.assign(f, {
    project_id: p.id, user_id: req.user.id, claim_id: claimId,
    status: start ? 'running' : 'planned', started_at: start ? new Date().toISOString() : null
  }));
  if (error) return fail(res, base(p) + '/tests', error);
  if (claimId && start) await req.sb.from('claims').update({ status: 'testing' }).eq('id', claimId).eq('project_id', p.id).eq('status', 'untested');
  back(res, base(p) + '/tests', 'Test saved.');
});

router.post('/p/:id/experiments/:eid', async (req, res) => {
  const p = req.project, url = base(p) + '/tests';
  if (!S.isId(req.params.eid)) return back(res, url);
  const q = () => req.sb.from('experiments');
  const { data: x } = await q().select('id, claim_id, status').eq('id', req.params.eid).eq('project_id', p.id).maybeSingle();
  if (!x) return back(res, url, 'That test was not found.');
  const action = req.body.action;
  let patch = null, msg = 'Test updated.';
  if (action === 'delete') {
    const { error } = await q().delete().eq('id', x.id);
    return error ? fail(res, url, error) : back(res, url, 'Test deleted.');
  }
  if (action === 'start') { patch = { status: 'running', started_at: new Date().toISOString() }; msg = 'Test started.'; }
  if (action === 'edit') patch = Object.assign(experimentFields(req.body), { claim_id: S.isId(req.body.claim_id) ? req.body.claim_id : null });
  if (action === 'result') {
    const outcome = pick(req.body.outcome, { supported: 1, refuted: 1, mixed: 1 }, null);
    if (!outcome) return back(res, url + '?edit=' + x.id, 'Choose what the result showed.');
    patch = { status: 'done', outcome, result_value: numOrNull(req.body.result_value), result_note: text(req.body.result_note, 2000) || null, learned: text(req.body.learned, 1000) || null, finished_at: new Date().toISOString() };
    msg = 'Result recorded.';
  }
  if (!patch) return back(res, url);
  const { error } = await q().update(patch).eq('id', x.id);
  if (error) return fail(res, url, error);
  if (action === 'result' && x.claim_id) await req.sb.from('claims').update({ status: patch.outcome }).eq('id', x.claim_id).eq('project_id', p.id);
  if (action === 'start' && x.claim_id) await req.sb.from('claims').update({ status: 'testing' }).eq('id', x.claim_id).eq('project_id', p.id).eq('status', 'untested');
  back(res, url, msg);
});

// -------------------------------------------------------------- evidence
router.get('/p/:id/evidence', async (req, res, next) => {
  try {
    const p = req.project;
    const [evidence, claims, testimonials, surveys] = await Promise.all([
      S.rows(req.sb.from('evidence').select('*').eq('project_id', p.id).order('occurred_on', { ascending: false }).limit(300)),
      S.rows(req.sb.from('claims').select('id, statement').eq('project_id', p.id)),
      S.rows(req.sb.from('testimonials').select('*').eq('project_id', p.id).order('created_at', { ascending: false })),
      S.rows(req.sb.from('surveys').select('id, title, status, response_count, share_code, project_id').eq('creator_id', req.user.id).neq('status', 'archived').order('created_at', { ascending: false }).limit(50))
    ]);
    const own = String(req.user.email || '').toLowerCase();
    testimonials.forEach(t => { t.from_owner = !!(own && String(t.author_email || '').toLowerCase() === own); });
    const site = (process.env.SITE_URL || 'https://nobossly.com').replace(/\/$/, '');
    res.render('app/evidence', {
      title: 'Evidence', tab: 'evidence', evidence, claims, testimonials, tcounts: P.testimonialCounts(testimonials),
      surveys: surveys.filter(s => s.project_id === p.id), otherSurveys: surveys.filter(s => !s.project_id),
      collectUrl: site + '/t/' + p.collect_token, filter: K.EVIDENCE_KINDS[req.query.kind] ? req.query.kind : ''
    });
  } catch (e) { next(e); }
});

router.post('/p/:id/evidence', async (req, res) => {
  const p = req.project, url = base(p) + '/evidence';
  const title = str(req.body.title, 140);
  if (!title) return back(res, url, 'Give it a short title.');
  const link = str(req.body.url, 500);
  const { error } = await req.sb.from('evidence').insert({
    project_id: p.id, user_id: req.user.id, title, kind: pick(req.body.kind, K.EVIDENCE_KINDS, 'note'),
    body: text(req.body.body, 5000) || null, source_name: str(req.body.source_name, 120) || null,
    occurred_on: dateOrNull(req.body.occurred_on) || new Date().toISOString().slice(0, 10),
    url: /^https?:\/\/\S+$/i.test(link) ? link : null,
    claim_id: S.isId(req.body.claim_id) ? req.body.claim_id : null,
    signal: pick(req.body.signal, { for: 1, against: 1, neutral: 1 }, null)
  });
  if (error) return fail(res, url, error);
  back(res, url, 'Evidence logged.');
});

router.post('/p/:id/evidence/:eid/delete', async (req, res) => {
  const p = req.project, url = base(p) + '/evidence';
  if (S.isId(req.params.eid)) await req.sb.from('evidence').delete().eq('id', req.params.eid).eq('project_id', p.id);
  back(res, url, 'Deleted.');
});

router.post('/p/:id/testimonials', async (req, res) => {
  const p = req.project, url = base(p) + '/evidence';
  const quote = text(req.body.quote, 1500), name = str(req.body.author_name, 80);
  if (quote.length < 10 || !name) return back(res, url, 'Add the quote and who said it.');
  const { error } = await req.sb.from('testimonials').insert({
    project_id: p.id, user_id: req.user.id, source: 'self', author_name: name, author_context: str(req.body.author_context, 120) || null,
    relationship: pick(req.body.relationship, K.RELATIONSHIPS, 'other'), quote, consent_public: true
  });
  if (error) return fail(res, url, error);
  back(res, url, 'Testimonial added. It shows as self-reported.');
});

router.post('/p/:id/testimonials/:tid', async (req, res) => {
  const p = req.project, url = base(p) + '/evidence';
  if (!S.isId(req.params.tid)) return back(res, url);
  const q = req.sb.from('testimonials');
  let error;
  if (req.body.action === 'delete') ({ error } = await q.delete().eq('id', req.params.tid).eq('project_id', p.id));
  else ({ error } = await q.update({ displayed: req.body.action === 'show' }).eq('id', req.params.tid).eq('project_id', p.id));
  if (error) return fail(res, url, error);
  back(res, url, req.body.action === 'delete' ? 'Testimonial deleted.' : 'Saved.');
});

router.post('/p/:id/collect-link', async (req, res) => {
  const p = req.project, url = base(p) + '/evidence';
  const { error } = await req.sb.from('projects').update({ collect_token: crypto.randomBytes(12).toString('hex') }).eq('id', p.id);
  if (error) return fail(res, url, error);
  back(res, url, 'New link made. The old one no longer works.');
});

router.post('/p/:id/surveys/:sid/link', async (req, res) => {
  const p = req.project, url = base(p) + '/evidence';
  if (S.isId(req.params.sid)) await req.sb.from('surveys').update({ project_id: req.body.unlink ? null : p.id }).eq('id', req.params.sid).eq('creator_id', req.user.id);
  back(res, url, 'Saved.');
});

// --------------------------------------------------------------- numbers
router.get('/p/:id/numbers', async (req, res, next) => {
  try {
    const p = req.project;
    const [inc, metrics, conns] = await Promise.all([
      S.incomeRows(req.sb, req.user.id, S.yearAgo()),
      S.rows(req.sb.from('metrics').select('*').eq('project_id', p.id).order('sort').order('created_at')),
      S.connections(req.sb, req.user.id)
    ]);
    const values = metrics.length ? await S.rows(req.sb.from('metric_values').select('*').in('metric_id', metrics.map(m => m.id)).order('day').limit(5000)) : [];
    const tracked = await S.trackerValues(req.sb, metrics);
    const sums = {};
    metrics.forEach(m => { sums[m.id] = P.metricSummary(m, m.source === 'app_tracker' ? (tracked[m.id] || []) : values); });
    const allSources = [...new Set(inc.map(r => P.originOf(r).provider).concat(conns.pay.map(c => c.provider)))];
    const trackers = [];
    conns.data.forEach(c => ((c.config && c.config.trackers) || []).forEach(t => trackers.push({ ref: c.id + ':' + t.key, label: (c.label || 'App') + ': ' + t.label })));
    res.render('app/numbers', {
      title: 'Numbers', tab: 'numbers', income: P.income(inc, { sources: p.income_sources, goal: p.goal_monthly }),
      metrics, sums, values, allSources, trackers, today: new Date().toISOString().slice(0, 10)
    });
  } catch (e) { next(e); }
});

router.post('/p/:id/goal', async (req, res) => {
  const p = req.project, url = base(p) + '/numbers';
  const goal = numOrNull(req.body.goal_monthly);
  const sources = [].concat(req.body.sources || []).map(s => str(s, 30).toLowerCase()).filter(s => /^[a-z_]{2,30}$/.test(s));
  const patch = {
    goal_monthly: goal && goal > 0 ? Math.min(goal, 100000000) : null,
    goal_label: str(req.body.goal_label, 80) || null,
    goal_by: dateOrNull(req.body.goal_by),
    income_sources: req.body.all_sources === '1' || !sources.length ? null : sources
  };
  const { error } = await req.sb.from('projects').update(patch).eq('id', p.id);
  if (error) return fail(res, url, error);
  back(res, url, 'Goal saved.');
});

router.post('/p/:id/metrics', async (req, res) => {
  const p = req.project, url = base(p) + '/numbers';
  const label = str(req.body.label, 60);
  if (!label) return back(res, url, 'Name the number you want to track.');
  const ref = str(req.body.source_ref, 120);
  const { error } = await req.sb.from('metrics').insert({
    project_id: p.id, user_id: req.user.id, label, unit: pick(req.body.unit, { number: 1, money: 1, percent: 1 }, 'number'),
    source: ref ? 'app_tracker' : 'manual', source_ref: ref || null,
    baseline: numOrNull(req.body.baseline), target: numOrNull(req.body.target),
    direction: req.body.direction === 'down' ? 'down' : 'up', sort: 100
  });
  if (error) return fail(res, url, error);
  back(res, url, 'Number added.');
});

router.post('/p/:id/metrics/:mid', async (req, res) => {
  const p = req.project, url = base(p) + '/numbers';
  if (!S.isId(req.params.mid)) return back(res, url);
  const { data: m } = await req.sb.from('metrics').select('id').eq('id', req.params.mid).eq('project_id', p.id).maybeSingle();
  if (!m) return back(res, url, 'That number was not found.');
  let error;
  if (req.body.action === 'delete') ({ error } = await req.sb.from('metrics').delete().eq('id', m.id));
  else if (req.body.action === 'value') {
    const v = numOrNull(req.body.value);
    if (v == null) return back(res, url, 'Enter a number.');
    ({ error } = await req.sb.from('metric_values').upsert({ metric_id: m.id, user_id: req.user.id, day: dateOrNull(req.body.day) || new Date().toISOString().slice(0, 10), value: v, note: str(req.body.note, 300) || null }, { onConflict: 'metric_id,day' }));
  } else {
    ({ error } = await req.sb.from('metrics').update({
      label: str(req.body.label, 60) || undefined, baseline: numOrNull(req.body.baseline), target: numOrNull(req.body.target),
      public: req.body.public === '1', direction: req.body.direction === 'down' ? 'down' : 'up'
    }).eq('id', m.id));
  }
  if (error) return fail(res, url, error);
  back(res, url, req.body.action === 'delete' ? 'Number deleted.' : 'Saved.');
});

// ------------------------------------------------------ channels and leads
// As many channels as the member wants. Each one gathers numbers from entries
// (typed or imported), tracked links, the lead list and an app-data counter.
const multer = require('multer');
const CSV = require('../csv_import');
const csvUpload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 2 * 1024 * 1024, fieldSize: 3 * 1024 * 1024, files: 1, fields: 30 } });
const WINDOWS = Object.fromEntries(P.IG_WINDOWS);
const sinceFor = w => (w === 'all' ? null : new Date(Date.now() - Number(w) * 86400000).toISOString().slice(0, 10));
const urlOrNull = v => { const u = str(v, 500); return /^https?:\/\/[^\s]+\.[^\s]+$/i.test(u) ? u : null; };
const intOrNull = v => { const n = numOrNull(v); return n == null ? null : Math.round(n); };

// Networks a channel can connect to read-only, in the order they're offered.
const SOCIAL_NETS = [
  { key: 'instagram', label: 'Instagram', badge: 'ig', posts: 'posts', note: 'Instagram needs a professional account (Creator or Business), a free switch in Instagram\'s settings.' },
  { key: 'facebook', label: 'Facebook', badge: 'fb', posts: 'posts', note: 'Facebook reads a Page you manage, not a personal profile.' },
  { key: 'tiktok', label: 'TikTok', badge: 'tt', posts: 'videos', note: 'TikTok shares followers, total likes and each public video\'s views, likes, comments and shares.' },
  { key: 'linkedin', label: 'LinkedIn', badge: 'li', posts: 'posts', note: 'LinkedIn reads a company Page you\'re an admin of.' },
  { key: 'youtube', label: 'YouTube', badge: 'yt', posts: 'videos', note: 'YouTube reads the channel you pick on Google\'s screen: a year of daily views, likes, comments, shares and subscribers, plus every video\'s numbers.' },
  { key: 'threads', label: 'Threads', badge: 'th', posts: 'posts', note: 'Threads reads your profile views, likes, replies, reposts and quotes by day, your followers, and each post\'s numbers. Insights start once a profile has a few followers.' },
  { key: 'pinterest', label: 'Pinterest', badge: 'pi', posts: 'Pins', note: 'Pinterest reads 90 days of daily impressions, saves and outbound clicks, your followers, and your Pins. Analytics need a free Pinterest business account.' },
  { key: 'search_console', label: 'Google Search Console', short: 'Search Console', badge: 'gs', posts: 'pages', also: ['google search', 'search console', 'seo', 'organic search'], note: 'Search Console reads your site\'s Google search clicks and impressions by day, going back 16 months, plus your top searches and pages.' },
  { key: 'google_analytics', label: 'Google Analytics', short: 'Analytics', badge: 'ga', posts: 'pages', also: ['website', 'web site', 'site traffic', 'analytics', 'ga4'], note: 'Google Analytics reads your website\'s daily visits, visitors and key events (like sign-ups), going back 14 months, and where visits came from.' },
  { key: 'mailchimp', label: 'Mailchimp', badge: 'mc', posts: 'campaigns', group: 'email', also: ['email', 'e-mail', 'newsletter', 'mailing list'], note: 'Mailchimp reads one audience: subscribers, six months of daily emails sent, opens and clicks, and each sent campaign. Mailchimp gives every app full access to an account, so NoBossly only ever reads; it never sends or changes anything.' },
  { key: 'kit', label: 'Kit', badge: 'kt', posts: 'broadcasts', group: 'email', also: ['convertkit'], note: 'Kit (formerly ConvertKit) reads your subscribers and each broadcast\'s recipients, opens and clicks. Kit gives every app full access to an account, so NoBossly only ever reads; it never sends or changes anything.' },
  { key: 'beehiiv', label: 'beehiiv', badge: 'bh', posts: 'posts', group: 'email', byKey: true, note: 'beehiiv doesn\'t offer a sign-in for apps like NoBossly, so paste an API key instead: in beehiiv, open Settings > API (Workspace API keys), create a key and copy it. NoBossly reads subscribers and each post\'s recipients, opens and clicks.' },
  { key: 'resend', label: 'Resend', badge: 'rs', posts: 'broadcasts', group: 'email', byKey: true, keyToo: true, note: 'Resend reads the emails you send by day (sent, opened, clicked), your subscribed contacts and your broadcasts. Resend gives apps either send-only or full access, and reading needs full access, so NoBossly asks for it and only ever reads. You can also paste a Full access API key from Resend under API Keys.' },
  { key: 'custom', label: 'Another platform (custom)', short: 'Custom', badge: 'cu', posts: 'items', custom: true, note: 'For any platform with an API that answers in JSON: add its address and your key or token, test it, then pick which numbers count as followers, reach, clicks and leads. NoBossly only reads, and the key is stored encrypted.' }
];

// Up to `pages` pages of 1,000 rows from a query built per page.
async function pagedRows(build, pages) {
  const out = [];
  for (let page = 0; page < pages; page++) {
    const part = await S.rows(build(page));
    out.push(...part);
    if (part.length < 1000) break;
  }
  return out;
}

// Leads whose email matches a payment read from Stripe, Gumroad or Square. Only
// hashes are compared: the income log never stores a payer's email.
async function markPaid(req, leads) {
  const key = l => common.payerKey(req.user.id, l.email);
  const keys = [...new Set(leads.filter(l => l.email).map(key))].slice(0, 300);
  if (!keys.length) return leads;
  const { data, error } = await req.sb.from('revenue_entries').select('payer_key, amount, currency, source, entry_date, from_owner').eq('user_id', req.user.id).in('payer_key', keys).limit(2000);
  if (error) { console.error('[lead payments]', error.message); return leads; }
  const by = {};
  (data || []).filter(r => !r.from_owner && Number(r.amount) > 0).forEach(r => { (by[r.payer_key] = by[r.payer_key] || []).push(r); });
  return leads.map(l => {
    const ps = l.email ? by[key(l)] : null;
    if (!ps) return l;
    const usd = ps.every(r => !r.currency || String(r.currency).toUpperCase() === 'USD');
    return Object.assign({}, l, { paid: { count: ps.length, source: P.providerLabel(ps[0].source), total: usd ? P.round2(ps.reduce((s, r) => s + Number(r.amount), 0)) : null } });
  });
}

const countWaiting = list => list.reduce((n, w) => n + (Number(w.waiting) || 0), 0);

async function channelData(req, p) {
  const [channels, entries, links, allLeads, conns, waiting] = await Promise.all([
    S.rows(req.sb.from('channels').select('*').eq('project_id', p.id).order('created_at')),
    S.rows(req.sb.from('channel_entries').select('*').eq('project_id', p.id).order('period_start', { ascending: false }).limit(5000)),
    S.rows(req.sb.from('channel_links').select('*').eq('project_id', p.id).order('created_at')),
    S.rows(req.sb.from('leads').select('*').eq('project_id', p.id).order('came_in_at', { ascending: false }).limit(1000)),
    S.connections(req.sb, req.user.id),
    S.rows(req.sb.rpc('leads_waiting', { p_project: p.id }))   // [{ channel, waiting }], numbers only
  ]);
  const leads = await markPaid(req, allLeads.filter(P.leadCounts));
  const linkDays = links.length ? await S.rows(req.sb.from('channel_link_days').select('link_id, day, clicks').in('link_id', links.map(l => l.id)).limit(10000)) : [];
  const refs = [...new Set(channels.map(c => c.tracker_ref).filter(Boolean))];
  const ids = [...new Set(refs.map(r => r.split(':')[0]).filter(S.isId))];
  const trackerDays = ids.length ? await S.rows(req.sb.from('app_tracker_days').select('connection_id, tracker, day, new_items').in('connection_id', ids).not('new_items', 'is', null).limit(10000)) : [];
  const trackers = [];
  conns.data.forEach(c => ((c.config && c.config.trackers) || []).forEach(t => trackers.push({ ref: c.id + ':' + t.key, label: (c.label || 'App') + ': ' + t.label })));
  const accounts = await S.rows(req.sb.from('channel_connections').select('id, provider, account_id, account_name, token_expires_at, status, last_error, last_synced_at, synced_through, created_at, meta').eq('user_id', req.user.id).order('created_at'));
  const usedIds = [...new Set(channels.map(c => c.connection_id).filter(Boolean))];
  // Read each connection on its own, newest first and a page at a time: the
  // database answers at most 1,000 rows per request, and one shared request
  // across every connection dropped the most recent days once the total grew.
  const DAY_COLS = 'connection_id, day, views, reach, link_taps, followers_total, likes_total, likes, comments, saves, shares, interactions, conversions';
  const MEDIA_COLS = 'connection_id, media_id, posted_at, media_type, product_type, permalink, caption, thumb_url, likes, comments, views, reach, saves, shares, interactions';
  const [connDays, media] = await Promise.all([
    Promise.all(usedIds.map(id => pagedRows(page => req.sb.from('channel_connection_days').select(DAY_COLS).eq('connection_id', id).order('day', { ascending: false }).range(page * 1000, page * 1000 + 999), 3))).then(l => l.flat().reverse()),
    Promise.all(usedIds.map(id => pagedRows(page => req.sb.from('channel_media').select(MEDIA_COLS).eq('connection_id', id).order('posted_at', { ascending: false }).range(page * 1000, page * 1000 + 999), 2))).then(l => l.flat())
  ]);
  const igSummaries = {};
  accounts.filter(a => usedIds.includes(a.id)).forEach(a => { igSummaries[a.id] = P.instagramSummary(a, media, connDays); });
  return { channels, entries, links, leads, waiting, linkDays, trackerDays, trackers, accounts, connDays, igSummaries };
}

// Lead forms post back to the page they were on: the channels page, one
// channel, or the all-leads list.
const leadBack = (req, p) => {
  const b = String(req.body.back || '');
  return new RegExp('^/app/p/' + p.id + '/channels(/(leads|[0-9a-f-]{36}))?$').test(b) ? b : base(p) + '/channels';
};
const netsReady = () => SOCIAL_NETS.map(n => Object.assign({ ready: require('../connections/' + n.key).configured() }, n));

router.get('/p/:id/channels', async (req, res, next) => {
  try {
    const p = req.project;
    // Older links (and connect flows) open a channel with ?c=: that's its own page now.
    if (S.isId(req.query.c)) {
      const qs = new URLSearchParams();
      if (typeof req.query.msg === 'string') qs.set('msg', req.query.msg);
      if (WINDOWS[req.query.w]) qs.set('w', req.query.w);
      return res.redirect(base(p) + '/channels/' + req.query.c + (qs.toString() ? '?' + qs : ''));
    }
    const d = await channelData(req, p);
    const win = pick(req.query.w, WINDOWS, '90');
    let rankBy = pick(req.query.rank, P.RANK_BY, 'customers');
    let impact = P.channelImpact(d.channels, Object.assign({}, d, { since: sinceFor(win), hourValue: p.hour_value, rankBy }));
    // No customers yet: rank by the first thing that has numbers, unless the member chose.
    if (!P.RANK_BY[req.query.rank] && !impact.totals.customers) {
      const next = ['leads', 'clicks', 'reach'].find(k => P.RANK_BY[k] && impact.totals[k]);
      if (next) { rankBy = next; impact = P.channelImpact(d.channels, Object.assign({}, d, { since: sinceFor(win), hourValue: p.hour_value, rankBy })); }
    }
    const site = (process.env.SITE_URL || 'https://nobossly.com').replace(/\/$/, '');
    res.render('app/channels', {
      title: 'Channels & leads', tab: 'channels', impact, win, WINDOWS, rankBy, d, site, igReady: require('../connections/instagram').configured(), nets: netsReady(),
      archived: d.channels.filter(c => c.archived_at),
      leads: d.leads, stats: P.leadStats(d.leads), stage: ['new', 'contacted', 'meeting', 'proposal', 'won', 'lost'].includes(req.query.stage) ? req.query.stage : '',
      open: S.isId(req.query.c) ? req.query.c : null
    });
  } catch (e) { next(e); }
});

const STAGE_KEYS = ['new', 'contacted', 'meeting', 'proposal', 'won', 'lost'];
router.get('/p/:id/channels/leads', async (req, res, next) => {
  try {
    const p = req.project;
    const d = await channelData(req, p);
    const win = pick(req.query.w, WINDOWS, '90');
    res.render('app/leads', { title: 'All ' + K.leadWord(p, true), tab: 'channels', d, win, WINDOWS, rankBy: 'customers', site: (process.env.SITE_URL || 'https://nobossly.com').replace(/\/$/, ''), nets: netsReady(),
      leads: d.leads, waiting: countWaiting(d.waiting), stats: P.leadStats(d.leads), stage: STAGE_KEYS.includes(req.query.stage) ? req.query.stage : '' });
  } catch (e) { next(e); }
});

router.get('/p/:id/channels/:cid', async (req, res, next) => {
  try {
    const p = req.project;
    if (!S.isId(req.params.cid)) return back(res, base(p) + '/channels');
    const d = await channelData(req, p);
    const chan = d.channels.find(c => c.id === req.params.cid);
    if (!chan) return back(res, base(p) + '/channels', 'That channel was not found.');
    const win = pick(req.query.w, WINDOWS, '90');
    const row = P.channelImpact([chan], Object.assign({}, d, { since: sinceFor(win), hourValue: p.hour_value, rankBy: 'customers' })).rows[0];
    const here = l => String(l.channel || '').trim().toLowerCase() === String(chan.name).trim().toLowerCase();
    const leads = d.leads.filter(here), waiting = countWaiting(d.waiting.filter(here));
    res.render('app/channel', { title: chan.name + ' | Channels & leads', tab: 'channels', chan, row, d, win, WINDOWS, rankBy: 'customers', site: (process.env.SITE_URL || 'https://nobossly.com').replace(/\/$/, ''), nets: netsReady(),
      leads, waiting, stats: P.leadStats(leads), stage: STAGE_KEYS.includes(req.query.stage) ? req.query.stage : '' });
  } catch (e) { next(e); }
});

router.post('/p/:id/channels', async (req, res) => {
  const p = req.project, url = base(p) + '/channels';
  const name = str(req.body.name, 60);
  if (!name) return back(res, url, 'Give the channel a name.');
  const { data, error } = await req.sb.from('channels').insert({
    project_id: p.id, user_id: req.user.id, name, kind: pick(req.body.kind, P.CHANNEL_KINDS, 'other'), url: urlOrNull(req.body.url)
  }).select('id').single();
  if (error) return fail(res, url, error, /unique|duplicate/i.test(error.message || '') ? 'You already have a channel with that name.' : null);
  back(res, url + '/' + data.id, 'Channel added. Log its numbers whenever you like.');
});

router.post('/p/:id/hour-value', async (req, res) => {
  const p = req.project, url = base(p) + '/channels';
  const v = Math.min(10000, Math.max(0, numOrNull(req.body.hour_value) || 0));
  const { error } = await req.sb.from('projects').update({ hour_value: v }).eq('id', p.id);
  if (error) return fail(res, url, error);
  back(res, url, v ? 'Your time now counts at ' + P.money(v) + ' an hour.' : 'Your time no longer counts as a cost.');
});

async function ownChannel(req, p) {
  if (!S.isId(req.params.cid)) return null;
  const { data } = await req.sb.from('channels').select('*').eq('id', req.params.cid).eq('project_id', p.id).maybeSingle();
  return data || null;
}

router.post('/p/:id/channels/:cid', async (req, res) => {
  const p = req.project, url = base(p) + '/channels';
  const c = await ownChannel(req, p);
  if (!c) return back(res, url, 'That channel was not found.');
  const q = () => req.sb.from('channels');
  let error, msg = 'Saved.';
  switch (req.body.action) {
    case 'delete': ({ error } = await q().delete().eq('id', c.id)); msg = 'Channel deleted, with its numbers and links.'; break;
    case 'archive': ({ error } = await q().update({ archived_at: new Date().toISOString() }).eq('id', c.id)); msg = 'Channel archived.'; break;
    case 'restore': ({ error } = await q().update({ archived_at: null }).eq('id', c.id)); msg = 'Channel restored.'; break;
    case 'connection': {
      const id = S.isId(req.body.connection_id) ? req.body.connection_id : null;
      if (id) { const { data: own } = await req.sb.from('channel_connections').select('id').eq('id', id).maybeSingle(); if (!own) return back(res, url, 'That account was not found.'); }
      ({ error } = await q().update({ connection_id: id }).eq('id', c.id));
      msg = id ? 'Account connected to ' + c.name + '. Its numbers now count here.' : 'Account unlinked from ' + c.name + '.'; break;
    }
    case 'tracker': {
      const ref = str(req.body.tracker_ref, 120);
      ({ error } = await q().update({ tracker_ref: ref || null, tracker_as: ref ? pick(req.body.tracker_as, { leads: 1, customers: 1 }, 'leads') : null }).eq('id', c.id));
      msg = ref ? 'App data connected. New sign-ups count toward this channel.' : 'App data disconnected from this channel.'; break;
    }
    default: {
      const name = str(req.body.name, 60) || c.name;
      ({ error } = await q().update({ name, kind: pick(req.body.kind, P.CHANNEL_KINDS, c.kind), url: urlOrNull(req.body.url) }).eq('id', c.id));
      // Leads are filed under the channel's name, so they follow a rename.
      if (!error && name !== c.name) await req.sb.from('leads').update({ channel: name }).eq('project_id', p.id).eq('channel', c.name).then(...quiet('leads follow channel rename'));
    }
  }
  if (error) return fail(res, url, error, /unique|duplicate/i.test(error.message || '') ? 'You already have a channel with that name.' : null);
  const tab = { connection: '#manage-account', tracker: '#manage-app' }[req.body.action] || '#manage-details';
  back(res, url + (['delete', 'archive', 'restore'].includes(req.body.action) ? '' : '/' + c.id + tab), msg);
});

router.post('/p/:id/channels/:cid/entries', async (req, res) => {
  const p = req.project, url = base(p) + '/channels';
  const c = await ownChannel(req, p);
  if (!c) return back(res, url, 'That channel was not found.');
  let start = dateOrNull(req.body.period_start), end = dateOrNull(req.body.period_end);
  if (/^\d{4}-\d{2}$/.test(String(req.body.month || ''))) {
    start = req.body.month + '-01';
    const d = new Date(start + 'T12:00:00Z'); d.setUTCMonth(d.getUTCMonth() + 1); d.setUTCDate(0);
    end = d.toISOString().slice(0, 10);
  }
  if (!start) return back(res, url + '/' + c.id + '#manage-log', 'Pick the month or dates these numbers cover.');
  if (end && end < start) [start, end] = [end, start];
  const row = {
    project_id: p.id, user_id: req.user.id, channel_id: c.id, period_start: start, period_end: end, source: 'manual',
    spend: Math.max(0, numOrNull(req.body.spend) || 0), hours: Math.min(10000, Math.max(0, numOrNull(req.body.hours) || 0)),
    reach: intOrNull(req.body.reach), clicks: intOrNull(req.body.clicks), followers: intOrNull(req.body.followers),
    leads: intOrNull(req.body.leads), customers: intOrNull(req.body.customers), revenue: numOrNull(req.body.revenue), note: text(req.body.note, 500) || null
  };
  ['reach', 'clicks', 'leads', 'customers', 'revenue'].forEach(k => { if (row[k] != null) row[k] = Math.max(0, row[k]); });
  const empty = !row.spend && !row.hours && ['reach', 'clicks', 'followers', 'leads', 'customers', 'revenue'].every(k => row[k] == null);
  if (empty) return back(res, url + '/' + c.id + '#manage-log', 'Enter at least one number.');
  const { error } = await req.sb.from('channel_entries').insert(row);
  if (error) return fail(res, url, error);
  back(res, url + '/' + c.id + '#manage-log', 'Numbers saved for ' + c.name + '.');
});

router.post('/p/:id/channel-entries/:eid', async (req, res) => {
  const p = req.project, url = base(p) + '/channels';
  if (!S.isId(req.params.eid)) return back(res, url);
  const { data: e } = await req.sb.from('channel_entries').select('id, channel_id').eq('id', req.params.eid).eq('project_id', p.id).maybeSingle();
  if (!e) return back(res, url, 'Those numbers were not found.');
  const { error } = await req.sb.from('channel_entries').delete().eq('id', e.id);
  if (error) return fail(res, url, error);
  back(res, url + '/' + e.channel_id + '#manage-log', 'Deleted.');
});

router.post('/p/:id/channels/:cid/links', async (req, res) => {
  const p = req.project, url = base(p) + '/channels';
  const c = await ownChannel(req, p);
  if (!c) return back(res, url, 'That channel was not found.');
  const back2 = m => back(res, url + '/' + c.id + '#manage-links', m);
  if (req.body.action === 'delete') {
    if (!S.isId(req.body.link_id)) return back2();
    const { error } = await req.sb.from('channel_links').delete().eq('id', req.body.link_id).eq('channel_id', c.id);
    return error ? fail(res, url, error) : back2('Link deleted.');
  }
  const target = urlOrNull(req.body.target_url);
  if (!target) return back2('Paste the full address the link should open, starting with https://');
  let error;
  for (let i = 0; i < 4; i++) {
    const code = crypto.randomBytes(6).toString('base64').toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 7).padEnd(7, 'x');
    ({ error } = await req.sb.from('channel_links').insert({ project_id: p.id, user_id: req.user.id, channel_id: c.id, code, target_url: target, label: str(req.body.label, 60) || null }));
    if (!error || !/unique|duplicate/i.test(error.message || '')) break;
  }
  if (error) return fail(res, url, error);
  back2('Tracked link made. Use it wherever you post on ' + c.name + ', and every click is counted here.');
});

// Import a CSV export (ads, social or email tool) into one channel: upload,
// check the columns, then save one row per month.
router.post('/p/:id/channels/:cid/import', csvUpload.single('file'), async (req, res, next) => {
  try {
    const p = req.project, url = base(p) + '/channels';
    const c = await ownChannel(req, p);
    if (!c) return back(res, url, 'That channel was not found.');
    const raw = req.file ? req.file.buffer.toString('utf8') : String(req.body.csv || '');
    if (!raw.trim()) return back(res, url + '/' + c.id + '#manage-import', 'Choose a CSV file to import.');
    const rows = CSV.parse(raw.replace(/^﻿/, ''));
    const hi = CSV.headerRow(rows);
    const headers = rows[hi] || [];
    const body = rows.slice(hi + 1).filter(r => r.some(x => String(x || '').trim()));
    const guess = P.channelCsvGuess(headers);
    const map = {};
    ['date'].concat(P.CHANNEL_FIELDS).forEach(f => { map[f] = req.body['map_' + f] != null ? String(req.body['map_' + f]) : guess[f]; });
    const dmy = CSV.dayFirst(map.date === '' ? [] : body.map(r => r[+map.date]));
    const plan = P.channelCsvPlan(body, map, { dateOf: CSV.dateOf, amountOf: v => CSV.amountOf(v), dmy });
    if (req.body.confirm === '1') {
      if (!plan.months.length) return back(res, url + '?c=' + c.id + '#ch-' + c.id, 'Nothing to import: no rows had a date.');
      const first = plan.months[0].period_start, lastM = plan.months[plan.months.length - 1].period_start;
      // Re-importing the same months replaces what an earlier import put there.
      await req.sb.from('channel_entries').delete().eq('channel_id', c.id).eq('source', 'csv').gte('period_start', first).lte('period_start', lastM);
      const ins = plan.months.map(m => {
        const end = new Date(m.period_start + 'T12:00:00Z'); end.setUTCMonth(end.getUTCMonth() + 1); end.setUTCDate(0);
        const r = { project_id: p.id, user_id: req.user.id, channel_id: c.id, period_start: m.period_start, period_end: end.toISOString().slice(0, 10), source: 'csv', note: 'Imported from ' + (str(req.body.filename, 80) || 'a CSV file') };
        P.CHANNEL_FIELDS.forEach(f => { if (m[f] != null) r[f] = m[f]; });
        if (r.spend == null) r.spend = 0;
        return r;
      });
      const { error } = await req.sb.from('channel_entries').insert(ins);
      if (error) return fail(res, url, error);
      return back(res, url + '?c=' + c.id + '#ch-' + c.id, 'Imported ' + ins.length + ' month' + (ins.length === 1 ? '' : 's') + ' into ' + c.name + '.');
    }
    res.render('app/channel_import', {
      title: 'Import numbers', tab: 'channels', channel: c, headers, sample: body.slice(0, 5), map, plan,
      csv: raw.length > 1500000 ? raw.slice(0, 1500000) : raw, filename: req.file ? req.file.originalname : str(req.body.filename, 80)
    });
  } catch (e) { next(e); }
});

router.post('/p/:id/leads', async (req, res) => {
  const p = req.project, url = leadBack(req, p) + '#leads';
  const name = str(req.body.name, 100);
  if (!name) return back(res, url, 'Add the lead\'s name.');
  const came = req.body.came_in_at && !isNaN(Date.parse(req.body.came_in_at)) ? new Date(req.body.came_in_at).toISOString() : new Date().toISOString();
  const { error } = await req.sb.from('leads').insert({
    project_id: p.id, user_id: req.user.id, name, channel: str(req.body.channel, 60) || null,
    email: /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(str(req.body.email, 254)) ? str(req.body.email, 254).toLowerCase() : null,
    value: numOrNull(req.body.value), came_in_at: came, note: text(req.body.note, 1000) || null
  });
  if (error) return fail(res, url, error);
  back(res, url, 'Lead added.');
});

router.post('/p/:id/leads/:lid', async (req, res) => {
  const p = req.project, url = leadBack(req, p) + '#leads';
  if (!S.isId(req.params.lid)) return back(res, url);
  const { data: l } = await req.sb.from('leads').select('*').eq('id', req.params.lid).eq('project_id', p.id).maybeSingle();
  if (!l || !P.leadCounts(l)) return back(res, url, 'That lead was not found.');
  const now = new Date().toISOString();
  let patch = {}, error;
  switch (req.body.action) {
    case 'delete': ({ error } = await req.sb.from('leads').delete().eq('id', l.id)); return error ? fail(res, url, error) : back(res, url, 'Lead deleted.');
    case 'won': patch = { stage: 'won', closed_at: l.closed_at || now }; if (req.body.value !== undefined) patch.value = numOrNull(req.body.value); break;
    case 'replied': patch = { first_reply_at: l.first_reply_at || now, touches: l.touches + 1, stage: l.stage === 'new' ? 'contacted' : l.stage }; break;
    case 'touch': patch = { touches: l.touches + 1, first_reply_at: l.first_reply_at || now, stage: l.stage === 'new' ? 'contacted' : l.stage }; break;
    case 'stage': {
      const stage = ['new', 'contacted', 'meeting', 'proposal', 'won', 'lost'].includes(req.body.stage) ? req.body.stage : l.stage;
      patch = { stage, closed_at: stage === 'won' || stage === 'lost' ? (l.closed_at || now) : null };
      if (req.body.value !== undefined) patch.value = numOrNull(req.body.value);
      break;
    }
    default: return back(res, url);
  }
  ({ error } = await req.sb.from('leads').update(patch).eq('id', l.id));
  if (error) return fail(res, url, error);
  back(res, url, 'Lead updated.');
});

// ------------------------------------------------------- portfolio and kits
require('./kits').workspace(router);

// ------------------------------------------------------------- proof page
router.get('/p/:id/proof', async (req, res, next) => {
  try {
    const p = req.project;
    const [metrics, testimonials, snapshots] = await Promise.all([
      S.rows(req.sb.from('metrics').select('id, label, public').eq('project_id', p.id).order('sort')),
      S.rows(req.sb.from('testimonials').select('id, source, email_confirmed_at, consent_public, displayed').eq('project_id', p.id)),
      S.rows(req.sb.from('proof_snapshots').select('id, code, taken_at, sha256').eq('project_id', p.id).order('taken_at', { ascending: false }))
    ]);
    const site = (process.env.SITE_URL || 'https://nobossly.com').replace(/\/$/, '');
    res.render('app/proof', { title: K.tabLabel(p, 'proof'), tab: 'proof', metrics, tcounts: P.testimonialCounts(testimonials), s: p.proof_settings || {}, proofUrl: site + '/proof/' + p.slug, site, collectUrl: site + '/t/' + p.collect_token, snapshots, SNAP });
  } catch (e) { next(e); }
});

router.post('/p/:id/proof', async (req, res) => {
  const p = req.project, url = base(p) + '/proof';
  const on = k => req.body[k] === '1';
  const settings = {
    show_income: on('show_income'), income_exact: on('income_exact'), show_tests: on('show_tests'),
    show_testimonials: on('show_testimonials'), show_work: on('show_work'), show_connections: on('show_connections'),
    headline: str(req.body.headline, 120) || null, contact_url: (u => (/^https?:\/\/\S+$/i.test(u) ? u : (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(u) ? 'mailto:' + u : null)))(str(req.body.contact_url, 300)),
    contact_label: str(req.body.contact_label, 40) || null
  };
  const publish = req.body.publish === '1';
  const { error } = await req.sb.from('projects').update({ proof_settings: settings, proof_published: publish }).eq('id', p.id);
  if (error) return fail(res, url, error);
  const shown = [].concat(req.body.metric_public || []);
  const ms = await S.rows(req.sb.from('metrics').select('id').eq('project_id', p.id));
  await Promise.all(ms.map(m => req.sb.from('metrics').update({ public: shown.includes(m.id) }).eq('id', m.id)));
  back(res, url, publish ? 'Saved. Your proof page is live.' : 'Saved. Your proof page is not published.');
});

// Publish or unpublish without touching the page's other settings.
router.post('/p/:id/proof/publish', async (req, res) => {
  const p = req.project, publish = req.body.publish === '1';
  const { error } = await req.sb.from('projects').update({ proof_published: publish }).eq('id', p.id);
  const url = req.body.back === 'page' && publish && !error ? '/proof/' + p.slug : base(p) + '/proof';
  if (error) return fail(res, base(p) + '/proof', error);
  if (url.startsWith('/proof/')) return res.redirect(303, url);
  back(res, url, publish ? 'Published. Your link now works for anyone.' : 'Unpublished. Your link now shows "not found" to everyone but you.');
});

// A snapshot: the proof page as it is now, frozen, read with the service key
// exactly as the public page reads it (src/proof/snapshot.js).
router.post('/p/:id/proof/snapshot', async (req, res) => {
  const p = req.project, url = base(p) + '/proof';
  try {
    let db;
    try { db = serviceClient(); } catch (_) { return back(res, url, 'Snapshots are not available right now. Please try again later.'); }
    const r = await SNAP.take(db, p, req.user.id);
    if (r.error) return fail(res, url, r.error, S.missing(r.error) ? 'Snapshots need a database update first.' : undefined);
    if (r.limit) return back(res, url, 'You can take ' + SNAP.PER_DAY + ' snapshots a day. Try again tomorrow.');
    if (r.gone) return back(res, url, 'That snapshot could not be taken. Please try again.');
    back(res, url + '#snapshots', 'Snapshot taken. Send its link or PDF to whoever asked for proof.');
  } catch (e) { fail(res, url, e); }
});

router.post('/p/:id/proof/snapshot/:sid/delete', async (req, res) => {
  const p = req.project, url = base(p) + '/proof';
  if (!S.isId(req.params.sid)) return back(res, url);
  const { error } = await req.sb.from('proof_snapshots').delete().eq('id', req.params.sid).eq('project_id', p.id);
  if (error) return fail(res, url, error);
  back(res, url + '#snapshots', 'Snapshot deleted. Its link and PDF check no longer work.');
});

// Everything in a project, as one JSON file.
router.get('/p/:id/export.json', async (req, res, next) => {
  try {
    const p = req.project, sb = req.sb;
    const t = name => S.rows(sb.from(name).select('*').eq('project_id', p.id));
    const [claims, experiments, evidence, testimonials, metrics, channel_tests, leads, checkins] = await Promise.all(
      ['claims', 'experiments', 'evidence', 'testimonials', 'metrics', 'channel_tests', 'leads', 'checkins'].map(t));
    const [channels, channel_entries, channel_links, work_items, kits] = await Promise.all(['channels', 'channel_entries', 'channel_links', 'work_items', 'kits'].map(t));
    const metric_values = metrics.length ? await S.rows(sb.from('metric_values').select('*').in('metric_id', metrics.map(m => m.id))) : [];
    const project = Object.assign({}, p); delete project.collect_token;
    const shown = leads.filter(P.leadCounts);
    shown.forEach(l => { delete l.confirm_hash; delete l.accepted_at; });
    res.set('Content-Disposition', 'attachment; filename="' + p.slug + '.json"');
    res.json({ exported_at: new Date().toISOString(), project, claims, experiments, evidence, testimonials, metrics, metric_values, channel_tests, channels, channel_entries, channel_links, leads: shown, checkins, work_items, kits });
  } catch (e) { next(e); }
});

// --------------------------------------------------------------- settings
router.get('/p/:id/settings', (req, res) => {
  res.render('app/settings', { title: 'Project settings', tab: 'settings', err: req.query.err || null });
});

router.post('/p/:id/settings', async (req, res) => {
  const p = req.project, url = base(p) + '/settings';
  const action = req.body.action;
  if (action === 'archive' || action === 'restore') {
    await req.sb.from('projects').update({ archived_at: action === 'archive' ? new Date().toISOString() : null, proof_published: action === 'archive' ? false : p.proof_published }).eq('id', p.id);
    return action === 'archive' ? back(res, '/app', 'Project archived. Its proof page is offline.') : back(res, base(p), 'Project restored.');
  }
  if (action === 'tabs') {
    let hidden = null;
    if (!req.body.reset) {
      const show = [].concat(req.body.show || []).map(String);
      hidden = K.TAB_KEYS.filter(k => !show.includes(k));
    }
    const { error } = await req.sb.from('projects').update({ hidden_tabs: hidden }).eq('id', p.id);
    if (error) return fail(res, url, error);
    return res.redirect(url + '?msg=' + enc(hidden ? 'Tabs saved.' : 'Tabs set back to the defaults.') + '#tabs');
  }
  if (action === 'delete') {
    if (str(req.body.confirm_name, 80) !== p.name) return back(res, url, 'Type the project name exactly to delete it.');
    const { error } = await req.sb.from('projects').delete().eq('id', p.id);
    if (error) return fail(res, url, error);
    return back(res, '/app', 'Project deleted.');
  }
  const name = str(req.body.name, 80);
  const slug = String(req.body.slug || '').trim().toLowerCase();
  if (!name) return back(res, url, 'The project needs a name.');
  if (!P.isSlug(slug)) return back(res, url, 'The link can use lowercase letters, numbers and dashes (3 to 60).');
  const kind = K.isKind(req.body.kind) ? req.body.kind : p.kind;
  // A new type brings its own tab defaults.
  const upd = { name, slug, kind, one_liner: str(req.body.one_liner, 160) || null };
  if (kind !== p.kind) upd.hidden_tabs = null;
  const { error } = await req.sb.from('projects').update(upd).eq('id', p.id);
  if (error) return back(res, url, /unique|duplicate/i.test(error.message || '') ? 'That link is taken. Try another.' : 'That did not save. Please try again.');
  back(res, url, 'Saved.');
});

module.exports = router;
module.exports.netsReady = netsReady;
