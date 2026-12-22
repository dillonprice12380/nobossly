// What a public proof page shows, built from the rows src/proof/store.js
// reads. Pure: tested in test/proof.js. Settings decide what is visible; the
// testimonial counts are always stated, displayed and collected, so a page
// never suggests every review is shown when some are hidden.

const P = require('./numbers');
const K = require('./kinds');

// What the income statement layout shows. Exact amounts (for the reader's
// rent check) only when the owner shows exact amounts.
function statementView(st, amount, exact) {
  const month = m => ({ label: m.label, total: amount(m.total), tag: P.shareLabel(m), verifiedPct: m.total > 0 ? Math.floor(100 * m.verified / m.total) : 0 });
  return {
    from: st.months[0].label, to: st.months[st.months.length - 1].label,
    avg3: amount(st.avg3), avg6: amount(st.avg6), avg12: amount(st.avg12), total: amount(st.total),
    low: month(st.low), high: month(st.high), withIncome: st.withIncome, verifiedShare: st.verifiedShare, bank: st.bank,
    label: P.shareLabel(st.months.reduce((t, m) => ({ verified: t.verified + m.verified, imported: t.imported + m.imported, self: t.self + m.self, total: t.total + m.total }), { verified: 0, imported: 0, self: 0, total: 0 })),
    months: st.months.map(month),
    raw: exact ? { avg3: st.avg3, avg12: st.avg12 } : null
  };
}

function build(data, { now = new Date() } = {}) {
  const p = data.project;
  const s = Object.assign({ show_income: true, income_exact: false, show_tests: true, show_testimonials: true, show_connections: true }, p.proof_settings || {});
  const owner = data.owner || {};
  const income = s.show_income ? P.income(data.incomeRows, { sources: p.income_sources, goal: p.goal_monthly, now }) : null;

  const amount = n => (s.income_exact ? P.money(n) : P.band(n));
  let incomeView = null;
  if (income) {
    const label = P.incomeLabel(income);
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
      firstVerified: income.firstVerified,
      customers: P.customers(data.incomeRows, { sources: p.income_sources, now })
    };
    if (p.kind === 'income') incomeView.statement = statementView(P.statement(data.incomeRows, { sources: p.income_sources, now }), amount, !!s.income_exact);
  }

  const metrics = (data.metrics || []).map(m => {
    const auto = m.source === 'app_tracker';
    const sum = P.metricSummary(m, auto ? (data.tracked && data.tracked[m.id]) || [] : data.values);
    return { label: m.label, value: P.fmtUnit(sum.latest, m.unit), day: sum.latestDay, since: sum.since, baseline: sum.baseline != null ? P.fmtUnit(sum.baseline, m.unit) : null, provenance: auto ? 'connected' : 'self', spark: sum.spark, has: sum.latest != null };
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
    income: incomeView, metrics, tests, testimonials,
    work: s.show_work === false ? [] : require('./kits').workList(data.work, 24), tcounts: counts, sources,
    verifiedSince: firstDates[0] || null,
    started: p.created_at,
    updated: now.toISOString()
  };
}

module.exports = { build };
