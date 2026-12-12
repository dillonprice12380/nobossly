// Proof requests (src/proof/requests.js).
//
// Public, no account needed:
//   /request                  the form a reader fills in (?to=<slug> from a proof page)
//   /request/confirm/:id      the link in the reader's confirmation email
//   /r/:code                  the reader's private status page
//
// Signed in (mounted at /app/requests):
//   /                         open requests for this member, and recent answers
//   /:id/answer, /:id/decline
//
// Everything is read and written with the service key; the table has no
// policies for members or the public.

const express = require('express');
const R = require('../proof/requests');
const SNAP = require('../proof/snapshot');
const S = require('../proof/store');
const P = require('../proof/numbers');
const mailer = require('../mailer');
const { serviceClient } = require('../supabase');

const SITE = () => (process.env.SITE_URL || 'https://nobossly.com').replace(/\/$/, '');
const sc = () => { try { return serviceClient(); } catch (_) { return null; } };
const enc = encodeURIComponent;
const DAY = 86400000;
const dayOf = d => (d ? new Date(d).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' }) : '');
const unavailable = res => res.status(503).render('error', { title: 'Unavailable', message: 'Requests are not available right now. Please try again later.' });
const PRIVATE = { noindex: true, noAnalytics: true, narrow: true };
// Request links grant access, so they never leave as a referrer (analytics on the next page would log them).
const noRef = res => res.set({ 'Cache-Control': 'private, no-store', 'Referrer-Policy': 'no-referrer' });

// A small in-memory limit per address, on top of the per-reader and per-member limits.
const hits = new Map();
function limited(ip) {
  const now = Date.now(), k = String(ip || '');
  const h = (hits.get(k) || []).filter(t => now - t < 3600000);
  h.push(now);
  hits.set(k, h);
  if (hits.size > 5000) hits.clear();
  return h.length > 10;
}

// The published page a request starts from, with its owner's name.
async function pageFor(db, slug) {
  if (!P.isSlug(slug)) return null;
  const { data: p } = await db.from('projects').select('id, user_id, name, slug, proof_published').eq('slug', slug).is('archived_at', null).maybeSingle();
  if (!p || !p.proof_published) return null;
  const { data: o } = await db.from('profiles').select('display_name, username, account_status, delete_requested_at').eq('id', p.user_id).maybeSingle();
  if (o && (o.account_status === 'deactivated' || o.delete_requested_at)) return null;
  return Object.assign(p, { owner: (o && (o.display_name || o.username)) || null });
}

const pub = express.Router();

function form(res, { project = null, values = {}, err = null, sent = false, status = 200 }) {
  res.status(status).render('request/form', Object.assign({ title: project ? 'Ask ' + project.name + ' for proof' : 'Ask for proof', project, values, err, sent, R }, PRIVATE));
}

pub.get('/request', async (req, res, next) => {
  try {
    let project = null;
    if (req.query.to) {
      const db = sc();
      if (!db) return unavailable(res);
      project = await pageFor(db, String(req.query.to).toLowerCase());
    }
    const purpose = Object.prototype.hasOwnProperty.call(R.PURPOSES, req.query.purpose) ? req.query.purpose : undefined;
    form(res, { project, values: { purpose } });
  } catch (e) { next(e); }
});

pub.post('/request', async (req, res, next) => {
  try {
    const db = sc();
    if (!db) return unavailable(res);
    const project = req.body.to ? await pageFor(db, String(req.body.to).toLowerCase()) : null;
    if (req.body.to && !project) return form(res, { err: 'That proof page is not published any more. Ask them by email instead.', values: req.body, status: 400 });
    if (req.body.website) return form(res, { project, sent: true });   // honeypot
    const v = R.fromForm(req.body, { project });
    if (v.error) return form(res, { project, values: req.body, err: v.error, status: 400 });
    if (limited(req.ip)) return form(res, { project, values: req.body, err: 'Too many requests from this connection. Please try again later.', status: 429 });
    const since = new Date(Date.now() - DAY).toISOString();
    const { count, error: ce } = await db.from('proof_requests').select('id', { count: 'exact', head: true }).eq('reader_email', v.row.reader_email).gte('created_at', since);
    if (ce) { console.error('[request]', ce.message); return form(res, { project, values: req.body, err: 'Requests are not available right now. Please try again later.', status: 503 }); }
    if (count >= R.PER_READER_DAY) return form(res, { project, values: req.body, err: 'You can send ' + R.PER_READER_DAY + ' requests a day. Try again tomorrow.', status: 429 });
    const { error } = await db.from('proof_requests').insert(v.row);
    if (error) { console.error('[request]', error.message); return form(res, { project, values: req.body, err: 'That did not save. Please try again.', status: 500 }); }
    const link = SITE() + '/request/confirm/' + v.row.id + '?t=' + enc(R.confirmToken(v.row.id, v.to));
    if (!(await mailer.send('proof_request_confirm', v.row.reader_email, v.row.reader_name.split(' ')[0], { sb: db, template: { to: project ? project.name : v.to, link } }))) {
      await db.from('proof_requests').delete().eq('id', v.row.id);
      return form(res, { project, values: req.body, err: 'We could not send the confirmation email. Please try again later.', status: 503 });
    }
    form(res, { project, sent: true });
  } catch (e) { next(e); }
});

// A snapshot as the public snapshot page would show it: gone once deleted, its
// project archived or its owner's account closed (snapshotOf in proof_public.js).
async function liveSnapshot(db, id, cols = 'id, project_id, user_id, code, taken_at, model, sha256') {
  const { data: s } = await db.from('proof_snapshots').select(cols).eq('id', id).maybeSingle();
  if (!s) return null;
  const [{ data: p }, { data: o }] = await Promise.all([
    db.from('projects').select('archived_at').eq('id', s.project_id).maybeSingle(),
    db.from('profiles').select('account_status, delete_requested_at').eq('id', s.user_id).maybeSingle()
  ]);
  if (!p || p.archived_at || (o && (o.account_status === 'deactivated' || o.delete_requested_at))) return null;
  return s;
}

async function requestById(db, id) {
  if (!S.isId(id)) return null;
  const { data, error } = await db.from('proof_requests').select('*').eq('id', id).maybeSingle();
  if (error) throw error;
  return data;
}

pub.get('/request/confirm/:id', async (req, res, next) => {
  try {
    const db = sc();
    if (!db) return unavailable(res);
    const r = await requestById(db, req.params.id);
    const c = R.checkConfirm(req.params.id, req.query.t);
    const st = r && c.ok ? R.state(r) : 'bad';
    noRef(res);
    res.render('request/confirm', Object.assign({ title: 'Confirm your request', r, st, t: req.query.t || '', R, done: false }, PRIVATE));
  } catch (e) { next(e); }
});

pub.post('/request/confirm/:id', async (req, res, next) => {
  try {
    const db = sc();
    if (!db) return unavailable(res);
    const r = await requestById(db, req.params.id);
    const c = R.checkConfirm(req.params.id, req.body.t);
    noRef(res);
    const view = (st, extra) => res.render('request/confirm', Object.assign({ title: 'Confirm your request', r, st, t: req.body.t || '', R, done: false }, PRIVATE, extra || {}));
    if (!r || !c.ok) return view('bad');
    if (R.state(r) !== 'unconfirmed') return view(R.state(r));
    let to = c.to, project = null;
    if (r.to_project) {
      const { data: p } = await db.from('projects').select('id, user_id, name').eq('id', r.to_project).maybeSingle();
      if (!p) return view('bad');
      project = p;
      to = await mailer.emailOf(db, p.user_id);
    } else if (!to || R.toHash(to) !== r.to_hash) return view('bad');
    // A member gets at most a few confirmed requests a day.
    const since = new Date(Date.now() - DAY).toISOString();
    // A request to a page counts with the owner's other pages and their email.
    const q = db.from('proof_requests').select('id', { count: 'exact', head: true }).neq('status', 'unconfirmed').gte('confirmed_at', since);
    const ors = project ? await visible(db, { email: to }, (await memberProjects(db, project.user_id)).map(p => p.id)) : null;
    const { count } = await (ors ? q.or(ors) : q.eq('to_hash', r.to_hash));
    if (count >= R.PER_MEMBER_DAY) return view('busy');
    const { data: up, error } = await db.from('proof_requests').update({ status: 'open', confirmed_at: new Date().toISOString() }).eq('id', r.id).eq('status', 'unconfirmed').select('id');
    if (error) throw error;
    if (!up || !up.length) return view('open', { done: true });
    const told = !!to && await mailer.send('proof_request', to, null, { sb: db, userId: project ? project.user_id : null, template: {
      reader: r.reader_name, org: r.reader_org, readerEmail: r.reader_email, purpose: R.PURPOSES[r.purpose], months: r.months,
      note: r.note, project: project && project.name, link: SITE() + '/app/requests'
    } });
    // Not told, not sent: back to unconfirmed, so the same link can try again.
    if (!told) {
      await db.from('proof_requests').update({ status: 'unconfirmed', confirmed_at: null }).eq('id', r.id).eq('status', 'open');
      return view('mailfail');
    }
    view('open', { done: true });
  } catch (e) { next(e); }
});

pub.get('/r/:code', async (req, res, next) => {
  try {
    if (!R.isCode(req.params.code)) return next();
    const db = sc();
    if (!db) return unavailable(res);
    const { data: r, error } = await db.from('proof_requests').select('*').eq('code', req.params.code).maybeSingle();
    if (error) throw error;
    if (!r || r.status === 'unconfirmed') return next();
    let snap = null;
    if (r.snapshot_id) {
      const s = await liveSnapshot(db, r.snapshot_id);
      if (s) {
        const cov = R.coverage(s.model, r.months);
        snap = { url: '/snapshot/' + s.code, pdf: '/snapshot/' + s.code + '.pdf', name: s.model && s.model.name, taken: dayOf(s.taken_at), short: SNAP.short(s.sha256), cov, coverage: R.coverageText(cov, r.months) };
      }
    }
    noRef(res);
    res.render('request/status', Object.assign({ title: 'Your request for proof', r, st: R.state(r), snap, R, dayOf }, PRIVATE));
  } catch (e) { next(e); }
});

// ---------------------------------------------------------------- the member

/** The member's own requests: sent to their email, or to one of their pages. */
async function visible(db, user, projectIds) {
  const h = R.toHash(user.email || '');
  const ors = [];
  if (h && user.email) ors.push('to_hash.eq.' + h);
  if (projectIds.length) ors.push('to_project.in.(' + projectIds.join(',') + ')');
  return ors.length ? ors.join(',') : null;
}

async function memberProjects(db, userId) {
  const { data, error } = await db.from('projects').select('id, name, slug, kind, archived_at').eq('user_id', userId);
  if (error) throw error;
  return data || [];
}

/** How many open requests a member has; 0 if requests aren't set up yet. */
async function openCount(user) {
  try {
    const db = serviceClient();
    const ors = await visible(db, user, (await memberProjects(db, user.id)).map(p => p.id));
    if (!ors) return 0;
    const { count, error } = await db.from('proof_requests').select('id', { count: 'exact', head: true }).eq('status', 'open').gte('confirmed_at', new Date(Date.now() - R.OPEN_DAYS * DAY).toISOString()).or(ors);
    return error ? 0 : count || 0;
  } catch (_) { return 0; }
}

const ws = express.Router();
const back = (res, msg) => res.redirect('/app/requests' + (msg ? '?msg=' + enc(msg) : ''));

ws.get('/', async (req, res, next) => {
  try {
    // Readers' emails and their private /r links appear on this page and in its notices.
    noRef(res);
    const db = sc();
    if (!db) return unavailable(res);
    const projects = await memberProjects(db, req.user.id);
    const ors = await visible(db, req.user, projects.map(p => p.id));
    let open = [];
    if (ors) {
      const { data, error } = await db.from('proof_requests').select('*').eq('status', 'open').or(ors).order('confirmed_at', { ascending: false }).limit(50);
      if (error) return res.render('request/member', { title: 'Requests', noAnalytics: true, notReady: S.missing(error), open: [], answered: [], projects: [], snapshots: [], R, dayOf, msg: S.missing(error) ? null : 'Requests could not be loaded. Please try again.' });
      open = (data || []).filter(r => R.state(r) === 'open');
    }
    const [{ data: answered }, { data: snaps }] = await Promise.all([
      db.from('proof_requests').select('id, code, reader_name, reader_org, purpose, months, status, answered_at').eq('user_id', req.user.id).in('status', ['fulfilled', 'declined']).order('answered_at', { ascending: false }).limit(20),
      db.from('proof_snapshots').select('id, project_id, code, taken_at, model').eq('user_id', req.user.id).order('taken_at', { ascending: false }).limit(20)
    ]);
    const names = Object.fromEntries(projects.filter(p => !p.archived_at).map(p => [p.id, p.name]));
    const snapshots = (snaps || []).filter(s => names[s.project_id]).map(s => ({ id: s.id, project: names[s.project_id] || 'A project', taken: s.taken_at, model: s.model }));
    res.render('request/member', { title: 'Requests', noAnalytics: true, notReady: false, open, answered: answered || [], projects: projects.filter(p => !p.archived_at), snapshots, R, dayOf, msg: req.query.msg || null });
  } catch (e) { next(e); }
});

// An open request this member may answer.
async function mine(db, req) {
  const r = await requestById(db, req.params.id);
  if (!r || R.state(r) !== 'open') return null;
  const projects = await memberProjects(db, req.user.id);
  const ownsPage = r.to_project && projects.some(p => p.id === r.to_project);
  const toMe = r.to_hash && req.user.email && R.toHash(req.user.email) === r.to_hash;
  return ownsPage || toMe ? { r, projects } : null;
}

const unsent = r => 'Saved, but our email to ' + r.reader_name + ' (' + r.reader_email + ') did not go through. Send them this link yourself: ' + SITE() + '/r/' + r.code;

async function close(db, r, userId, fields) {
  const { data, error } = await db.from('proof_requests').update(Object.assign({ user_id: userId, answered_at: new Date().toISOString() }, fields)).eq('id', r.id).eq('status', 'open').select('id');
  if (error) throw error;
  return !!(data && data.length);
}

ws.post('/:id/answer', async (req, res, next) => {
  try {
    const db = sc();
    if (!db) return unavailable(res);
    const m = await mine(db, req);
    if (!m) return back(res, 'That request is closed or has expired.');
    const pick = String(req.body.snapshot || '');
    let snap = null, projectId = null;
    if (pick.startsWith('new:')) {
      const p = m.projects.find(x => x.id === pick.slice(4) && !x.archived_at);
      if (!p) return back(res, 'Choose one of your projects.');
      const t = await SNAP.take(db, p, req.user.id);
      if (t.error) { console.error('[request]', t.error.message); return back(res, 'That snapshot could not be taken. Please try again.'); }
      if (t.limit) return back(res, 'You can take ' + SNAP.PER_DAY + ' snapshots a day for a project. Send one you already took, or try tomorrow.');
      if (t.gone) return back(res, 'That snapshot could not be taken. Please try again.');
      snap = t.snapshot; projectId = p.id;
    } else if (S.isId(pick)) {
      const s = await liveSnapshot(db, pick);
      if (!s || s.user_id !== req.user.id) return back(res, 'That snapshot was deleted or its project is archived. Choose another.');
      snap = s; projectId = s.project_id;
    } else return back(res, 'Choose a snapshot to send.');
    if (!(await close(db, m.r, req.user.id, { status: 'fulfilled', snapshot_id: snap.id, project_id: projectId }))) return back(res, 'That request was already answered.');
    const cov = R.coverage(snap.model, m.r.months);
    const told = await mailer.send('proof_request_answered', m.r.reader_email, m.r.reader_name.split(' ')[0], { sb: db, template: {
      from: (snap.model && snap.model.name) || 'They', taken: dayOf(snap.taken_at), coverage: R.coverageText(cov, m.r.months), link: SITE() + '/r/' + m.r.code
    } });
    back(res, told ? 'Sent. ' + m.r.reader_name + ' has the snapshot link.' : unsent(m.r));
  } catch (e) { next(e); }
});

ws.post('/:id/decline', async (req, res, next) => {
  try {
    const db = sc();
    if (!db) return unavailable(res);
    const m = await mine(db, req);
    if (!m) return back(res, 'That request is closed or has expired.');
    if (!(await close(db, m.r, req.user.id, { status: 'declined' }))) return back(res, 'That request was already answered.');
    const { data: prof } = await db.from('profiles').select('display_name, username').eq('id', req.user.id).maybeSingle();
    const told = await mailer.send('proof_request_answered', m.r.reader_email, m.r.reader_name.split(' ')[0], { sb: db, template: {
      declined: true, from: (prof && (prof.display_name || prof.username)) || 'They', link: SITE() + '/r/' + m.r.code
    } });
    back(res, told ? 'Declined. We let ' + m.r.reader_name + ' know.' : unsent(m.r));
  } catch (e) { next(e); }
});

module.exports = { pub, ws, openCount };
