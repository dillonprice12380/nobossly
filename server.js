require('dotenv').config();
process.on('uncaughtException', (e) => { console.error('UNCAUGHT EXCEPTION:', e && e.stack || e); });
process.on('unhandledRejection', (e) => { console.error('UNHANDLED REJECTION:', e && e.stack || e); });
const path = require('path');
const express = require('express');
const cookieParser = require('cookie-parser');

const { attachUser, requireAuth, requireAdmin } = require('./src/middleware/auth');
const { serviceClient } = require('./src/supabase');
const { FLAGS } = require('./src/features');
const agent = require('./src/agent');

// NoBossly: the proof workspace (docs/proof-workspace.md).
//
//   /                   the public site, calculators and blog (src/routes/site.js)
//   /app                projects: goal, claims, tests, evidence, numbers, proof page (src/routes/app.js)
//   /proof/:slug, /t/   public proof pages and the testimonial form (src/routes/proof_public.js)
//   /l/:token           a channel's lead form (src/routes/leads_public.js)
//   /budget             the income log and payment connections (src/routes/budget.js, connect.js)
//   /app-data           counts from a member's own app database (src/routes/app_data.js)
//   /surveys, /s        the survey builder and public survey links
//   /account, auth      login, signup, password, account settings
//   /admin              admin tools

const app = express();
app.set('view engine', 'ejs');
// Number and project-type helpers every page can use, so a template never
// depends on its route remembering to pass them.
app.locals.P = require('./src/proof/numbers');
app.locals.K = require('./src/proof/kinds');
app.locals.KIT = require('./src/proof/kits');
app.locals.F = require('./src/features');
app.set('views', path.join(__dirname, 'views'));
app.set('trust proxy', 1);   // Hostinger sits in front; req.ip is the visitor

app.use((req, res, next) => {
  if (req.hostname === 'www.nobossly.com') return res.redirect(301, `https://nobossly.com${req.originalUrl}`);
  next();
});

// Webhooks read the raw body, so they come before the body parsers.
const billing = require('./src/routes/billing');
app.post('/billing/webhook', express.raw({ type: '*/*' }), billing.webhook);
app.post('/billing/paypal/webhook', express.raw({ type: '*/*' }), billing.paypalWebhook);
// Meta's callbacks for the Instagram connection: a member removed NoBossly in
// Instagram (deauthorize) or asked for their data to be deleted. Both delete
// the connection, its token and the numbers read from it.
const igForget = async (req) => {
  const ig = require('./src/connections/instagram');
  const p = ig.parseSignedRequest(req.body && req.body.signed_request);
  if (!p || !p.user_id) return null;
  let sc = null; try { sc = serviceClient(); } catch (_) { return null; }
  const { data } = await sc.from('channel_connections').select('id').eq('provider', 'instagram').eq('account_id', String(p.user_id));
  for (const c of data || []) await sc.rpc('channel_disconnect', { p_id: c.id });
  return String(p.user_id);
};
app.post('/webhooks/instagram/deauthorize', express.urlencoded({ extended: false }), (req, res, next) => igForget(req).then(() => res.json({ ok: true })).catch(next));
app.post('/webhooks/instagram/data-deletion', express.urlencoded({ extended: false }), (req, res, next) => igForget(req).then(uid => {
  if (!uid) return res.status(400).json({ error: 'invalid signed_request' });
  const code = require('crypto').createHash('sha256').update('ig-del:' + uid).digest('hex').slice(0, 16);
  res.json({ url: (process.env.SITE_URL || 'https://nobossly.com').replace(/\/$/, '') + '/webhooks/instagram/deletion-status?code=' + code, confirmation_code: code });
}).catch(next));
app.get('/webhooks/instagram/deletion-status', (req, res) => res.type('text/plain').send('NoBossly has deleted the Instagram connection, its access token and every number read from it. Confirmation code: ' + String(req.query.code || '').replace(/[^a-f0-9]/g, '').slice(0, 16)));
// The same two callbacks for Facebook Pages, signed with the Meta app's own
// secret. Meta sends the member's app-scoped id; each Page they connected is
// stored with it in meta.fb_user.
const fbForget = async (req) => {
  const ig = require('./src/connections/instagram');
  const p = ig.parseSignedRequest(req.body && req.body.signed_request, process.env.FACEBOOK_APP_SECRET);
  if (!p || !p.user_id) return null;
  let sc = null; try { sc = serviceClient(); } catch (_) { return null; }
  const { data } = await sc.from('channel_connections').select('id').eq('provider', 'facebook').eq('meta->>fb_user', String(p.user_id));
  for (const c of data || []) await sc.rpc('channel_disconnect', { p_id: c.id });
  return String(p.user_id);
};
app.post('/webhooks/facebook/deauthorize', express.urlencoded({ extended: false }), (req, res, next) => fbForget(req).then(() => res.json({ ok: true })).catch(next));
app.post('/webhooks/facebook/data-deletion', express.urlencoded({ extended: false }), (req, res, next) => fbForget(req).then(uid => {
  if (!uid) return res.status(400).json({ error: 'invalid signed_request' });
  const code = require('crypto').createHash('sha256').update('fb-del:' + uid).digest('hex').slice(0, 16);
  res.json({ url: (process.env.SITE_URL || 'https://nobossly.com').replace(/\/$/, '') + '/webhooks/facebook/deletion-status?code=' + code, confirmation_code: code });
}).catch(next));
app.get('/webhooks/facebook/deletion-status', (req, res) => res.type('text/plain').send('NoBossly has deleted the Facebook Page connection, its access token and every number read from it. Confirmation code: ' + String(req.query.code || '').replace(/[^a-f0-9]/g, '').slice(0, 16)));
// Threads' uninstall and delete callbacks, signed with the Threads app secret.
// Threads sends the member's Threads user id, which is the connection's account id.
const thForget = async (req) => {
  const ig = require('./src/connections/instagram');
  const p = ig.parseSignedRequest(req.body && req.body.signed_request, process.env.THREADS_APP_SECRET);
  if (!p || !p.user_id) return null;
  let sc = null; try { sc = serviceClient(); } catch (_) { return null; }
  const { data } = await sc.from('channel_connections').select('id').eq('provider', 'threads').eq('account_id', String(p.user_id));
  for (const c of data || []) await sc.rpc('channel_disconnect', { p_id: c.id });
  return String(p.user_id);
};
app.post('/webhooks/threads/uninstall', express.urlencoded({ extended: false }), (req, res, next) => thForget(req).then(() => res.json({ ok: true })).catch(next));
app.post('/webhooks/threads/delete', express.urlencoded({ extended: false }), (req, res, next) => thForget(req).then(uid => {
  if (!uid) return res.status(400).json({ error: 'invalid signed_request' });
  const code = require('crypto').createHash('sha256').update('th-del:' + uid).digest('hex').slice(0, 16);
  res.json({ url: (process.env.SITE_URL || 'https://nobossly.com').replace(/\/$/, '') + '/webhooks/threads/deletion-status?code=' + code, confirmation_code: code });
}).catch(next));
app.get('/webhooks/threads/deletion-status', (req, res) => res.type('text/plain').send('NoBossly has deleted the Threads connection, its access token and every number read from it. Confirmation code: ' + String(req.query.code || '').replace(/[^a-f0-9]/g, '').slice(0, 16)));

app.post('/webhooks/shopify', express.raw({ type: '*/*' }), (req, res, next) => require('./src/connections/shopify').webhook(req, res, { service: () => { try { return serviceClient(); } catch (_) { return null; } } }).catch(next));
// Connector syncs, started by the Supabase cron job (src/sync_runner.js).
app.post('/internal/run-syncs', (req, res, next) => require('./src/sync_runner').handler({ service: () => serviceClient() })(req, res).catch(next));

app.use(express.urlencoded({ extended: true, limit: '1mb' }));
app.use(express.json({ limit: '1mb' }));
app.use(cookieParser());

// Supabase can send a sign-in back to the site root instead of /auth/callback.
app.use((req, res, next) => {
  if (req.method !== 'GET' || req.path === '/auth/callback' || !req.cookies.pkce_verifier) return next();
  if (typeof req.query.code !== 'string' && typeof req.query.error !== 'string') return next();
  const qs = new URLSearchParams();
  for (const k of ['code', 'error', 'error_code', 'error_description']) if (typeof req.query[k] === 'string') qs.set(k, req.query[k]);
  return res.redirect('/auth/callback?' + qs.toString());
});

app.use((req, res, next) => {
  res.locals.currentPath = req.path;
  res.locals.canonicalUrl = 'https://nobossly.com' + (req.path.length > 1 ? req.path.replace(/\/+$/, '') : '');
  res.locals.flags = FLAGS;
  res.locals.pageGet = req.method === 'GET';
  res.locals.flashErr = typeof req.query.err === 'string' ? req.query.err.slice(0, 300) : null;
  res.locals.siteJsonLd = agent.siteJsonLd(req.path);
  next();
});

app.use(express.static(path.join(__dirname, 'public'), { etag: true, lastModified: true, maxAge: '5m' }));
// For AI agents (src/agent.js): robots.txt with Content-Signal, the MCP server
// at /mcp and its server card, and Markdown answers for Accept: text/markdown.
// Before attachUser, so none of it waits on a session lookup.
app.use(agent.router);
app.use(agent.negotiate);
app.use(attachUser);
app.use(require('./src/settings').attachSettings);
app.use(require('./src/premium').attach);

// First-time social sign-ups choose a username before anything else.
app.use((req, res, next) => {
  if (!req.user || !req.profile || !req.profile.needs_username) return next();
  const p = req.path;
  if (p === '/choose-username' || p === '/logout' || p.startsWith('/auth/') || ['/forgot', '/reset', '/reset/session'].includes(p)) return next();
  return res.redirect('/choose-username');
});

// Billing pages stay off while there is no paid plan (FLAGS.premium).
app.get(/^\/(checkout|upgrade)(\/.*)?$/, (req, res) => res.redirect(302, '/pricing'));
app.get(/^\/billing\/(?!webhook$|paypal\/webhook$).*$/, (req, res) => res.redirect(302, '/pricing'));
if (FLAGS.premium) app.use('/', billing.router);

app.use('/', require('./src/routes/auth'));
app.use('/app/channels', requireAuth, require('./src/routes/channel_connect'));
app.use('/app/requests', requireAuth, require('./src/routes/requests').ws);
app.use('/app', requireAuth, require('./src/routes/app'));
app.use('/', require('./src/routes/proof_public'));
app.use('/', require('./src/routes/leads_public'));
app.use('/', require('./src/routes/kits').pub);
app.use('/', require('./src/routes/requests').pub);
app.use('/', require('./src/routes/email_prefs'));
app.use('/account', requireAuth, require('./src/routes/account'));
app.use('/budget', requireAuth, require('./src/routes/budget'));
app.use('/app-data', requireAuth, require('./src/routes/app_data'));
app.use('/surveys', requireAuth, require('./src/routes/surveys').router);
app.use('/s', require('./src/routes/surveys').publicRouter);
app.use('/upload', requireAuth, require('./src/routes/uploads'));
app.use('/admin', requireAdmin, require('./src/routes/admin'));
app.use('/', require('./src/routes/site'));

app.get('/sitemap.xml', async (req, res, next) => {
  try {
    const site = require('./src/routes/site');
    const base = 'https://nobossly.com';
    let proofs = [], kits = [];
    try {
      const { data } = await serviceClient().from('projects').select('slug, updated_at').eq('proof_published', true).is('archived_at', null).limit(5000);
      proofs = data || [];
      const { data: ks } = await serviceClient().from('kits').select('kind, updated_at, projects!inner(slug, archived_at)').eq('published', true).is('projects.archived_at', null).limit(5000);
      kits = ks || [];
    } catch (_) { /* no service key or no table yet */ }
    const kinds = require('./src/proof/kinds').LIST.filter(k => k.key !== 'other');
    const urls = [
      { loc: base + '/', pri: '1.0' },
      ...['/how-it-works', '/for', '/proof-labels', '/pricing', '/calculators', '/blog', '/about', '/contact', '/what-we-dont-do', '/security', '/help', '/proof-example', '/media-kit-example', '/press-kit-example', '/landlords-and-lenders'].map(p => ({ loc: base + p, pri: '0.8' })),
      ...kinds.map(k => ({ loc: base + '/for/' + k.key, pri: '0.8' })),
      ...Object.keys(site.CALCS).map(k => ({ loc: base + '/calculators/' + k, pri: '0.7' })),
      ...site.posts().map(p => ({ loc: base + '/blog/' + p.slug, mod: p.updated, pri: '0.7' })),
      ...proofs.map(p => ({ loc: base + '/proof/' + p.slug, mod: p.updated_at, pri: '0.5' })),
      ...kits.map(k => ({ loc: base + '/' + k.kind + '-kit/' + k.projects.slug, mod: k.updated_at, pri: '0.5' })),
      { loc: base + '/terms', pri: '0.3' }, { loc: base + '/privacy', pri: '0.3' }
    ];
    res.type('application/xml').send('<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n'
      + urls.map(u => '<url><loc>' + u.loc + '</loc>' + (u.mod ? '<lastmod>' + new Date(u.mod).toISOString().slice(0, 10) + '</lastmod>' : '') + '<priority>' + u.pri + '</priority></url>').join('\n')
      + '\n</urlset>');
  } catch (e) { next(e); }
});

// Admin only: which settings are configured.
app.get('/debug', requireAdmin, (req, res) => {
  const mail = require('./src/mailer').status();
  res.json({
    node: process.version,
    supabase: { url: !!process.env.SUPABASE_URL, anon: !!process.env.SUPABASE_ANON_KEY, service: !!process.env.SUPABASE_SERVICE_ROLE_KEY },
    email: mail,
    connections: {
      gumroad: !!process.env.GUMROAD_CLIENT_ID, square: !!process.env.SQUARE_APP_ID, plaid: !!process.env.PLAID_CLIENT_ID,
      shopify_oauth: !!process.env.SHOPIFY_CLIENT_ID, stripe_app: !!process.env.STRIPE_APP_CLIENT_ID,
      supabase_oauth: !!process.env.SUPABASE_OAUTH_CLIENT_ID, google_oauth: !!process.env.GOOGLE_OAUTH_CLIENT_ID
    }
  });
});

app.use((req, res) => res.status(404).render('error', { title: 'Not found', message: 'Page not found.' }));
app.use((err, req, res, next) => {
  const ref = Math.random().toString(36).slice(2, 8).toUpperCase();
  console.error('[' + ref + ']', req.method, req.originalUrl, err);
  try {
    (req.sb || require('./src/supabase').anonClient()).rpc('log_app_error', {
      p_ref: ref, p_path: req.originalUrl, p_method: req.method,
      p_message: String((err && err.message) || err).slice(0, 2000), p_stack: String((err && err.stack) || '').slice(0, 8000)
    }).then(() => {}, () => {});
  } catch (_) { /* never let the logger throw */ }
  res.status(500).render('error', { title: 'Error', message: err.userMessage || 'Something went wrong. Please try again.', ref });
});

// ---------------------------------------------------------------- background
// Connector syncs: Stripe, Shopify, Gumroad, Square, affiliate networks, banks
// and app databases (src/sync_runner.js). A Supabase cron job calls
// /internal/run-syncs every 30 minutes; these two timers are the backup, one
// pass shortly after start and one every 30 minutes while the process lives.
const syncRunner = require('./src/sync_runner');
const syncPass = () => {
  let sc;
  try { sc = serviceClient(); } catch (_) { return; }
  syncRunner.runAll(sc).catch(e => console.error('[connector syncs]', e && e.message));
};
if (require.main === module) {
  setTimeout(syncPass, 60 * 1000);
  setInterval(syncPass, 30 * 60 * 1000);

  // Welcome-back and finish-signing-up emails (src/mailer.js).
  const mailer = require('./src/mailer');
  const sweepEmail = () => mailer.runSweep().then(
    r => { if (r && r.skipped) console.warn('[mailer] reminder sweep skipped: ' + r.skipped); else if (r && (r.resume || r.comeback)) console.log('re-engagement emails sent:', r); },
    e => console.error('email sweep', e && e.message));
  setTimeout(sweepEmail, 2 * 60 * 1000);
  setInterval(sweepEmail, 12 * 60 * 60 * 1000);

  const port = process.env.PORT || 3000;
  app.listen(port, () => console.log(`NoBossly running on port ${port}`));
}

module.exports = app;
