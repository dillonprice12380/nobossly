// What a public proof page shows, built from the rows src/proof/store.js
// reads. Pure: tested in test/proof.js. Settings decide what is visible; the
// testimonial counts are always stated, displayed and collected, so a page
// never suggests every review is shown when some are hidden.

const P = require('./numbers');
const K = require('./kinds');

function build(data, { now = new Date() } = {}) {
  const p = data.project;
  const s = Object.assign({ show_income: true, income_exact: false, show_tests: true, show_testimonials: true, show_connections: true }, p.proof_settings || {});
  const owner = data.owner || {};
  const income = s.show_income ? P.income(data.incomeRows, { sources: p.income_sources, goal: p.goal_monthly, now }) : null;

  const amount = n => (s.income_exact ? P.money(n) : P.band(n));
  let incomeView = null;
  if (income) {
    const label = income.allTime.total > 0 && income.verifiedShare === 100 ? 'verified'
      : income.allTime.verified > 0 ? 'verified' : income.allTime.imported > 0 ? 'imported' : 'self';
    incomeView = {
      exact: !!s.income_exact,
      pace: amount(income.pace), paceRaw: income.pace,
      goal: income.goal ? P.money(income.goal) : null,
      goalLabel: p.goal_label || null,
      goalBy: p.goal_by || null,
      progress: income.progress,
      verifiedShare: income.verifiedShare,
      label,
      providers: income.providers.map(x => ({ label: x.label, provenance: x.provenance })),
      series: income.series.map(m => ({ label: m.label, verified: m.verified, imported: m.imported, self: m.self, total: m.total })),
      max: income.max,
      hasAny: income.allTime.total > 0,
      firstVerified: income.firstVerified
    };
  }

  const metrics = (data.metrics || []).map(m => {
    const auto = m.source === 'app_tracker';
    const sum = P.metricSummary(m, auto ? (data.tracked && data.tracked[m.id]) || [] : data.values);
    return { label: m.label, value: P.fmtUnit(sum.latest, m.unit), day: sum.latestDay, since: sum.since, baseline: sum.baseline != null ? P.fmtUnit(sum.baseline, m.unit) : null, provenance: auto ? 'verified' : 'self', spark: sum.spark, has: sum.latest != null };
  }).filter(m => m.has);

  let tests = null;
  if (s.show_tests && require('../features').on('claims')) {
    const claims = data.claims || [];
    const done = (data.experiments || []).filter(x => x.status === 'done');
    tests = {
      counts: P.claimCounts(claims),
      experiments: done.length,
      running: (data.experiments || []).filter(x => x.status === 'running').length,
      learned: done.filter(x => x.learned).slice(0, 6).map(x => ({ title: x.title, outcome: x.outcome, learned: x.learned, when: x.finished_at }))
    };
  }

  const all = data.testimonials || [];
  const counts = P.testimonialCounts(all);
  const testimonials = s.show_testimonials ? all.filter(t => t.displayed && (t.source === 'self' || t.consent_public))
    .sort((a, b) => (P.testimonialLabel(b) === 'attested') - (P.testimonialLabel(a) === 'attested') || String(b.created_at).localeCompare(String(a.created_at)))
    .slice(0, 12)
    .map(t => ({ quote: t.quote, name: t.author_name, context: t.author_context, relationship: K.RELATIONSHIPS[t.relationship] || 'Other', result: t.result, provenance: P.testimonialLabel(t), when: t.created_at })) : [];

  let sources = [];
  if (s.show_connections && data.connections) {
    sources = (data.connections.pay || []).filter(c => c.status !== 'error').map(c => ({ label: P.providerLabel(c.provider), since: c.created_at, synced: c.last_synced_at }))
      .concat((data.connections.data || []).filter(c => c.status === 'active').map(c => ({ label: 'App database (' + (c.label || c.provider) + ')', since: c.created_at, synced: c.last_synced_at })));
  }
  const firstDates = sources.map(x => x.since).concat(income && income.firstVerified ? [income.firstVerified] : []).filter(Boolean).sort();

  return {
    name: p.name,
    slug: p.slug,
    kind: K.get(p.kind),
    headline: s.headline || p.one_liner || null,
    owner: { name: owner.display_name || owner.username || null, avatar: owner.avatar_url || null },
    contact: s.contact_url ? { url: s.contact_url, label: s.contact_label || 'Get in touch' } : null,
    income: incomeView, metrics, tests, testimonials, tcounts: counts, sources,
    verifiedSince: firstDates[0] || null,
    started: p.created_at,
    updated: now.toISOString()
  };
}

module.exports = { build };
