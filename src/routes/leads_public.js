// Lead links: a short form per channel, no account needed.
//
//   /l/:token           "get in touch" with a project, tagged with the channel
//   /l/confirm/:code    the person confirms it was them (a button, because mail
//                       scanners open links)
//
// The member sees nothing but a count until then, and a message nobody confirms
// is deleted after a week (src/lead_cleanup.js).
//
// Reads and writes with the service client. The code in the email is stored as
// a hash, so the member can never confirm a lead on someone else's behalf.

const express = require('express');
const crypto = require('crypto');
const S = require('../proof/store');
const K = require('../proof/kinds');
const mailer = require('../mailer');
const { quiet } = require('../db');
const { serviceClient } = require('../supabase');

const router = express.Router();
const str = (v, n) => String(v == null ? '' : v).replace(/\s+/g, ' ').trim().slice(0, n);
const text = (v, n) => String(v == null ? '' : v).replace(/\r\n/g, '\n').trim().slice(0, n);
const SITE = () => (process.env.SITE_URL || 'https://nobossly.com').replace(/\/$/, '');
const sc = () => { try { return serviceClient(); } catch (_) { return null; } };
const hashOf = code => crypto.createHash('sha256').update('lead:' + code).digest('hex');
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const BOT = /bot|crawl|spider|preview|facebookexternalhit|slurp|headless/i;
const PRIVATE = { noindex: true, narrow: true, noAnalytics: true };
const PER_EMAIL = 3, PER_PROJECT = 200;   // a day

const hits = new Map();
function limited(ip, max = 8, windowMs = 3600000) {
  const now = Date.now();
  const list = (hits.get(ip) || []).filter(t => now - t < windowMs);
  list.push(now); hits.set(ip, list);
  if (hits.size > 5000) hits.clear();
  return list.length > max;
}

const notFound = res => res.status(404).render('error', { title: 'Not found', message: 'This link is not active. Ask the person who shared it for a new one.' });
const down = res => res.status(503).render('error', { title: 'Unavailable', message: 'This page is not available right now. Please try again later.' });

async function formFor(db, token) {
  if (!/^[a-f0-9]{24}$/.test(String(token || ''))) return null;
  const { data: c } = await db.from('channels').select('id, name, project_id, user_id, archived_at').eq('lead_token', token).maybeSingle();
  if (!c || c.archived_at) return null;
  const { data: p } = await db.from('projects').select('id, user_id, name, kind, one_liner, archived_at').eq('id', c.project_id).maybeSingle();
  if (!p || p.archived_at) return null;
  const { data: o } = await db.from('profiles').select('display_name, username, account_status, delete_requested_at').eq('id', p.user_id).maybeSingle();
  if (o && (o.account_status === 'deactivated' || o.delete_requested_at)) return null;
  return { channel: c, project: p, owner: (o && (o.display_name || o.username)) || null };
}

const show = (res, f, extra) => res.render('proof/lead_form', Object.assign({ title: 'Contact ' + f.project.name, p: f.project, owner: f.owner, step: 'form', err: null, values: {} }, PRIVATE, extra));

// Confirming comes first: "confirm" is not a token.
async function pending(db, code) {
  if (!/^[A-Za-z0-9_-]{24}$/.test(String(code || ''))) return null;
  const { data: l } = await db.from('leads').select('id, project_id, user_id, name, email, channel, note, confirmed_at').eq('confirm_hash', hashOf(code)).maybeSingle();
  if (!l) return null;
  const { data: p } = await db.from('projects').select('id, name, kind, archived_at').eq('id', l.project_id).maybeSingle();
  return p && !p.archived_at ? { lead: l, project: p, owner: null } : null;
}
router.get('/l/confirm/:code', async (req, res, next) => {
  try {
    const db = sc();
    if (!db) return down(res);
    const f = await pending(db, req.params.code);
    if (!f) return notFound(res);
    show(res, f, { step: f.lead.confirmed_at ? 'done' : 'button' });
  } catch (e) { next(e); }
});
router.post('/l/confirm/:code', async (req, res, next) => {
  try {
    const db = sc();
    if (!db) return down(res);
    const f = await pending(db, req.params.code);
    if (!f) return notFound(res);
    if (!f.lead.confirmed_at) {
      // It reaches the member now, so their reply time starts now too.
      const now = new Date().toISOString();
      const { data: done, error } = await db.from('leads').update({ confirmed_at: now, came_in_at: now }).eq('id', f.lead.id).is('confirmed_at', null).select('id');
      if (error) { console.error('[lead confirm]', error.message); return down(res); }
      const to = done && done.length ? await mailer.emailOf(db, f.lead.user_id) : null;
      if (to) await mailer.send('lead_new', to, null, { sb: db, userId: f.lead.user_id, template: { lead: f.lead.name, email: f.lead.email, note: f.lead.note, channel: f.lead.channel, project: f.project.name, word: K.leadWord(f.project), link: SITE() + '/app/p/' + f.project.id + '/channels/leads' } });
    }
    show(res, f, { step: 'done' });
  } catch (e) { next(e); }
});

router.get('/l/:token', async (req, res, next) => {
  try {
    const db = sc();
    if (!db) return down(res);
    const f = await formFor(db, req.params.token);
    if (!f) return notFound(res);
    const mine = !!req.user && req.user.id === f.project.user_id;
    if (!mine && !BOT.test(req.get('user-agent') || '')) db.rpc('lead_form_opened', { p_channel: f.channel.id }).then(...quiet('lead form opened'));
    show(res, f, { mine });
  } catch (e) { next(e); }
});

router.post('/l/:token', async (req, res, next) => {
  try {
    const db = sc();
    if (!db) return down(res);
    const f = await formFor(db, req.params.token);
    if (!f) return notFound(res);
    const v = { name: str(req.body.name, 80), email: str(req.body.email, 254).toLowerCase(), note: text(req.body.note, 1000) };
    const again = err => { res.status(400); show(res, f, { err, values: v }); };
    const thanks = () => show(res, f, { step: 'sent' });
    if (req.body.website) return thanks();   // honeypot
    if (!v.name) return again('Add your name.');
    if (!EMAIL.test(v.email)) return again('Add an email address so they can reply.');
    if (limited(req.ip)) return again('Too many messages from this connection. Please try again later.');
    if (req.user && req.user.id === f.project.user_id) return again('This form is for the people you want to hear from. To add someone yourself, use Add a lead on the channel.');
    // The member's own email gets the usual thank-you, so the form can't confirm whose address it is.
    if (String((await mailer.emailOf(db, f.project.user_id)) || '').toLowerCase() === v.email) return thanks();
    const day = new Date(Date.now() - 86400000).toISOString();
    const count = q => q.then(r => (r.error ? 0 : r.count || 0), () => 0);
    const recent = () => db.from('leads').select('id', { count: 'exact', head: true }).eq('project_id', f.project.id).eq('source', 'form').gte('created_at', day);
    if (await count(recent().eq('email', v.email)) >= PER_EMAIL) return thanks();
    if (await count(recent()) >= PER_PROJECT) return again('This form is getting a lot of messages right now. Please try again tomorrow.');
    const code = crypto.randomBytes(18).toString('base64url');
    const { error } = await db.from('leads').insert({
      project_id: f.project.id, user_id: f.project.user_id, channel: f.channel.name, name: v.name, email: v.email, note: v.note || null, source: 'form', confirm_hash: hashOf(code)
    });
    if (error) { console.error('[lead]', error.message); return again('That did not send. Please try again.'); }
    await mailer.send('lead_confirm', v.email, v.name.split(' ')[0], { sb: db, template: { project: f.project.name, link: SITE() + '/l/confirm/' + code } });
    thanks();
  } catch (e) { next(e); }
});

module.exports = router;
module.exports.hashOf = hashOf;
