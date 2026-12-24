// The arithmetic behind the workspace and proof pages. Pure functions: no
// database, no Express. Tested in test/proof.js.

// ------------------------------------------------------------- provenance
// Every number and quote on NoBossly carries one of five labels.
const LABELS = {
  verified: { key: 'verified', text: 'Verified', long: 'Verified: read from the source by a connection' },
  imported: { key: 'imported', text: 'Imported', long: 'Imported: from a file exported by the platform' },
  attested: { key: 'attested', text: 'Attested', long: 'Attested: submitted by the customer, email confirmed' },
  connected: { key: 'connected', text: 'Connected', long: 'Connected: read automatically from a system the owner runs' },
  self: { key: 'self', text: 'Self-reported', long: 'Self-reported: entered by the owner' }
};

const PROVIDERS = {
  stripe: 'Stripe', shopify: 'Shopify', gumroad: 'Gumroad', square: 'Square', paypal: 'PayPal',
  impact: 'impact.com', cj: 'CJ', awin: 'Awin', rakuten: 'Rakuten', partnerstack: 'PartnerStack',
  clickbank: 'ClickBank', travelpayouts: 'Travelpayouts', admitad: 'Admitad', plaid: 'Bank deposits'
};

// Where an income row came from: { provenance, provider }.
function originOf(row) {
  const ext = row && row.external_id ? String(row.external_id) : '';
  if (ext) {
    const p = ext.split(':')[0].toLowerCase();
    // Paid from the owner's own email: read from the source, but not arm's length.
    if (row.from_owner) return { provenance: 'self', provider: p, owner: true };
    return { provenance: 'verified', provider: p };
  }
  if (row && row.origin === 'csv') return { provenance: 'imported', provider: 'csv' };
  return { provenance: 'self', provider: 'manual' };
}
const providerLabel = p => PROVIDERS[p] || (p === 'csv' ? 'CSV import' : p === 'manual' ? 'Entered by hand' : p);
// The income badge only looks verified when most of the income is.
const VERIFIED_BADGE_MIN = 80;

// Does a row count toward this project's income? sources null = everything.
function counts(row, sources) {
  if (!Array.isArray(sources) || !sources.length) return true;
  return sources.includes(originOf(row).provider);
}

// ---------------------------------------------------------------- months
const ym = d => String(d).slice(0, 7);
function monthsBack(now, n) {
  const out = [];
  const y = now.getUTCFullYear(), m = now.getUTCMonth();
  for (let i = n - 1; i >= 0; i--) {
    const d = new Date(Date.UTC(y, m - i, 1));
    out.push(d.getUTCFullYear() + '-' + String(d.getUTCMonth() + 1).padStart(2, '0'));
  }
  return out;
}
const monthShort = key => new Date(key + '-01T12:00:00Z').toLocaleDateString('en-US', { month: 'short', timeZone: 'UTC' });
const round2 = n => Math.round(n * 100) / 100;

/**
 * Income for a project: 12 months by provenance, this month so far, the
 * average of the last 3 complete months (the pace), and progress to the
 * monthly goal. Refunds and expenses are not here: rows are revenue only.
 */
function income(rows, { sources = null, goal = null, now = new Date() } = {}) {
  const months = monthsBack(now, 12);
  const by = {};
  months.forEach(k => { by[k] = { key: k, label: monthShort(k), verified: 0, imported: 0, self: 0, total: 0 }; });
  const providers = {};
  let firstVerified = null;
  let all = { verified: 0, imported: 0, self: 0 };
  for (const r of rows || []) {
    if (r.entry_type && r.entry_type !== 'revenue') continue;
    if (!counts(r, sources)) continue;
    const amt = Number(r.amount) || 0;
    if (!(amt > 0)) continue;
    const o = originOf(r);
    all[o.provenance] += amt;
    const pk = o.owner ? o.provider + ':owner' : o.provider;
    providers[pk] = (providers[pk] || 0) + amt;
    if (o.provenance === 'verified' && r.entry_date && (!firstVerified || r.entry_date < firstVerified)) firstVerified = String(r.entry_date).slice(0, 10);
    const k = ym(r.entry_date || '');
    if (by[k]) { by[k][o.provenance] += amt; by[k].total += amt; }
  }
  const series = months.map(k => {
    const m = by[k];
    return { key: k, label: m.label, verified: round2(m.verified), imported: round2(m.imported), self: round2(m.self), total: round2(m.total) };
  });
  const current = series[series.length - 1];
  const complete = series.slice(-4, -1);
  const pace = round2(complete.reduce((s, m) => s + m.total, 0) / 3);
  const paceVerified = round2(complete.reduce((s, m) => s + m.verified, 0) / 3);
  const max = Math.max(1, ...series.map(m => m.total));
  const g = Number(goal) > 0 ? Number(goal) : null;
  const allTotal = all.verified + all.imported + all.self;
  return {
    series, max, current, pace, paceVerified,
    lastMonth: series[series.length - 2],
    total12: round2(series.reduce((s, m) => s + m.total, 0)),
    allTime: { verified: round2(all.verified), imported: round2(all.imported), self: round2(all.self), total: round2(allTotal) },
    verifiedShare: allTotal > 0 ? Math.round(100 * all.verified / allTotal) : 0,
    providers: Object.entries(providers).sort((a, b) => b[1] - a[1]).map(([pk, v]) => {
      const [p, owner] = pk.split(':');
      return { provider: p, label: providerLabel(p) + (owner ? ' (paid by the owner)' : ''), amount: round2(v), provenance: owner || p === 'manual' ? 'self' : p === 'csv' ? 'imported' : 'verified' };
    }),
    firstVerified,
    goal: g,
    progress: g ? Math.min(100, Math.round(100 * pace / g)) : null,
    gap: g ? round2(Math.max(0, g - pace)) : null
  };
}

/**
 * An income statement for a landlord or lender: the last 12 complete months,
 * their averages, the lowest and highest month and how many had any income.
 * `bank` says whether bank deposits (marked income by the owner) are in it.
 */
function statement(rows, { sources = null, now = new Date() } = {}) {
  const keys = monthsBack(now, 13).slice(0, 12);
  const by = {};
  keys.forEach(k => { by[k] = { verified: 0, imported: 0, self: 0, total: 0 }; });
  let bank = false;
  for (const r of rows || []) {
    if (r.entry_type && r.entry_type !== 'revenue') continue;
    if (!counts(r, sources)) continue;
    const amt = Number(r.amount) || 0;
    if (!(amt > 0)) continue;
    const m = by[ym(r.entry_date || '')];
    if (!m) continue;
    const o = originOf(r);
    m[o.provenance] += amt; m.total += amt;
    if (o.provider === 'plaid' && o.provenance === 'verified') bank = true;
  }
  const months = keys.map(k => ({ key: k, label: monthShort(k) + ' ' + k.slice(0, 4), verified: round2(by[k].verified), imported: round2(by[k].imported), self: round2(by[k].self), total: round2(by[k].total) }));
  const avg = n => round2(months.slice(-n).reduce((s, m) => s + m.total, 0) / n);
  const total = months.reduce((s, m) => s + m.total, 0), verified = months.reduce((s, m) => s + m.verified, 0);
  const low = months.reduce((a, m) => (m.total < a.total ? m : a), months[0]);
  const high = months.reduce((a, m) => (m.total > a.total ? m : a), months[0]);
  return {
    months, avg3: avg(3), avg6: avg(6), avg12: avg(12), total: round2(total),
    verifiedShare: total > 0 ? Math.floor(100 * verified / total) : 0,
    withIncome: months.filter(m => m.total > 0).length, low, high, bank
  };
}

// The label on a proof page's income: 'verified' only when most of it is,
// 'mixed' when some is, otherwise where the rest came from.
function incomeLabel(inc) {
  return inc ? shareLabel(inc.allTime) : 'self';
}
// The same rule for any { verified, imported, self, total }, such as one month.
function shareLabel(t) {
  if (!t || !(t.total > 0)) return 'self';
  if (100 * t.verified >= VERIFIED_BADGE_MIN * t.total) return 'verified';
  if (t.verified > 0) return 'mixed';
  return t.imported > 0 ? 'imported' : 'self';
}

// Paying customers over the last 12 months, from verified payments whose source
// reported the payer (payer_key, a per-member hash of their email). Payments
// from the owner are left out. Null when no payer is known.
function customers(rows, { sources = null, now = new Date() } = {}) {
  const start = monthsBack(now, 12)[0];
  const by = new Map();
  let known = 0, verified = 0;
  for (const r of rows || []) {
    if (r.entry_type && r.entry_type !== 'revenue') continue;
    if (!counts(r, sources) || ym(r.entry_date || '') < start) continue;
    const amt = Number(r.amount) || 0;
    if (!(amt > 0) || originOf(r).provenance !== 'verified') continue;
    verified += amt;
    if (!r.payer_key) continue;
    known += amt;
    by.set(r.payer_key, (by.get(r.payer_key) || 0) + amt);
  }
  if (!by.size) return null;
  const top = [...by.values()].reduce((a, b) => Math.max(a, b), 0);
  return { count: by.size, topShare: Math.round(100 * top / known), knownShare: Math.round(100 * known / verified) };
}

// A dollar range for proof pages that hide exact income.
const BANDS = [0, 100, 500, 1000, 2500, 5000, 10000, 25000, 50000, 100000, 250000];
function band(n) {
  const v = Number(n) || 0;
  if (v <= 0) return '$0';
  for (let i = 1; i < BANDS.length; i++) if (v < BANDS[i]) return money(BANDS[i - 1]) + ' to ' + money(BANDS[i]);
  return 'over ' + money(BANDS[BANDS.length - 1]);
}

function money(n, cur = 'USD') {
  const v = Number(n) || 0;
  const whole = Math.abs(v) >= 1000 || Number.isInteger(v);
  try { return v.toLocaleString('en-US', { style: 'currency', currency: cur, maximumFractionDigits: whole ? 0 : 2, minimumFractionDigits: 0 }); } catch (_) { return '$' + Math.round(v); }
}
const num = n => (n == null || n === '' ? '-' : Number(n).toLocaleString('en-US', { maximumFractionDigits: 2 }));
function fmtUnit(v, unit) {
  if (v == null || v === '') return '-';
  if (unit === 'money') return money(v);
  if (unit === 'percent') return num(v) + '%';
  return num(v);
}

// --------------------------------------------------------------- metrics
// Latest value, change from baseline, and progress to target.
function metricSummary(metric, values) {
  const list = (values || []).filter(v => v.metric_id === metric.id).sort((a, b) => (a.day < b.day ? -1 : 1));
  const last = list[list.length - 1] || null;
  const base = metric.baseline != null ? Number(metric.baseline) : (list[0] ? Number(list[0].value) : null);
  const latest = last ? Number(last.value) : null;
  const target = metric.target != null ? Number(metric.target) : null;
  let progress = null;
  if (latest != null && target != null && base != null && target !== base) {
    progress = Math.max(0, Math.min(100, Math.round(100 * (latest - base) / (target - base))));
  }
  const change = latest != null && base != null ? round2(latest - base) : null;
  const improving = change == null ? null : (metric.direction === 'down' ? change < 0 : change > 0);
  const recent = list.slice(-12);
  const hi = Math.max(1, ...recent.map(v => Math.abs(Number(v.value) || 0)));
  return {
    latest, latestDay: last ? last.day : null, baseline: base, target, progress, change, improving,
    count: list.length, since: list[0] ? list[0].day : null,
    spark: recent.map(v => Math.round(100 * Math.abs(Number(v.value) || 0) / hi))
  };
}

// ---------------------------------------------------------- channel tests
// Each channel: cash spent, hours spent, leads, customers. Time is valued at
// the test's hourly rate so channels that cost time and channels that cost
// money can be compared.
function channelResults(test) {
  const rate = Number(test && test.hourly_rate) || 0;
  const rows = (Array.isArray(test && test.channels) ? test.channels : []).map(c => {
    const cash = Math.max(0, Number(c.cash) || 0);
    const hours = Math.max(0, Number(c.hours) || 0);
    const leads = Math.max(0, Math.floor(Number(c.leads) || 0));
    const customers = Math.max(0, Math.floor(Number(c.customers) || 0));
    const cost = round2(cash + hours * rate);
    return {
      name: String(c.name || '').slice(0, 60) || 'Channel', cash, hours, leads, customers, cost,
      perLead: leads ? round2(cost / leads) : null,
      perCustomer: customers ? round2(cost / customers) : null,
      leadToCustomer: leads ? Math.round(100 * customers / leads) : null
    };
  });
  const withCustomers = rows.filter(r => r.perCustomer != null);
  const withLeads = rows.filter(r => r.perLead != null);
  let best = null, basis = null;
  if (withCustomers.length) { best = withCustomers.reduce((a, b) => (b.perCustomer < a.perCustomer ? b : a)); basis = 'customer'; }
  else if (withLeads.length) { best = withLeads.reduce((a, b) => (b.perLead < a.perLead ? b : a)); basis = 'lead'; }
  const totalCost = round2(rows.reduce((s, r) => s + r.cost, 0));
  return { rows, best: best ? best.name : null, basis, totalCost, rate };
}

// ------------------------------------------------------------- channels
// Every place a project finds customers, with the numbers that show which
// ones matter. Numbers come from four places, kept apart so nothing is
// counted twice and each can be labeled:
//   entries   typed in or imported from a CSV export (per period)
//   links     clicks on the channel's tracked links, counted by NoBossly
//   leads     the project's lead list (leads by channel, won ones as customers)
//   tracker   an app-data counter filtered to this channel (sign-ups per day)
const CHANNEL_KINDS = {
  social: 'Social media', video: 'Video', search: 'Search', ads: 'Paid ads', email: 'Email', content: 'Content and blog',
  referral: 'Referrals and word of mouth', events: 'Events', partners: 'Partners and affiliates', marketplace: 'Marketplace',
  outreach: 'Direct outreach', other: 'Other'
};
const RANK_BY = {
  customers: 'Customers', revenue: 'Revenue', leads: 'Leads', clicks: 'Clicks', reach: 'Reach', return: 'Revenue for each $1 spent', perCustomer: 'Lowest cost per customer'
};
const same = (a, b) => String(a || '').trim().toLowerCase() === String(b || '').trim().toLowerCase();
function channelImpact(channels, { entries = [], linkDays = [], links = [], leads = [], trackerDays = [], connDays = [], accounts = [], since = null, hourValue = 0, rankBy = 'customers' } = {}) {
  const inWindow = d => !since || String(d || '').slice(0, 10) >= since;
  const rate = Math.max(0, Number(hourValue) || 0);
  const rows = (channels || []).filter(c => !c.archived_at).map(c => {
    const es = entries.filter(e => e.channel_id === c.id && inWindow(e.period_start));
    const sum = k => es.reduce((s, e) => s + (Number(e[k]) || 0), 0);
    const has = k => es.some(e => e[k] != null);
    const myLinks = links.filter(l => l.channel_id === c.id).map(l => l.id);
    const linkClicks = linkDays.filter(d => myLinks.includes(d.link_id) && inWindow(d.day)).reduce((s, d) => s + (Number(d.clicks) || 0), 0);
    const ls = leads.filter(l => same(l.channel, c.name) && inWindow(l.came_in_at));
    const won = ls.filter(l => l.stage === 'won');
    const tr = c.tracker_ref ? trackerDays.filter(d => d.connection_id + ':' + d.tracker === c.tracker_ref && inWindow(d.day)).reduce((s, d) => s + (Number(d.new_items) || 0), 0) : 0;
    // A connected account (Instagram): views count as reach, link taps as
    // clicks, and followers gained is the change in the daily follower count.
    const cd = c.connection_id ? connDays.filter(x => x.connection_id === c.connection_id && inWindow(x.day)) : [];
    const cdSum = k => cd.reduce((s, x) => s + (Number(x[k]) || 0), 0);
    const snaps = cd.filter(x => x.followers_total != null).sort((a, b) => String(a.day).localeCompare(String(b.day)));
    const connReach = cd.some(x => x.views != null) ? cdSum('views') : (cd.some(x => x.reach != null) ? cdSum('reach') : null);
    const connClicks = cdSum('link_taps');
    const connFollowers = snaps.length > 1 ? Number(snaps[snaps.length - 1].followers_total) - Number(snaps[0].followers_total) : null;
    const spend = round2(sum('spend')), hours = round2(sum('hours'));
    // Key events read from Google Analytics (sign-ups and the like) count as leads.
    const leadsN = sum('leads') + ls.length + (c.tracker_as === 'leads' ? tr : 0) + cdSum('conversions');
    // Whether anything on this channel can see each number at all. Without a
    // source, a zero would only mean "nobody is counting", so pages say that.
    const tracked = c.tracker_ref ? c.tracker_as : null;
    const known = {
      reach: has('reach') || connReach != null,
      clicks: has('clicks') || myLinks.length > 0 || cd.some(x => x.link_taps != null),
      leads: has('leads') || ls.length > 0 || Number(c.lead_views) > 0 || tracked === 'leads' || cd.some(x => x.conversions != null),
      customers: has('customers') || ls.length > 0 || tracked === 'customers',
      revenue: has('revenue') || won.length > 0,
      spend: es.some(e => Number(e.spend) > 0 || Number(e.hours) > 0)
    };
    const customers = sum('customers') + won.length + (c.tracker_as === 'customers' ? tr : 0);
    const revenue = round2(sum('revenue') + won.reduce((s, l) => s + (Number(l.value) || 0), 0));
    const cost = round2(spend + hours * rate);
    const sources = [];
    if (es.some(e => e.source === 'manual')) sources.push('entered');
    if (es.some(e => e.source === 'csv')) sources.push('imported');
    const acct = c.connection_id ? (accounts || []).find(a => a.id === c.connection_id) : null;
    if (acct && acct.provider === 'custom') sources.push('custom');
    else if (es.some(e => e.source === 'connector') || c.connection_id) sources.push('connector');
    if (myLinks.length) sources.push('links');
    if (ls.length) sources.push('leads');
    if (c.tracker_ref) sources.push('tracker');
    return {
      id: c.id, name: c.name, kind: c.kind || 'other', url: c.url || null,
      spend, hours, cost, reach: has('reach') || connReach != null ? sum('reach') + (connReach || 0) : null, clicks: sum('clicks') + linkClicks + connClicks, linkClicks,
      followers: has('followers') || connFollowers != null ? sum('followers') + (connFollowers || 0) : null, leads: leadsN, customers, revenue,
      connected: c.connection_id ? { days: cd.filter(x => x.views != null || x.reach != null || x.link_taps != null).length, reach: connReach, clicks: connClicks, followers: connFollowers } : null,
      known, leadsFrom: { list: ls.length, confirmed: ls.filter(l => l.confirmed_at).length, account: cd.some(x => x.conversions != null) ? cdSum('conversions') : null, app: tracked === 'leads' ? tr : null, typed: has('leads') ? sum('leads') : null },
      fromLeadList: { leads: ls.length, won: won.length }, fromTracker: c.tracker_ref ? tr : null,
      perLead: leadsN && cost ? round2(cost / leadsN) : null,
      perCustomer: customers && cost ? round2(cost / customers) : null,
      return: cost && revenue ? round2(revenue / cost) : null,
      entries: es.length, sources
    };
  });
  const key = RANK_BY[rankBy] ? rankBy : 'customers';
  const val = r => (key === 'perCustomer' ? (r.perCustomer == null ? Infinity : r.perCustomer) : (r[key] == null ? -1 : r[key]));
  rows.sort((a, b) => (key === 'perCustomer' ? val(a) - val(b) : val(b) - val(a)) || b.customers - a.customers || b.revenue - a.revenue || a.name.localeCompare(b.name));
  const totals = ['spend', 'hours', 'cost', 'reach', 'clicks', 'leads', 'customers', 'revenue', 'followers'].reduce((o, k) => { o[k] = round2(rows.reduce((s, r) => s + (Number(r[k]) || 0), 0)); return o; }, {});
  totals.known = ['reach', 'clicks', 'leads', 'customers', 'revenue', 'spend'].reduce((o, k) => { o[k] = rows.some(r => r.known[k]); return o; }, {});
  rows.forEach(r => {
    r.share = totals.customers ? Math.round(100 * r.customers / totals.customers) : null;
    const v = val(r), top = rows.length ? val(rows[0]) : 0;
    r.bar = key === 'perCustomer' ? (r.perCustomer == null ? 0 : Math.round(100 * top / r.perCustomer)) : (top > 0 && v > 0 ? Math.round(100 * v / top) : 0);
  });
  return { rows, totals, rankBy: key, rate, top: rows.length && val(rows[0]) > 0 && val(rows[0]) !== Infinity ? rows[0].name : null };
}

// A connected social account (Instagram, Facebook, TikTok, LinkedIn) over set windows: what its posts earned
// (posts published in the window, lifetime totals per post) and what the
// account did (daily totals, as far back as NoBossly has read).
const IG_WINDOWS = [['1', 'Last 24 hours'], ['7', 'Last 7 days'], ['30', 'Last 30 days'], ['60', 'Last 60 days'], ['90', 'Last 90 days'], ['182', 'Last 6 months'], ['365', 'Last 12 months'], ['all', 'All time']];
function instagramSummary(conn, media = [], days = [], { now = new Date() } = {}) {
  const meta = (conn && conn.meta) || {};
  const sumOf = (list, k) => { const has = list.some(x => x[k] != null); return has ? list.reduce((s, x) => s + (Number(x[k]) || 0), 0) : null; };
  const sortedDays = days.filter(d => d.connection_id === conn.id).sort((a, b) => String(a.day).localeCompare(String(b.day)));
  const active = d => d.views != null || d.reach != null || d.likes != null || d.link_taps != null || d.conversions != null;
  const firstDay = sortedDays.find(active);
  const windows = IG_WINDOWS.map(([key, label]) => {
    const cutoff = key === 'all' ? null : new Date(now.getTime() - Number(key) * 86400000);
    const posts = media.filter(m => m.connection_id === conn.id && (!cutoff || new Date(m.posted_at) >= cutoff));
    const dayCut = cutoff ? cutoff.toISOString().slice(0, 10) : null;
    // Days are whole days; "last 24 hours" uses yesterday, the latest full day.
    const ds = sortedDays.filter(d => (!dayCut || d.day >= dayCut) && d.day < now.toISOString().slice(0, 10) && active(d));
    const snaps = sortedDays.filter(d => d.followers_total != null && (!dayCut || d.day >= dayCut));
    const top = posts.slice().sort((a, b) => ((Number(b.interactions) || (Number(b.likes) || 0) + (Number(b.comments) || 0)) - (Number(a.interactions) || (Number(a.likes) || 0) + (Number(a.comments) || 0)))).slice(0, 4);
    return {
      key, label,
      posts: { count: posts.length, likes: sumOf(posts, 'likes'), comments: sumOf(posts, 'comments'), saves: sumOf(posts, 'saves'), shares: sumOf(posts, 'shares'), views: sumOf(posts, 'views'), reach: sumOf(posts, 'reach'), interactions: sumOf(posts, 'interactions'), top },
      account: { days: ds.length, views: sumOf(ds, 'views'), reach: sumOf(ds, 'reach'), conversions: sumOf(ds, 'conversions'), likes: sumOf(ds, 'likes'), comments: sumOf(ds, 'comments'), saves: sumOf(ds, 'saves'), shares: sumOf(ds, 'shares'), interactions: sumOf(ds, 'interactions'), linkTaps: sumOf(ds, 'link_taps'),
        followersGained: snaps.length > 1 ? Number(snaps[snaps.length - 1].followers_total) - Number(snaps[0].followers_total) : null,
        likesGained: (l => (l.length > 1 ? Number(l[l.length - 1].likes_total) - Number(l[0].likes_total) : null))(sortedDays.filter(d => d.likes_total != null && (!dayCut || d.day >= dayCut))),
        partial: !!(cutoff && firstDay && firstDay.day > dayCut) || key === 'all' }
    };
  });
  return { id: conn.id, provider: conn.provider || 'instagram', name: conn.account_name, posts: meta.posts ?? null, likesTotal: meta.likes_total ?? null, link: meta.link || null,
    topQueries: Array.isArray(meta.top_queries) ? meta.top_queries : [], topChannels: Array.isArray(meta.top_channels) ? meta.top_channels : [], topSources: Array.isArray(meta.top_sources) ? meta.top_sources : [], topPages: Array.isArray(meta.top_pages) ? meta.top_pages : [], topSince: meta.top_since || null, followers: meta.followers ?? null, followersAtLeast: meta.followers_at_least ?? null, map: meta.map || null, following: meta.following ?? null, picture: meta.picture || null,
    displayName: meta.name || null, since: firstDay ? firstDay.day : null, postsRead: media.filter(m => m.connection_id === conn.id).length, windows };
}

// A CSV export from an ad platform, social network or email tool, turned into
// one row per month. `map` names the column for each field.
const CHANNEL_FIELDS = ['spend', 'reach', 'clicks', 'followers', 'leads', 'customers', 'revenue'];
function channelCsvGuess(headers) {
  const h = headers.map(x => String(x || '').toLowerCase());
  const find = (...res) => { const i = h.findIndex(x => res.some(r => r.test(x))); return i < 0 ? '' : String(i); };
  return {
    date: find(/^date$/, /^day$/, /reporting starts/, /^date\b/, /\bdate\b/, /^month$/, /^week/, /^time/),
    spend: find(/amount spent/, /^cost\b/, /^spend/, /\bspend\b/, /^cost /, /budget spent/),
    reach: find(/^impressions/, /^reach/, /^views/, /^video views/, /^plays/, /^opens/, /impressions/),
    clicks: find(/link clicks/, /^clicks/, /\bclicks\b/, /^visits/, /^sessions/, /profile visits/, /website clicks/),
    followers: find(/followers gained/, /new followers/, /subscribers gained/, /^subscribers/, /^follows/, /net followers/, /^followers/, /new subscribers/),
    leads: find(/^leads/, /\bleads\b/, /^sign.?ups/, /^results$/, /^registrations/, /^contacts/),
    customers: find(/^purchases/, /^conversions/, /^orders/, /^customers/, /^sales$/),
    revenue: find(/purchase.*value/, /conversion value/, /^revenue/, /\brevenue\b/, /^estimated revenue/, /^sales amount/)
  };
}
function channelCsvPlan(rows, map, { dateOf, amountOf, dmy = null } = {}) {
  const months = {};
  let used = 0, skipped = 0;
  for (const r of rows) {
    const rawD = map.date === '' || map.date == null ? '' : String(r[+map.date] == null ? '' : r[+map.date]).trim();
    const d = !rawD ? null : (/^\d{4}-\d{2}$/.test(rawD) ? rawD + '-01' : dateOf(rawD, dmy));
    if (!d) { skipped++; continue; }
    const m = d.slice(0, 7) + '-01';
    const o = months[m] = months[m] || { period_start: m, rows: 0 };
    o.rows++; used++;
    CHANNEL_FIELDS.forEach(f => {
      if (map[f] === '' || map[f] == null) return;
      const v = amountOf(r[+map[f]]);
      if (v == null || !isFinite(v)) return;
      o[f] = (o[f] || 0) + v;
    });
  }
  const list = Object.values(months).sort((a, b) => a.period_start.localeCompare(b.period_start)).map(o => {
    const out = { period_start: o.period_start, rows: o.rows };
    CHANNEL_FIELDS.forEach(f => { if (o[f] != null) out[f] = f === 'spend' || f === 'revenue' ? round2(Math.max(0, o[f])) : Math.round(f === 'followers' ? o[f] : Math.max(0, o[f])); });
    return out;
  });
  return { months: list, used, skipped };
}

// ------------------------------------------------------------------ leads
// A lead from a lead link counts once the person confirms their email, or the
// member vouches for it. Until then it waits, so spam never inflates a number.
const leadCounts = l => l.source !== 'form' || !!l.confirmed_at || !!l.accepted_at;
// How sure we are a lead is real: they paid (l.paid, matched by email to a
// verified payment), they confirmed their email, or the member says so.
function leadProof(l) {
  if (l.paid) return { key: 'verified', text: 'Paid', why: 'A payment from this email address came in through ' + (l.paid.source || 'a connected account') + '.' };
  if (l.confirmed_at) return { key: 'attested', text: 'Email confirmed', why: 'They filled in your lead form and confirmed their email address.' };
  return { key: 'self', text: 'Added by you', why: l.source === 'form' ? 'They filled in your lead form but did not confirm. You counted it.' : 'You typed this in.' };
}
function leadStats(leads) {
  const list = leads || [];
  const won = list.filter(l => l.stage === 'won').length;
  const lost = list.filter(l => l.stage === 'lost').length;
  const open = list.length - won - lost;
  const waits = list.filter(l => l.first_reply_at && l.came_in_at)
    .map(l => (new Date(l.first_reply_at) - new Date(l.came_in_at)) / 3600000)
    .filter(h => h >= 0).sort((a, b) => a - b);
  const median = waits.length ? waits[Math.floor((waits.length - 1) / 2)] : null;
  const byChannel = {};
  list.forEach(l => {
    const k = l.channel || 'Not set';
    byChannel[k] = byChannel[k] || { channel: k, leads: 0, won: 0 };
    byChannel[k].leads++; if (l.stage === 'won') byChannel[k].won++;
  });
  return {
    total: list.length, open, won, lost,
    closeRate: won + lost ? Math.round(100 * won / (won + lost)) : null,
    medianReplyHours: median == null ? null : round2(median),
    within1h: waits.length ? Math.round(100 * waits.filter(h => h <= 1).length / waits.length) : null,
    wonValue: round2(list.filter(l => l.stage === 'won').reduce((s, l) => s + (Number(l.value) || 0), 0)),
    byChannel: Object.values(byChannel).sort((a, b) => b.leads - a.leads)
  };
}
function hoursText(h) {
  if (h == null) return '-';
  if (h < 1) return Math.max(1, Math.round(h * 60)) + ' min';
  if (h < 48) return (Math.round(h * 10) / 10) + ' h';
  return Math.round(h / 24) + ' days';
}

// --------------------------------------------------------------- claims
function claimCounts(claims) {
  const c = { total: 0, untested: 0, testing: 0, supported: 0, refuted: 0, mixed: 0 };
  (claims || []).forEach(x => { c.total++; if (c[x.status] != null) c[x.status]++; });
  return c;
}
// The claims that matter most, untested ones first.
const byRisk = claims => (claims || []).slice().sort((a, b) =>
  (a.status === 'untested' ? 0 : a.status === 'testing' ? 1 : 2) - (b.status === 'untested' ? 0 : b.status === 'testing' ? 1 : 2)
  || (b.risk || 0) - (a.risk || 0) || String(a.created_at).localeCompare(String(b.created_at)));

// -------------------------------------------------------- testimonials
function testimonialLabel(t) {
  if (t.source === 'self' || t.from_owner) return 'self';
  return t.email_confirmed_at ? 'attested' : 'self';
}
function testimonialCounts(list) {
  const all = list || [];
  return {
    collected: all.length,
    displayed: all.filter(t => t.displayed && (t.source === 'self' || t.consent_public)).length,
    attested: all.filter(t => testimonialLabel(t) === 'attested').length,
    waiting: all.filter(t => t.source === 'form' && !t.email_confirmed_at).length
  };
}

// ----------------------------------------------------------------- weeks
function weekStart(d = new Date()) {
  const x = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
  const day = x.getUTCDay();
  x.setUTCDate(x.getUTCDate() - ((day + 6) % 7));
  return x.toISOString().slice(0, 10);
}

// ------------------------------------------------------------------ slugs
function slugify(name) {
  return String(name || '').toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 48) || 'project';
}
function newSlug(name, rand = () => Math.random().toString(36).slice(2, 6)) {
  let base = slugify(name);
  if (base.length < 3) base = (base + '-project').replace(/^-/, '');
  return (base + '-' + rand()).replace(/[^a-z0-9-]/g, '').slice(0, 60);
}
const isSlug = s => /^[a-z0-9][a-z0-9-]{2,59}$/.test(String(s || ''));

// ------------------------------------------------------- getting started
// The first steps for a new project, done or not. They come from the data,
// so nothing has to be ticked by hand.
// ------------------------------------------------------------ weekly goal
// A goal for the week, counted from the project where it can be.
const GOAL_MEASURES = {
  leads: { label: 'New leads', unit: 'leads', auto: true },
  customers: { label: 'Customers won', unit: 'customers', auto: true },
  income: { label: 'Income earned', unit: 'dollars', auto: true, money: true },
  evidence: { label: 'Notes and interviews logged', unit: 'notes', auto: true },
  testimonials: { label: 'Testimonials collected', unit: 'testimonials', auto: true },
  tests: { label: 'Tests finished', unit: 'tests', auto: true, feature: 'claims' },
  count: { label: 'My own count (I add to it)', unit: 'done', auto: false },
  none: { label: 'Just check it off when it\'s done', unit: '', auto: false }
};
const addDays = (day, n) => { const d = new Date(day + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const inWeek = (v, week) => { if (!v) return false; const d = String(v).slice(0, 10); return d >= week && d < addDays(week, 7); };

// How far a week's goal has got. data: { leads, evidence, testimonials, experiments, income, sources }
function goalProgress(c, data = {}) {
  if (!c || !c.goal) return null;
  const m = GOAL_MEASURES[c.goal_measure] ? c.goal_measure : 'none';
  const w = c.week_start;
  let value;
  if (m === 'leads') value = (data.leads || []).filter(l => inWeek(l.came_in_at || l.created_at, w)).length;
  else if (m === 'customers') value = (data.leads || []).filter(l => l.stage === 'won' && inWeek(l.closed_at || l.updated_at, w)).length;
  else if (m === 'income') value = Math.round((data.income || []).filter(r => (!r.entry_type || r.entry_type === 'revenue') && counts(r, data.sources) && inWeek(r.entry_date, w)).reduce((a, r) => a + (Number(r.amount) > 0 ? Number(r.amount) : 0), 0) * 100) / 100;
  else if (m === 'evidence') value = (data.evidence || []).filter(e => inWeek(e.created_at, w)).length;
  else if (m === 'testimonials') value = (data.testimonials || []).filter(t => inWeek(t.created_at, w)).length;
  else if (m === 'tests') value = (data.experiments || []).filter(x => x.status === 'done' && inWeek(x.finished_at, w)).length;
  else if (m === 'count') value = Number(c.goal_progress) || 0;
  else value = c.goal_done ? 1 : 0;
  const target = m === 'none' ? 1 : (Number(c.goal_target) > 0 ? Number(c.goal_target) : null);
  const done = m === 'none' ? !!c.goal_done : (target != null ? value >= target : !!c.goal_done);
  return { measure: m, def: GOAL_MEASURES[m], value, target, done, pct: target ? Math.min(100, Math.round(value / target * 100)) : (done ? 100 : 0), weekEnd: addDays(w, 6) };
}

function firstSteps(p, { claims = 0, evidence = 0, connections = 0, incomeRows = 0, metrics = 0 } = {}) {
  return [
    { key: 'goal', text: 'Set your monthly income goal', done: Number(p.goal_monthly) > 0, href: '/app/p/' + p.id + '/numbers#goal' },
    ...(require('../features').on('claims') ? [{ key: 'claim', text: 'Write down what you need to prove', done: claims > 0, href: '/app/p/' + p.id + '/tests' }] : []),
    ...(require('./kinds').tabShown(p, 'evidence') ? [{ key: 'evidence', text: 'Log a conversation, quote or note', done: evidence > 0, href: '/app/p/' + p.id + '/evidence' }] : []),
    { key: 'connect', text: 'Connect where your money or users are', done: connections > 0 || incomeRows > 0, href: '/connections' },
    ...(require('./kinds').tabShown(p, 'proof') ? [{ key: 'publish', text: 'Publish your ' + require('./kinds').tabLabel(p, 'proof').toLowerCase(), done: !!p.proof_published, href: '/app/p/' + p.id + '/proof' }] : [])
  ];
}

module.exports = { leadCounts, leadProof, round2,
  GOAL_MEASURES, goalProgress,
  LABELS, PROVIDERS, originOf, providerLabel, counts, monthsBack, income, band, money, num, fmtUnit,
  incomeLabel, VERIFIED_BADGE_MIN, customers, metricSummary, channelResults, channelImpact, instagramSummary, IG_WINDOWS, channelCsvGuess, channelCsvPlan, CHANNEL_KINDS, CHANNEL_FIELDS, RANK_BY, leadStats, hoursText, claimCounts, byRisk, testimonialLabel, testimonialCounts,
  weekStart, statement, shareLabel, slugify, newSlug, isSlug, firstSteps
};
