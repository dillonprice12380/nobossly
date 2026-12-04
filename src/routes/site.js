// The public site: home, how it works, who it's for, proof labels, pricing,
// about, what we don't do, security, help, calculators, the blog, legal
// pages, the example proof page, the coaching referral link and redirects
// for pages that no longer exist.

const express = require('express');
const fs = require('fs');
const path = require('path');
const sanitizeHtml = require('sanitize-html');
const { marked } = require('marked');
const K = require('../proof/kinds');
const P = require('../proof/numbers');
const page = require('../proof/page');
const { anonClient } = require('../supabase');

const router = express.Router();
const SITE = () => (process.env.SITE_URL || 'https://nobossly.com').replace(/\/$/, '');
const canon = p => SITE() + p;

function render(res, view, title, metaDescription, extra = {}) {
  res.render(view, Object.assign({ title, metaDescription, canonicalUrl: canon(res.req.path === '/' ? '' : res.req.path), K, P }, extra));
}

router.get('/', (req, res) => {
  if (req.user && !req.query.home) return res.redirect('/app');
  render(res, 'site/home', 'NoBossly', 'NoBossly is a free proof workspace for founders, creators, freelancers and local businesses. Test what matters, log what customers say, connect your real numbers and share one page that shows it working.', { bare: true });
});
router.get('/how-it-works', (req, res) => render(res, 'site/how', 'How it works', 'Projects, claims and tests, evidence and testimonials, connected numbers, channel tests, leads and a proof page where every number is labeled by where it came from.', { bare: true }));
router.get('/for', (req, res) => render(res, 'site/for_index', 'Who it\'s for', 'NoBossly works for startups, content creators, freelancers, local businesses, online stores and publishers. Each starts with the numbers that matter for that kind of business.', { bare: true }));
// Background loops for the top of a builder-type page (silent, decorative).
// Big screens get the full-quality file; phones, tablets and data-saver
// visitors get the light copy of the same loop. `beats` are the cut times and
// `glints` the light sweeps in the loop (seconds), which the hero text follows.
const FOR_BG = {
  startup: {
    large: 'https://pub-95ede4ca0cce4b26aa322170b1a5b9f1.r2.dev/Video%20Clips/NoBossly%20startup%20background%20loop.mp4',
    small: '/video/for-startup.mp4?v=1',
    poster: '/video/for-startup.jpg?v=1',
    beats: [4, 8.5, 11, 14, 18, 21],
    glints: [1.2, 9.1, 19.2]
  },
  creator: {
    large: 'https://pub-95ede4ca0cce4b26aa322170b1a5b9f1.r2.dev/Video%20Clips/NoBossly%20creator%20background%20loop.mp4',
    small: '/video/for-creator.mp4?v=1',
    poster: '/video/for-creator.jpg?v=1',
    beats: [4.5, 9, 13, 16, 19.5],
    glints: [1.4, 10, 17]
  },
  freelance: {
    large: 'https://pub-95ede4ca0cce4b26aa322170b1a5b9f1.r2.dev/Video%20Clips/NoBossly%20freelance%20background%20loop.mp4',
    small: '/video/for-freelance.mp4?v=1',
    poster: '/video/for-freelance.jpg?v=1',
    beats: [4.5, 9, 12.5, 15.5, 19],
    glints: [1.4, 9.6, 19.6]
  },
  local: {
    large: '/video/for-local-1080.mp4?v=1',
    small: '/video/for-local.mp4?v=1',
    poster: '/video/for-local.jpg?v=1',
    beats: [4.5, 9, 12.5, 15.5, 19],
    glints: [1.4, 9.6, 19.6]
  },
  ecommerce: {
    large: 'https://pub-95ede4ca0cce4b26aa322170b1a5b9f1.r2.dev/Video%20Clips/NoBossly%20online%20store%20background%20loop.mp4',
    small: '/video/for-ecommerce.mp4?v=1',
    poster: '/video/for-ecommerce.jpg?v=1',
    beats: [4.5, 9, 12.5, 15.5, 19],
    glints: [1.4, 9.6, 19.6]
  },
  publisher: {
    large: 'https://pub-95ede4ca0cce4b26aa322170b1a5b9f1.r2.dev/Video%20Clips/NoBossly%20publisher%20background%20loop.mp4',
    small: '/video/for-publisher.mp4?v=1',
    poster: '/video/for-publisher.jpg?v=1',
    beats: [4.5, 9, 12.5, 15.5, 19],
    glints: [1.4, 9.6, 19.6]
  }
};
// How each builder type reads in a title ("NoBossly for local businesses").
const FOR_PLURAL = { startup: 'startups and apps', creator: 'content creators', freelance: 'freelancers and service businesses',
  local: 'local businesses', ecommerce: 'online stores and products', publisher: 'publishers and affiliates' };
router.get('/for/:kind', (req, res, next) => {
  if (!K.isKind(req.params.kind) || req.params.kind === 'other') return next();
  const k = K.get(req.params.kind);
  const who = FOR_PLURAL[k.key] || k.label.toLowerCase();
  render(res, 'site/for_kind', 'NoBossly for ' + who, 'A free proof workspace for ' + who + ': the numbers to track, the connections to use and a proof page for ' + k.proofFor + '.', { bare: true, k, copy: FOR[k.key], bg: FOR_BG[k.key] || null });
});
router.get('/proof-labels', (req, res) => render(res, 'site/labels', 'Proof labels', 'Every number and quote on NoBossly is labeled verified, imported, attested or self-reported, so readers know what they are looking at.', { bare: true }));
router.get('/pricing', (req, res) => render(res, 'site/pricing', 'Pricing', 'NoBossly is free. A paid plan for extras will come later, and anything free today stays free.', { bare: true }));
router.get('/about', (req, res) => render(res, 'site/about', 'About', 'Why NoBossly exists and who builds it.', { bare: true }));
router.get('/what-we-dont-do', (req, res) => render(res, 'site/dont', 'What we don\'t do', 'NoBossly is a tool. It does not teach, coach, run courses or host a community.', { bare: true }));
router.get('/security', (req, res) => render(res, 'site/security', 'Security', 'How NoBossly connects to your accounts read-only, stores keys encrypted, and keeps each member\'s data private.', { bare: true }));
router.get('/help', (req, res) => render(res, 'site/help', 'Help', 'Answers about accounts, projects, connections, proof pages and deleting your data.', { bare: true }));

// The example proof page: made-up data, clearly marked.
router.get('/proof-example', (req, res) => {
  const now = new Date();
  const rows = [];
  const months = P.monthsBack(now, 12);
  const base = [1180, 1340, 1420, 1610, 1890, 2050, 2240, 2380, 2610, 2840, 3120, 1760];
  months.forEach((mk, i) => {
    rows.push({ amount: Math.round(base[i] * .82), entry_date: mk + '-08', external_id: 'square:ex' + i });
    rows.push({ amount: Math.round(base[i] * .18), entry_date: mk + '-20', origin: i % 3 ? null : 'csv' });
  });
  const created = new Date(now.getTime() - 400 * 86400000).toISOString();
  const data = {
    project: { name: 'Northside Lunch Co.', kind: 'local', slug: 'example', goal_monthly: 4500, goal_label: 'Replace my paycheck', created_at: created, proof_settings: { income_exact: true, headline: 'Sourdough sandwiches and lunch boxes for offices in Springfield', contact_url: '/signup', contact_label: 'Make a page like this' } },
    owner: { display_name: 'Ana (example)' },
    incomeRows: rows,
    metrics: [{ id: 'm1', label: 'Office accounts', unit: 'number' }, { id: 'm2', label: 'Repeat customers', unit: 'percent' }, { id: 'm3', label: 'Weekly orders', unit: 'number', source: 'app_tracker' }],
    values: [
      ...[4, 6, 7, 9, 11, 12].map((v, i) => ({ metric_id: 'm1', day: months[6 + i] + '-01', value: v })),
      ...[22, 27, 31, 35, 38].map((v, i) => ({ metric_id: 'm2', day: months[7 + i] + '-01', value: v }))
    ],
    tracked: { m3: [61, 70, 84, 92, 101, 118].map((v, i) => ({ metric_id: 'm3', day: months[6 + i] + '-01', value: v })) },
    claims: [{ status: 'supported' }, { status: 'supported' }, { status: 'refuted' }, { status: 'testing' }, { status: 'untested' }],
    experiments: [
      { status: 'done', outcome: 'supported', title: 'Flyers at 20 offices', learned: 'Four offices ordered within two weeks. Office managers decide, not employees.', finished_at: now.toISOString() },
      { status: 'done', outcome: 'refuted', title: 'Breakfast boxes at $12', learned: 'Nobody reordered. Lunch is the business; breakfast is not.', finished_at: now.toISOString() },
      { status: 'running', title: 'Friday catering add-on' }
    ],
    testimonials: [
      { source: 'form', author_name: 'Priya S.', author_context: 'Office manager, Lantern Dental', relationship: 'paid_customer', quote: 'We order every Thursday now. Delivery is on time and the team stopped arguing about where to eat.', result: 'Weekly order for 14 people', consent_public: true, displayed: true, email_confirmed_at: now.toISOString(), created_at: now.toISOString() },
      { source: 'form', author_name: 'Marcus T.', author_context: 'Studio 9 Architects', relationship: 'paid_customer', quote: 'Easy to order, easy to pay, and the sandwiches are better than the place downstairs.', consent_public: true, displayed: true, email_confirmed_at: now.toISOString(), created_at: now.toISOString() },
      { source: 'self', author_name: 'Jo', relationship: 'friend_family', quote: 'I have tasted every recipe she tested. The turkey pesto is the one.', consent_public: true, displayed: true, created_at: now.toISOString() },
      { source: 'form', author_name: 'Hidden', relationship: 'client', quote: 'Not shown on the page, but still counted.', consent_public: true, displayed: false, email_confirmed_at: now.toISOString(), created_at: now.toISOString() }
    ],
    connections: { pay: [{ provider: 'square', status: 'active', created_at: created, last_synced_at: now.toISOString() }], data: [] }
  };
  const m = page.build(data, { now });
  m.example = true;
  render(res, 'proof/page', 'Example proof page', 'An example NoBossly proof page with made-up data.', { bare: true, m, noindex: true });
});

// --------------------------------------------------------------- calculators
const CALCS = {
  'quit-number': { title: 'Quit-your-job number', blurb: 'The monthly income your own work needs to bring in to replace your paycheck.' },
  'freelance-rate': { title: 'Freelance rate', blurb: 'The hourly rate that reaches your income target after time off, costs and taxes.' },
  'tax-set-aside': { title: 'Tax set-aside', blurb: 'How much of each payment to put aside for taxes, at the rate you choose.' },
  'break-even': { title: 'Break-even', blurb: 'How many sales a month cover your costs.' },
  'customer-cost': { title: 'Cost per customer and lifetime value', blurb: 'What a customer costs you to win, and what they are worth over time.' }
};
router.get('/calculators', (req, res) => render(res, 'site/calculators', 'Free calculators', 'Free calculators for people building their own income: quit-your-job number, freelance rate, tax set-aside, break-even and cost per customer. No signup.', { bare: true, CALCS }));
router.get('/calculators/:key', (req, res, next) => {
  const c = CALCS[req.params.key];
  if (!c) return next();
  render(res, 'site/calculator', c.title + ' calculator', c.blurb + ' Free, no signup.', { c, key: req.params.key, CALCS });
});

// --------------------------------------------------------------------- blog
const BLOG_DIR = path.join(__dirname, '..', '..', 'content', 'blog');
let cache = null;
function posts() {
  if (cache && process.env.NODE_ENV === 'production') return cache;
  const list = [];
  for (const f of fs.existsSync(BLOG_DIR) ? fs.readdirSync(BLOG_DIR) : []) {
    if (!f.endsWith('.md')) continue;
    const raw = fs.readFileSync(path.join(BLOG_DIR, f), 'utf8');
    const m = /^---\n([\s\S]*?)\n---\n([\s\S]*)$/.exec(raw);
    if (!m) continue;
    const meta = {};
    m[1].split('\n').forEach(line => { const i = line.indexOf(':'); if (i > 0) meta[line.slice(0, i).trim()] = line.slice(i + 1).trim().replace(/^"|"$/g, ''); });
    if (meta.draft === 'true') continue;
    list.push({ slug: f.replace(/\.md$/, ''), title: meta.title, description: meta.description, date: meta.date, html: marked.parse(m[2]) });
  }
  list.sort((a, b) => String(b.date).localeCompare(String(a.date)) || a.title.localeCompare(b.title));
  cache = list;
  return list;
}
router.get('/blog', (req, res) => render(res, 'site/blog', 'Blog', 'Notes on proof, verified numbers and building your own income, from the people who make NoBossly.', { posts: posts(), narrow: true }));
router.get('/blog/:slug', (req, res) => {
  const post = posts().find(p => p.slug === req.params.slug);
  if (!post) return res.redirect(301, '/blog');   // old posts from the previous site
  render(res, 'site/post', post.title, post.description, { post, more: posts().filter(p => p.slug !== post.slug).slice(0, 3), narrow: true });
});
router.get('/blog.rss', (req, res) => {
  const esc = s => String(s || '').replace(/[<>&"]/g, c => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;' }[c]));
  const items = posts().map(p => `<item><title>${esc(p.title)}</title><link>${SITE()}/blog/${p.slug}</link><guid>${SITE()}/blog/${p.slug}</guid><pubDate>${new Date(p.date + 'T12:00:00Z').toUTCString()}</pubDate><description>${esc(p.description)}</description></item>`).join('');
  res.type('application/rss+xml').send(`<?xml version="1.0" encoding="UTF-8"?><rss version="2.0"><channel><title>NoBossly blog</title><link>${SITE()}/blog</link><description>Notes on proof and building your own income.</description>${items}</channel></rss>`);
});

// --------------------------------------------------------------- legal pages
const LEGAL = { terms: 'Terms & Conditions', privacy: 'Privacy Policy' };
router.get('/:slug(terms|privacy)', async (req, res, next) => {
  try {
    const { data } = await anonClient().from('cms_contents').select('title, body, updated_at').eq('type', 'page').eq('slug', req.params.slug).eq('status', 'published').maybeSingle();
    const body = sanitizeHtml((data && data.body) || '<p>This page is being updated.</p>', {
      allowedTags: sanitizeHtml.defaults.allowedTags.concat(['h1', 'h2', 'h3', 'h4']), allowedAttributes: { a: ['href', 'name', 'target', 'rel'] }
    });
    render(res, 'site/legal', (data && data.title) || LEGAL[req.params.slug], LEGAL[req.params.slug] + ' for NoBossly.', { body, updated: data && data.updated_at, narrow: true });
  } catch (e) { next(e); }
});

// ------------------------------------------------------------ old outbound links
// /go/ links pointed at a partner we no longer link to; send them home.
router.get('/go/:target', (req, res) => res.redirect(301, '/'));

// ------------------------------------------------- signed-in connections hub
router.get('/connections', async (req, res, next) => {
  if (!req.user) return res.redirect('/login?next=/connections');
  try {
    const [pay, data] = await Promise.all([
      req.sb.from('payment_connections').select('provider, status, last_synced_at, last_error, imported_count').eq('user_id', req.user.id).then(r => r.data || [], () => []),
      req.sb.from('data_connections').select('id, provider, label, host_label, status, last_synced_at, last_error').eq('user_id', req.user.id).then(r => r.data || [], () => [])
    ]);
    render(res, 'site/connections', 'Connections', 'Your connected sources.', { pay, data, noindex: true });
  } catch (e) { next(e); }
});

// ------------------------------------------------------------------ redirects
// Pages from the previous site. Teaching content is gone (see
// /what-we-dont-do); its addresses go somewhere useful instead of a 404.
const GONE = [
  [/^\/(guides|locations)(\/.*)?$/, '/calculators'],
  [/^\/(paths|choose-path)(\/.*)?$/, '/for'],
  [/^\/(community|feed|groups|quests|challenges|wins|exchange|members|reviews|collaborations|programs|learn|providers|orgs|news|trophies|milestones|tasks|messages|notifications|toolkit|recommended)(\/.*)?$/, '/app'],
  [/^\/(dashboard|workspace)(\/.*)?$/, '/app'],
  [/^\/tools\/(pricing)$/, '/calculators/freelance-rate'],
  [/^\/tools\/(tax)$/, '/calculators/tax-set-aside'],
  [/^\/tools(\/.*)?$/, '/app'],
  [/^\/profile(\/.*)?$/, '/account'],
  [/^\/u\/.*$/, '/'],
  [/^\/p\/.*$/, '/']
];
router.use((req, res, next) => {
  if (req.method !== 'GET') return next();
  const hit = GONE.find(([re]) => re.test(req.path));
  if (!hit) return next();
  res.redirect(301, hit[1]);
});

// Per-type copy for /for/:kind.
const FOR = {
  startup: {
    h1: 'Proof for your startup that a deck cannot fake',
    lead: 'Signups, active users and revenue read straight from your app and Stripe, next to the interviews and tests that show why people stay.',
    prove: ['People with the problem sign up', 'They come back', 'They pay, and keep paying'],
    show: 'Co-founders, accelerators, early customers and investors'
  },
  creator: {
    h1: 'Show sponsors more than a follower count',
    lead: 'Keep your audience numbers, affiliate and product income, and what readers and viewers say in one place, then share a page brands can trust.',
    prove: ['Your audience buys what you recommend', 'Your list keeps growing', 'Sponsors get results'],
    show: 'Sponsors, brand partners and your own audience'
  },
  freelance: {
    h1: 'Testimonials clients can believe',
    lead: 'Collect testimonials from clients who confirm their email, track what each lead source brings in, and show income that comes straight from your payment account.',
    prove: ['Clients get results', 'They come back and refer others', 'Your rate holds'],
    show: 'New clients, agencies and partners'
  },
  local: {
    h1: 'Proof for a local business, from the register to the reviews',
    lead: 'Sales from Square or Stripe, repeat customers, and what regulars say, on one page you can show a landlord, a lender or a new partner.',
    prove: ['People nearby come back', 'Your offer brings in new customers', 'The numbers cover the rent'],
    show: 'Customers, landlords, lenders and local partners'
  },
  ecommerce: {
    h1: 'Orders, reorders and reviews in one place',
    lead: 'Read orders from Shopify, track repeat purchases, and compare which channels bring buyers at the lowest cost.',
    prove: ['Shoppers buy at your price', 'They reorder', 'A channel brings buyers profitably'],
    show: 'Buyers, wholesalers, marketplaces and lenders'
  },
  publisher: {
    h1: 'Earnings proof for websites and newsletters',
    lead: 'Commissions read from impact.com, CJ, Awin and more, labeled by network, with the traffic and list numbers that drive them.',
    prove: ['Readers click and buy', 'Earnings are steady, not one lucky month', 'Traffic is growing'],
    show: 'Advertisers, affiliate managers and site buyers'
  }
};

module.exports = router;
module.exports.FOR = FOR;
module.exports.CALCS = CALCS;
module.exports.posts = posts;
