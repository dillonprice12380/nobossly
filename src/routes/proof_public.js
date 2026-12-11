// Public pages, no account needed:
//
//   /proof/:slug             a published proof page
//   /proof/:slug/badge.svg   the embeddable badge
//   /snapshot/:code          a frozen copy of a proof page (.pdf, .json)
//   /t/:token                a project's testimonial form
//   /t/confirm/:code         the link in the confirmation email
//
// They read and write with the service client, and only ever touch what a
// published page shows or what a customer submits.

const express = require('express');
const crypto = require('crypto');
const P = require('../proof/numbers');
const K = require('../proof/kinds');
const S = require('../proof/store');
const page = require('../proof/page');
const SNAP = require('../proof/snapshot');
const mailer = require('../mailer');
const { serviceClient } = require('../supabase');

const router = express.Router();
const str = (v, n) => String(v == null ? '' : v).replace(/\s+/g, ' ').trim().slice(0, n);
const text = (v, n) => String(v == null ? '' : v).replace(/\r\n/g, '\n').trim().slice(0, n);
const SITE = () => (process.env.SITE_URL || 'https://nobossly.com').replace(/\/$/, '');
const sc = () => { try { return serviceClient(); } catch (_) { return null; } };
const unavailable = res => res.status(503).render('error', { title: 'Unavailable', message: 'This page is not available right now. Please try again later.' });

// A small in-memory limit on testimonial submissions per address.
const hits = new Map();
function limited(ip, max = 8, windowMs = 3600000) {
  const now = Date.now();
  const list = (hits.get(ip) || []).filter(t => now - t < windowMs);
  list.push(now); hits.set(ip, list);
  if (hits.size > 5000) hits.clear();
  return list.length > max;
}

router.get('/proof/:slug', async (req, res, next) => {
  try {
    const db = sc();
    if (!db) return unavailable(res);
    const me = req.user ? req.user.id : null;
    const data = await S.publicProof(db, String(req.params.slug).toLowerCase(), { ownerId: me });
    if (!data) return res.status(404).render('error', { title: 'Not found', message: 'This proof page is not published yet, or the link is wrong. If it\'s yours, log in to preview it, then publish it from your project\'s Proof page tab.' });
    const m = page.build(data);
    const mine = !!me && data.project.user_id === me;
    // The owner's view carries an owner bar (and may be an unpublished preview), so it is never cached or indexed.
    res.set('Cache-Control', mine ? 'private, no-store' : 'public, max-age=300');
    res.render('proof/page', {
      title: m.name + ' proof', m, P, bare: true,
      owner: mine ? { projectId: data.project.id, published: !!data.project.proof_published } : null,
      noindex: !data.project.proof_published,
      metaDescription: (m.headline ? m.headline + '. ' : '') + 'Numbers and testimonials for ' + m.name + ', each labeled by where it came from.',
      canonicalUrl: SITE() + '/proof/' + m.slug
    });
  } catch (e) { next(e); }
});

router.get('/proof/:slug/badge.svg', async (req, res) => {
  const db = sc();
  let since = null, ok = false;
  if (db && P.isSlug(req.params.slug)) {
    const { data } = await db.from('projects').select('id, created_at, proof_published').eq('slug', req.params.slug).maybeSingle();
    if (data && data.proof_published) { ok = true; since = new Date(data.created_at).toLocaleDateString('en-US', { month: 'short', year: 'numeric' }); }
  }
  const right = ok ? 'since ' + since : 'not published';
  res.type('image/svg+xml').set('Cache-Control', 'public, max-age=3600').send(
    `<svg xmlns="http://www.w3.org/2000/svg" width="220" height="40" viewBox="0 0 220 40" role="img" aria-label="Proof on NoBossly ${right}">
<rect width="220" height="40" rx="8" fill="#14284b"/><rect x="118" y="5" width="97" height="30" rx="15" fill="#dcf0e7"/>
<text x="14" y="25" font-family="Arial,Helvetica,sans-serif" font-size="13" font-weight="700" fill="#fff">Proof on NoBossly</text>
<text x="166.5" y="24.5" text-anchor="middle" font-family="Arial,Helvetica,sans-serif" font-size="11" font-weight="700" fill="#0b6b4f">${right}</text></svg>`);
});

// ------------------------------------------------------- snapshots
// Anyone with the link can open one, published page or not. It goes away when
// the owner deletes it, archives the project or closes their account.
async function snapshotOf(db, code) {
  if (!SNAP.isCode(code)) return null;
  const { data: s, error } = await db.from('proof_snapshots').select('project_id, user_id, code, taken_at, model, sha256').eq('code', code).maybeSingle();
  if (error || !s) return null;
  const [{ data: p }, { data: o }] = await Promise.all([
    db.from('projects').select('slug, proof_published, archived_at').eq('id', s.project_id).maybeSingle(),
    db.from('profiles').select('account_status, delete_requested_at').eq('id', s.user_id).maybeSingle()
  ]);
  if (!p || p.archived_at || (o && (o.account_status === 'deactivated' || o.delete_requested_at))) return null;
  return Object.assign(s, { project: p, matches: SNAP.verify(s), url: SITE() + '/snapshot/' + s.code });
}
const noSnapshot = res => res.status(404).render('error', { title: 'Not found', message: 'This snapshot does not exist, or its owner deleted it.' });

router.get('/snapshot/:code.pdf', async (req, res, next) => {
  try {
    const db = sc();
    if (!db) return unavailable(res);
    const s = await snapshotOf(db, req.params.code);
    if (!s) return noSnapshot(res);
    const buf = await SNAP.pdf(s.model, s);
    res.set('Cache-Control', 'public, max-age=300').set('X-Robots-Tag', 'noindex')
      .set('Content-Disposition', 'attachment; filename="nobossly-proof-' + s.project.slug + '-' + String(s.model.taken).slice(0, 10) + '.pdf"')
      .type('application/pdf').send(buf);
  } catch (e) { next(e); }
});

router.get('/snapshot/:code.json', async (req, res, next) => {
  try {
    const db = sc();
    if (!db) return unavailable(res);
    const s = await snapshotOf(db, req.params.code);
    if (!s) return res.status(404).json({ error: 'not found' });
    res.set('Cache-Control', 'public, max-age=300').set('X-Robots-Tag', 'noindex').json({
      code: s.code, taken: s.model.taken, sha256: s.sha256, matches: s.matches, url: s.url,
      how: 'sha256 is the SHA-256 of {"code","model","v":' + SNAP.VERSION + '} written as JSON with object keys sorted and no spaces.',
      model: s.model
    });
  } catch (e) { next(e); }
});

router.get('/snapshot/:code', async (req, res, next) => {
  try {
    const db = sc();
    if (!db) return unavailable(res);
    const s = await snapshotOf(db, req.params.code);
    if (!s) return noSnapshot(res);
    res.set('Cache-Control', 'public, max-age=300');
    res.render('proof/page', {
      title: s.model.name + ' proof snapshot', m: s.model, P, bare: true, noindex: true,
      snap: { taken: s.model.taken, matches: s.matches, sha256: s.sha256, short: SNAP.short(s.sha256), pdf: '/snapshot/' + s.code + '.pdf', json: '/snapshot/' + s.code + '.json', live: s.project.proof_published ? '/proof/' + s.project.slug : null },
      canonicalUrl: s.url
    });
  } catch (e) { next(e); }
});

// ------------------------------------------------------- tracked links
// nobossly.com/c/<code>: count the click for the member's channel, then send
// the visitor on to the member's own page.
const { anonClient } = require('../supabase');
router.get('/c/:code', async (req, res) => {
  const code = String(req.params.code || '').toLowerCase();
  if (!/^[a-z0-9]{6,12}$/.test(code)) return res.status(404).render('error', { title: 'Not found', message: 'This link is not active.' });
  try {
    const db = sc() || anonClient();
    const { data } = await db.rpc('channel_link_hit', { p_code: code });
    if (!data || !/^https?:\/\//i.test(data)) return res.status(404).render('error', { title: 'Not found', message: 'This link is not active.' });
    res.set('Cache-Control', 'no-store').set('Referrer-Policy', 'no-referrer-when-downgrade');
    return res.redirect(302, data);
  } catch (e) {
    return res.status(503).render('error', { title: 'Unavailable', message: 'This link is not available right now. Please try again in a moment.' });
  }
});

// ------------------------------------------------------- testimonial form
async function formProject(db, token) {
  if (!/^[a-f0-9]{24}$/.test(String(token || ''))) return null;
  const { data: p } = await db.from('projects').select('id, user_id, name, kind, one_liner, archived_at').eq('collect_token', token).maybeSingle();
  if (!p || p.archived_at) return null;
  const { data: o } = await db.from('profiles').select('display_name, username').eq('id', p.user_id).maybeSingle();
  return Object.assign(p, { owner: (o && (o.display_name || o.username)) || null });
}

router.get('/t/:token', async (req, res, next) => {
  try {
    const db = sc();
    if (!db) return unavailable(res);
    if (req.params.token === 'confirm') return res.redirect('/');
    const p = await formProject(db, req.params.token);
    if (!p) return res.status(404).render('error', { title: 'Not found', message: 'This testimonial link is not active. Ask the person who sent it for a new one.' });
    res.render('proof/testimonial_form', { title: 'Write a testimonial for ' + p.name, p, K, err: null, values: {}, sent: false, noindex: true, narrow: true });
  } catch (e) { next(e); }
});

router.post('/t/:token', async (req, res, next) => {
  try {
    const db = sc();
    if (!db) return unavailable(res);
    const p = await formProject(db, req.params.token);
    if (!p) return res.status(404).render('error', { title: 'Not found', message: 'This testimonial link is not active.' });
    const v = {
      author_name: str(req.body.author_name, 80), author_email: str(req.body.author_email, 200).toLowerCase(),
      author_context: str(req.body.author_context, 120), relationship: Object.prototype.hasOwnProperty.call(K.RELATIONSHIPS, req.body.relationship) ? req.body.relationship : 'other',
      quote: text(req.body.quote, 1500), result: str(req.body.result, 300), consent_public: req.body.consent_public === '1'
    };
    const again = err => res.status(400).render('proof/testimonial_form', { title: 'Write a testimonial for ' + p.name, p, K, err, values: v, sent: false, noindex: true, narrow: true });
    if (req.body.website) return res.render('proof/testimonial_form', { title: 'Thank you', p, K, err: null, values: {}, sent: true, noindex: true, narrow: true });   // honeypot
    if (!v.author_name) return again('Add your name.');
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v.author_email)) return again('Add an email address so you can confirm it was you.');
    if (v.quote.length < 10) return again('Write a sentence or two.');
    if (limited(req.ip)) return again('Too many submissions from this connection. Please try again later.');
    if (res.locals.user && res.locals.user.id === p.user_id) {
      return again('This link is for your customers. Add praise you received yourself on the Feedback tab, where it shows as self-reported.');
    }
    // The owner's own email is dropped with the normal thank-you, so the form can't confirm whose address it is.
    const ownerEmail = String((await mailer.emailOf(db, p.user_id)) || '').toLowerCase();
    if (ownerEmail && ownerEmail === v.author_email) return res.render('proof/testimonial_form', { title: 'Thank you', p, K, err: null, values: {}, sent: true, noindex: true, narrow: true });
    const code = crypto.randomBytes(18).toString('base64url');
    const { error } = await db.from('testimonials').insert({
      project_id: p.id, user_id: p.user_id, source: 'form', author_name: v.author_name, author_email: v.author_email,
      author_context: v.author_context || null, relationship: v.relationship, quote: v.quote, result: v.result || null,
      consent_public: v.consent_public, email_token: code, displayed: true
    });
    if (error) { console.error('[testimonial]', error.message); return again('That did not save. Please try again.'); }
    await mailer.send('testimonial_confirm', v.author_email, v.author_name.split(' ')[0], { sb: db, template: { project: p.name, owner: p.owner, link: SITE() + '/t/confirm/' + code } });
    res.render('proof/testimonial_form', { title: 'Thank you', p, K, err: null, values: {}, sent: true, noindex: true, narrow: true });
  } catch (e) { next(e); }
});

router.get('/t/confirm/:code', async (req, res, next) => {
  try {
    const db = sc();
    if (!db) return unavailable(res);
    const code = String(req.params.code || '');
    let ok = false, name = null;
    if (/^[A-Za-z0-9_-]{20,40}$/.test(code)) {
      const { data } = await db.from('testimonials').select('id, project_id, email_confirmed_at').eq('email_token', code).maybeSingle();
      if (data) {
        if (!data.email_confirmed_at) await db.from('testimonials').update({ email_confirmed_at: new Date().toISOString() }).eq('id', data.id);
        const { data: p } = await db.from('projects').select('name').eq('id', data.project_id).maybeSingle();
        ok = true; name = p && p.name;
      }
    }
    res.render('proof/confirmed', { title: ok ? 'Confirmed' : 'Link not found', ok, name, noindex: true, narrow: true });
  } catch (e) { next(e); }
});

module.exports = router;
