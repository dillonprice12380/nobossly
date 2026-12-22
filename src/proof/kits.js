// Portfolio work, media kits and press kits. A kit is never typed twice: its
// numbers, work and quotes come from the project, with the same labels as the
// proof page, and only its words, rates and files are its own.
// Pure apart from the database reads in publicKit and the PDF: tested in
// test/kits.js.

const crypto = require('crypto');
const P = require('./numbers');
const K = require('./kinds');

const WORK_KINDS = {
  ugc_video: 'UGC video', photo: 'Photo set', post: 'Social post', video: 'Video', article: 'Article',
  design: 'Design', website: 'Website', product: 'Product or launch', event: 'Event', other: 'Other work'
};
const KITS = {
  media: { key: 'media', label: 'Media kit', path: '/media-kit/', reader: 'brands, sponsors and agencies', blurb: 'Your audience, your work, your rates and what brands say.' },
  press: { key: 'press', label: 'Press kit', path: '/press-kit/', reader: 'journalists, podcast hosts and event organizers', blurb: 'Your story, key facts, people, logos and a press contact.' }
};
const isKit = k => Object.prototype.hasOwnProperty.call(KITS, k);
const MAX_ASSETS = 8;
// The kit a project's owner is most likely to want first.
const defaultKit = p => (['creator', 'publisher', 'freelance'].includes(p && p.kind) ? 'media' : 'press');

const str = (v, n) => String(v == null ? '' : v).replace(/\s+/g, ' ').trim().slice(0, n);
const text = (v, n) => String(v == null ? '' : v).replace(/\r\n/g, '\n').trim().slice(0, n);
const http = u => (/^https?:\/\/[^\s"'<>]+$/i.test(u) ? u : null);
const email = v => { const s = str(v, 200); return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s) ? s : null; };
const list = v => (v === undefined || v === null ? [] : [].concat(v));
const ids = (v, n) => [...new Set(list(v).map(String))].filter(x => /^[0-9a-f-]{36}$/i.test(x)).slice(0, n);

// Rows of a repeated group of fields: rate_name[], rate_price[] ... to objects.
// A row with nothing in its first field is dropped.
function rowsOf(body, fields, max) {
  const cols = fields.map(([key, name, len]) => [key, list(body[name]), len]);
  const n = Math.max(0, ...cols.map(c => c[1].length));
  const out = [];
  for (let i = 0; i < n && out.length < max; i++) {
    const row = {};
    cols.forEach(([key, vals, len]) => { row[key] = str(vals[i], len); });
    if (row[cols[0][0]]) out.push(row);
  }
  return out;
}

// What a kit form may save. Files are handled apart, so `prev` keeps them.
function contentFrom(kind, body, prev = {}) {
  const c = {
    headline: str(body.headline, 140), about: text(body.about, 2000),
    metrics: ids(body.metric, 12),
    show_work: body.show_work === '1', show_quotes: body.show_quotes === '1',
    contact_name: str(body.contact_name, 80), contact_email: email(body.contact_email), contact_phone: str(body.contact_phone, 40),
    website: http(str(body.website, 300)),
    assets: Array.isArray(prev.assets) ? prev.assets.slice(0, MAX_ASSETS) : []
  };
  if (kind === 'media') {
    c.topics = str(body.topics, 200);
    c.audience = text(body.audience, 800);
    c.channels = ids(body.channel, 12);
    c.show_rates = body.show_rates === '1';
    c.rates = rowsOf(body, [['name', 'rate_name', 80], ['price', 'rate_price', 40], ['detail', 'rate_detail', 200]], 8);
  } else {
    c.location = str(body.location, 100);
    c.founded = str(body.founded, 40);
    c.people = rowsOf(body, [['name', 'person_name', 80], ['role', 'person_role', 80], ['bio', 'person_bio', 400]], 4);
    c.facts = rowsOf(body, [['label', 'fact_label', 80], ['value', 'fact_value', 120]], 8);
    c.mentions = rowsOf(body, [['title', 'mention_title', 140], ['outlet', 'mention_outlet', 80], ['url', 'mention_url', 400]], 8).map(m => Object.assign(m, { url: http(m.url) }));
  }
  return c;
}

// ------------------------------------------------------------------- work
// A fingerprint of what a client is shown, so a confirmation only counts for
// the version they read.
const seenHash = w => crypto.createHash('sha256').update(JSON.stringify(
  ['title', 'kind', 'client_name', 'description', 'result', 'url', 'image_url', 'done_on'].map(k => (w[k] == null ? null : String(w[k]))))).digest('hex');

// The company domain of a confirming email, or null for a personal mailbox.
const FREE_MAIL = /^(gmail|googlemail|yahoo|ymail|outlook|hotmail|live|msn|icloud|me|mac|aol|proton|protonmail|pm|gmx|mail|zoho|yandex|fastmail|hey)\.[a-z.]+$/i;
function companyDomain(addr) {
  const d = String(addr || '').split('@')[1] || '';
  return d && !FREE_MAIL.test(d) ? d.toLowerCase() : null;
}

function workView(w) {
  const attested = !!w.confirmed_at;
  return {
    title: w.title, kind: WORK_KINDS[w.kind] || WORK_KINDS.other, client: w.client_name || null, description: w.description || null,
    result: w.result || null, url: http(w.url || ''), image: w.image_url || null, when: w.done_on || null,
    provenance: attested ? 'attested' : 'self',
    by: attested ? { name: w.confirmed_name, role: w.confirmed_role || null, domain: w.confirmed_domain || null, when: w.confirmed_at } : null
  };
}
const workList = (rows, max = 24) => (rows || []).filter(w => w.displayed !== false)
  .sort((a, b) => (Number(a.sort) || 0) - (Number(b.sort) || 0) || String(b.done_on || b.created_at || '').localeCompare(String(a.done_on || a.created_at || '')))
  .slice(0, max).map(workView);

// --------------------------------------------------------------- audience
const NETS = {
  instagram: ['Instagram'], facebook: ['Facebook'], tiktok: ['TikTok'], linkedin: ['LinkedIn'], threads: ['Threads'], pinterest: ['Pinterest'],
  youtube: ['YouTube', 'subscribers'], google_analytics: ['Google Analytics', 'followers', 'visits'], search_console: ['Google Search', 'followers', 'search impressions'],
  mailchimp: ['Mailchimp', 'subscribers', 'opens'], kit: ['Kit', 'subscribers', 'opens'], beehiiv: ['beehiiv', 'subscribers', 'opens'], resend: ['Resend', 'subscribers', 'opens'],
  custom: ['Custom connection']
};
// One line per connected channel the owner picked: the latest follower count
// and the views of the last 30 days, read from the platform.
function audience(channels, conns, days, now = new Date()) {
  const from = new Date(now.getTime() - 30 * 86400000).toISOString().slice(0, 10);
  return (channels || []).map(ch => {
    const c = (conns || []).find(x => x.id === ch.connection_id);
    if (!c) return null;
    const [label, fWord = 'followers', vWord = 'views'] = NETS[c.provider] || [c.provider];
    const mine = (days || []).filter(d => d.connection_id === c.id).sort((a, b) => String(a.day).localeCompare(String(b.day)));
    const f = mine.filter(d => d.followers_total != null).pop();
    const recent = mine.filter(d => d.day >= from && d.views != null);
    const views = recent.reduce((t, d) => t + Number(d.views), 0);
    if (!f && !recent.length) return null;
    const last = [f && f.day, recent.length ? recent[recent.length - 1].day : null].filter(Boolean).sort().pop();
    return {
      channel: ch.name, source: label, account: c.account_name || null,
      followers: f ? Number(f.followers_total) : null, followersWord: fWord,
      views: recent.length ? views : null, viewsWord: vWord,
      day: last, provenance: c.provider === 'custom' ? 'connected' : 'verified'
    };
  }).filter(Boolean);
}

// ------------------------------------------------------------- the kit page
function build(kind, data, { now = new Date() } = {}) {
  const c = data.content || {}, p = data.project, owner = data.owner || {};
  const metrics = (data.metrics || []).filter(m => (c.metrics || []).includes(m.id)).map(m => {
    const auto = m.source === 'app_tracker';
    const s = P.metricSummary(m, auto ? (data.tracked && data.tracked[m.id]) || [] : data.values || []);
    return { label: m.label, value: P.fmtUnit(s.latest, m.unit), day: s.latestDay, provenance: auto ? 'connected' : 'self', has: s.latest != null };
  }).filter(m => m.has).map(({ has, ...m }) => m);
  const all = data.testimonials || [];
  const quotes = c.show_quotes ? all.filter(t => t.displayed && (t.source === 'self' || t.consent_public))
    .sort((a, b) => (P.testimonialLabel(b) === 'attested') - (P.testimonialLabel(a) === 'attested') || String(b.created_at).localeCompare(String(a.created_at)))
    .slice(0, 6).map(t => ({ quote: t.quote, name: t.author_name, context: t.author_context || null, relationship: K.RELATIONSHIPS[t.relationship] || 'Other', provenance: P.testimonialLabel(t) })) : [];
  const m = {
    kit: kind, label: KITS[kind].label, name: p.name, slug: p.slug, kind: K.get(p.kind).label,
    owner: owner.display_name || owner.username || null, avatar: owner.avatar_url || null,
    headline: c.headline || p.one_liner || null, about: c.about || null,
    metrics, work: c.show_work ? workList(data.work, 12) : [],
    quotes, tcounts: c.show_quotes ? P.testimonialCounts(all) : null,
    contact: { name: c.contact_name || null, email: c.contact_email || null, phone: c.contact_phone || null, website: c.website || null },
    assets: (c.assets || []).slice(0, MAX_ASSETS),
    proof: p.proof_published ? '/proof/' + p.slug : null,
    updated: now.toISOString()
  };
  if (kind === 'media') {
    m.topics = String(c.topics || '').split(',').map(s => s.trim()).filter(Boolean).slice(0, 10);
    m.audience = data.audience || [];
    m.audienceNote = c.audience || null;
    // Rates the owner keeps private never reach the page; a reader is told to ask.
    m.rates = c.show_rates ? c.rates || [] : [];
    m.ratesOnRequest = !c.show_rates && (c.rates || []).length > 0;
  } else {
    m.location = c.location || null; m.founded = c.founded || null;
    m.people = c.people || []; m.facts = c.facts || []; m.mentions = c.mentions || [];
  }
  return m;
}

/** A kit as its page shows it, or null when it isn't published (unless the owner is looking). */
async function publicKit(sc, kind, slug, { ownerId = null, now = new Date() } = {}) {
  const S = require('./store');
  if (!isKit(kind) || !P.isSlug(slug)) return null;
  const { data: p } = await sc.from('projects').select(S.PROJECT_COLS).eq('slug', slug).is('archived_at', null).maybeSingle();
  if (!p) return null;
  const { data: kit, error } = await sc.from('kits').select('id, published, content').eq('project_id', p.id).eq('kind', kind).maybeSingle();
  if (error && !S.missing(error)) throw error;
  const mine = !!ownerId && p.user_id === ownerId;
  if (!kit || (!kit.published && !mine)) return null;
  const { data: owner } = await sc.from('profiles').select('display_name, username, avatar_url, account_status, delete_requested_at').eq('id', p.user_id).maybeSingle();
  if (owner && (owner.account_status === 'deactivated' || owner.delete_requested_at)) return null;
  const c = kit.content || {};
  const [work, testimonials, metrics, channels] = await Promise.all([
    c.show_work ? S.rows(sc.from('work_items').select('*').eq('project_id', p.id).eq('displayed', true).limit(100)) : [],
    c.show_quotes ? S.rows(sc.from('testimonials').select('id, source, author_name, author_email, author_context, relationship, quote, consent_public, email_confirmed_at, displayed, created_at').eq('project_id', p.id).order('created_at', { ascending: false }).limit(500)) : [],
    (c.metrics || []).length ? S.rows(sc.from('metrics').select('*').eq('project_id', p.id).in('id', c.metrics).order('sort')) : [],
    kind === 'media' && (c.channels || []).length ? S.rows(sc.from('channels').select('id, name, connection_id').eq('project_id', p.id).in('id', c.channels).is('archived_at', null).not('connection_id', 'is', null)) : []
  ]);
  if (testimonials.length) {
    const own = String((await require('../mailer').emailOf(sc, p.user_id)) || '').toLowerCase();
    testimonials.forEach(t => { t.from_owner = !!(own && String(t.author_email || '').toLowerCase() === own); delete t.author_email; });
  }
  const values = metrics.length ? await S.rows(sc.from('metric_values').select('metric_id, day, value').in('metric_id', metrics.map(m => m.id)).order('day', { ascending: false }).limit(1000)) : [];
  const tracked = await S.trackerValues(sc, metrics);
  let aud = [];
  if (channels.length) {
    const cids = [...new Set(channels.map(x => x.connection_id))];
    const since = new Date(now.getTime() - 45 * 86400000).toISOString().slice(0, 10);
    const [conns, days] = await Promise.all([
      S.rows(sc.from('channel_connections').select('id, provider, account_name').eq('user_id', p.user_id).in('id', cids)),
      Promise.all(cids.map(id => S.rows(sc.from('channel_connection_days').select('connection_id, day, views, followers_total').eq('connection_id', id).gte('day', since).order('day').limit(60)))).then(l => l.flat())
    ]);
    aud = audience(channels, conns, days, now);
  }
  return { project: p, mine, published: kit.published, model: build(kind, { project: p, owner, content: c, work, testimonials, metrics, values: values.reverse(), tracked, audience: aud }, { now }) };
}

// ------------------------------------------------------------------ the PDF
const INK = '#14284b', GREEN = '#0b6b4f', MUTED = '#5b6578';
const COLOR = { verified: '#0b6b4f', imported: '#2f5da8', attested: '#6b3fa0', connected: '#8a5200', self: '#5f6b76' };

/** The kit as a PDF (a Buffer). images: { url: Buffer } of pictures already fetched. */
function pdf(m, url, { compress = true, images = {} } = {}) {
  const { safe } = require('./snapshot');
  const PDFDocument = require('pdfkit');
  const doc = new PDFDocument({ size: 'LETTER', margin: 54, compress, info: { Title: safe(m.name + ' ' + m.label), Author: safe(m.owner || m.name) } });
  const chunks = [];
  doc.on('data', c => chunks.push(c));
  const done = new Promise((ok, no) => { doc.on('end', () => ok(Buffer.concat(chunks))); doc.on('error', no); });
  const W = doc.page.width - 108, bottom = () => doc.page.height - 54;
  const f = (size, color = INK, bold) => doc.font(bold ? 'Helvetica-Bold' : 'Helvetica').fontSize(size).fillColor(color);
  const room = h => { if (doc.y + h > bottom()) doc.addPage(); };
  const h2 = t => { doc.x = 54; doc.moveDown(1.1); room(44); f(14, GREEN, true).text(safe(t)); doc.moveDown(0.35); };
  const tag = k => f(8, COLOR[k] || MUTED, true).text('  ' + P.LABELS[k].text.toUpperCase());
  const row = (left, right, k) => { room(20); f(10.5).text(safe(left) + ': ', { continued: true }); f(10.5, INK, true).text(safe(right), { continued: !!k }); if (k) tag(k); doc.moveDown(k ? 0.6 : 0.2); };
  const n = v => Number(v).toLocaleString('en-US');

  doc.rect(0, 0, doc.page.width, 8).fill(GREEN);
  doc.y = 44;
  f(10, GREEN, true).text(m.label.toUpperCase(), 54);
  f(26, INK, true).text(safe(m.name));
  if (m.headline) f(12.5, MUTED).text(safe(m.headline), { width: W });
  if (m.topics && m.topics.length) { doc.moveDown(0.3); f(10, INK).text(safe(m.topics.join('   |   '))); }
  if (m.about) { h2('About'); f(10.5).text(safe(m.about), { width: W, lineGap: 2 }); }
  if (m.location || m.founded) { doc.moveDown(0.4); if (m.location) row('Based in', m.location); if (m.founded) row('Founded', m.founded); }

  if ((m.audience && m.audience.length) || m.audienceNote) {
    h2('Audience');
    (m.audience || []).forEach(a => row(a.source + (a.account ? ' (' + a.account + ')' : ''), [a.followers != null ? n(a.followers) + ' ' + a.followersWord : null, a.views != null ? n(a.views) + ' ' + a.viewsWord + ' in 30 days' : null].filter(Boolean).join(', '), a.provenance));
    if (m.audienceNote) { doc.moveDown(0.3); f(10.5).text(safe(m.audienceNote), { width: W, continued: true }); tag('self'); doc.moveDown(0.4); }
  }
  if (m.metrics.length || (m.facts && m.facts.length)) {
    h2(m.kit === 'press' ? 'Key facts' : 'Numbers');
    m.metrics.forEach(x => row(x.label, x.value, x.provenance));
    (m.facts || []).forEach(x => row(x.label, x.value, 'self'));
  }
  if (m.people && m.people.length) { h2('People'); m.people.forEach(x => { room(40); f(11, INK, true).text(safe(x.name + (x.role ? ', ' + x.role : ''))); if (x.bio) f(10.5).text(safe(x.bio), { width: W }); doc.moveDown(0.4); }); }
  if (m.work.length) {
    h2(m.kit === 'press' ? 'Selected work' : 'Work');
    m.work.forEach(w => {
      const img = w.image && images[w.image];
      room(img ? 96 : 54);
      const y = doc.y; let x = 54;
      if (img) { try { doc.image(img, 54, y, { fit: [110, 80] }); x = 176; } catch (_) { /* a picture pdfkit cannot read is left out */ } }
      const width = doc.page.width - 54 - x;
      f(11, INK, true).text(safe(w.title), x, y, { width });
      f(9.5, MUTED).text(safe([w.kind, w.client ? 'for ' + w.client : null].filter(Boolean).join(' ')), { width });
      if (w.result) f(10.5).text(safe('Result: ' + w.result), { width });
      f(8.5, COLOR[w.provenance], true).text(safe(w.by ? 'ATTESTED: confirmed by ' + w.by.name + (w.by.role ? ', ' + w.by.role : '') + (w.by.domain ? ' (' + w.by.domain + ' email)' : '') : 'SELF-REPORTED'), { width });
      if (w.url) f(9, GREEN).text(safe(w.url), { width, link: w.url });
      if (x > 54) doc.y = Math.max(doc.y, y + 84);
      doc.x = 54; doc.moveDown(0.6);
    });
  }
  if (m.quotes.length) {
    h2('What people say');
    f(9, MUTED).text(m.tcounts.collected + ' collected, ' + m.quotes.length + ' shown here.');
    m.quotes.forEach(q => { doc.moveDown(0.4); room(44); doc.font('Helvetica-Oblique').fontSize(10.5).fillColor(INK).text('"' + safe(q.quote) + '"', { width: W }); f(9.5, MUTED).text(safe('- ' + q.name + (q.context ? ', ' + q.context : '') + '. ' + q.relationship + '.'), { continued: true }); tag(q.provenance); doc.moveDown(0.4); });
  }
  if (m.rates && m.rates.length) { h2('Rates'); m.rates.forEach(r => { row(r.name, r.price || 'Ask'); if (r.detail) f(9.5, MUTED).text(safe(r.detail), { width: W }); doc.moveDown(0.25); }); }
  if (m.ratesOnRequest) { h2('Rates'); f(10.5).text('Available on request.'); }
  if (m.mentions && m.mentions.length) { h2('In the news'); m.mentions.forEach(x => { room(20); f(10.5, x.url ? GREEN : INK).text(safe(x.title + (x.outlet ? ' (' + x.outlet + ')' : '')), { width: W, link: x.url || undefined }); }); }
  if (m.assets.length) { h2('Logos and photos'); f(10.5).text('Download the original files from ', { continued: true }); f(10.5, GREEN).text(url + '#files', { link: url + '#files' }); }
  const c = m.contact;
  if (c.name || c.email || c.phone || c.website) { h2('Contact'); [c.name, c.email, c.phone, c.website].filter(Boolean).forEach(x => f(10.5).text(safe(x))); }
  doc.moveDown(1.2); room(40);
  f(8.5, MUTED).text('Verified: read from the platform by a read-only connection. Connected: read from a system the owner runs. Attested: confirmed by the client or customer by email. Self-reported: entered by the owner.', { width: W });
  f(8.5, MUTED).text('Made with NoBossly on ' + String(m.updated).slice(0, 10) + '. Current version: ' + url, { link: url });
  doc.end();
  return done;
}

// Pictures for the PDF: only files in NoBossly's own upload storage, only
// formats pdfkit reads, each with a time and size limit.
const uploadBase = () => String(process.env.SUPABASE_URL || '').replace(/\/$/, '') + '/storage/v1/object/public/uploads/';
const isUpload = (u, userId) => { const b = uploadBase() + (userId ? userId + '/' : ''); return b.startsWith('http') && String(u || '').startsWith(b) && !/\.\.|[?#\s]/.test(String(u)); };
async function pictures(m) {
  const urls = [...new Set(m.work.map(w => w.image).filter(u => isUpload(u) && /\.(png|jpe?g)$/i.test(u)))].slice(0, 12);
  const out = {};
  await Promise.all(urls.map(async u => {
    try {
      const r = await fetch(u, { signal: AbortSignal.timeout(5000), redirect: 'error' });
      if (r.ok && Number(r.headers.get('content-length') || 0) <= 8 * 1024 * 1024) out[u] = Buffer.from(await r.arrayBuffer());
    } catch (_) { /* the PDF is made without it */ }
  }));
  return out;
}

module.exports = { WORK_KINDS, KITS, MAX_ASSETS, isKit, defaultKit, contentFrom, seenHash, companyDomain, workView, workList, audience, build, publicKit, pdf, pictures, isUpload, http };
