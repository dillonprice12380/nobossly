// The public site: home, how it works, who it's for, proof labels, pricing,
// about, what we don't do, security, help, calculators, the blog, legal
// pages, the example proof page, the coaching referral link and redirects
// for pages that no longer exist.

const express = require('express');
const fs = require('fs');
const path = require('path');
const { marked } = require('marked');
const K = require('../proof/kinds');
const P = require('../proof/numbers');
const page = require('../proof/page');

const router = express.Router();
const SITE = () => (process.env.SITE_URL || 'https://nobossly.com').replace(/\/$/, '');
const canon = p => SITE() + p;

function render(res, view, title, metaDescription, extra = {}) {
  res.render(view, Object.assign({ title, metaDescription, canonicalUrl: canon(res.req.path === '/' ? '' : res.req.path), K, P }, extra));
}

router.get('/', (req, res) => {
  if (req.user && !req.query.home) return res.redirect('/app');
  render(res, 'site/home', 'NoBossly', 'NoBossly is a free proof builder for founders and creators: log your work, collect testimonials clients confirm, connect your real numbers, and share a proof page, portfolio, media kit or press kit where everything says where it came from.', { bare: true,
    sources: ['stripe', 'shopify', 'affiliate', 'csv', 'hand', 'quotes'].map(c => ({ key: c, name: SOURCES[c][0], label: SOURCES[c][1], text: SOURCES[c][2] })) });
});
router.get('/how-it-works', (req, res) => render(res, 'site/how', 'How it works', 'Projects, weekly goals, testimonials, client-confirmed work, connected numbers, and the proof pages, media kits and press kits you share, where every number is labeled by where it came from.', { bare: true,
  sources: ['stripe', 'shopify', 'affiliate', 'app_data', 'csv', 'hand', 'quotes'].map(c => ({ key: c, name: SOURCES[c][0], label: SOURCES[c][1], text: SOURCES[c][2] })) }));
router.get('/for', (req, res) => render(res, 'site/for_index', 'Who it\'s for', 'NoBossly works for startups, content creators, freelancers, local businesses, online stores, publishers and self-employed people proving their income. Each starts with the numbers that matter for that kind of business.', { bare: true,
  types: K.LIST.filter(k => k.key !== 'other' && FOR[k.key]).map(k => ({ key: k.key, label: k.label, plural: FOR_PLURAL[k.key] || k.label.toLowerCase(), h1: FOR[k.key].h1, lead: FOR[k.key].lead, metrics: k.metrics.map(m => m.label), example: { name: FOR[k.key].example.name, rows: FOR[k.key].example.rows } })) }));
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
// Where numbers come from, and the label each source gives them (flow diagram
// on the builder pages).
const SOURCES = {
  stripe: ['Stripe', 'verified', 'Payments from Stripe come in on their own and show as Verified.'],
  bank: ['Your bank', 'verified', 'Deposits you mark as income are read from your bank and show as Verified.'],
  shopify: ['Shopify', 'verified', 'Paid orders from Shopify come in on their own and show as Verified.'],
  square: ['Square', 'verified', 'Card sales from Square come in on their own and show as Verified.'],
  gumroad: ['Gumroad', 'verified', 'Sales from Gumroad come in on their own and show as Verified.'],
  lemon: ['Other payments', 'verified', 'Payment platforms you connect are read directly and show as Verified.'],
  affiliate: ['Affiliate networks', 'verified', 'Commissions from connected networks come in labeled by network and show as Verified.'],
  app_data: ['Your app database', 'connected', 'Counts from your own database, like signups this week, are read directly and show as Connected, because you run the source.'],
  csv: ['CSV export', 'imported', 'A CSV export from any other tool shows as Imported, so readers know it came from a file.'],
  hand: ['Typed in by you', 'self', "Anything you type in yourself shows as Self-reported. It still counts, and readers can see where it came from."],
  quotes: ['Customer quotes', 'attested', 'Testimonials from people who confirm their email show as Attested.']
};
const LIVE = ['stripe', 'shopify', 'affiliate', 'app_data', 'lemon'];
// Banks are live once NoBossly's Plaid keys are set.
const live = c => LIVE.includes(c) || (c === 'bank' && require('../connections/plaid').configured());
const sourcesFor = k => k.connect.filter(live).slice(0, 2).concat(['csv', 'hand', 'quotes'])
  .map(c => ({ key: c, name: SOURCES[c][0], label: SOURCES[c][1], text: SOURCES[c][2] }));

// How each builder type reads in a title ("NoBossly for local businesses").
const FOR_PLURAL = { startup: 'startups and apps', creator: 'content creators', freelance: 'freelancers and service businesses',
  local: 'local businesses', ecommerce: 'online stores and products', publisher: 'publishers and affiliates', income: 'self-employed people proving income' };
router.get('/for/:kind', (req, res, next) => {
  if (!K.isKind(req.params.kind) || req.params.kind === 'other') return next();
  const k = K.get(req.params.kind);
  const who = FOR_PLURAL[k.key] || k.label.toLowerCase();
  render(res, 'site/for_kind', 'NoBossly for ' + who, 'A free proof workspace for ' + who + ': the numbers to track, the connections to use and a proof page for ' + k.proofFor + '.', { bare: true, k, who, sources: sourcesFor(k), copy: FOR[k.key], bg: FOR_BG[k.key] || null, calc: CALCS[FOR[k.key].calc] ? Object.assign({ key: FOR[k.key].calc }, CALCS[FOR[k.key].calc]) : null });
});
// "Which label would it get?" on /proof-labels.
const LABEL_QUIZ = [
  { q: 'Your monthly sales, read from Stripe with a read-only key.', a: 'verified', why: 'It came straight from the source, and you can\'t edit it.' },
  { q: 'A CSV of last year\'s Etsy orders that you downloaded and uploaded.', a: 'imported', why: 'The file came from Etsy, but it passed through your hands on the way in.' },
  { q: 'A client wrote a review through your link and confirmed their email.', a: 'attested', why: 'The customer wrote it themselves and proved the email is theirs. The address is never shown.' },
  { q: 'You typed in how many people came to your pop-up on Saturday.', a: 'self', why: 'You entered it by hand, so the page says it\'s yours.' },
  { q: 'Daily signups counted from your app\'s database with a read-only login.', a: 'connected', why: 'NoBossly read the count itself, but you run the database, so it is Connected rather than Verified.' },
  { q: 'A nice comment from Instagram that you pasted in.', a: 'self', why: 'You copied it in, so it\'s yours to vouch for. Send that person your testimonial link if you want it attested.' },
  { q: 'An earnings report you exported from Amazon Associates.', a: 'imported', why: 'A platform made the file, and you uploaded it.' }
];
router.get('/proof-labels', (req, res) => render(res, 'site/labels', 'Proof labels', 'Every number and quote on NoBossly is labeled verified, imported, attested, connected or self-reported, so readers know what they are looking at.', { bare: true, quiz: LABEL_QUIZ,
  sources: ['stripe', 'shopify', 'affiliate', 'app_data', 'csv', 'hand', 'quotes'].map(c => ({ key: c, name: SOURCES[c][0], label: SOURCES[c][1], text: SOURCES[c][2] })) }));
router.get('/landlords-and-lenders', (req, res) => render(res, 'site/readers', 'For landlords and lenders', 'How to read a NoBossly income statement from a self-employed applicant, check that it has not changed, and ask an applicant for one.', { bare: true }));
router.get('/pricing', (req, res) => render(res, 'site/pricing', 'Pricing', 'NoBossly is free. A paid plan for extras will come later, and anything free today stays free.', { bare: true }));
router.get('/about', (req, res) => render(res, 'site/about', 'About', 'Why NoBossly exists and who builds it.', { bare: true }));
router.get('/contact', (req, res) => render(res, 'site/contact', 'Contact', 'How to reach NoBossly: email, phone and postal address.', { bare: true, C: require('../agent').CONTACT, sameAs: require('../agent').SAME_AS }));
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
// A post is content/blog/<slug>.md (simple front matter and the article in
// Markdown, with raw HTML allowed for the interactive pieces) plus an optional
// content/blog/<slug>.json holding the structured parts: the short answer,
// takeaways, FAQ, sources and keywords. `publish` (ISO time) schedules a post;
// it stays hidden everywhere until that moment, so posts can be queued ahead.
let cache = null;
const slugify = t => String(t).toLowerCase().replace(/&#?\w+;/g, '').replace(/<[^>]+>/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
function loadPosts() {
  const list = [];
  for (const f of fs.existsSync(BLOG_DIR) ? fs.readdirSync(BLOG_DIR) : []) {
    if (!f.endsWith('.md')) continue;
    const raw = fs.readFileSync(path.join(BLOG_DIR, f), 'utf8');
    const m = /^---\n([\s\S]*?)\n---\n([\s\S]*)$/.exec(raw);
    if (!m) continue;
    const meta = {};
    m[1].split('\n').forEach(line => { const i = line.indexOf(':'); if (i > 0) meta[line.slice(0, i).trim()] = line.slice(i + 1).trim().replace(/^"|"$/g, ''); });
    if (meta.draft === 'true') continue;
    const slug = f.replace(/\.md$/, '');
    let extra = {};
    const jf = path.join(BLOG_DIR, slug + '.json');
    if (fs.existsSync(jf)) extra = JSON.parse(fs.readFileSync(jf, 'utf8'));
    const toc = [];
    const html = marked.parse(m[2]).replace(/<h2>([\s\S]*?)<\/h2>/g, (all, inner) => {
      const id = slugify(inner);
      toc.push({ id, text: inner.replace(/<[^>]+>/g, '').replace(/&#39;/g, "'").replace(/&quot;/g, '"').replace(/&amp;/g, '&') });
      return '<h2 id="' + id + '">' + inner + '</h2>';
    });
    const words = m[2].replace(/<[^>]+>/g, ' ').split(/\s+/).filter(Boolean).length;
    list.push(Object.assign({}, extra, {
      slug, title: meta.title, description: meta.description, date: meta.date,
      updated: meta.updated || meta.date, publish: meta.publish || (meta.date + 'T00:00:00-05:00'),
      category: meta.category || 'Notes', script: fs.existsSync(path.join(__dirname, '..', '..', 'public', 'js', 'posts', slug + '.js')),
      image: fs.existsSync(path.join(__dirname, '..', '..', 'public', 'img', 'blog', slug + '.png')) ? '/img/blog/' + slug + '.png' : null,
      audio: audioFor(slug),
      html, toc, words, minutes: Math.max(1, Math.round(words / 230))
    }));
  }
  list.sort((a, b) => String(b.publish).localeCompare(String(a.publish)) || a.title.localeCompare(b.title));
  return list;
}
// Narrated audio made by scripts/narrate.py: <slug>.mp3 plus <slug>.json with
// the length and the time each section starts.
function audioFor(slug) {
  const dir = path.join(__dirname, '..', '..', 'public', 'audio', 'blog');
  if (!fs.existsSync(path.join(dir, slug + '.mp3')) || !fs.existsSync(path.join(dir, slug + '.json'))) return null;
  const a = JSON.parse(fs.readFileSync(path.join(dir, slug + '.json'), 'utf8'));
  const m = Math.floor(a.duration / 60), sec = Math.round(a.duration % 60);
  return { src: '/audio/blog/' + slug + '.mp3?v=' + (a.version || 1), duration: a.duration, length: m + ':' + String(sec).padStart(2, '0'), minutes: Math.max(1, Math.round(a.duration / 60)), chapters: a.chapters || [], voice: a.voice };
}
function allPosts() {
  if (!cache || process.env.NODE_ENV !== 'production') cache = loadPosts();
  return cache;
}
// Published posts only, newest first. Scheduled posts appear on their own.
function posts(now = Date.now()) { return allPosts().filter(p => new Date(p.publish).getTime() <= now); }

const fmtDate = d => new Date(d + 'T12:00:00Z').toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric', timeZone: 'UTC' });
function postSchema(p) {
  const url = SITE() + '/blog/' + p.slug;
  const img = SITE() + (p.image || '/img/og-proof.png');
  const org = { '@type': 'Organization', '@id': SITE() + '/#org', name: 'NoBossly', url: SITE() + '/', logo: { '@type': 'ImageObject', url: SITE() + '/img/og-proof.png' }, parentOrganization: { '@type': 'Organization', name: 'EnRoute Jobs, LLC' } };
  const graph = [
    org,
    { '@type': 'Person', '@id': SITE() + '/about#dillon', name: 'Dillon', jobTitle: 'Founder of NoBossly', url: SITE() + '/about', worksFor: { '@id': SITE() + '/#org' } },
    {
      '@type': 'BlogPosting', '@id': url + '#article', mainEntityOfPage: { '@type': 'WebPage', '@id': url }, url,
      headline: p.title, description: p.description, image: [img], inLanguage: 'en-US',
      datePublished: p.publish, dateModified: (p.updated === p.date ? p.publish : p.updated + 'T09:00:00-05:00'),
      author: { '@id': SITE() + '/about#dillon' }, publisher: { '@id': SITE() + '/#org' },
      articleSection: p.category, wordCount: p.words, timeRequired: 'PT' + p.minutes + 'M',
      keywords: (p.keywords || []).join(', '), abstract: p.answer || p.description,
      about: (p.about || []).map(name => ({ '@type': 'Thing', name })),
      citation: (p.sources || []).map(s => ({ '@type': 'CreativeWork', name: s.name, url: s.url, publisher: s.publisher })),
      speakable: { '@type': 'SpeakableSpecification', cssSelector: ['.post-answer', '.post-takeaways'] },
      isAccessibleForFree: true
    },
    { '@type': 'BreadcrumbList', itemListElement: [
      { '@type': 'ListItem', position: 1, name: 'Home', item: SITE() + '/' },
      { '@type': 'ListItem', position: 2, name: 'Blog', item: SITE() + '/blog' },
      { '@type': 'ListItem', position: 3, name: p.title, item: url }
    ] }
  ];
  if (p.faq && p.faq.length) graph.push({ '@type': 'FAQPage', '@id': url + '#faq', mainEntity: p.faq.map(f => ({ '@type': 'Question', name: f.q, acceptedAnswer: { '@type': 'Answer', text: f.a.replace(/<[^>]+>/g, '') } })) });
  if (p.howto) graph.push({ '@type': 'HowTo', '@id': url + '#howto', name: p.howto.name, totalTime: p.howto.time, step: p.howto.steps.map((st, i) => ({ '@type': 'HowToStep', position: i + 1, name: st[0], text: st[1], url: url + '#' + (st[2] || '') })) });
  return '<script type="application/ld+json">' + JSON.stringify({ '@context': 'https://schema.org', '@graph': graph }).replace(/</g, '\\u003c') + '</script>';
}

router.get('/blog', (req, res) => {
  const list = posts();
  const schema = '<script type="application/ld+json">' + JSON.stringify({ '@context': 'https://schema.org', '@type': 'Blog', name: 'The NoBossly blog', url: SITE() + '/blog', publisher: { '@type': 'Organization', name: 'NoBossly' },
    blogPost: list.map(p => ({ '@type': 'BlogPosting', headline: p.title, url: SITE() + '/blog/' + p.slug, datePublished: p.publish })) }).replace(/</g, '\\u003c') + '</script>';
  render(res, 'site/blog', 'Blog', 'Plain-spoken notes on proving your own business works: the numbers to watch, testimonials that hold up, and honest arithmetic for people building their own income.', { posts: list, fmtDate, bare: true, headExtra: schema });
});
router.get('/blog/:slug', (req, res) => {
  const post = posts().find(p => p.slug === req.params.slug);
  if (!post) {
    // Scheduled but not out yet: a temporary redirect, so the URL works on the day. Anything else is an old post.
    const queued = allPosts().some(p => p.slug === req.params.slug);
    return res.redirect(queued ? 302 : 301, '/blog');
  }
  render(res, 'site/post', post.title, post.description, {
    post, fmtDate, bare: true, ogType: 'article', ogImage: SITE() + (post.image || '/img/og-proof.png'), headExtra: postSchema(post),
    more: posts().filter(p => p.slug !== post.slug).slice(0, 3)
  });
});
router.get('/blog.rss', (req, res) => {
  const esc = s => String(s || '').replace(/[<>&"]/g, c => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;' }[c]));
  const items = posts().map(p => `<item><title>${esc(p.title)}</title><link>${SITE()}/blog/${p.slug}</link><guid>${SITE()}/blog/${p.slug}</guid><pubDate>${new Date(p.publish).toUTCString()}</pubDate><description>${esc(p.description)}</description></item>`).join('');
  res.type('application/rss+xml').send(`<?xml version="1.0" encoding="UTF-8"?><rss version="2.0"><channel><title>NoBossly blog</title><link>${SITE()}/blog</link><description>Notes on proof and building your own income.</description>${items}</channel></rss>`);
});
// A plain-text map of the site for AI assistants and answer engines (llmstxt.org).
router.get('/llms.txt', (req, res) => {
  const b = SITE();
  const C = require('../agent').CONTACT;
  const lines = [
    '# NoBossly', '',
    '> NoBossly is a free proof workspace for people building their own income: founders, creators, freelancers, local businesses, online stores and publishers. Members write down what they need to prove, collect testimonials customers confirm by email, connect real numbers read-only from Stripe, Shopify, affiliate networks or their own app, and share one proof page where every number and quote is labeled Verified, Imported, Attested or Self-reported. NoBossly is a product of EnRoute Jobs, LLC (Massachusetts). It does not teach, coach or move money.', '',
    '## Product',
    `- [How it works](${b}/how-it-works): the workspace, step by step`,
    `- [Proof labels](${b}/proof-labels): what Verified, Imported, Attested and Self-reported mean`,
    `- [Who it's for](${b}/for): startups, creators, freelancers, local businesses, online stores, publishers`,
    `- [Security](${b}/security): read-only connections, encrypted keys, row-level security`,
    `- [Pricing](${b}/pricing): free; anything free stays free`,
    `- [What we don't do](${b}/what-we-dont-do)`, '',
    '## Free calculators',
    ...Object.keys(CALCS).map(k => `- [${CALCS[k].title}](${b}/calculators/${k}): ${CALCS[k].blurb}`), '',
    '## Blog',
    ...posts().map(p => `- [${p.title}](${b}/blog/${p.slug}): ${p.answer || p.description}`), '',
    '## Company',
    `- [About](${b}/about): who builds NoBossly and why`,
    `- [Contact](${b}/contact): ${C.email}, ${C.phoneDisplay}, ${C.addressLine}`,
    `- [Help](${b}/help)`,
    `- [Terms](${b}/terms) and [Privacy](${b}/privacy)`, '',
    '## For AI agents',
    `- [MCP server](${b}/mcp): streamable HTTP, read-only, no key. Tools: about_nobossly, list_blog_posts, get_blog_post, list_calculators, get_contact_info`,
    `- [MCP server card](${b}/.well-known/mcp/server-card.json)`,
    '- Markdown: send `Accept: text/markdown` to /, /about, /contact, /pricing, /calculators, /blog or any /blog/<slug> for a Markdown version'
  ];
  res.type('text/markdown; charset=utf-8').send(lines.join('\n') + '\n');
});

// --------------------------------------------------------------- legal pages
// The text lives in content/legal/<slug>.md, so every change is reviewed in a
// pull request and goes live on merge. Update `updated:` with each change.
const LEGAL_DIR = path.join(__dirname, '..', '..', 'content', 'legal');
function loadLegal(slug) {
  const m = /^---\n([\s\S]*?)\n---\n([\s\S]*)$/.exec(fs.readFileSync(path.join(LEGAL_DIR, slug + '.md'), 'utf8').replace(/\r\n/g, '\n'));
  const meta = {};
  m[1].split('\n').forEach(line => { const i = line.indexOf(':'); if (i > 0) meta[line.slice(0, i).trim()] = line.slice(i + 1).trim(); });
  return { title: meta.title, updated: meta.updated + 'T12:00:00Z', body: marked.parse(m[2]) };
}
const LEGAL = { terms: loadLegal('terms'), privacy: loadLegal('privacy') };
router.get('/:slug(terms|privacy)', (req, res) => {
  const page = LEGAL[req.params.slug];
  render(res, 'site/legal', page.title, page.title + ' for NoBossly.', { body: page.body, updated: page.updated, narrow: true });
});

// ------------------------------------------------------------ old outbound links
// /go/ links pointed at a partner we no longer link to; send them home.
router.get('/go/:target', (req, res) => res.redirect(301, '/'));

// ------------------------------------------------- signed-in connections hub
router.get('/connections', async (req, res, next) => {
  if (!req.user) return res.redirect('/login?next=/connections');
  try {
    const own = q => q.then(r => r.data || [], () => []);
    const [pay, data, chans, projects, used, banks] = await Promise.all([
      own(req.sb.from('payment_connections').select('provider, status, last_synced_at, last_error, imported_count').eq('user_id', req.user.id)),
      own(req.sb.from('data_connections').select('id, provider, label, host_label, status, last_synced_at, last_error').eq('user_id', req.user.id)),
      own(req.sb.from('channel_connections').select('id, provider, account_name, status, last_synced_at, last_error').eq('user_id', req.user.id).order('created_at')),
      own(req.sb.from('projects').select('id, name').eq('user_id', req.user.id).is('archived_at', null).order('opened_at', { ascending: false })),
      own(req.sb.from('channels').select('id, project_id, name, connection_id, archived_at').eq('user_id', req.user.id).not('connection_id', 'is', null)),
      own(req.sb.from('bank_connections').select('id, institution, status, last_synced_at').eq('user_id', req.user.id))
    ]);
    const msg = typeof req.query.msg === 'string' ? req.query.msg.slice(0, 300) : null;
    render(res, 'site/connections', 'Connections', 'Your connected sources.', { pay, data, chans, projects, banks, used: used.filter(c => !c.archived_at), groups: require('../connector_catalog').groups({ pay, data, chans, banks }), msg, noindex: true });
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
  "income": {
    "h1": "Proof of income when you work for yourself",
    "lead": "Landlords and lenders ask for pay stubs you don't have. Give them a dated income statement instead: 12 months of income read from your bank and payment accounts, each month labeled by where it came from.",
    "prove": [
      "You earn enough, month after month",
      "Your income comes from more than one client",
      "It has lasted, not just one good month"
    ],
    "show": "Landlords, property managers, lenders and mortgage brokers",
    "problem": {
      "h": "No pay stub, no W-2, a pile of screenshots",
      "p": [
        "Freelancers, gig workers and creators get asked for proof of income that was designed for people with one employer. Bank statements show every coffee, tax returns are a year old, and screenshots of a payment app prove nothing.",
        "A NoBossly income statement shows only your income, month by month, with the source of every dollar labeled. The reader gets a dated link and a PDF that can't be changed after you send it."
      ]
    },
    "uses": [
      [
        "Connect where the money lands",
        "Connect your bank and mark which deposits are income, or connect Stripe. Payments are read from the source, read-only, and show as Verified. Until your bank can connect, a CSV export works and shows as Imported."
      ],
      [
        "Get a statement, not a dashboard",
        "Your page shows the last 12 full months, the 3, 6 and 12-month averages, the lowest month and how many months had income. Each month says how much of it was verified."
      ],
      [
        "Send a dated snapshot",
        "Take a snapshot when you apply. The landlord gets a link and a PDF with a fingerprint, so they can see nothing changed after you sent it."
      ],
      [
        "Let them ask you",
        "A landlord or lender can request proof from you directly. You get an email and answer with a snapshot in a couple of clicks."
      ]
    ],
    "example": {
      "name": "Jordan Lee",
      "kind": "Self-employed income, example data",
      "rows": [
        [
          "Average a month, last 12 months",
          "$5,420",
          "verified"
        ],
        [
          "Bank deposits marked as income",
          "$3,960",
          "verified"
        ],
        [
          "Stripe client payments",
          "$1,180",
          "verified"
        ],
        [
          "Upwork earnings from a CSV export",
          "$280",
          "imported"
        ],
        [
          "Months with income",
          "12 of 12",
          "verified"
        ]
      ],
      "quote": [
        "Jordan delivered every month of our year-long contract, and every invoice was paid on time.",
        "Dana R., agency producer. Client."
      ]
    },
    "calc": "tax-set-aside",
    "faq": [
      [
        "Will a landlord accept this?",
        "It's up to them. What they get is a dated statement where every month says where the money came from, which is more than a screenshot or a pile of bank statements can show. Many will still ask for ID or a credit check."
      ],
      [
        "Can I hide my exact income?",
        "Yes, you can show ranges instead. Landlords and lenders usually want exact amounts, so this type shows them by default, and the rent check only works with exact amounts."
      ],
      [
        "Does NoBossly see my bank password?",
        "No. You log in to your bank on a secure screen run by Plaid. NoBossly gets read-only access to transactions, and you choose which deposits count as income."
      ],
      [
        "What if I'm paid in cash?",
        "Type it in. It shows as Self-reported, so the reader knows you entered it, and it still counts toward your totals."
      ]
    ]
  },
  "startup": {
    "h1": "Proof for your startup that a deck cannot fake",
    "lead": "Signups, active users and revenue read straight from your app and Stripe, next to case studies and testimonials your customers confirm.",
    "prove": [
      "People with the problem sign up",
      "They come back",
      "They pay, and keep paying"
    ],
    "show": "Early customers, partners and investors",
    "problem": {
      "h": "Everyone has a chart that goes up and to the right",
      "p": [
        "Investors see a lot of decks, and most of them have the same screenshot of a line going up. What they can't see is where that number came from, or whether last month's jump was one big customer who already left.",
        "NoBossly reads your signups and revenue from the source and labels every number. The people you're asking for money or time can check it themselves instead of taking your word for it."
      ]
    },
    "uses": [
      [
        "Show customers it works",
        "Write up what you did for a customer and what changed, then send them a link to confirm it. New customers see a case study with a real person behind it."
      ],
      [
        "Keep a press kit ready",
        "Your story, key facts, founder bio, logos and press contact on one page, with a PDF. When a journalist or podcast host asks, you send a link."
      ],
      [
        "Connect Stripe and your app",
        "Revenue comes in from Stripe. Signups and active users can come straight from your own database through a read-only count you set up, so the numbers update without you typing them."
      ],
      [
        "Collect quotes from real users",
        "Send users a link to leave a testimonial. Once they confirm their email, the quote is labeled attested, and your page says how many you collected next to how many you show."
      ]
    ],
    "example": {
      "name": "Shiftly",
      "kind": "Startup or app, example data",
      "rows": [
        [
          "Monthly revenue",
          "$4,180",
          "verified"
        ],
        [
          "Active users, last 30 days",
          "612",
          "verified"
        ],
        [
          "Paying customers",
          "87",
          "verified"
        ],
        [
          "Preorders from a CSV export",
          "$1,200",
          "imported"
        ],
        [
          "User interviews logged",
          "23",
          "self"
        ]
      ],
      "quote": [
        "We moved our whole schedule over in an afternoon. I check it before I check email now.",
        "Dana R., clinic manager. Paying customer."
      ]
    },
    "calc": "customer-cost",
    "faq": [
      [
        "Can I show investors my traction without showing exact revenue?",
        "Yes. Income can show as a range instead of an exact figure, and you can turn off any section you'd rather keep private. Sections you turn off aren't sent to the page at all."
      ],
      [
        "My product isn't on Stripe yet. Does that matter?",
        "No. Import a CSV from whatever you use, or type the numbers in yourself. They'll carry the imported or self-reported label, which is honest and still useful."
      ],
      [
        "Is my database safe if I connect it?",
        "NoBossly only runs the counts you set up, like signups this week, and never writes to your database. The security page explains how connections and keys are handled."
      ],
      [
        "Will NoBossly tell me what to build?",
        "No. It doesn't coach or give advice. It keeps the record of what you tested and what happened, whatever method you follow."
      ]
    ]
  },
  "creator": {
    "h1": "Show sponsors more than a follower count",
    "lead": "Build a portfolio your clients confirm, connect your real audience numbers, and send brands a media kit they can check.",
    "prove": [
      "Your audience buys what you recommend",
      "Your list keeps growing",
      "Sponsors get results"
    ],
    "show": "Sponsors, brand partners and your own audience",
    "problem": {
      "h": "Follower counts don't close sponsor deals anymore",
      "p": [
        "Brands have been burned by bought followers and screenshots cropped just right. What they really want to know is simple. When you recommend something, do people buy it?",
        "NoBossly puts your affiliate income, product sales and audience numbers on one page, each labeled by where it came from, so a sponsor can see it for themselves."
      ]
    },
    "uses": [
      [
        "Connect where the money comes in",
        "Link your affiliate networks or Stripe, and commissions and sales come in on their own with the verified label. Gumroad sales or a sponsorship paid by bank transfer can come in as a CSV or be added by hand."
      ],
      [
        "Track the audience numbers you care about",
        "Pick what matters for your channel, like subscribers, email list size or average views per post, and update it weekly. A short note each week keeps the context, like which video took off."
      ],
      [
        "Hear from your audience",
        "Send a short survey or a testimonial link to your list. Quotes from people who confirm their email show as attested, so a brand knows a real reader wrote them."
      ],
      [
        "Build a portfolio clients confirm",
        "Add each UGC video, photo set or campaign, then send the brand a link. Once they confirm it by email, it shows as attested, and your media kit picks it up on its own."
      ],
      [
        "See where new followers come from",
        "Put the places you're growing next to each other, say short clips, a podcast guest spot and a newsletter swap. Log the money and time each one took, and see what each new subscriber or customer cost you."
      ]
    ],
    "example": {
      "name": "Trailmix Kitchen",
      "kind": "Content creator, example data",
      "rows": [
        [
          "Affiliate commissions",
          "$2,940",
          "verified"
        ],
        [
          "Ebook sales, Gumroad export",
          "$610",
          "imported"
        ],
        [
          "Sponsor payments",
          "$1,500",
          "imported"
        ],
        [
          "Email list",
          "18,400",
          "self"
        ],
        [
          "Average views per video",
          "41,000",
          "self"
        ]
      ],
      "quote": [
        "I bought the pan he uses in every video. Two years later it is still the one I reach for.",
        "Marcus T., newsletter reader. Paying customer."
      ]
    },
    "calc": "quit-number",
    "faq": [
      [
        "Does this replace my media kit?",
        "It can. NoBossly makes the media kit for you from your project: connected audience numbers, client-confirmed work, testimonials and your rates, as a link and a PDF. Already have one you like? Put your proof page link in it."
      ],
      [
        "Can I keep what one sponsor paid me private?",
        "Yes. You choose which numbers and sections are public, and income can show as a range. Anything you turn off isn't sent to the page."
      ],
      [
        "My platform doesn't connect. Can I still use it?",
        "Yes. Most platforms let you export earnings as a CSV, and imported numbers get their own label. You can also type numbers in, and they show as self-reported."
      ],
      [
        "Does NoBossly take a cut of my deals?",
        "No. NoBossly is free and takes nothing from your income. A paid plan for extras may come later, and anything free now stays free."
      ]
    ]
  },
  "freelance": {
    "h1": "Testimonials clients can believe",
    "lead": "Collect testimonials from clients who confirm their email, track what each lead source brings in, and show income that comes straight from your payment account.",
    "prove": [
      "Clients get results",
      "They come back and refer others",
      "Your rate holds"
    ],
    "show": "New clients, agencies and partners",
    "problem": {
      "h": "Every freelancer says their clients love them",
      "p": [
        "Testimonials on a portfolio site are easy to write yourself, and prospective clients know it. A quote counts for more when the client confirmed it, and your income counts for more when it comes from your payment account instead of a screenshot.",
        "That's what a NoBossly page shows. It's one link you can drop into a proposal or a cold email."
      ]
    },
    "uses": [
      [
        "Send clients a testimonial link",
        "When a project wraps, send the client your link. They write a few lines, pick how they know you and confirm their email. You get an attested quote you can share anywhere."
      ],
      [
        "See which lead sources pay off",
        "Log leads as they come in, with where they came from, how fast you replied and whether they signed. After a few months you'll see which sources turn into paying work."
      ],
      [
        "Keep your income in one place",
        "Connect Stripe, or import a CSV from Square or your invoicing tool. Your monthly income and your pace toward your goal update on their own."
      ],
      [
        "Check your rate against your goal",
        "The free rate calculator works out the hourly rate that reaches your income target after time off, costs and taxes. Put it next to what your projects actually pay."
      ]
    ],
    "example": {
      "name": "Rowan Studio",
      "kind": "Freelancer or service, example data",
      "rows": [
        [
          "Client payments",
          "$7,250",
          "verified"
        ],
        [
          "Invoices from a CSV export",
          "$1,100",
          "imported"
        ],
        [
          "Average project value",
          "$2,400",
          "self"
        ],
        [
          "Repeat clients",
          "62%",
          "self"
        ],
        [
          "Leads that signed, last 90 days",
          "9 of 21",
          "self"
        ]
      ],
      "quote": [
        "She rebuilt our booking flow in three weeks and our no-shows dropped by half. We hired her again in the spring.",
        "Elena V., practice owner. Client."
      ]
    },
    "calc": "freelance-rate",
    "faq": [
      [
        "Do clients need an account to leave a testimonial?",
        "No. They open your link, write their testimonial and confirm their email. That's all."
      ],
      [
        "What if a client writes something I don't want public?",
        "You decide which testimonials show. Your page still says how many you collected and how many you show, so it stays honest without you having to publish everything."
      ],
      [
        "I work through agencies. Does that count?",
        "Yes. Agency work is income like any other, and someone at the agency can leave a testimonial too. They just pick Client as the relationship."
      ],
      [
        "Can I use this alongside Upwork or Fiverr reviews?",
        "Sure. Those reviews stay on those platforms. Your proof page covers the rest, including clients you found on your own."
      ]
    ]
  },
  "local": {
    "h1": "Proof for a local business, from the register to the reviews",
    "lead": "Sales from Stripe or your register, repeat customers, and what regulars say, on one page you can show a landlord, a lender or a new partner.",
    "prove": [
      "People nearby come back",
      "Your offer brings in new customers",
      "The numbers cover the rent"
    ],
    "show": "Customers, landlords, lenders and local partners",
    "problem": {
      "h": "Landlords and lenders want more than a good feeling",
      "p": [
        "Renewing a lease, asking for a loan or pitching a partner, you'll get the same question. How is the business really doing? Answering it usually means a weekend digging through register reports.",
        "NoBossly keeps your sales, repeat customers and what your regulars say on one page you can send as a link."
      ]
    },
    "uses": [
      [
        "Connect your register",
        "Connect Stripe and sales come in on their own. On Square or another register? Import a CSV export for now, or add your totals by hand. Square is next on the list to connect directly."
      ],
      [
        "Track the numbers you already watch",
        "Weekly sales, how many customers come back, how many reviews you have. Update them when you close out the week and jot down what happened, like a rainy week or a busy street fair."
      ],
      [
        "Collect what regulars say",
        "Text or email your testimonial link to regulars, or print it on a receipt. They write a line or two and confirm their email, and the quote shows as attested."
      ],
      [
        "Try an offer and see if it worked",
        "Running a lunch special or a punch card? Write down what you expect it to do, run it for a few weeks and record what happened. Next time someone asks, you'll have the answer in writing."
      ]
    ],
    "example": {
      "name": "Northside Lunch Co.",
      "kind": "Local business, example data",
      "rows": [
        [
          "Card sales",
          "$2,560",
          "verified"
        ],
        [
          "Catering invoices",
          "$560",
          "imported"
        ],
        [
          "Repeat customers",
          "38%",
          "self"
        ],
        [
          "Reviews this year",
          "64",
          "self"
        ],
        [
          "Weekly sales, 12-week average",
          "$780",
          "verified"
        ]
      ],
      "quote": [
        "We order every Thursday now. Delivery is on time and the team stopped arguing about where to eat.",
        "Priya S., office manager. Paying customer."
      ]
    },
    "calc": "break-even",
    "faq": [
      [
        "Do I need a particular register?",
        "No. Stripe connects directly today and Square is coming next. Anything else can come in as a CSV export from your register or bookkeeping software."
      ],
      [
        "Can I show my landlord a range instead of exact sales?",
        "Yes. Income can show as a range, and you can turn off any section you'd rather keep private."
      ],
      [
        "Is this a review site?",
        "No. Your proof page lives at its own link, and it's private until you publish it. Customers can't post to it. Testimonials only show up if you collect them and choose to show them."
      ],
      [
        "How much time does it take each week?",
        "A few minutes. Connected sales update on their own, and the rest is a couple of numbers and a short note when you close out the week."
      ]
    ]
  },
  "ecommerce": {
    "h1": "Orders, reorders and reviews in one place",
    "lead": "Read orders from Shopify, track repeat purchases, and compare which channels bring buyers at the lowest cost.",
    "prove": [
      "Shoppers buy at your price",
      "They reorder",
      "A channel brings buyers profitably"
    ],
    "show": "Buyers, wholesalers, marketplaces and lenders",
    "problem": {
      "h": "Revenue alone doesn't say much about a store",
      "p": [
        "A store can post a big month and still lose money on every order. Wholesalers, marketplaces and lenders look past top-line sales. They want to know whether people come back and what it costs to bring them in.",
        "NoBossly reads your orders, tracks repeat purchases and shows what each channel costs you, all on one page."
      ]
    },
    "uses": [
      [
        "Connect Shopify",
        "Paste an access token from your Shopify admin and paid orders come in on their own. Selling through Stripe too? Connect it as well, and bring other channels in as a CSV."
      ],
      [
        "Watch reorders, not only orders",
        "Track orders, average order value and how many buyers come back. A short weekly note keeps track of what changed, like a price test or a stockout."
      ],
      [
        "See what each customer costs",
        "Wherever buyers come from, whether that's ads, creators or email, log what it took in money and time and see what each customer cost you."
      ],
      [
        "Collect buyer reviews that hold up",
        "Send buyers a testimonial link after delivery. Reviews from people who confirm their email show as attested."
      ]
    ],
    "example": {
      "name": "Fieldnote Goods",
      "kind": "Online store, example data",
      "rows": [
        [
          "Store revenue",
          "$18,900",
          "verified"
        ],
        [
          "Paid orders last month",
          "412",
          "verified"
        ],
        [
          "Wholesale invoices",
          "$2,300",
          "imported"
        ],
        [
          "Repeat purchase rate",
          "31%",
          "self"
        ],
        [
          "Cost per customer, email",
          "$6.40",
          "self"
        ]
      ],
      "quote": [
        "Third notebook from them. The paper takes a fountain pen without bleeding, which almost nothing does.",
        "Jonah K., repeat buyer. Paying customer."
      ]
    },
    "calc": "customer-cost",
    "faq": [
      [
        "Does NoBossly need full access to my store?",
        "No. It only reads paid orders. It doesn't change products, prices or anything else in your store."
      ],
      [
        "I sell on Amazon or Etsy. Can I use this?",
        "Yes, through a CSV export. Imported orders get their own label so it stays clear where they came from."
      ],
      [
        "Will wholesalers actually look at this?",
        "Some will. A link with labeled numbers is quicker to check than a spreadsheet attached to an email, and it answers the first questions most buyers ask."
      ],
      [
        "Can I keep my margins private?",
        "Yes. You choose what's public, income can show as a range, and anything you turn off isn't sent to the page."
      ]
    ]
  },
  "publisher": {
    "h1": "Earnings proof for websites and newsletters",
    "lead": "Commissions read from impact.com, CJ, Awin and more, labeled by network, with the traffic and list numbers that drive them.",
    "prove": [
      "Readers click and buy",
      "Earnings are steady, not one lucky month",
      "Traffic is growing"
    ],
    "show": "Advertisers, affiliate managers and site buyers",
    "problem": {
      "h": "A lucky month isn't a business",
      "p": [
        "One post takes off and the commissions roll in. Then they don't. Advertisers, affiliate managers and people looking to buy a site all ask the same thing. Are the earnings steady, and does the traffic behind them hold up?",
        "NoBossly reads your commissions from the networks and shows them month by month, next to your traffic and list numbers."
      ]
    },
    "uses": [
      [
        "Connect your affiliate networks",
        "impact.com, CJ, Awin, PartnerStack, Rakuten, ClickBank and more connect directly, so commissions come in labeled by network. Anything else can come in as a CSV."
      ],
      [
        "Track traffic next to earnings",
        "Log monthly visitors, search clicks and list size, plus earnings per 1,000 visitors. Side by side, you can tell whether growth came from more traffic or from pages that earn better."
      ],
      [
        "Note what changed each month",
        "A search update, a post that started ranking, a program that cut its rates. A line each week builds a dated history for when someone asks why March dipped."
      ],
      [
        "Send one link instead of screenshots",
        "When an advertiser or a buyer asks for numbers, send your proof page. Every figure says whether it came from a network, a CSV or your own notes."
      ]
    ],
    "example": {
      "name": "The Gear Desk",
      "kind": "Publisher, example data",
      "rows": [
        [
          "Affiliate commissions, 6-month average",
          "$3,460",
          "verified"
        ],
        [
          "Display ad earnings",
          "$820",
          "imported"
        ],
        [
          "Monthly visitors",
          "96,000",
          "self"
        ],
        [
          "Newsletter subscribers",
          "7,900",
          "self"
        ],
        [
          "Earnings per 1,000 visitors",
          "$44.60",
          "self"
        ]
      ],
      "quote": [
        "Their tent reviews are the only ones I trust. I have bought three things off their picks and returned none.",
        "Ana L., newsletter reader. Paying customer."
      ]
    },
    "calc": "tax-set-aside",
    "faq": [
      [
        "Which affiliate networks connect?",
        "impact.com, CJ, Awin, PartnerStack, Rakuten, ClickBank, Admitad and Travelpayouts. If yours isn't on the list, export a CSV and import it."
      ],
      [
        "Can a site buyer trust these numbers?",
        "They can see which numbers came straight from a network and which were imported or typed in. That's more than most listings show, and a serious buyer will still do their own checks."
      ],
      [
        "Will my earnings be public?",
        "Only if you publish your page and leave that section on. Income can also show as a range."
      ],
      [
        "Does NoBossly track my visitors?",
        "No. NoBossly doesn't add any code to your site. You log traffic numbers yourself or import them."
      ]
    ]
  }
};

module.exports = router;
module.exports.FOR = FOR;
module.exports.CALCS = CALCS;
module.exports.posts = posts;
module.exports.allPosts = allPosts;
