// The revenue goal (2026-11-30): every workspace aims at a yearly revenue
// figure, $1,000,000 unless the member changes it (workspaces.revenue_goal).
//
// "A year" is the last 12 months, counted back from today, so the number moves
// every week instead of resetting each January. Revenue is the income log
// (revenue_entries), which connectors, CSV imports and hand entries all fill.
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

// The first day counted: the same date a year ago, plus one day.
function windowStart(now = new Date()) {
  const d = new Date(Date.UTC(now.getUTCFullYear() - 1, now.getUTCMonth(), now.getUTCDate() + 1));
  return day(d);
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

/**
 * Where the member stands against their goal.
 *  - earned: revenue in the last 12 months
 *  - pct: share of the goal, 0 to 100 (shown with one decimal under 10%)
 *  - left: what is still to come in, 0 once reached
 *  - perMonth: the goal spread over 12 months, the monthly figure it implies
 *  - pace: the last 3 complete months, as a yearly figure, or null with
 *    nothing in them. Arithmetic, not a forecast.
 */
function progress(rows, goal = DEFAULT_GOAL, now = new Date()) {
  const from = windowStart(now);
  const today = day(now);
  const g = goal > 0 ? goal : DEFAULT_GOAL;
  let earned = 0;
  const byMonth = {};
  (rows || []).forEach(r => {
    const d = String(r.entry_date || '').slice(0, 10);
    const amt = Number(r.amount) || 0;
    if (!d || amt <= 0 || d > today) return;
    if (d >= from) earned += amt;
    byMonth[ym(d)] = (byMonth[ym(d)] || 0) + amt;
  });
  earned = round2(earned);
  const cur = ym(today);
  const last3 = [1, 2, 3].map(i => byMonth[addMonths(cur, -i)] || 0);
  const sum3 = last3.reduce((a, b) => a + b, 0);
  const rawPct = 100 * earned / g;
  return {
    goal: g,
    isDefault: g === DEFAULT_GOAL,
    earned,
    pct: rawPct >= 100 ? 100 : rawPct >= 10 ? Math.floor(rawPct) : Math.floor(rawPct * 10) / 10,
    reached: earned >= g,
    left: round2(Math.max(0, g - earned)),
    perMonth: round2(g / 12),
    pace: sum3 > 0 ? round2(sum3 / 3 * 12) : null,
    from
  };
}

module.exports = { DEFAULT_GOAL, MAX_GOAL, parseGoal, goalOf, progress, windowStart };
