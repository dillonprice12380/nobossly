require('dotenv').config();
process.on('uncaughtException', (e) => { console.error('UNCAUGHT EXCEPTION:', e && e.stack || e); });
process.on('unhandledRejection', (e) => { console.error('UNHANDLED REJECTION:', e && e.stack || e); });
const path = require('path');
const express = require('express');
const cookieParser = require('cookie-parser');

const { attachUser, requireAuth, requireAdmin, requireFlag, requirePaid } = require('./src/middleware/auth');

const app = express();
app.set('view engine', 'ejs');
app.set('views', path.join(__dirname, 'views'));

// Canonical host redirect, kept first so it runs ahead of every other
// middleware and route.
app.use((req, res, next) => {
  if (req.hostname === 'www.nobossly.com') {
    return res.redirect(301, `https://nobossly.com${req.originalUrl}`);
  }
  next();
});

// Stripe posts the raw body; it must be read before the JSON parser below.
const billing = require('./src/routes/billing');
const workspaces = require('./src/workspaces'); // req.workspace and req.owner for pages with workspace rows
app.post('/billing/webhook', express.raw({ type: '*/*' }), billing.webhook);
// PayPal's signature also covers the exact bytes, so it needs the raw body too.
app.post('/billing/paypal/webhook', express.raw({ type: '*/*' }), billing.paypalWebhook);

// Shopify's privacy webhooks for "Connect Shopify" (src/connections/shopify.js), signed over the raw body.
app.post('/webhooks/shopify', express.raw({ type: '*/*' }), (req, res, next) => require('./src/connections/shopify').webhook(req, res, { service: () => { try { return serviceClient(); } catch (_) { return null; } } }).catch(next));
app.use(express.urlencoded({ extended: true }));
app.use(express.json());
app.use(cookieParser());

// Supabase sends a sign-in back to its Site URL instead of /auth/callback when
// the callback isn't on its redirect allow-list. Forward that code to the real
// callback rather than silently dropping the member on the homepage.
app.use((req, res, next) => {
  if (req.method !== 'GET' || req.path === '/auth/callback' || !req.cookies.pkce_verifier) return next();
  if (typeof req.query.code !== 'string' && typeof req.query.error !== 'string') return next();
  const qs = new URLSearchParams();
  for (const k of ['code', 'error', 'error_code', 'error_description']) {
    if (typeof req.query[k] === 'string') qs.set(k, req.query[k]);
  }
  return res.redirect('/auth/callback?' + qs.toString());
});

const CANONICAL_HOST = 'https://nobossly.com';
const CANONICAL_KEEP = ['page'];
app.use((req, res, next) => {
  res.locals.currentPath = req.path;
  const clean = req.path.length > 1 ? (req.path.replace(/\/+$/, '') || '/') : '/';
  const keep = new URLSearchParams();
  for (const k of CANONICAL_KEEP) {
    const v = req.query[k];
    if (typeof v === 'string' && /^[0-9]+$/.test(v) && v !== '1') keep.set(k, v);
  }
  const qs = keep.toString();
  res.locals.canonicalUrl = CANONICAL_HOST + clean + (qs ? '?' + qs : '');
  next();
});

// Feature flags, for every view: `<% if (flags.ladder) { %>`.
const { FLAGS } = require('./src/features');
app.use((req, res, next) => { res.locals.flags = FLAGS; next(); });
// Formatted worksheet text (canvas boxes), cleaned again whenever it is shown.
app.locals.richHtml = require('./src/workspace/richtext').clean;
// `?err=` from any redirect is shown by the shared header, unless the page
// prints its own `err`.
app.use((req, res, next) => {
  res.locals.flashErr = typeof req.query.err === 'string' ? req.query.err.slice(0, 300) : null;
  next();
});

// Turbo Drive submits forms over fetch and expects the redirect that follows to
// be a 303, so the browser re-requests the destination as a GET. Express sends
// 302 by default; upgrade non-GET redirects centrally rather than editing every
// route. Explicit res.redirect(status, url) calls are left alone.
app.use((req, res, next) => {
  if (req.method === 'GET' || req.method === 'HEAD') return next();
  const redirect = res.redirect.bind(res);
  res.redirect = function (...args) {
    if (args.length === 1 && typeof args[0] === 'string') return redirect(303, args[0]);
    return redirect(...args);
  };
  next();
});

app.use(express.static(path.join(__dirname, 'public'), { etag: true, lastModified: true, cacheControl: true, maxAge: '5m' }));
app.use(require('./src/middleware/ogPrerender')); // crawler OG tags for /blog/:slug + /guides/:slug — must precede route handlers
app.use(attachUser);
app.use(require('./src/settings').attachSettings);
app.use(require('./src/affiliates').attach); // live affiliate picks for any view
app.use(require('./src/premium').attach);    // isPremium + the tool list for any view

// First-time social (Google/LinkedIn/GitHub) sign-ups must choose a username
// before using the rest of the app. Skip the chooser itself, auth, and logout.
app.use((req, res, next) => {
  if (!req.user || !req.profile || !req.profile.needs_username) return next();
  const p = req.path;
  if (p === '/choose-username' || p === '/logout' || p === '/debug' || p.startsWith('/auth/')) return next();
  if (p === '/forgot' || p === '/reset' || p === '/reset/session') return next();
  return res.redirect('/choose-username');
});

// Pages from before NoBossly went free and dropped the AI features. Their URLs
// are still in sent emails, bookmarks and search results, so send them
// somewhere useful instead of a 404.
const RETIRED = [
  // Premium is off (FLAGS.premium). Pricing and billing pages go to the
  // dashboard; the two webhooks above are untouched so Stripe and PayPal
  // keep getting a 2xx.
  ...(FLAGS.premium ? [[/^\/(checkout|upgrade)(\/.*)?$/, '/pricing']]
    : [[/^\/(checkout|upgrade|pricing)(\/.*)?$/, '/dashboard'],
       [/^\/billing\/(?!webhook$|paypal\/webhook$).*$/, '/dashboard']]),
  [/^\/questionnaire(\/.*)?$/, '/choose-path'],
  [/^\/(compass|ideas|blueprint|coach|weekly-plan)(\/.*)?$/, '/dashboard']
];
app.get(RETIRED.map(r => r[0]), (req, res) => {
  const hit = RETIRED.find(r => r[0].test(req.path));
  // 302 for what a flag hides, so turning the flag back on is not fighting
  // browsers that cached a permanent redirect.
  res.redirect(/^\/(pricing|billing|checkout|upgrade)/.test(req.path) ? 302 : 301, hit[1]);
});

app.use('/', require('./src/routes/auth'));
if (FLAGS.premium) app.use('/', billing.router); // /pricing + /billing/* (Premium checkout)
app.use('/tools', requireAuth, require('./src/routes/tools')); // the five tools — free while FLAGS.premium is off
app.get('/proof/:username', require('./src/routes/tools').publicProof); // a member's public Proof Page
// Onboarding: pick a path, land straight in the product. Replaces the old
// AI-driven questionnaire + Compass.
app.use('/choose-path', requireAuth, workspaces.attach, require('./src/routes/choose_path'));
app.use('/dashboard', requireAuth, workspaces.attach, require('./src/routes/dashboard'));
app.use('/tasks', requireAuth, require('./src/routes/tasks'));
// The quest board and the trophy case. Both answer to their old names too:
// /challenges and /milestones are in the wild — in notifications already sent,
// in anything anyone bookmarked — and they are mounted rather than redirected
// so that a POST to an old URL still works instead of silently becoming a GET.
app.use('/quests', requireAuth, require('./src/routes/challenges'));
app.use('/challenges', requireAuth, require('./src/routes/challenges'));   // former name
app.use('/feed', requireAuth, require('./src/routes/feed')); // the social feed: member posts and shared results
app.use('/exchange', requireAuth, requireFlag('helpBoard'), require('./src/routes/exchange')); // help & exchange board
app.use('/community/coworking', require('./src/routes/coworking')); // co-working sessions (members only)
app.use('/community', require('./src/routes/community'));
app.use('/reviews', requireAuth, require('./src/routes/reviews')); // peer review queue — the on-platform route to "Get 3 Feedback Sessions"
app.use('/wins', require('./src/routes/wins')); // public wins wall + member submissions + admin review
app.use('/trophies', requireAuth, require('./src/routes/milestones'));
app.use('/milestones', requireAuth, require('./src/routes/milestones'));   // former name
app.use('/collaborations', requireAuth, require('./src/routes/collaborations'));
app.use('/messages', requireAuth, require('./src/routes/messages'));
app.use('/notifications', requireAuth, require('./src/routes/notifications'));
app.use('/members', requireAuth, require('./src/routes/members'));
app.use('/account', requireAuth, require('./src/routes/account'));
app.use('/budget', requireAuth, require('./src/routes/budget'));
app.use('/app-data', requireAuth, require('./src/routes/app_data')); // a member's own app database: user counts (src/app_data)
app.use('/programs', requireFlag('marketplace'), require('./src/routes/programs')); // the marketplace: browse and listing pages are public
app.use('/learn', requireAuth, requireFlag('marketplace'), require('./src/routes/learn')); // taking a course
app.use('/providers', requireFlag('marketplace'), require('./src/routes/providers')); // for people who run programs or teach
app.use('/shared', require('./src/routes/shared_link')); // a worksheet opened from an emailed link — no account needed
app.use('/news', requireAuth, require('./src/routes/news')); // headlines for the member's path (supabase/functions/path-news)
app.use('/workspace', requireAuth, workspaces.attach, require('./src/routes/workspace')); // planning worksheets, goals, milestones — ordered per path
app.use('/workspace', requireAuth, require('./src/routes/boards'));  // req.workspace is attached by the line above // boards, calendar, metrics, checklists (path dashboards)
app.use('/surveys', requireAuth, workspaces.attach, require('./src/routes/surveys').router); // survey maker: build, share, results, CSV
app.use('/s', require('./src/routes/surveys').publicRouter);              // public survey links — anyone, no account
app.use('/groups', requireAuth, require('./src/routes/groups')); // public, private and hidden groups; cohorts, assignments, submissions
app.use('/orgs', requireAuth, requireFlag('orgs'), require('./src/routes/org_listings')); // a provider's programs, courses, applicants and lessons
app.use('/orgs', requireAuth, requireFlag('orgs'), require('./src/routes/orgs')); // accelerator programs and their cohorts
app.use('/', require('./src/routes/social')); // reports, blocks, follows, friends
app.use('/', require('./src/routes/affiliates')); // /go/:key click-through, /toolkit, /affiliate-disclosure
app.use('/upload', requireAuth, require('./src/routes/uploads'));
app.get('/profile', requireAuth, (req, res) => res.redirect('/members/' + req.profile.username));
app.use('/admin/sounds', requireAdmin, require('./src/routes/admin_sounds')); // game soundbite uploads — before /admin so its own routes win
app.use('/admin', requireAdmin, require('./src/routes/admin'));

app.use('/paths', require('./src/routes/paths_public')); // public path landing pages — before the CMS catch-all
app.use('/', require('./src/routes/publiccms'));

app.get('/', (req, res) => {
  if (res.locals.user) return res.redirect('/dashboard');
  const home = require('./src/home');
  res.render('home', {
    title: 'Build Your Way Out of the 9 to 5', bodyTheme: 'theme-dark', paths: require('./src/paths').MARKETED,
    previews: home.previews(), wordsFor: require('./src/path_pages').wordsFor, faq: home.FAQ, structuredData: home.structuredData(), canonicalUrl: home.SITE + '/',
    metaDescription: 'NoBossly is a free workspace and community for people building a business around a job: a dashboard for your kind of business, your money and tax set-aside in one place, and Q&A and co-working with people doing the same.'
  });
});

app.get('/robots.txt', (req, res) => {
  res.type('text/plain').send('User-agent: *\nAllow: /\nDisallow: /admin\nDisallow: /dashboard\nDisallow: /tasks\nDisallow: /messages\nDisallow: /go/\nSitemap: https://nobossly.com/sitemap.xml\n');
});

app.get('/sitemap.xml', async (req, res, next) => {
  try {
    const { anonClient } = require('./src/supabase');
    const sb = anonClient();
    const [{ data: posts }, { data: pages }, { data: threads }, { data: guides }, { data: listings }] = await Promise.all([
      sb.from('cms_contents').select('slug, updated_at').eq('type', 'blog').eq('status', 'published').limit(500),
      sb.from('cms_contents').select('slug, updated_at').in('type', ['page', 'custom']).eq('status', 'published').limit(200),
      sb.from('forum_threads').select('id, updated_at').order('created_at', { ascending: false }).limit(1000),
      sb.from('cms_guides').select('slug, updated_at').eq('status', 'published').limit(500),
      // Published programs and courses (an empty list before their migration).
      FLAGS.marketplace ? sb.rpc('marketplace_listings').then(r => r, () => ({ data: [] })) : Promise.resolve({ data: [] })
    ]);
    const base = 'https://nobossly.com';
    const urls = [
      { loc: base + '/', pri: '1.0' },
      { loc: base + '/community', pri: '0.8' },
      { loc: base + '/blog', pri: '0.8' },
      // The path landing pages are the main organic entry points — someone
      // searching "how to start a bookkeeping business" should land on the
      // local service page, not the generic homepage.
      { loc: base + '/paths', pri: '0.9' },
      ...require('./src/paths').MARKETED.map(p => ({ loc: base + '/paths/' + p.slug, pri: '0.9' })),
      { loc: base + '/guides', pri: '0.8' },
      { loc: base + '/locations', pri: '0.8' },
      { loc: base + '/wins', pri: '0.7' },
      { loc: base + '/help', pri: '0.6' },
      ...(FLAGS.marketplace ? [{ loc: base + '/programs', pri: '0.8' }, { loc: base + '/providers', pri: '0.6' }] : []),
      ...(listings || []).map(l => ({ loc: base + '/programs/' + l.slug, mod: l.created_at, pri: '0.7' })),
      ...(FLAGS.premium ? [{ loc: base + '/pricing', pri: '0.6' }] : []),
      ...(pages || []).map(p => ({ loc: base + '/' + p.slug, mod: p.updated_at, pri: '0.5' })),
      ...(posts || []).map(p => ({ loc: base + '/blog/' + p.slug, mod: p.updated_at, pri: '0.7' })),
      ...(guides || []).map(g => ({ loc: base + '/guides/' + g.slug, mod: g.updated_at, pri: '0.7' })),
      ...(threads || []).map(t => ({ loc: base + '/community/t/' + t.id, mod: t.updated_at, pri: '0.6' }))
    ];
    const xml = '<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n'
      + urls.map(u => '<url><loc>' + u.loc + '</loc>' + (u.mod ? '<lastmod>' + new Date(u.mod).toISOString().slice(0, 10) + '</lastmod>' : '') + '<priority>' + u.pri + '</priority></url>').join('\n')
      + '\n</urlset>';
    res.type('application/xml').send(xml);
  } catch (e) { next(e); }
});

// Admin-only: this reports which secrets are configured.
app.get('/debug', requireAdmin, async (req, res) => {
  const steps = [];
  const log = m => { steps.push(m); console.log('DEBUG:', m); };
  try {
    log('node ' + process.version);
    log('env SUPABASE_URL set: ' + !!process.env.SUPABASE_URL + ', ANON set: ' + !!process.env.SUPABASE_ANON_KEY);
    // Email: both keys are needed — Resend to send at all, the service role to
    // log sends and run the reminder sweep.
    const mail = require('./src/mailer').status();
    log('email RESEND_API_KEY set: ' + mail.resendKey + ', SUPABASE_SERVICE_ROLE_KEY set: ' + mail.serviceRoleKey);
    log('email from: ' + mail.from + ', links point at: ' + mail.site);
    log('email last reminder sweep: ' + (mail.lastSweep ? JSON.stringify(mail.lastSweep) : 'not run yet (first run is 2 minutes after start, then every 12 hours)'));
    if (mail.serviceRoleKey) {
      try {
        const { serviceClient } = require('./src/supabase');
        const { data: last, count } = await serviceClient().from('email_log')
          .select('email_type, status, created_at', { count: 'exact' }).order('created_at', { ascending: false }).limit(1);
        log('email_log: ' + (count || 0) + ' rows' + (last && last[0] ? ', latest ' + last[0].email_type + ' ' + last[0].status + ' at ' + last[0].created_at : ''));
      } catch (e) { log('email_log read FAILED: ' + (e && e.message)); }
    }
    log('env STRIPE_SECRET_KEY set: ' + !!process.env.STRIPE_SECRET_KEY + ', STRIPE_WEBHOOK_SECRET set: ' + !!process.env.STRIPE_WEBHOOK_SECRET);
    const { createClient } = require('@supabase/supabase-js');
    log('supabase-js loaded v' + require('@supabase/supabase-js/package.json').version);
    const sb = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_ANON_KEY, { auth: { persistSession: false, autoRefreshToken: false } });
    log('createClient OK');
    try {
      const r = await fetch(process.env.SUPABASE_URL + '/auth/v1/health', { headers: { apikey: process.env.SUPABASE_ANON_KEY }, signal: AbortSignal.timeout(8000) });
      log('raw fetch health: HTTP ' + r.status);
    } catch (e) { log('raw fetch FAILED: ' + (e && e.message) + ' cause: ' + (e && e.cause && e.cause.message)); }
    try {
      const { data, error } = await sb.auth.getUser('not-a-real-token');
      log('auth.getUser returned, error: ' + (error ? error.message : 'none'));
    } catch (e) { log('auth.getUser THREW: ' + (e && e.message)); }
    res.json({ ok: true, steps });
  } catch (e) {
    log('FATAL in debug: ' + (e && e.stack || e));
    res.status(500).json({ ok: false, steps });
  }
});

// Task deadline reminders: sweep every 10 minutes. Runs with the service key:
// process_task_reminders() is no longer callable by anon or signed-in members
// (migrations/2026-11-01_lock_down_all_function_grants.sql).
const { anonClient, serviceClient } = require('./src/supabase');
let warnedNoReminders = false;
setInterval(() => {
  let sc;
  try { sc = serviceClient(); }
  catch (_) {
    if (!warnedNoReminders) { warnedNoReminders = true; console.warn('[reminders] SUPABASE_SERVICE_ROLE_KEY unset — task reminders are off.'); }
    return;
  }
  sc.rpc('process_task_reminders').then(
    r => { if (r.data) console.log('task reminders sent:', r.data); },
    () => {}
  );
}, 10 * 60 * 1000);

// Weekly check-in threads in groups: Mondays and Fridays from 09:00 New York
// time (src/checkins.js). Idempotent in the database, so a 15-minute timer is fine.
const checkins = require('./src/checkins');
setInterval(() => {
  let sc;
  try { sc = serviceClient(); } catch (_) { return; }
  checkins.run(sc).catch(e => console.error('[checkins]', e && e.message));
}, 15 * 60 * 1000);

// The weekly news digest: Monday mornings, New York time (src/digest.js).
// Idempotent per member, so a 30-minute timer is fine.
const digest = require('./src/digest');
setInterval(() => {
  let sc;
  try { sc = serviceClient(); } catch (_) { return; }
  digest.run(sc).then(r => { if (r && r.sent) console.log('weekly digest sent:', r); }, e => console.error('[digest]', e && e.message));
}, 30 * 60 * 1000);

// Stripe → income log (src/stripe_sync.js): each connection is synced when it
// has not been for six hours; the timer only checks every 30 minutes.
const stripeSync = require('./src/stripe_sync');
setInterval(() => {
  let sc;
  try { sc = serviceClient(); } catch (_) { return; }
  stripeSync.runAll(sc).then(r => { if (r && r.imported) console.log('stripe sync:', r); }, e => console.error('[stripe sync]', e && e.message));
}, 30 * 60 * 1000);

// Shopify, Gumroad, Square and banks (src/connections): each synced when it has
// not been for six hours; the timer only checks every 30 minutes.
const connections = require('./src/connections');
setInterval(() => {
  let sc;
  try { sc = serviceClient(); } catch (_) { return; }
  connections.runAll(sc).then(r => { if (r && (r.imported || r.bankAdded)) console.log('connections sync:', r); }, e => console.error('[connections]', e && e.message));
}, 30 * 60 * 1000);

// Members' app databases (src/app_data): counted when not for six hours.
const appData = require('./src/app_data');
setInterval(() => {
  let sc;
  try { sc = serviceClient(); } catch (_) { return; }
  appData.runAll(sc).then(r => { if (r && r.synced) console.log('app data:', r); }, e => console.error('[app data]', e && e.message));
}, 30 * 60 * 1000);

// Co-working reminders, about an hour before each session (src/coworking.js).
const coworking = require('./src/coworking');
setInterval(() => {
  let sc;
  try { sc = serviceClient(); } catch (_) { return; }
  coworking.remind(sc).then(r => { if (r && r.reminded) console.log('co-working reminders:', r); }, e => console.error('[coworking]', e && e.message));
}, 10 * 60 * 1000);

// Re-engagement email sweep: finish-your-questionnaire and come-back nudges.
const mailer = require('./src/mailer');
const sweepEmail = () => mailer.runSweep().then(
  r => {
    if (r && r.skipped) console.warn('[mailer] reminder sweep skipped: ' + r.skipped);
    else if (r && (r.resume || r.comeback)) console.log('re-engagement emails sent:', r);
  },
  e => console.error('email sweep', e && e.message)
);
setTimeout(sweepEmail, 2 * 60 * 1000);
setInterval(sweepEmail, 12 * 60 * 60 * 1000);

app.use((req, res) => res.status(404).render('error', { title: 'Not found', message: 'Page not found.' }));
app.use((err, req, res, next) => {
  const ref = Math.random().toString(36).slice(2, 8).toUpperCase();
  console.error('[' + ref + ']', req.method, req.originalUrl, err);
  try {
    (req.sb || require('./src/supabase').anonClient())
      .rpc('log_app_error', {
        p_ref: ref, p_path: req.originalUrl, p_method: req.method,
        p_message: String((err && err.message) || err).slice(0, 2000),
        p_stack: String((err && err.stack) || '').slice(0, 8000)
      }).then(() => {}, () => {});
  } catch (_) { /* never let the logger throw */ }
  res.status(500).render('error', {
    title: 'Error',
    message: err.userMessage || 'Something went wrong. Please try again.',
    ref
  });
});

const port = process.env.PORT || 3000;
app.listen(port, () => console.log(`NoBossly running on port ${port}`));
