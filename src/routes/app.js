// The proof workspace, mounted at /app (signed in only).
//
//   /app                    your projects (or the new-project form)
//   /app/new                start a project
//   /app/p/:id              overview: goal, this week, first steps
//   /app/p/:id/tests        claims and experiments
//   /app/p/:id/evidence     interviews, notes, testimonials, surveys
//   /app/p/:id/numbers      income goal, income by source, tracked numbers
//   /app/p/:id/channels     channel tests and leads
//   /app/p/:id/proof        what the public proof page shows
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

const router = express.Router();
const enc = encodeURIComponent;
const str = (v, n) => String(v == null ? '' : v).replace(/\s+/g, ' ').trim().slice(0, n);
const text = (v, n) => String(v == null ? '' : v).replace(/\r\n/g, '\n').trim().slice(0, n);
const numOrNull = v => { const s = String(v == null ? '' : v).replace(/[$,\s%]/g, ''); if (s === '') return null; const n = Number(s); return Number.isFinite(n) ? n : null; };
const dateOrNull = v => (/^\d{4}-\d{2}-\d{2}$/.test(String(v || '')) ? String(v) : null);
const back = (res, url, msg) => res.redirect(url + (msg ? (url.includes('?') ? '&' : '?') + 'msg=' + enc(msg) : ''));
const base = p => '/app/p/' + p.id;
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
    res.render('app/projects', { title: 'Your projects', list, archived, K, P, msg: req.query.msg || null });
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
        proof_settings: { show_income: true, income_exact: false, show_tests: true, show_testimonials: true }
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
    const [claims, experiments, evidenceCount, testimonials, inc, conns, checkin, recentCheckins, metrics] = await Promise.all([
      S.rows(sb.from('claims').select('id, statement, kind, risk, status, created_at').eq('project_id', p.id)),
      S.rows(sb.from('experiments').select('id, title, status, deadline, outcome, finished_at, claim_id').eq('project_id', p.id).order('deadline', { ascending: true, nullsFirst: false })),
      sb.from('evidence').select('id', { count: 'exact', head: true }).eq('project_id', p.id).then(r => r.count || 0, () => 0),
      S.rows(sb.from('testimonials').select('id, source, email_confirmed_at, consent_public, displayed').eq('project_id', p.id)),
      S.incomeRows(sb, uid, S.yearAgo()),
      S.connections(sb, uid),
      sb.from('checkins').select('*').eq('project_id', p.id).eq('week_start', week).maybeSingle().then(r => r.data || null, () => null),
      S.rows(sb.from('checkins').select('week_start, learned, next_step').eq('project_id', p.id).order('week_start', { ascending: false }).limit(4)),
      S.rows(sb.from('metrics').select('id').eq('project_id', p.id))
    ]);
    const income = P.income(inc, { sources: p.income_sources, goal: p.goal_monthly });
    const nConn = conns.pay.length + conns.data.length;
    const steps = P.firstSteps(p, { claims: claims.length, evidence: evidenceCount + testimonials.length, connections: nConn, incomeRows: inc.length, metrics: metrics.length });
    const due = experiments.filter(x => x.status !== 'done').slice(0, 5);
    const today = new Date().toISOString().slice(0, 10);
    res.render('app/overview', {
      title: p.name, tab: 'overview', income, steps, claims: P.byRisk(claims).slice(0, 5), counts: P.claimCounts(claims),
      due, today, tcounts: P.testimonialCounts(testimonials), evidenceCount, nConn, checkin, week, recentCheckins: recentCheckins.filter(c => c.week_start !== week)
    });
  } catch (e) { next(e); }
});

router.post('/p/:id/checkin', async (req, res) => {
  const p = req.project;
  const row = { project_id: p.id, user_id: req.user.id, week_start: P.weekStart(), learned: text(req.body.learned, 1000) || null, next_step: str(req.body.next_step, 300) || null };
  const { error } = await req.sb.from('checkins').upsert(row, { onConflict: 'project_id,week_start' });
  if (error) return fail(res, base(p), error);
  back(res, base(p), 'Saved this week\'s note.');
});

// --------------------------------------------------- claims and experiments
router.get('/p/:id/tests', async (req, res, next) => {
  try {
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
router.get('/p/:id/channels', async (req, res, next) => {
  try {
    const p = req.project;
    const [tests, leads] = await Promise.all([
      S.rows(req.sb.from('channel_tests').select('*').eq('project_id', p.id).order('created_at', { ascending: false })),
      S.rows(req.sb.from('leads').select('*').eq('project_id', p.id).order('came_in_at', { ascending: false }).limit(500))
    ]);
    res.render('app/channels', {
      title: 'Channels & leads', tab: 'channels', tests: tests.map(t => Object.assign({}, t, { r: P.channelResults(t) })),
      leads, stats: P.leadStats(leads), stage: ['new', 'contacted', 'meeting', 'proposal', 'won', 'lost'].includes(req.query.stage) ? req.query.stage : ''
    });
  } catch (e) { next(e); }
});

function channelsFrom(body) {
  const arr = k => [].concat(body[k] == null ? [] : body[k]);
  const names = arr('c_name');
  const out = [];
  for (let i = 0; i < Math.min(3, names.length); i++) {
    const name = str(names[i], 60);
    if (!name) continue;
    const n = k => Math.max(0, numOrNull(arr(k)[i]) || 0);
    out.push({ name, cash: n('c_cash'), hours: n('c_hours'), leads: Math.floor(n('c_leads')), customers: Math.floor(n('c_customers')) });
  }
  return out;
}

router.post('/p/:id/channel-tests', async (req, res) => {
  const p = req.project, url = base(p) + '/channels';
  const name = str(req.body.name, 100);
  const channels = channelsFrom(req.body);
  if (!name || channels.length < 2) return back(res, url, 'Add a name and at least two channels to compare.');
  const { error } = await req.sb.from('channel_tests').insert({
    project_id: p.id, user_id: req.user.id, name, channels, hourly_rate: Math.max(0, numOrNull(req.body.hourly_rate) || 0),
    started_on: dateOrNull(req.body.started_on) || new Date().toISOString().slice(0, 10), ends_on: dateOrNull(req.body.ends_on),
    note: text(req.body.note, 1000) || null
  });
  if (error) return fail(res, url, error);
  back(res, url, 'Comparison started.');
});

router.post('/p/:id/channel-tests/:tid', async (req, res) => {
  const p = req.project, url = base(p) + '/channels';
  if (!S.isId(req.params.tid)) return back(res, url);
  const q = () => req.sb.from('channel_tests');
  let error;
  if (req.body.action === 'delete') ({ error } = await q().delete().eq('id', req.params.tid).eq('project_id', p.id));
  else {
    const channels = channelsFrom(req.body);
    const patch = { channels, hourly_rate: Math.max(0, numOrNull(req.body.hourly_rate) || 0), note: text(req.body.note, 1000) || null };
    if (req.body.action === 'finish') { patch.status = 'done'; patch.winner = str(req.body.winner, 60) || P.channelResults(patch).best; }
    ({ error } = await q().update(patch).eq('id', req.params.tid).eq('project_id', p.id));
  }
  if (error) return fail(res, url, error);
  back(res, url, req.body.action === 'finish' ? 'Marked finished.' : req.body.action === 'delete' ? 'Comparison deleted.' : 'Numbers saved.');
});

router.post('/p/:id/leads', async (req, res) => {
  const p = req.project, url = base(p) + '/channels#leads';
  const name = str(req.body.name, 100);
  if (!name) return back(res, url, 'Add the lead\'s name.');
  const came = req.body.came_in_at && !isNaN(Date.parse(req.body.came_in_at)) ? new Date(req.body.came_in_at).toISOString() : new Date().toISOString();
  const { error } = await req.sb.from('leads').insert({
    project_id: p.id, user_id: req.user.id, name, channel: str(req.body.channel, 60) || null,
    value: numOrNull(req.body.value), came_in_at: came, note: text(req.body.note, 1000) || null
  });
  if (error) return fail(res, url, error);
  back(res, base(p) + '/channels', 'Lead added.');
});

router.post('/p/:id/leads/:lid', async (req, res) => {
  const p = req.project, url = base(p) + '/channels';
  if (!S.isId(req.params.lid)) return back(res, url);
  const { data: l } = await req.sb.from('leads').select('*').eq('id', req.params.lid).eq('project_id', p.id).maybeSingle();
  if (!l) return back(res, url, 'That lead was not found.');
  const now = new Date().toISOString();
  let patch = {}, error;
  switch (req.body.action) {
    case 'delete': ({ error } = await req.sb.from('leads').delete().eq('id', l.id)); return error ? fail(res, url, error) : back(res, url, 'Lead deleted.');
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

// ------------------------------------------------------------- proof page
router.get('/p/:id/proof', async (req, res, next) => {
  try {
    const p = req.project;
    const [metrics, testimonials] = await Promise.all([
      S.rows(req.sb.from('metrics').select('id, label, public').eq('project_id', p.id).order('sort')),
      S.rows(req.sb.from('testimonials').select('id, source, email_confirmed_at, consent_public, displayed').eq('project_id', p.id))
    ]);
    const site = (process.env.SITE_URL || 'https://nobossly.com').replace(/\/$/, '');
    res.render('app/proof', { title: 'Proof page', tab: 'proof', metrics, tcounts: P.testimonialCounts(testimonials), s: p.proof_settings || {}, proofUrl: site + '/proof/' + p.slug, site });
  } catch (e) { next(e); }
});

router.post('/p/:id/proof', async (req, res) => {
  const p = req.project, url = base(p) + '/proof';
  const on = k => req.body[k] === '1';
  const settings = {
    show_income: on('show_income'), income_exact: on('income_exact'), show_tests: on('show_tests'),
    show_testimonials: on('show_testimonials'), show_connections: on('show_connections'),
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

// Everything in a project, as one JSON file.
router.get('/p/:id/export.json', async (req, res, next) => {
  try {
    const p = req.project, sb = req.sb;
    const t = name => S.rows(sb.from(name).select('*').eq('project_id', p.id));
    const [claims, experiments, evidence, testimonials, metrics, channel_tests, leads, checkins] = await Promise.all(
      ['claims', 'experiments', 'evidence', 'testimonials', 'metrics', 'channel_tests', 'leads', 'checkins'].map(t));
    const metric_values = metrics.length ? await S.rows(sb.from('metric_values').select('*').in('metric_id', metrics.map(m => m.id))) : [];
    const project = Object.assign({}, p); delete project.collect_token;
    res.set('Content-Disposition', 'attachment; filename="' + p.slug + '.json"');
    res.json({ exported_at: new Date().toISOString(), project, claims, experiments, evidence, testimonials, metrics, metric_values, channel_tests, leads, checkins });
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
  const { error } = await req.sb.from('projects').update({ name, slug, kind: K.isKind(req.body.kind) ? req.body.kind : p.kind, one_liner: str(req.body.one_liner, 160) || null }).eq('id', p.id);
  if (error) return back(res, url, /unique|duplicate/i.test(error.message || '') ? 'That link is taken. Try another.' : 'That did not save. Please try again.');
  back(res, url, 'Saved.');
});

module.exports = router;
