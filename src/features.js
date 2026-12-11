// One place to turn parts of the product on and off. Shelved parts stay in
// the code behind a flag, so bringing one back is a one-line change.
const FLAGS = {
  premium:      false,  // pricing page, billing UI, upgrade prompts, Premium gating
  ladder:       false,  // XP, levels, rungs, verified levels
  trophies:     false,  // badges, trophies, milestones, trophy claims
  quests:       true,   // quests, challenges, public cohorts, waitlist — the public side (2026-11-01)
  sprints:      false,  // sprints, sprint tasks, daily check-ins, streaks
  wins:         true,   // wins wall: members share results
  analytics:    false,  // dashboard charts, weekly plans
  friendships:  false,  // friend requests (follows stay on)
  collabs:      true,   // collaborations: seek collaborators
  helpBoard:    true,   // help board: asks, offers, service swaps (needs migrations/2026-11-01_phase1_public_side.sql)
  worksheets:   false,  // the workspace tools (Phase 2)
  orgs:         true,   // accelerator orgs and private cohorts (Phase 3)
  marketplace:  true,   // programs and courses from approved providers (2026-11-03)
  // The social side: feed, reposts, forums and Q&A, public groups, friendships,
  // co-working, skill swaps, wins wall. Off until roughly 500 weekly active
  // members (docs/workspace-builder-plan.md, PR 6 wires it; routes and data stay).
  socialFeed:   false,
  // Claims & tests: shelved 2026-12-11. The tab, Overview card and tile, evidence
  // links to claims, the proof page section and site copy are hidden; data stays.
  claims:       false,
};
module.exports = { FLAGS, on: k => !!FLAGS[k] };
