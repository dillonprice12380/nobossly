// Agent readiness: everything that helps an AI agent understand and use
// nobossly.com without scraping it.
//
//   robots.txt            with a Content-Signal line (contentsignals.org)
//   JSON-LD               the Organization, WebSite and WebApplication graph
//                         every page carries (views/partials/head.ejs)
//   Markdown              the same URL answers in Markdown when an agent sends
//                         Accept: text/markdown (home, about, contact, pricing,
//                         calculators, blog, each post)
//   Link header           points agents at llms.txt, the Markdown version and
//                         the MCP server card
//   /mcp                  a small read-only MCP server (streamable HTTP, JSON
//                         responses, no sessions) over the public content
//   server card           /.well-known/mcp/server-card.json (SEP-1649)
//
// WebMCP tools for agents inside the visitor's browser live in
// public/js/webmcp.js. Contact details are repeated there: change both.

const fs = require('fs');
const path = require('path');
const express = require('express');

const SITE = () => (process.env.SITE_URL || 'https://nobossly.com').replace(/\/$/, '');

// ------------------------------------------------------------------ contact
// NoBossly is a product of EnRoute Jobs, LLC, so the phone and postal address
// are the company's.
const CONTACT = {
  email: 'hello@nobossly.com',
  phone: '+14133107015',
  phoneDisplay: '+1 (413) 310-7015',
  address: { streetAddress: '59 Lehigh St', addressLocality: 'Ludlow', addressRegion: 'MA', postalCode: '01056', addressCountry: 'US' },
  addressLine: '59 Lehigh St, Ludlow, MA 01056, USA'
};
const SAME_AS = ['https://www.instagram.com/nobossly', 'https://www.facebook.com/nobossly'];

const DESCRIPTION = 'NoBossly is a free proof builder for founders, content creators, freelancers, local businesses, online stores and publishers: log your work, collect testimonials clients confirm, connect your real numbers, and share a proof page, portfolio, media kit or press kit where everything says where it came from.';

// ------------------------------------------------------------------ JSON-LD
function orgNode() {
  const b = SITE();
  return {
    '@type': 'Organization', '@id': b + '/#org', name: 'NoBossly', url: b + '/',
    logo: { '@type': 'ImageObject', url: b + '/img/og-proof.png' },
    description: DESCRIPTION,
    email: CONTACT.email, telephone: CONTACT.phone,
    address: Object.assign({ '@type': 'PostalAddress' }, CONTACT.address),
    contactPoint: [{ '@type': 'ContactPoint', contactType: 'customer support', email: CONTACT.email, telephone: CONTACT.phone, url: b + '/contact', availableLanguage: ['English'] }],
    sameAs: SAME_AS,
    founder: { '@type': 'Person', '@id': b + '/about#dillon', name: 'Dillon' },
    parentOrganization: { '@type': 'Organization', name: 'EnRoute Jobs, LLC', legalName: 'EnRoute Jobs, LLC', url: 'https://enroutejobs.com' }
  };
}

// The graph every page carries. The homepage adds the web app and its FAQ.
function siteJsonLd(reqPath) {
  const b = SITE();
  const graph = [
    orgNode(),
    { '@type': 'WebSite', '@id': b + '/#website', name: 'NoBossly', url: b + '/', inLanguage: 'en-US', publisher: { '@id': b + '/#org' } }
  ];
  if (reqPath === '/') {
    graph.push(
      {
        '@type': 'WebApplication', '@id': b + '/#app', name: 'NoBossly', url: b + '/', applicationCategory: 'BusinessApplication', operatingSystem: 'Web',
        description: DESCRIPTION, isAccessibleForFree: true, publisher: { '@id': b + '/#org' },
        offers: { '@type': 'Offer', price: '0', priceCurrency: 'USD', url: b + '/pricing' }
      },
      { '@type': 'WebPage', '@id': b + '/#webpage', url: b + '/', name: 'NoBossly: proof pages, portfolios, media kits and press kits', isPartOf: { '@id': b + '/#website' }, about: { '@id': b + '/#app' } },
      {
        '@type': 'FAQPage', '@id': b + '/#faq',
        mainEntity: FAQ.map(([q, a]) => ({ '@type': 'Question', name: q, acceptedAnswer: { '@type': 'Answer', text: a } }))
      }
    );
  }
  if (reqPath === '/contact') {
    graph.push({ '@type': 'ContactPage', '@id': b + '/contact#webpage', url: b + '/contact', name: 'Contact NoBossly', isPartOf: { '@id': b + '/#website' }, about: { '@id': b + '/#org' } });
  }
  return '<script type="application/ld+json">' + JSON.stringify({ '@context': 'https://schema.org', '@graph': graph }).replace(/</g, '\\u003c') + '</script>';
}

// The homepage FAQ, kept word for word in step with views/site/home.ejs.
const FAQ = [
  ['Who is NoBossly for?', 'Anyone building their own income: startup and app founders, content creators, freelancers and consultants, local businesses, online stores and publishers. Many keep a job while they build.'],
  ['Can NoBossly change anything in my Stripe or Shopify account?', 'No. Every connection is read-only. NoBossly reads payments and counts; it cannot refund, charge, pay out or edit anything. You can disconnect at any time.'],
  ['Do I have to show my income publicly?', 'No. Your proof page is private until you publish it, and you choose each section. Income can show as a range, such as $1,000 to $2,500 a month, instead of exact amounts.'],
  ['What if my income does not come through a connected platform?', 'Import a CSV export from PayPal, Etsy, your bank or anywhere else, or log payments by hand. Those show as imported or self-reported, so nothing pretends to be more certain than it is.'],
  ['Does NoBossly give business advice?', 'No. It keeps your record and does the arithmetic. It does not teach a method or tell you what to do next.']
];

// ------------------------------------------------------------------ robots
// search=yes: may appear in search results. ai-input=yes: AI answers and
// agents may use the pages. ai-train=no: not for training models.
const CONTENT_SIGNAL = 'search=yes, ai-input=yes, ai-train=no';
function robotsTxt() {
  return [
    '# As a condition of accessing this website, you agree to abide by the following content signals:',
    '# (a) If a content-signal = yes, you may collect content for the corresponding use.',
    '# (b) If a content-signal = no, you may not collect content for the corresponding use.',
    '# (c) If the website operator does not include a content signal for a corresponding use, the website operator neither grants nor restricts permission via content signal with respect to the corresponding use.',
    '#',
    '# search: building a search index and providing search results (links and short excerpts).',
    '# ai-input: inputting content into one or more AI models (retrieval augmented generation, grounding, or other real-time taking of content for generative AI search answers).',
    '# ai-train: training or fine-tuning AI models.',
    '',
    'User-agent: *',
    'Content-Signal: ' + CONTENT_SIGNAL,
    'Allow: /',
    ...['/admin', '/app', '/budget', '/account', '/t/', '/l/', '/go/'].map(p => 'Disallow: ' + p),
    '',
    'Sitemap: ' + SITE() + '/sitemap.xml',
    ''
  ].join('\n');
}

// ------------------------------------------------------------------ Markdown
// True when the request names Markdown and rates it at least as high as HTML.
// Browsers never list text/markdown, so they always get HTML.
function wantsMarkdown(accept) {
  if (!accept) return false;
  const types = String(accept).split(',').map(part => {
    const [type, ...params] = part.trim().toLowerCase().split(';');
    const q = params.map(p => p.trim()).find(p => p.startsWith('q='));
    return { type: type.trim(), q: q ? Number(q.slice(2)) || 0 : 1 };
  });
  const md = types.find(t => t.type === 'text/markdown' || t.type === 'text/x-markdown');
  if (!md || md.q <= 0) return false;
  const html = types.find(t => t.type === 'text/html');
  return !html || md.q >= html.q;
}

const site = () => require('./routes/site');
const BLOG_DIR = path.join(__dirname, '..', 'content', 'blog');

// A post's Markdown with the interactive widgets taken out and inline HTML
// reduced to text.
function postBody(slug) {
  const file = path.join(BLOG_DIR, slug + '.md');
  if (!fs.existsSync(file)) return '';
  const raw = fs.readFileSync(file, 'utf8');
  const m = /^---\n[\s\S]*?\n---\n([\s\S]*)$/.exec(raw);
  return (m ? m[1] : raw)
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/<div[^>]*data-widget[^>]*>[\s\S]*?<\/div>/gi, '')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|li|h[1-6]|figure|figcaption|blockquote)>/gi, '\n')
    .replace(/<li[^>]*>/gi, '- ')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;|&rsquo;/g, "'")
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function contactMd() {
  return [
    '## Contact', '',
    `- Email: [${CONTACT.email}](mailto:${CONTACT.email})`,
    `- Phone: ${CONTACT.phoneDisplay}`,
    `- Address: EnRoute Jobs, LLC (NoBossly), ${CONTACT.addressLine}`,
    `- Contact page: ${SITE()}/contact`,
    `- Instagram: ${SAME_AS[0]}`,
    `- Facebook: ${SAME_AS[1]}`, ''
  ];
}

function calculatorsMd() {
  const C = site().CALCS;
  return Object.keys(C).map(k => `- [${C[k].title}](${SITE()}/calculators/${k}): ${C[k].blurb}`);
}

function blogListMd(query) {
  const q = String(query || '').trim().toLowerCase();
  const list = site().posts().filter(p => !q || [p.title, p.description, p.answer, p.category].join(' ').toLowerCase().includes(q));
  return list.map(p => `- [${p.title}](${SITE()}/blog/${p.slug}) (${String(p.publish).slice(0, 10)}): ${p.answer || p.description}`);
}

// Markdown for a path, or null when the path has no Markdown version.
function markdownFor(reqPath) {
  const b = SITE();
  const p = reqPath.length > 1 ? reqPath.replace(/\/+$/, '') : reqPath;
  if (p === '/') {
    return [
      '# NoBossly', '',
      '> Turn your work into proof people can check. A free proof builder for founders and creators.', '',
      DESCRIPTION, '',
      'NoBossly is a tool. It does not teach, coach, run courses or move money. It is free, and anything free today stays free. It is a product of EnRoute Jobs, LLC (Massachusetts, USA).', '',
      '## How it works', '',
      '1. Pick what you are building (startup, content creator, freelancer, local business, online store, publisher) and set a goal.',
      '2. Add your work and send clients a link to confirm it. Collect testimonials the same way.',
      '3. Connect your real numbers read-only, import a CSV, or log them by hand.',
      '4. Share a proof page, portfolio, media kit or press kit. Every number and quote is labeled Verified, Imported, Attested, Connected or Self-reported.', '',
      '## Pages', '',
      `- [How it works](${b}/how-it-works)`,
      `- [Who it's for](${b}/for)`,
      `- [Proof labels](${b}/proof-labels)`,
      `- [Example proof page](${b}/proof-example)`,
      `- [Example media kit](${b}/media-kit-example)`,
      `- [Example press kit](${b}/press-kit-example)`,
      `- [For landlords and lenders](${b}/landlords-and-lenders)`,
      `- [Pricing](${b}/pricing): free`,
      `- [Security](${b}/security)`,
      `- [About](${b}/about)`,
      `- [Contact](${b}/contact)`,
      `- [Help](${b}/help)`,
      `- [Start free](${b}/signup)`, '',
      '## Free calculators, no signup', '', ...calculatorsMd(), '',
      '## Questions', '', ...FAQ.flatMap(([q, a]) => [`**${q}**`, '', a, '']),
      '## Latest from the blog', '', ...blogListMd().slice(0, 5), '',
      ...contactMd(),
      '## For AI agents', '',
      `- MCP server (streamable HTTP, read-only, no key): ${b}/mcp`,
      `- MCP server card: ${b}/.well-known/mcp/server-card.json`,
      `- Site map for language models: ${b}/llms.txt`,
      '- Send `Accept: text/markdown` to this site\'s main pages and blog posts for Markdown like this.', ''
    ].join('\n');
  }
  if (p === '/contact') {
    return ['# Contact NoBossly', '', 'Questions, ideas or a connection you need. NoBossly is built by Dillon, a solo founder in Western Massachusetts, and is a product of EnRoute Jobs, LLC.', '', ...contactMd()].join('\n');
  }
  if (p === '/about') {
    return [
      '# About NoBossly', '',
      'Most people who start something on the side never find out whether it is working. They have a feeling, a few kind words from friends and a revenue screenshot. NoBossly exists to replace the feeling with a record.', '',
      'NoBossly puts payments, tests, customer replies and numbers in one place, keeps the dates, and shows it honestly, with every number labeled by where it came from.', '',
      'NoBossly is a tool. It does not teach a method, coach you, run a course or host a community.', '',
      'It is built by Dillon, a solo founder in Western Massachusetts who also runs EnRoute Jobs, and is a product of EnRoute Jobs, LLC. It is free to use; a paid plan for extras may come later, and nothing free today will move behind it.', '',
      ...contactMd()
    ].join('\n');
  }
  if (p === '/pricing') {
    return ['# NoBossly pricing', '', 'NoBossly is free, with no card. Projects, proof pages, connections and testimonial collection cost nothing. A paid plan will come later for extras like a custom domain, and anything free today stays free.', '', `Start free: ${b}/signup`, ''].join('\n');
  }
  if (p === '/calculators') {
    return ['# Free calculators', '', 'Free calculators for people building their own income. No signup.', '', ...calculatorsMd(), ''].join('\n');
  }
  if (p === '/blog') {
    return ['# The NoBossly blog', '', 'Plain-spoken notes on proving your own business works.', '', ...blogListMd(), '', `RSS: ${b}/blog.rss`, ''].join('\n');
  }
  const slug = /^\/blog\/([a-z0-9-]+)$/.exec(p);
  if (slug) {
    const post = site().posts().find(x => x.slug === slug[1]);
    if (!post) return null;
    return [
      `# ${post.title}`, '',
      `> ${post.answer || post.description}`, '',
      `Published ${String(post.publish).slice(0, 10)} on the NoBossly blog. ${b}/blog/${post.slug}`, '',
      postBody(post.slug), '',
      ...((post.sources || []).length ? ['## Sources', '', ...post.sources.map(s => `- [${s.name}](${s.url})`), ''] : [])
    ].join('\n');
  }
  return null;
}

const MD_PATHS = new Set(['/', '/contact', '/about', '/pricing', '/calculators', '/blog']);
const hasMarkdown = p => MD_PATHS.has(p) || /^\/blog\/[a-z0-9-]+$/.test(p);

// Answers in Markdown when asked, and on HTML answers for the same paths adds
// Vary: Accept and a Link header pointing at the alternatives.
function negotiate(req, res, next) {
  if (req.method !== 'GET' && req.method !== 'HEAD') return next();
  const p = req.path.length > 1 ? req.path.replace(/\/+$/, '') : req.path;
  if (!hasMarkdown(p)) return next();
  const b = SITE();
  res.vary('Accept');
  res.append('Link', [
    `<${b}${p === '/' ? '/' : p}>; rel="alternate"; type="text/markdown"`,
    `<${b}/llms.txt>; rel="describedby"; type="text/markdown"`,
    `<${b}/.well-known/mcp/server-card.json>; rel="service-desc"; type="application/json"`
  ].join(', '));
  if (!wantsMarkdown(req.get('accept'))) return next();
  // A signed-in member asking for "/" gets their workspace in a browser; an
  // agent asking for Markdown gets the public homepage either way.
  let md = null;
  try { md = markdownFor(p); } catch (e) { return next(e); }
  if (md == null) return next();
  res.set('Cache-Control', 'private, max-age=300');
  res.set('X-Robots-Tag', 'noindex');
  res.type('text/markdown; charset=utf-8').send(md);
}

// ------------------------------------------------------------------ MCP
const MCP_NAME = 'nobossly';
const MCP_VERSION = '1.0.0';
const PROTOCOLS = ['2025-06-18', '2025-03-26', '2024-11-05'];

const TOOLS = [
  {
    name: 'about_nobossly',
    title: 'About NoBossly',
    description: 'What NoBossly is, who it is for, how it works, what it costs and how to contact it.',
    inputSchema: { type: 'object', properties: {} },
    annotations: { readOnlyHint: true },
    run: () => markdownFor('/')
  },
  {
    name: 'list_blog_posts',
    title: 'List NoBossly blog posts',
    description: 'Published posts on the NoBossly blog (proving a side business works, income numbers, testimonials), newest first. Optionally filter by a keyword.',
    inputSchema: { type: 'object', properties: { query: { type: 'string', description: 'Optional keyword, e.g. "testimonials"' } } },
    annotations: { readOnlyHint: true },
    run: ({ query } = {}) => {
      const rows = blogListMd(query);
      return rows.length ? rows.join('\n') : 'No published posts matched.';
    }
  },
  {
    name: 'get_blog_post',
    title: 'Read a NoBossly blog post',
    description: 'The full text of one published NoBossly blog post, in Markdown. Takes the slug from list_blog_posts.',
    inputSchema: { type: 'object', properties: { slug: { type: 'string', description: 'The part of the post URL after /blog/' } }, required: ['slug'] },
    annotations: { readOnlyHint: true },
    run: ({ slug } = {}) => {
      const s = String(slug || '').replace(/^.*\/blog\//, '').replace(/[?#].*$/, '');
      if (!/^[a-z0-9-]+$/.test(s)) return { error: 'Pass the slug from list_blog_posts.' };
      return markdownFor('/blog/' + s) || { error: 'No published post at that slug.' };
    }
  },
  {
    name: 'list_calculators',
    title: 'List NoBossly calculators',
    description: 'The free NoBossly calculators (quit-your-job number, freelance rate, tax set-aside, break-even, cost per customer) with links.',
    inputSchema: { type: 'object', properties: {} },
    annotations: { readOnlyHint: true },
    run: () => calculatorsMd().join('\n')
  },
  {
    name: 'get_contact_info',
    title: 'NoBossly contact details',
    description: 'Email, phone, postal address and social profiles for NoBossly.',
    inputSchema: { type: 'object', properties: {} },
    annotations: { readOnlyHint: true },
    run: () => contactMd().slice(2).join('\n').trim()
  }
];

const rpcError = (id, code, message) => ({ jsonrpc: '2.0', id: id == null ? null : id, error: { code, message } });

function handleRpc(msg) {
  if (!msg || msg.jsonrpc !== '2.0' || typeof msg.method !== 'string') return rpcError(msg && msg.id, -32600, 'Invalid request');
  const isNote = msg.id === undefined;
  const params = msg.params || {};
  switch (msg.method) {
    case 'initialize': {
      const asked = params.protocolVersion;
      return { jsonrpc: '2.0', id: msg.id, result: {
        protocolVersion: PROTOCOLS.includes(asked) ? asked : PROTOCOLS[0],
        capabilities: { tools: { listChanged: false } },
        serverInfo: { name: MCP_NAME, title: 'NoBossly', version: MCP_VERSION },
        instructions: 'Read-only access to NoBossly\'s public information: what it is, its blog and calculators, and how to contact it. No account data is reachable here.'
      } };
    }
    case 'ping': return isNote ? null : { jsonrpc: '2.0', id: msg.id, result: {} };
    case 'tools/list':
      return { jsonrpc: '2.0', id: msg.id, result: { tools: TOOLS.map(({ run, ...t }) => t) } };
    case 'tools/call': {
      const tool = TOOLS.find(t => t.name === params.name);
      if (!tool) return rpcError(msg.id, -32602, 'Unknown tool: ' + params.name);
      let out;
      try { out = tool.run(params.arguments || {}); } catch (e) { out = { error: 'The tool failed. Try again shortly.' }; }
      if (out && typeof out === 'object' && out.error) return { jsonrpc: '2.0', id: msg.id, result: { content: [{ type: 'text', text: out.error }], isError: true } };
      return { jsonrpc: '2.0', id: msg.id, result: { content: [{ type: 'text', text: String(out) }] } };
    }
    default:
      if (isNote) return null;   // notifications/initialized and friends need no answer
      return rpcError(msg.id, -32601, 'Method not found: ' + msg.method);
  }
}

const mcpRouter = express.Router();
const CORS = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'Content-Type, Accept, Mcp-Protocol-Version, Mcp-Session-Id', 'Access-Control-Allow-Methods': 'GET, POST, OPTIONS', 'Access-Control-Expose-Headers': 'Mcp-Session-Id' };
mcpRouter.options('/mcp', (req, res) => res.set(CORS).sendStatus(204));
// Stateless: no server-to-client stream to open.
mcpRouter.get('/mcp', (req, res) => res.set(CORS).set('Allow', 'POST').status(405).json(rpcError(null, -32000, 'Method not allowed. POST JSON-RPC to this endpoint.')));
mcpRouter.delete('/mcp', (req, res) => res.set(CORS).status(405).json(rpcError(null, -32000, 'No sessions to end.')));
mcpRouter.post('/mcp', express.json({ limit: '100kb' }), (req, res) => {
  res.set(CORS);
  const body = req.body;
  if (Array.isArray(body)) {
    const out = body.map(handleRpc).filter(Boolean);
    return out.length ? res.json(out) : res.sendStatus(202);
  }
  const out = handleRpc(body);
  return out ? res.json(out) : res.sendStatus(202);
});
// JSON the body parser could not read.
mcpRouter.use('/mcp', (err, req, res, next) => res.set(CORS).status(400).json(rpcError(null, -32700, 'Parse error')));

function serverCard() {
  const b = SITE();
  return {
    $schema: 'https://static.modelcontextprotocol.io/schemas/mcp-server-card/v1.json',
    version: '1.0',
    protocolVersion: PROTOCOLS[0],
    name: MCP_NAME,
    title: 'NoBossly',
    description: 'Read-only access to NoBossly\'s public information: what it is, its blog, its free calculators and how to contact it.',
    websiteUrl: b,
    serverInfo: { name: MCP_NAME, title: 'NoBossly', version: MCP_VERSION },
    iconUrl: b + '/img/favicon.svg',
    documentationUrl: b + '/llms.txt',
    transport: { type: 'streamable-http', endpoint: b + '/mcp' },
    remotes: [{ type: 'streamable-http', url: b + '/mcp' }],
    capabilities: { tools: { listChanged: false } },
    authentication: { required: false, schemes: [] },
    instructions: 'Call about_nobossly for an overview, list_blog_posts then get_blog_post to read articles, list_calculators for the free tools. No account or key is needed.',
    tools: TOOLS.map(t => ({ name: t.name, title: t.title, description: t.description })),
    resources: [],
    prompts: [],
    contact: { email: CONTACT.email, url: b + '/contact' }
  };
}

const router = express.Router();
router.get('/robots.txt', (req, res) => res.type('text/plain').set('Cache-Control', 'public, max-age=3600').send(robotsTxt()));
router.get(['/.well-known/mcp/server-card.json', '/mcp/server-card'], (req, res) => res.set({ 'Access-Control-Allow-Origin': '*', 'Cache-Control': 'public, max-age=3600' }).json(serverCard()));
router.use(mcpRouter);

module.exports = { router, negotiate, siteJsonLd, CONTACT, SAME_AS, markdownFor, wantsMarkdown, robotsTxt, serverCard, handleRpc, TOOLS };
