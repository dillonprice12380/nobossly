// Portfolio work, media kits and press kits.
//
//   /app/p/:id/work          the owner's portfolio (workspace(), in app.js)
//   /app/p/:id/kits          the media kit and press kit editors
//   /media-kit/:slug, /press-kit/:slug (.pdf)   the public kits
//   /w/:token                a client confirms a piece of work
//   /w/confirm/:code         the link in the confirmation email
//   /media-kit-example, /press-kit-example      made-up kits
//
// Owners read and write with their own client, so row security applies.
// Public pages and confirmations use the service client.

const express = require('express');
const crypto = require('crypto');
const KIT = require('../proof/kits');
const P = require('../proof/numbers');
const S = require('../proof/store');
const mailer = require('../mailer');
const up = require('./uploads');
const { serviceClient } = require('../supabase');

const SITE = () => (process.env.SITE_URL || 'https://nobossly.com').replace(/\/$/, '');
const sc = () => { try { return serviceClient(); } catch (_) { return null; } };
const str = (v, n) => String(v == null ? '' : v).replace(/\s+/g, ' ').trim().slice(0, n);
const text = (v, n) => String(v == null ? '' : v).replace(/\r\n/g, '\n').trim().slice(0, n);
const base = p => '/app/p/' + p.id;
const NOT_READY = 'Portfolios and kits need a database update first.';
const go = (res, url, msg) => { const [u, h] = url.split('#'); return res.redirect(u + (msg ? (u.includes('?') ? '&' : '?') + 'msg=' + encodeURIComponent(msg) : '') + (h ? '#' + h : '')); };
const fail = (res, url, error, msg) => { console.error('[kits]', error && (error.message || error)); return go(res, url, S.missing(error) ? NOT_READY : msg || 'That did not save. Please try again.'); };

// One file from a form. A file that is too big comes back to the form with a
// message instead of an error page.
const oneFile = (req, res, next) => up.upload.single('file')(req, res, e => { if (e) req.fileError = e.code === 'LIMIT_FILE_SIZE' ? 'That file is over 8 MB. Try a smaller one.' : 'That file did not upload. Please try again.'; next(); });
// Removes a file from the member's own upload folder.
async function dropFile(url, userId) {
  const db = sc();
  if (!db || !KIT.isUpload(url, userId)) return;
  const { error } = await db.storage.from('uploads').remove([userId + '/' + String(url).split('/').pop()]);
  if (error) console.error('[kits] file not removed:', error.message);
}

// ================================================================ workspace
function workspace(router) {
  const workFrom = b => {
    const link = str(b.url, 500);
    return {
      title: str(b.title, 120), kind: Object.prototype.hasOwnProperty.call(KIT.WORK_KINDS, b.kind) ? b.kind : 'other',
      client_name: str(b.client_name, 100) || null, description: text(b.description, 600) || null, result: str(b.result, 200) || null,
      url: KIT.http(link), done_on: /^\d{4}-\d{2}-\d{2}$/.test(String(b.done_on || '')) ? b.done_on : null, badLink: !!link && !KIT.http(link)
    };
  };

  router.get('/p/:id/work', async (req, res, next) => {
    try {
      const p = req.project;
      const work = await S.rows(req.sb.from('work_items').select('*').eq('project_id', p.id).order('sort').order('created_at', { ascending: false }).limit(200));
      res.render('app/work', { title: res.locals.K.tabLabel(p, 'work'), tab: 'work', work, KIT, site: SITE() });
    } catch (e) { next(e); }
  });

  router.post('/p/:id/work', oneFile, async (req, res) => {
    const p = req.project, url = base(p) + '/work';
    try {
      if (req.fileError) return go(res, url, req.fileError);
      const { badLink, ...w } = workFrom(req.body);
      if (!w.title) return go(res, url, 'Give the work a title.');
      if (badLink) return go(res, url, 'Links need to start with https://');
      if (req.file) {
        const f = await up.store(req, req.file, up.IMG_EXT);
        if (f.error) return go(res, url, f.type ? 'Pictures can be PNG, JPG, GIF or WebP.' : 'The picture did not upload. Please try again.');
        w.image_url = f.url;
      }
      const { error } = await req.sb.from('work_items').insert(Object.assign({ project_id: p.id, user_id: req.user.id }, w));
      if (error) return fail(res, url, error);
      go(res, url, 'Added. Send its confirmation link to the client to have it labeled Attested.');
    } catch (e) { fail(res, url, e); }
  });

  router.post('/p/:id/work/:wid', oneFile, async (req, res) => {
    const p = req.project, url = base(p) + '/work';
    try {
      if (!S.isId(req.params.wid)) return go(res, url);
      const { data: old } = await req.sb.from('work_items').select('*').eq('id', req.params.wid).eq('project_id', p.id).maybeSingle();
      if (!old) return go(res, url, 'That work was not found.');
      const at = url + '#w-' + old.id, a = req.body.action;
      if (a === 'delete') {
        const { error } = await req.sb.from('work_items').delete().eq('id', old.id);
        if (error) return fail(res, url, error);
        await dropFile(old.image_url, req.user.id);
        return go(res, url, 'Deleted.');
      }
      if (a === 'show' || a === 'hide') {
        const { error } = await req.sb.from('work_items').update({ displayed: a === 'show' }).eq('id', old.id);
        return error ? fail(res, at, error) : go(res, at, a === 'show' ? 'Showing on your public pages.' : 'Hidden from your public pages.');
      }
      if (req.fileError) return go(res, at, req.fileError);
      const { badLink, ...w } = workFrom(req.body);
      if (!w.title) return go(res, at, 'Give the work a title.');
      if (badLink) return go(res, at, 'Links need to start with https://');
      if (req.file) {
        const f = await up.store(req, req.file, up.IMG_EXT);
        if (f.error) return go(res, at, f.type ? 'Pictures can be PNG, JPG, GIF or WebP.' : 'The picture did not upload. Please try again.');
        w.image_url = f.url;
      }
      const { data: now, error } = await req.sb.from('work_items').update(w).eq('id', old.id).select('confirmed_at').maybeSingle();
      if (error) return fail(res, at, error);
      if (w.image_url) await dropFile(old.image_url, req.user.id);
      go(res, at, old.confirmed_at && now && !now.confirmed_at ? 'Saved. The client confirmed the earlier version, so send them the link again.' : 'Saved.');
    } catch (e) { fail(res, url, e); }
  });

  router.get('/p/:id/kits', async (req, res, next) => {
    try {
      const p = req.project, sb = req.sb;
      const kind = KIT.isKit(req.query.kit) ? req.query.kit : KIT.defaultKit(p);
      const [kits, metrics, channels, conns, work, testimonials] = await Promise.all([
        S.rows(sb.from('kits').select('*').eq('project_id', p.id)),
        S.rows(sb.from('metrics').select('id, label').eq('project_id', p.id).order('sort')),
        S.rows(sb.from('channels').select('id, name, connection_id').eq('project_id', p.id).is('archived_at', null).not('connection_id', 'is', null)),
        S.rows(sb.from('channel_connections').select('id, provider, account_name').eq('user_id', req.user.id)),
        S.rows(sb.from('work_items').select('id, displayed, confirmed_at').eq('project_id', p.id)),
        S.rows(sb.from('testimonials').select('id, source, email_confirmed_at, consent_public, displayed').eq('project_id', p.id))
      ]);
      const kit = kits.find(k => k.kind === kind) || null;
      const accounts = channels.map(c => ({ id: c.id, name: c.name, account: (conns.find(x => x.id === c.connection_id) || {}).account_name || null }));
      res.render('app/kits', { title: KIT.KITS[kind].label, tab: 'kits', kind, kit, kits, c: kit ? kit.content : { show_work: true, show_quotes: true, contact_email: req.user.email }, metrics, accounts, work, tcounts: P.testimonialCounts(testimonials), KIT, kitUrl: SITE() + KIT.KITS[kind].path + p.slug });
    } catch (e) { next(e); }
  });

  const kitOf = async (req, kind) => (await req.sb.from('kits').select('*').eq('project_id', req.project.id).eq('kind', kind).maybeSingle());
  const kitUrl = (p, kind) => base(p) + '/kits?kit=' + kind;

  router.post('/p/:id/kits/:kind', async (req, res) => {
    const p = req.project, kind = req.params.kind;
    if (!KIT.isKit(kind)) return go(res, base(p) + '/kits');
    const url = kitUrl(p, kind);
    try {
      const { data: old, error: e0 } = await kitOf(req, kind);
      if (e0) return fail(res, url, e0);
      const content = KIT.contentFrom(kind, req.body, old ? old.content : {});
      const published = req.body.save === 'publish' ? true : req.body.save === 'unpublish' ? false : !!(old && old.published);
      const row = { content, published, updated_at: new Date().toISOString() };
      const { error } = old ? await req.sb.from('kits').update(row).eq('id', old.id)
        : await req.sb.from('kits').insert(Object.assign({ project_id: p.id, user_id: req.user.id, kind }, row));
      if (error) return fail(res, url, error);
      go(res, url, req.body.save === 'publish' ? 'Published. Your link now works for anyone.' : req.body.save === 'unpublish' ? 'Unpublished. Your link now shows "not found" to everyone but you.' : published ? 'Saved. Your live kit is up to date.' : 'Saved as a draft. Publish it when you\'re ready.');
    } catch (e) { fail(res, url, e); }
  });

  router.post('/p/:id/kits/:kind/files', oneFile, async (req, res) => {
    const p = req.project, kind = req.params.kind;
    if (!KIT.isKit(kind)) return go(res, base(p) + '/kits');
    const url = kitUrl(p, kind) + '#files';
    try {
      const { data: kit, error: e0 } = await kitOf(req, kind);
      if (e0) return fail(res, url, e0);
      if (!kit) return go(res, url, 'Save the kit first, then add files.');
      const content = Object.assign({}, kit.content), assets = Array.isArray(content.assets) ? content.assets.slice() : [];
      let gone = null;
      if (req.body.remove) {
        const i = assets.findIndex(a => a.url === req.body.remove);
        if (i < 0) return go(res, url);
        gone = assets.splice(i, 1)[0].url;
      } else {
        if (req.fileError) return go(res, url, req.fileError);
        if (!req.file) return go(res, url, 'Choose a file first.');
        if (assets.length >= KIT.MAX_ASSETS) return go(res, url, 'A kit holds ' + KIT.MAX_ASSETS + ' files. Remove one first.');
        const f = await up.store(req, req.file, /\.(png|jpe?g|gif|webp|pdf|zip)$/i);
        if (f.error) return go(res, url, f.type ? 'Files can be PNG, JPG, GIF, WebP, PDF or ZIP.' : 'The file did not upload. Please try again.');
        assets.push({ url: f.url, caption: str(req.body.caption, 80) || str(req.file.originalname, 80), image: !!f.isImage });
      }
      content.assets = assets;
      const { error } = await req.sb.from('kits').update({ content, updated_at: new Date().toISOString() }).eq('id', kit.id);
      if (error) return fail(res, url, error);
      if (gone) await dropFile(gone, req.user.id);
      go(res, url, gone ? 'File removed.' : 'File added.');
    } catch (e) { fail(res, url, e); }
  });
}

// =================================================================== public
const pub = express.Router();
const unavailable = res => res.status(503).render('error', { title: 'Unavailable', message: 'This page is not available right now. Please try again later.' });
const show = (res, m, extra = {}) => res.render('proof/kit', Object.assign({
  title: m.name + ' ' + m.label.toLowerCase(), m, bare: true, owner: null, noindex: false,
  metaDescription: (m.headline ? m.headline + '. ' : '') + m.label + ' for ' + m.name + ', with every number labeled by where it came from.'
}, extra));

for (const kind of Object.keys(KIT.KITS)) {
  const root = KIT.KITS[kind].path;
  const missing = res => res.status(404).render('error', { title: 'Not found', message: 'This ' + KIT.KITS[kind].label.toLowerCase() + ' is not published, or the link is wrong. If it\'s yours, log in to preview it.' });

  pub.get(root + ':slug.pdf', async (req, res, next) => {
    try {
      const db = sc(); if (!db) return unavailable(res);
      const k = await KIT.publicKit(db, kind, String(req.params.slug).toLowerCase(), { ownerId: req.user ? req.user.id : null });
      if (!k) return missing(res);
      const buf = await KIT.pdf(k.model, SITE() + root + k.project.slug, { images: await KIT.pictures(k.model) });
      res.set('Cache-Control', 'private, no-store').set('X-Robots-Tag', 'noindex').set('Content-Disposition', 'attachment; filename="' + k.project.slug + '-' + kind + '-kit.pdf"').type('application/pdf').send(buf);
    } catch (e) { next(e); }
  });

  pub.get(root + ':slug', async (req, res, next) => {
    try {
      const db = sc(); if (!db) return unavailable(res);
      const k = await KIT.publicKit(db, kind, String(req.params.slug).toLowerCase(), { ownerId: req.user ? req.user.id : null });
      if (!k) return missing(res);
      res.set('Cache-Control', k.mine ? 'private, no-store' : 'public, max-age=300');
      show(res, k.model, { owner: k.mine ? { href: base(k.project) + '/kits?kit=' + kind, published: k.published } : null, noindex: !k.published, pdf: root + k.project.slug + '.pdf', canonicalUrl: SITE() + root + k.project.slug });
    } catch (e) { next(e); }
  });
}

pub.get(['/media-kit-example', '/press-kit-example'], (req, res) => {
  const kind = req.path.startsWith('/media') ? 'media' : 'press';
  show(res, Object.assign(require('../proof/kit_examples')[kind](), { example: true }), { title: 'Example ' + kind + ' kit', metaDescription: 'An example NoBossly ' + kind + ' kit with made-up data.', canonicalUrl: SITE() + '/' + kind + '-kit-example' });
});

// ------------------------------------------------- a client confirms work
const hits = new Map();
function limited(ip) {
  const now = Date.now(), h = (hits.get(ip) || []).filter(t => now - t < 3600000);
  h.push(now); hits.set(ip, h);
  if (hits.size > 5000) hits.clear();
  return h.length > 8;
}
const PRIVATE = { noindex: true, noAnalytics: true, narrow: true };
const noRef = res => res.set({ 'Cache-Control': 'private, no-store', 'Referrer-Policy': 'no-referrer' });

async function withOwner(db, w) {
  if (!w) return null;
  const [{ data: p }, { data: o }] = await Promise.all([
    db.from('projects').select('id, name, archived_at').eq('id', w.project_id).maybeSingle(),
    db.from('profiles').select('display_name, username, account_status, delete_requested_at').eq('id', w.user_id).maybeSingle()
  ]);
  if (!p || p.archived_at || (o && (o.account_status === 'deactivated' || o.delete_requested_at))) return null;
  return Object.assign(w, { owner: (o && (o.display_name || o.username)) || p.name, project: p.name });
}
const workBy = async (db, col, v) => withOwner(db, (await db.from('work_items').select('*').eq(col, v).maybeSingle()).data);
const page = (res, w, x = {}) => noRef(res).status(x.status || 200).render('proof/work_confirm', Object.assign({ title: 'Confirm work by ' + w.owner, w, v: KIT.workView(w), values: {}, err: null, step: 'form' }, PRIVATE, x));
const inactive = res => noRef(res).status(404).render('error', { title: 'Not found', message: 'This confirmation link is not active. Ask the person who sent it for a new one.' });

pub.get('/w/confirm/:code', async (req, res, next) => {
  try {
    const db = sc(); if (!db) return unavailable(res);
    const x = await pending(db, req.params.code);
    if (!x) return inactive(res);
    page(res, x.w, { step: x.stale ? 'changed' : x.row.used_at ? 'done' : 'button' });
  } catch (e) { next(e); }
});
// The email link opens a page with a button, so mail scanners that follow
// links don't confirm anything.
pub.post('/w/confirm/:code', async (req, res, next) => {
  try {
    const db = sc(); if (!db) return unavailable(res);
    const x = await pending(db, req.params.code);
    if (!x) return inactive(res);
    if (x.stale) return page(res, x.w, { step: 'changed', status: 409 });
    if (!x.row.used_at) {
      const at = new Date().toISOString();
      const { data: saved, error } = await db.from('work_items').update({ confirmed_at: at, confirmed_name: x.row.name, confirmed_role: x.row.role, confirmed_domain: KIT.companyDomain(x.row.email) })
        .eq('id', x.w.id).eq('updated_at', x.w.updated_at).select('id').maybeSingle();
      if (error) throw error;
      if (!saved) return page(res, x.w, { step: 'changed', status: 409 });   // edited in the meantime
      const { error: e2 } = await db.from('work_confirmations').update({ used_at: at }).eq('id', x.row.id);
      if (e2) console.error('[work confirm]', e2.message);
    }
    page(res, x.w, { step: 'done' });
  } catch (e) { next(e); }
});
async function pending(db, code) {
  if (!/^[A-Za-z0-9_-]{20,40}$/.test(String(code || ''))) return null;
  const { data: row } = await db.from('work_confirmations').select('*').eq('code', code).maybeSingle();
  if (!row) return null;
  const w = await workBy(db, 'id', row.work_id);
  return w ? { row, w, stale: KIT.seenHash(w) !== row.seen } : null;
}

const byToken = (db, t) => (/^[0-9a-f]{24}$/.test(String(t || '')) ? workBy(db, 'confirm_token', t) : null);
pub.get('/w/:token', async (req, res, next) => {
  try {
    const db = sc(); if (!db) return unavailable(res);
    const w = await byToken(db, req.params.token);
    return w ? page(res, w, { seen: KIT.seenHash(w) }) : inactive(res);
  } catch (e) { next(e); }
});
pub.post('/w/:token', async (req, res, next) => {
  try {
    const db = sc(); if (!db) return unavailable(res);
    const w = await byToken(db, req.params.token);
    if (!w) return inactive(res);
    const values = { name: str(req.body.name, 80), role: str(req.body.role, 120), email: str(req.body.email, 254).toLowerCase() };
    const seen = KIT.seenHash(w);
    const again = (err, status = 400) => page(res, w, { values, err, status, seen });
    if (req.body.website) return page(res, w, { step: 'sent' });   // honeypot
    if (req.body.seen !== seen) return again('This work was edited while you had the page open. Please read it again before you confirm.', 409);
    if (!values.name) return again('Add your name.');
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(values.email)) return again('Add an email address so you can confirm it was you.');
    if (req.body.agree !== '1') return again('Tick the box to confirm this work is described correctly.');
    if (limited(req.ip)) return again('Too many tries from this connection. Please try again later.', 429);
    if (req.user && req.user.id === w.user_id) return again('This link is for your client. You can\'t confirm your own work.');
    // The owner's own address gets the normal answer and no email, so the form can't be used to look addresses up.
    const own = String((await mailer.emailOf(db, w.user_id)) || '').toLowerCase();
    if (own && own === values.email) return page(res, w, { step: 'sent' });
    const { count, error: ce } = await db.from('work_confirmations').select('id', { count: 'exact', head: true }).eq('work_id', w.id).gte('created_at', new Date(Date.now() - 86400000).toISOString());
    if (ce) throw ce;
    if (count >= 5) return again('This work has had several confirmations today. Please try again tomorrow.', 429);
    const code = crypto.randomBytes(18).toString('base64url');
    const { error } = await db.from('work_confirmations').insert({ work_id: w.id, code, name: values.name, role: values.role || null, email: values.email, seen });
    if (error) { console.error('[work confirm]', error.message); return again('That did not save. Please try again.', 500); }
    const sent = await mailer.send('work_confirm', values.email, values.name.split(' ')[0], { sb: db, template: { work: w.title, owner: w.owner, link: SITE() + '/w/confirm/' + code } });
    if (!sent) return again('The confirmation email could not be sent. Check the address, or try again later.', 502);
    page(res, w, { step: 'sent' });
  } catch (e) { next(e); }
});

module.exports = { workspace, pub };
