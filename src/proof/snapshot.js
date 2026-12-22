// Proof snapshots: a proof page frozen on a date, for a reader (landlord,
// lender, sponsor, client) who needs proof that will not change after they
// see it. The app writes them with the service key; members can only read and
// delete their own. Each has a SHA-256 fingerprint of its content, shown on the
// page, the PDF and the JSON, so a PDF can be checked against the link.
// Pure apart from the PDF: tested in test/proof.js.

const crypto = require('crypto');
const P = require('./numbers');

const VERSION = 1;
const PER_DAY = 10;
const isCode = c => /^[A-Za-z0-9_-]{16}$/.test(String(c || ''));
const newCode = () => crypto.randomBytes(12).toString('base64url');

// JSON with object keys sorted, so the same content always hashes the same,
// whatever order the database returns keys in.
function canonical(v) {
  if (Array.isArray(v)) return '[' + v.map(canonical).join(',') + ']';
  if (v && typeof v === 'object') return '{' + Object.keys(v).sort().map(k => JSON.stringify(k) + ':' + canonical(v[k])).join(',') + '}';
  return JSON.stringify(v);
}
const fingerprint = (code, model) => crypto.createHash('sha256').update(canonical({ code, model, v: VERSION })).digest('hex');
const short = sha => String(sha || '').slice(0, 16).replace(/(.{4})(?=.)/g, '$1 ');
const verify = s => !!s && !!s.model && fingerprint(s.code, s.model) === s.sha256;

// What a snapshot keeps of a proof page model (src/proof/page.js). Exact
// amounts stay out when the page shows income as a range, because a snapshot
// is also served as JSON.
function freeze(m, takenAt) {
  const out = JSON.parse(JSON.stringify(m));
  out.kind = { key: m.kind && m.kind.key, label: m.kind && m.kind.label };
  out.taken = takenAt.toISOString();
  out.updated = out.taken;
  if (out.income) {
    delete out.income.paceRaw;
    if (!out.income.exact) { delete out.income.series; delete out.income.max; }
  }
  return out;
}

// A proof_snapshots row, ready to insert.
function make(m, { projectId, userId, now = new Date(), code = newCode() }) {
  const model = freeze(m, now);
  return { project_id: projectId, user_id: userId, code, taken_at: model.taken, model, sha256: fingerprint(code, model) };
}

// Takes a snapshot of a project's page now, read with the service key exactly
// as the public page reads it. Returns { snapshot } or { limit | gone | error }.
async function take(db, p, userId, { now = new Date() } = {}) {
  const S = require('./store'), page = require('./page');
  const { count, error: ce } = await db.from('proof_snapshots').select('id', { count: 'exact', head: true }).eq('project_id', p.id).gte('taken_at', new Date(now.getTime() - 86400000).toISOString());
  if (ce) return { error: ce };
  if (count >= PER_DAY) return { limit: true };
  const data = await S.publicProof(db, p.slug, { now, ownerId: userId });
  if (!data) return { gone: true };
  const row = Object.assign({ id: crypto.randomUUID() }, make(page.build(data, { now }), { projectId: p.id, userId, now }));
  const { error } = await db.from('proof_snapshots').insert(row);
  return error ? { error } : { snapshot: row };
}

// ---------------------------------------------------------------- the PDF
// The built-in PDF fonts only cover Latin-1, so other characters become '?'.
const safe = v => String(v == null ? '' : v)
  .replace(/[\u2018\u2019]/g, "'").replace(/[\u201C\u201D]/g, '"').replace(/[\u2013\u2014]/g, '-').replace(/\u2026/g, '...')
  .replace(/[^\x20-\x7E\xA0-\xFF\n]/gu, '?');
const day = d => (d ? new Date(String(d).slice(0, 10) + 'T12:00:00Z').toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' }) : '');
const INK = '#14284b', MUTED = '#5b6578';
const COLOR = { verified: '#0b6b4f', imported: '#2456a6', attested: '#6b3fa0', connected: '#8a5a00', self: '#5b6578' };
const OUT = { supported: 'Held up', refuted: "Didn't hold up", mixed: 'Mixed' };

/** The snapshot as a PDF (a Buffer). s: { code, sha256, url } */
function pdf(m, s, { compress = true } = {}) {
  const PDFDocument = require('pdfkit');
  const doc = new PDFDocument({ size: 'LETTER', margin: 60, compress, info: { Title: safe(m.name) + ' - proof snapshot', Author: 'NoBossly', Subject: 'Proof snapshot ' + s.code } });
  const chunks = [];
  doc.on('data', c => chunks.push(c));
  const done = new Promise((resolve, reject) => { doc.on('end', () => resolve(Buffer.concat(chunks))); doc.on('error', reject); });

  const body = (size = 10, color = INK, font = 'Helvetica') => doc.font(font).fontSize(size).fillColor(color);
  const tag = k => { body(9, COLOR[k] || MUTED, 'Helvetica-Bold').text('  ' + (P.LABELS[k] || P.LABELS.self).text.toUpperCase()); };
  const line = (text, k) => { body().text(safe(text), { continued: !!k }); if (k) tag(k); };
  const h2 = text => { doc.moveDown(1); body(13, INK, 'Helvetica-Bold').text(safe(text)); doc.moveDown(0.3); };

  body(9, MUTED, 'Helvetica-Bold').text('PROOF SNAPSHOT  -  NOBOSSLY');
  doc.moveDown(0.4);
  body(22, INK, 'Helvetica-Bold').text(safe(m.name));
  if (m.headline) body(12, INK).text(safe(m.headline));
  body(10, MUTED).text(safe((m.kind && m.kind.label) || '') + (m.owner && m.owner.name ? ', by ' + safe(m.owner.name) : '') + '. On NoBossly since ' + day(m.started) + (m.verifiedSince ? '. Verified data since ' + day(m.verifiedSince) : '') + '.');
  doc.moveDown(0.6);
  body(10, INK, 'Helvetica-Bold').text('Taken ' + day(m.taken) + ' at ' + String(m.taken).slice(11, 16) + ' UTC. This copy cannot change.');
  body(10).text('Check it at ' + s.url);
  body(10).text('Fingerprint (SHA-256): ' + s.sha256);

  const inc = m.income;
  if (inc && inc.hasAny) {
    const st = inc.statement;
    h2(st ? 'Income statement' : 'Income');
    if (st) body().text('The 12 full months from ' + st.from + ' to ' + st.to + (inc.exact ? '' : ', shown as ranges') + '.', { continued: true });
    else body().text('Monthly pace: ' + safe(inc.pace) + ', averaged over the last three full months' + (inc.exact ? '' : ' (shown as a range)') + '.', { continued: true });
    const lab = st ? st.label : inc.label, share = st ? st.verifiedShare : inc.verifiedShare;
    if (lab === 'verified' || lab === 'mixed') { body(9, lab === 'verified' ? COLOR.verified : MUTED, 'Helvetica-Bold').text('  ' + share + '% VERIFIED'); } else tag(lab);
    if (st) {
      body().text('Average a month: ' + safe(st.avg12) + ' over the last 12 months, ' + safe(st.avg6) + ' over 6, ' + safe(st.avg3) + ' over 3.');
      body().text(st.withIncome + ' of 12 months had income. Lowest: ' + st.low.label + ', ' + safe(st.low.total) + '. Highest: ' + st.high.label + ', ' + safe(st.high.total) + '.');
      doc.moveDown(0.3); body(10, MUTED).text('Month by month:');
      st.months.slice().reverse().forEach(x => {
        body().text('  ' + x.label + ': ' + safe(x.total), { continued: true });
        if (x.tag === 'mixed') body(9, MUTED, 'Helvetica-Bold').text('  ' + x.verifiedPct + '% VERIFIED'); else tag(x.tag);
      });
      if (st.bank) body(9, MUTED).text('Bank deposits are read from the bank by a read-only connection. The owner chose which deposits count as income, and the bank does not say who paid.');
    }
    if (inc.goal && !st) body().text(inc.progress + '% of the goal of ' + safe(inc.goal) + ' a month.');
    if (inc.customers) {
      const c = inc.customers;
      line(c.count + ' paying customer' + (c.count === 1 ? '' : 's') + ' in the last 12 months. The largest paid ' + c.topShare + '% of that income' + (c.knownShare < 100 ? ' (the payer is known for ' + c.knownShare + '% of verified income)' : '') + '.', 'verified');
    }
    if (inc.providers && inc.providers.length) { doc.moveDown(0.3); body(10, MUTED).text('Sources:'); inc.providers.forEach(x => line('  ' + x.label, x.provenance)); }
    if (inc.exact && inc.series && !st) {
      doc.moveDown(0.3); body(10, MUTED).text('Month by month (verified / imported / self-reported):');
      inc.series.forEach(x => body().text('  ' + x.label + ': ' + P.money(x.total) + '  (' + P.money(x.verified) + ' / ' + P.money(x.imported) + ' / ' + P.money(x.self) + ')'));
    }
  }
  if (m.metrics && m.metrics.length) {
    h2('Numbers');
    m.metrics.forEach(x => line(x.label + ': ' + x.value + ' (as of ' + day(x.day) + (x.baseline && x.since && x.since !== x.day ? ', from ' + x.baseline + ' on ' + day(x.since) : '') + ')', x.provenance));
  }
  if (m.tests && (m.tests.counts.total || m.tests.experiments)) {
    h2('What has been tested');
    const c = m.tests.counts;
    line(c.total + ' claims written down, ' + m.tests.experiments + ' tests finished. ' + c.supported + ' held up, ' + c.refuted + " didn't, " + c.mixed + ' mixed.', 'self');
    m.tests.learned.forEach(x => body().text('  ' + safe(x.title) + ' (' + (OUT[x.outcome] || x.outcome) + '): ' + safe(x.learned)));
  }
  if ((m.testimonials && m.testimonials.length) || (m.tcounts && m.tcounts.collected)) {
    h2('What customers say');
    body(10, MUTED).text(m.tcounts.collected + ' collected, ' + m.testimonials.length + ' shown here, ' + m.tcounts.attested + ' attested.');
    m.testimonials.forEach(t => {
      doc.moveDown(0.4);
      body(10, INK, 'Helvetica-Oblique').text('"' + safe(t.quote) + '"');
      if (t.result) body().text('Result: ' + safe(t.result));
      line('- ' + t.name + (t.context ? ', ' + t.context : '') + '. ' + t.relationship + '.', t.provenance);
    });
  }
  if (m.work && m.work.length) {
    h2('Work');
    m.work.forEach(w => {
      line(w.title + ' (' + w.kind + (w.client ? ' for ' + w.client : '') + ')', w.provenance);
      if (w.result) body().text('  Result: ' + safe(w.result));
      if (w.by) body(9, MUTED).text('  Confirmed by ' + safe(w.by.name + (w.by.role ? ', ' + w.by.role : '') + (w.by.domain ? ' (' + w.by.domain + ' email)' : '')) + ' on ' + day(w.by.when) + '.');
    });
  }
  if (m.sources && m.sources.length) {
    h2('Connected sources');
    m.sources.forEach(x => body().text(safe(x.label) + ': connected ' + day(x.since) + (x.synced ? ', last read ' + day(x.synced) : '')));
  }
  h2('How to read this');
  [['verified', 'read from the source by a read-only connection; the owner cannot edit it.'],
    ['imported', 'from a file a platform exported.'],
    ['attested', 'written or confirmed by a customer or client who confirmed their email.'],
    ['connected', 'read automatically from a system the owner runs, such as their own app.'],
    ['self', 'entered by the owner, or paid from the owner\'s own email.']]
    .forEach(([k, text]) => { body(9, COLOR[k], 'Helvetica-Bold').text(P.LABELS[k].text + ': ', { continued: true }); body(9).text(text); });
  doc.moveDown(0.8);
  body(9, MUTED).text('This PDF is a copy. The page at ' + s.url + ' shows the same content and fingerprint. If they differ, trust the page.');
  doc.end();
  return done;
}

module.exports = { VERSION, PER_DAY, isCode, newCode, canonical, fingerprint, short, verify, freeze, make, take, pdf, safe };
