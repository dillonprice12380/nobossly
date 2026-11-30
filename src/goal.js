// The revenue goal (2026-11-30): every workspace aims at a total revenue
// figure, $1,000,000 unless the member changes it (workspaces.revenue_goal).
//
// It counts all-time revenue: everything in the income log (revenue_entries)
// up to today, which connectors, CSV imports and hand entries all fill. The
// pace is the last 3 complete months; "time to go at this pace" is plain
// arithmetic on that, not a forecast.
//
// Pure arithmetic: no database, no advice. Tested in test/goal.js.

const DEFAULT_GOAL = 1000000;
const MAX_GOAL = 1000000000000;   // workspaces_revenue_goal_range

const round2 = n => Math.round(n * 100) / 100;
const day = d => (d instanceof Date ? d : new Date(d)).toISOString().slice(0, 10);
const ym = d => String(d).slice(0, 7);
function addMonths(m, i) {
  const [y, mo] = m.split('-').map(Number);
  const d = new Date(Date.UTC(y, mo - 1 + i, 1));
  return d.getUTCFullYear() + '-' + String(d.getUTCMonth() + 1).padStart(2, '0');
}

// What the member typed ("250,000", "$1.5m", "750k") as dollars, or null.
function parseGoal(raw) {
  const s = String(raw == null ? '' : raw).trim().toLowerCase().replace(/[$,\s]/g, '');
  const m = /^(\d+(?:\.\d+)?)(k|m|b)?$/.exec(s);
  if (!m) return null;
  const n = Number(m[1]) * ({ k: 1e3, m: 1e6, b: 1e9 }[m[2]] || 1);
  if (!Number.isFinite(n) || n < 1 || n > MAX_GOAL) return null;
  return round2(n);
}

const goalOf = ws => {
  const n = ws && ws.revenue_goal !== undefined && ws.revenue_goal !== null ? Number(ws.revenue_goal) : NaN;
  return n > 0 ? n : DEFAULT_GOAL;
};

// "4 months", "2 years", "2 years 3 months".
function spanLabel(months) {
  const y = Math.floor(months / 12), m = months % 12;
  const part = (n, w) => n + ' ' + w + (n === 1 ? '' : 's');
  return [y ? part(y, 'year') : '', m ? part(m, 'month') : ''].filter(Boolean).join(' ') || 'under a month';
}

/**
 * Where the member stands against their goal.
 *  - earned: all revenue ever logged, up to today
 *  - pct: share of the goal, 0 to 100 (one decimal under 10%)
 *  - left: what is still to come in, 0 once reached
 *  - perMonth: the average of the last 3 complete months, or null with
 *    nothing in them
 *  - toGo: { months, label } to cover what is left at that pace, or null
 *    when there is no pace or it would take over 100 years
 *  - first: the month of the first payment
 */
function progress(rows, goal = DEFAULT_GOAL, now = new Date()) {
  const today = day(now);
  const g = goal > 0 ? goal : DEFAULT_GOAL;
  let earned = 0, first = null;
  const byMonth = {};
  (rows || []).forEach(r => {
    const d = String(r.entry_date || '').slice(0, 10);
    const amt = Number(r.amount) || 0;
    if (!d || amt <= 0 || d > today) return;
    earned += amt;
    if (!first || d < first) first = d;
    byMonth[ym(d)] = (byMonth[ym(d)] || 0) + amt;
  });
  earned = round2(earned);
  const cur = ym(today);
  const sum3 = [1, 2, 3].reduce((a, i) => a + (byMonth[addMonths(cur, -i)] || 0), 0);
  const perMonth = sum3 > 0 ? round2(sum3 / 3) : null;
  const left = round2(Math.max(0, g - earned));
  const months = perMonth && left > 0 ? Math.ceil(left / perMonth) : null;
  const rawPct = 100 * earned / g;
  return {
    goal: g,
    isDefault: g === DEFAULT_GOAL,
    earned,
    pct: rawPct >= 100 ? 100 : rawPct >= 10 ? Math.floor(rawPct) : Math.floor(rawPct * 10) / 10,
    reached: earned >= g,
    left,
    perMonth,
    toGo: months !== null && months <= 1200 ? { months, label: spanLabel(months) } : null,
    first: first ? ym(first) : null
  };
}

module.exports = { DEFAULT_GOAL, MAX_GOAL, parseGoal, goalOf, progress, spanLabel };
