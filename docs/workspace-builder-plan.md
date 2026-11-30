# Workspace builder: plan for review

Status: audit done 2026-11-30. Waiting on Dillon's approval before Phase 1.

The goal: every member gets one or more workspaces built from a template, each
aimed at one of two finish lines.

- **Fit** (builders): proof that a specific group of customers wants this,
  pays for it, and comes back.
- **Floor** (earners): income that reliably covers what they need each month,
  spread across enough sources that losing one does not sink them, then
  growing.

The product in one line: pick a template, connect your numbers, see how far
you are from Fit or Floor, and get the next step. No AI: every stage, score and
next step is a rule in config plus arithmetic.

---

## 1. What is there today (audit)

### Members and data (Supabase `wzuptydjilpqafhwtbwq`, read 2026-11-30)

| | Today |
|---|---|
| Members | 16. Paths: none 8, freelancer 2, software 2, exploring 2, creator 1, online_store 1. Subpaths set: 3 |
| `workspace_docs` | 2 rows (a Business Model Canvas, a persona) |
| `metric_entries` | 4 rows (`fl_active_clients`, `sw_paying`, `sw_active`, `sw_mrr`) |
| `pipeline_items`, `checklist_progress` | 0 rows each |
| `revenue_entries` | 2 rows. `expenses` 1, `budgets` 5, `recurring_expenses` 0 |
| Connections | `payment_connections` 2 (Stripe, impact.com), `data_connections` 1 (Supabase), `bank_connections` 0 |
| `profiles.workspace_layout`, `dashboard_layout` | not set for anyone |
| Surveys, responses, interviews, tax data | 0 rows (`premium_tool_data` is empty) |
| Community | posts 0, forum replies 0, groups 0, orgs 0, co-working 0, messages 3, follows 2 |
| `pricing_tiers` | month $5, year $48, lifetime $200 active; quarter $29 inactive |
| `user_subscriptions` | 16 rows, all `free` / `inactive` |

Every public table has RLS on. The data is small, so every backfill below can
be checked row by row.

### Code that is reused, not rebuilt

| Piece | Where | Becomes |
|---|---|---|
| Path configs: north star, stages, boards, metrics, checklists, worksheets per path | `src/path_dashboards/*.js`, `src/paths.js` (subpaths, setup questions) | The first templates, moved under `src/templates/` |
| Definitions registry, checked and frozen at load | `src/engines/registry.js` | Unchanged; templates keep declaring through it |
| The seven building blocks: pipeline, metric log, checklist, worksheet (form, canvas, pitch), calculator worksheets, comparison matrix, calendar | `src/engines/*`, `src/workspace/worksheets.js`, `src/workspace/matrix.js`, `src/routes/boards.js` | The block library |
| Tile layout: pin, hide, reorder; ids like `board:creator_deals` | `src/workspace_hub.js` (stored in `profiles.workspace_layout`) | The block picker, stored per workspace |
| Path landing pages with real dashboard previews | `src/path_pages.js`, `views/path_landing.ejs`, `previewFor()` | Template gallery and SEO pages |
| Money: income log, budget, 12-month chart, recurring costs, CSV import/export | `src/money.js`, `src/income.js`, `src/csv_import.js`, `src/routes/budget.js` | Unchanged; the Floor engine reads it |
| One income store | `revenue_entries` (connectors, CSV, manual, and bank rows marked as income all land here) | The only income store. No second one |
| Connectors | `src/connections/*` (Shopify, Gumroad, Square, Plaid, 8 affiliate networks + Amazon CSV), `src/stripe_sync.js`, `src/app_data/*` | Unchanged; suggested per template |
| Calculators | `src/tools_calc.js`: `quitPlan`, `taxRate`/`taxSummary`, `serviceRate`, `productMargin`, `interviewSummary` | Floor "need", tax set-aside, Fit interview signal |
| Surveys with public links | `src/surveys.js`, `survey_public`/`survey_submit` RPCs | Gains a Sean Ellis PMF template |
| Cohorts: private groups under an org, assignments, submissions, reviews | `src/routes/orgs.js`, `src/routes/groups.js`, `cohort_*` tables | Programs |
| Sharing a worksheet by member or email link | `workspace_shares`, `doc_share_*` RPCs | "Get feedback on this" |
| Billing: Stripe and PayPal checkout, webhooks, plan change, cancel | `src/routes/billing.js`, `src/paypal.js`, `src/pricing.js`, `src/premium.js` | Kept as is; Pro uses it |
| Weekly email job with dedupe | `src/digest.js` (Monday news digest) + `email_log` + `src/mailer.js` (Resend) | Pattern for the progress email |
| In-app notifications | `notifications` table, `push_notification()` | Alerts |

### Things the brief assumes that are not quite so

1. **There is no PayPal income connector.** PayPal exists only for billing
   (Premium checkout) and as a CSV format in the income import.
   `payment_connections.provider` does not allow `paypal`. See question 2.
2. **The Quit-Date Planner page is gone.** `/tools/quit-date` redirects to
   `/budget` since PR #47; the math (`quitPlan` in `src/tools_calc.js`) is
   still there and tested. Floor needs the member's monthly number, so the
   planner comes back as a calculator block (Phase 3).
3. **Connector secrets are already encrypted at rest.** Tokens are stored in
   Supabase Vault (3 secrets today) through `payment_connection_store`,
   `bank_connection_store`, `data_connection_store`, and read only through
   `*_connection_secret()` functions that only `service_role` can run. What is
   missing is encryption under a key the database never sees. `app_secrets`
   holds 3 internal shared secrets (`sub_sync`, `cron_task_reminders`,
   `cron_path_news`) in plain text. See Phase 7 and question 3.
4. **`user_subscriptions` is writable by its owner.** Its one policy is `ALL`
   with `auth.uid() = user_id` and no separate check, so a member can update
   their own `tier`. Nothing reads it today, so this is harmless now, but
   entitlements must never read it. `profiles.subscription_*` is the trusted
   source (the `protect_profile_fields` trigger stops members changing it).
   Phase 2 narrows the policy to read-only.
5. **Income has no stream or payer.** `revenue_entries.source` is free text
   such as `Stripe · Jane Doe` or `impact.com · Brand`. Concentration by
   stream and by payer needs two new columns (Phase 3).
6. **Metrics are monthly or weekly only.** A café's daily takings need a `day`
   period in the metric engine (Phase 4).
7. **Migration history drift.** Supabase's migration list ends at
   `20261101 premium_off_everyone_has_tools`; the repo's migrations from
   2026-11-01 to 2026-11-19 are applied (the tables exist) but were run outside
   the migration tool. New migrations will go in `migrations/` and be applied
   with the migration tool so the history catches up from here.
8. **Copy is not yet American English everywhere.** About 48 British spellings
   in `src/` and `views/` (monetisation, licences, programme, catalogue) and
   em dashes on many pages. Fixed as part of PR 0 below.
9. `package.json` still lists `@anthropic-ai/sdk` and describes the app as
   "AI-powered". Neither is true any more; PR 0 removes both if nothing
   requires the SDK.

---

## 2. What changes

### Workspaces replace "your path"

Today a member has one path, stored on `profiles` (`path`, `subpath`,
`path_answers`, `saved_paths`, `workspace_layout`). Every board, metric and
checklist row is keyed by `user_id` plus a block key, so a member cannot have
two workspaces of the same kind.

After Phase 1 a member owns any number of `workspaces`. Each has a template,
a finish line, its own setup answers and stage, its own block layout, and its
own boards, metrics, checklists and worksheets. The `profiles` path columns
stay and are kept in step with the member's most recently opened workspace for
one release, so nothing that still reads them breaks; after that they are
read-only history.

### What belongs to a workspace and what belongs to the member

| Per workspace | Per member (shared by all their workspaces) |
|---|---|
| Worksheets (`workspace_docs`), boards (`pipeline_items`), metric logs (`metric_entries`), checklist ticks (`checklist_progress`), surveys, customer interviews, setup answers, stage, layout, Fit/Floor settings | Money: `revenue_entries`, `expenses`, `budgets`, `recurring_expenses`; all connections; tax settings; Proof Page; account and billing |

Money stays one ledger because a person pays one tax bill and has one bank
account. A workspace chooses which income counts toward it
(`settings.income_sources`: all, or a list of connections and source labels).
The default is all income, which is right for almost everyone; a member with
two businesses can split them. (Question 4.)

### The revenue goal (added 2026-11-30, at Dillon's request)

Every workspace aims at **$1,000,000 in total revenue** by default
(`workspaces.revenue_goal`), and the member can change it to any amount. It
counts all-time revenue: every payment in the income log since the member
started, so importing older payments from a CSV moves it too. Fit and Floor
are the milestones on the way: Fit proves people want it, Floor makes the
income steady, and the goal is where it is headed (the "growing toward the
maximum" side of Floor).

The dashboard's first card shows the goal, revenue so far with a progress
bar, what is left, the average of the last 3 complete months, and how long
the rest would take at that pace (plain arithmetic, shown as "2 years 5
months"; left out with no recent income or past 100 years). "Change goal"
accepts amounts the way people write them (250,000, 750k, 1.5m) and can go
back to $1,000,000. Pure math in `src/goal.js`, tested in `test/goal.js`. It
ships with PR 1a.

### Templates

`src/templates/` becomes the registry. Each template is one file that
declares:

```js
module.exports = {
  key: 'creator', name: 'Content Creator', audience: '...',
  finishLine: 'floor',                    // or 'fit', or ctx => ... (E-commerce)
  subpaths: [...],                        // from src/paths.js
  setup: ['stage', 'platform', ...],      // setup questions, under a minute
  firstNumber: { metric: 'creator_income', ask: 'What did you earn last month?' },
  northStar: ctx => 'creator_followers',
  stages: [...],
  blocks: ['metric:creator_followers', 'board:creator_content', ...], // starting layout
  checklists: [...], starterTasks: [...],
  connectors: ['stripe', 'paypal', 'gumroad', 'amazon_csv', 'impact', ...], // in priority order
  floor: { nextSteps: [...] },            // Phase 3 rules
  fit: { criteria: [...] },               // Phase 4 rules
  pro: ['pack:sponsor_rate_card', ...]    // which items carry a Pro badge
};
```

The board, metric, checklist and worksheet definitions now in
`src/path_dashboards/*.js` move into the template files unchanged (same keys,
so stored rows still match). `src/path_dashboards/index.js` stays as a thin
shim over the registry for one release.

Template list and where each comes from:

| # | Template key | Name | Finish line | Built from |
|---|---|---|---|---|
| 1 | `publisher` | Publisher / Affiliate & Niche Site | floor | new; creator blog subpath + affiliate connectors |
| 2 | `creator` | Content Creator | floor | `creator` |
| 3 | `freelance` | Freelance Service | floor | `freelancer` |
| 4 | `startup` | Startup / Software | fit | `software` |
| 5 | `brick_mortar` | Brick & Mortar | fit | `brick_mortar` |
| 6 | `coach_consultant` | Coach or Consultant | floor | `consultant` |
| 7 | `digital_products` | Digital Products & Courses | floor | `online_store` digital subpath |
| 8 | `ecommerce` | E-commerce | fit, then floor | `online_store` |
| 9 | `physical_product` | Physical Product | fit | `physical_product` |
| 10 | `local_service` | Local Service | floor | `local_service` |
| 11 | `side_to_full_time` | Side Hustle to Full Time | floor | new; built around the Quit-Date Planner |
| 12 | `food_truck` | Food Truck & Market Vendor | fit | new; brick and mortar blocks without the lease |
| 13 | `agency` | Agency | floor | new; freelance blocks plus retainers and team |
| 14 | `accelerator_cohort` | Accelerator Cohort | fit | new; Phase 6 |
| 15 | `blank` | Blank | chosen at creation | new |

The first five get full polish (copy, checklists, next-step rules, previews).
The rest ship as complete configs built from existing blocks and get polish
later.

`exploring` stops being a choice. Its blocks (Self-inventory, Options matrix,
Two-week experiments) stay in the block library, and the "Which template
fits?" quiz replaces it.

---

## 3. Data model diff

All new tables: RLS on, owner-only policies, migration in `migrations/`,
backfill in the same migration. Nothing is dropped. Child rows are protected
twice: the existing `user_id = auth.uid()` policy, plus a check that the
`workspace_id` belongs to the same member, so nobody can attach rows to
someone else's workspace.

### Phase 1

```sql
create table public.workspaces (
  id            uuid primary key default gen_random_uuid(),
  owner_id      uuid not null references public.profiles(id) on delete cascade,
  template_key  text not null check (template_key ~ '^[a-z][a-z0-9_]{1,39}$'),
  subpath       text,
  name          text not null check (char_length(name) between 1 and 80),
  finish_line   text not null check (finish_line in ('fit', 'floor')),
  settings      jsonb not null default '{}'::jsonb
                check (jsonb_typeof(settings) = 'object' and pg_column_size(settings) < 50000),
                -- answers, stage, layout {order, pinned, hidden, added, labels},
                -- income_sources, need, buffer, share opt-ins
  archived_at   timestamptz,
  opened_at     timestamptz not null default now(),   -- "jump back in", default workspace
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);
create index on public.workspaces (owner_id, archived_at, opened_at desc);
alter table public.workspaces enable row level security;
create policy workspaces_own on public.workspaces for all to authenticated
  using (owner_id = auth.uid()) with check (owner_id = auth.uid());

-- One helper the child policies share.
create function public.owns_workspace(p_id uuid) returns boolean
  language sql stable security definer set search_path = public as
  $$ select exists (select 1 from workspaces where id = p_id and owner_id = auth.uid()) $$;

-- Per-workspace tables (and surveys, whose rows belong to a workspace from now on).
alter table public.workspace_docs     add column workspace_id uuid references public.workspaces(id) on delete cascade;
alter table public.pipeline_items     add column workspace_id uuid references public.workspaces(id) on delete cascade;
alter table public.metric_entries     add column workspace_id uuid references public.workspaces(id) on delete cascade;
alter table public.checklist_progress add column workspace_id uuid references public.workspaces(id) on delete cascade;
alter table public.surveys            add column workspace_id uuid references public.workspaces(id) on delete set null;

-- Backfill: one workspace per member, from profiles.path.
--   creator -> creator, freelancer -> freelance, consultant -> coach_consultant,
--   local_service -> local_service, brick_mortar -> brick_mortar,
--   online_store -> ecommerce (digital subpath -> digital_products),
--   physical_product -> physical_product, software -> startup,
--   exploring or no path -> blank, named "Untitled workspace".
-- settings.answers <- path_answers, settings.layout <- workspace_layout,
-- subpath <- profiles.subpath. Then every child row gets its owner's workspace.

-- After the backfill:
alter table public.workspace_docs     alter column workspace_id set not null;
alter table public.pipeline_items     alter column workspace_id set not null;
alter table public.metric_entries     alter column workspace_id set not null;
alter table public.checklist_progress alter column workspace_id set not null;
alter table public.metric_entries drop constraint metric_entries_user_id_metric_period_key;
alter table public.metric_entries add unique (workspace_id, metric, period);
alter table public.checklist_progress drop constraint checklist_progress_pkey;
alter table public.checklist_progress add primary key (workspace_id, checklist, item);
-- and the child policies gain: with check (user_id = auth.uid() and owns_workspace(workspace_id))
```

Customer interviews move from `premium_tool_data` (0 rows) to a workspace
board, `interviews`, with the same fields (who, problem tags, would pay
yes/maybe/no). `interviewSummary()` keeps working on the board's rows.

The test `test/workspaces_backfill.js` runs the backfill against a fixture of
all 16 members' row counts and checks every doc, board card, metric and tick
still belongs to its owner and is reachable from their workspace.

### Phase 2

```sql
alter table public.pricing_tiers add column plan text not null default 'pro'
  check (plan in ('pro', 'program'));
insert into public.pricing_tiers (key, plan, name, price_cents, interval_label, mode, is_active, sort)
values ('pro_month', 'pro', 'Pro', 1200, 'per month', 'subscription', true, 10),
       ('pro_year',  'pro', 'Pro', 9900, 'per year',  'subscription', true, 11);
-- old $5 / $48 / $200 rows set is_active = false (nobody holds them; all 16 are free)
-- Stripe price IDs and PayPal plan IDs filled in once Dillon creates them.

-- user_subscriptions: read-only for its owner.
drop policy subscriptions_own on public.user_subscriptions;
create policy subscriptions_read on public.user_subscriptions for select to authenticated
  using (user_id = auth.uid());
```

### Phase 3

```sql
alter table public.revenue_entries
  add column stream text check (stream in ('client','retainer','sponsor','affiliate','ads',
    'product','course','membership','subscription','tips','other')),
  add column payer text check (payer is null or char_length(payer) <= 80);
-- Backfill the 2 existing rows from the connector that wrote them:
-- affiliate networks -> stream 'affiliate', payer = advertiser from source;
-- Stripe -> payer = customer from source; is_recurring true -> 'subscription'.

create table public.workspace_snapshots (      -- one row per workspace per week
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  owner_id     uuid not null references public.profiles(id) on delete cascade,
  week         date not null,                    -- Monday
  stage        text not null,
  numbers      jsonb not null default '{}'::jsonb,
  primary key (workspace_id, week)
);
-- RLS: owner reads; written by the weekly job with the service key.
```

Snapshots give the email its "change since last week", let alerts fire once
when something crosses a line, and make the cohort outcome export cheap.

### Phase 4

```sql
alter table public.surveys add column template text
  check (template is null or template in ('pmf'));
-- Metric engine: PERIODS gains 'day' (code only; metric_entries.period is already a date).
```

### Phase 5

```sql
create table public.workspace_alerts (
  id           uuid primary key default gen_random_uuid(),
  owner_id     uuid not null references public.profiles(id) on delete cascade,
  workspace_id uuid references public.workspaces(id) on delete cascade,
  kind         text not null check (kind in ('source_drop','connector_failed',
                 'connector_stale','floor_crossed_need','fit_criterion_met')),
  dedupe_key   text not null,       -- e.g. 'source_drop:sponsor:2026-11'
  payload      jsonb not null default '{}'::jsonb,
  created_at   timestamptz not null default now(),
  dismissed_at timestamptz,
  unique (owner_id, dedupe_key)
);
alter table public.profiles add column progress_email text not null default 'auto'
  check (progress_email in ('auto', 'weekly', 'monthly', 'off'));
-- 'auto' = weekly on Pro, monthly on Free.
```

### Phase 6

```sql
alter table public.group_members add column share_progress boolean not null default false;
alter table public.cohort_assignments drop constraint cohort_assignments_kind_check;
alter table public.cohort_assignments add constraint cohort_assignments_kind_check
  check (kind in ('worksheet', 'board', 'checklist', 'text', 'link'));
-- and the paired check that tool_key is set for worksheet, board and checklist.
insert into public.pricing_tiers (key, plan, name, price_cents, interval_label, mode, is_active, sort)
values ('program_month', 'program', 'Program', 9900, 'per month', 'subscription', true, 20);
-- price set per org by Dillon in the $99 to $249 range
```

### Phase 7

No new tables. Connector secret rows are rewritten in place (see Phase 7).

---

## 4. The PR sequence

One PR per phase, each with a summary, a description of new pages, the
migration SQL and tests. Each waits for review before the next starts. Two
adjustments recommended: a small PR 0 first, and Phase 1 split in two because
it is most of the work and the data move should be reviewed on its own.

### PR 0: Cleanup (small)

- American spelling and no em dashes in user-facing copy across `views/` and
  the copy strings in `src/` (templates, checklists, emails).
- Drop the unused AI SDK and "AI-powered" description if nothing requires it.
- `FLAGS.socialFeed` added (default off) but not yet wired, so later PRs can
  use it.

### PR 1a: Workspaces under the hood

- `workspaces` table, `workspace_id` columns, backfill, constraints, policies.
- Engines (`pipeline`, `metrics`, `checklists`, worksheets, hub) take a
  `workspaceId` alongside `userId`.
- `req.workspace` middleware: the workspace in the URL, else the member's most
  recently opened one.
- URLs: `/w/:id/...` for everything inside a workspace. Old URLs
  (`/workspace/boards/creator_deals`, checklist links, emailed links) redirect
  to the same page in the member's current workspace.
- Choosing a path now updates the workspace too (dual-write with `profiles`).
- What members see: no change except the URL. That is the point: every
  existing doc, board, metric and tick is proven to survive before any new UI.

**As built (2026-11-30):** three changes from the outline above.

1. `/w/:id/...` URLs move to PR 1b. With one workspace per member they
   change nothing, and they belong with the screens that let a member have
   more than one.
2. The old one-per-member unique keys stay until PR 1b
   (`metric_entries (user_id, metric, period)`, `checklist_progress` primary
   key). New per-workspace unique keys sit beside them. The swap happens when
   a second workspace becomes possible, so this migration is purely additive.
3. A database trigger files any row written without a `workspace_id` into the
   member's current workspace (making one if needed). Code and migration can
   therefore ship in either order, and nothing that still writes the old way
   breaks.

The dashboard's "week ahead" and the first-week checklist stay member-wide:
they summarize everything a member has on, whichever workspace it is in.

Dry run against the live database on 2026-11-30 (inside a transaction that
was then aborted, so nothing was kept): 16 workspaces made (blank 10, startup
2, freelance 2, creator 1, ecommerce 1), all 2 worksheets and 4 metric entries
attached to their owner's workspace, none mismatched.

### PR 1b: Template gallery, build your own, quiz

- `src/templates/` registry with all 15 templates; the first five polished.
- `/templates`: one card per template with a live preview built from its
  config (the `previewFor()` approach), finish line badge, "Use this
  template". `/templates/:key` is the public SEO page (reworked
  `path_landing.ejs`); `/paths/:slug` 301s to it.
- `/workspaces`: list, create (from template or blank), rename, archive,
  duplicate.
- Workspace page: the block layout with rename, reorder, pin, hide, remove,
  and "Add a block" listing every block in the library grouped by kind
  (boards, number logs, checklists, worksheets, calculators, connector tiles),
  with the ones from this template first. Featured, not fenced.
- Setup after choosing a template: subpath plus 2 to 4 questions plus one
  "first number" question (for example "What did you earn last month?" or
  "How many potential customers have you talked to?"), saved as the first
  metric entry so the dashboard shows a real number in the first minute.
- "Which template fits?" quiz: 5 multiple-choice questions, each answer adds
  points to templates in a scoring table in config, the top template is
  recommended with the runner-up shown, one click starts it. Shown to the 8
  members with no path and the 2 on `exploring` on their next visit.
- Tests: template registry validation, quiz scoring, layout operations,
  backfill fixture.

### PR 2: Free and Pro

- `src/entitlements.js`: `can(user, feature)`, `limit(user, key)`, `plan(user)`.
  Plan comes from `profiles.subscription_*` (trusted, trigger-guarded), plus
  admin, lifetime, and enrollment in an active Program. Prices and which plan
  a price grants come from `pricing_tiers`; limits per plan live in
  `entitlements.js` so they are code-reviewed and tested.
- One view helper, `<%- pro('connectors.bank') %>`, renders the badge and the
  preview link; one route guard, `requires('connectors.bank')`.
- `FLAGS.premium` off: everyone is Pro, no badges, no upgrade page.
  `FLAGS.premium` on: free limits apply and badges show.
- Free: every template and block, unlimited workspaces, manual and CSV, Money,
  2 live payment or affiliate connectors with daily sync, Fit and Floor stage
  with the basic checklist, 12 months of history shown, community and cohorts.
- Pro: unlimited connectors, Plaid, sync every 6 hours, full history, full
  Fit and Floor breakdowns with alerts, weekly email, automatic tax set-aside,
  accountant exports (CSV and PDF), premium packs.
- History limit hides older months on screen for Free; nothing is ever
  deleted, and upgrading shows it all again.
- Premium packs declared in template configs: investor update builder,
  lender-ready business plan export, sponsor rate card and media kit,
  brand-deal pipeline with invoice tracking, opening-day plan, software
  launch-day checklist, client proposal templates. Most are worksheets or
  checklists on the existing engines; the PDF exports use the browser's print
  stylesheet so no PDF library is added.
- Upgrade page `/pro` mounted only when the flag is on; checkout reuses the
  Stripe and PayPal code paths in `src/routes/billing.js` unchanged.
- `has_premium()` in the database is restored to the paid body when the flag
  goes on (already documented in `docs/premium-setup.md`).
- Tests: entitlement matrix (flag off/on, free/pro/program/admin/lifetime),
  connector limit, history limit.

### PR 3: Floor engine

- `src/floor.js`, pure functions over income rows, so it is testable without
  a database:
  - monthly totals by stream and by payer for the workspace's income sources;
  - **floor**: lowest of the last 6 complete months (months with nothing count
    as $0; with fewer than 6 months, the lowest of what exists, labeled as
    such);
  - **need**: from the Quit-Date Planner block (living costs plus benefits) or
    the setup question;
  - **volatility**: coefficient of variation of the last 6 months, shown as
    Low (under 15%), Medium (15 to 35%), High (over 35%);
  - **concentration**: share of the top stream and of the top single payer
    over 6 months, flagged above 50%;
  - **recurring share**: retainer, membership and subscription streams plus
    rows marked recurring;
  - **tax set-aside**: `taxRate()` from Tax Set-Aside applied to the month's
    income;
  - **buffer**: savings or set-aside balance (setup field) divided by monthly
    costs (recurring costs plus average expenses);
  - **growth by stream**: last 3 months against the 3 before; **income per
    hour** by stream when hours are logged.
- Stages: Not earning yet, Earning something, Floor covers part of my need,
  Floor covers my need, Steady (floor covers need, no source above 50%, 3+
  months buffer), Growing (Steady and the last 3 months average at least 10%
  above the 3 before).
- Next step: the first matching rule from the template's `floor.nextSteps`,
  filled with the member's numbers ("Your top sponsor is 64% of income. Add
  one more recurring source.").
- The Quit-Date Planner returns as a calculator block and as the heart of the
  Side Hustle to Full Time template.
- Stream and payer: connectors fill them; manual and CSV entries get a stream
  picker (default from the source's last stream).
- Connector tiles show "Last synced" and turn amber after 2 missed sync
  intervals; a failed sync raises an alert (stored now, shown in PR 5).
- Tests with fixtures: a creator with one dominant sponsor, a freelancer with
  steady retainers, an affiliate site with 4 networks, plus edge cases (no
  income, 2 months of history, need not set).

### PR 4: Fit engine

- `src/fit.js`, pure functions. Signals, each optional:
  - interviews: count, and how many said they would pay;
  - PMF survey: a Sean Ellis template in `src/surveys.js` ("How would you feel
    if you could no longer use ...?" Very disappointed / Somewhat / Not
    disappointed / I no longer use it, plus the three follow-ups); "% very
    disappointed" against 40%, shown only from 30 answers, excluding "no
    longer use it";
  - paying customers per month and revenue trend (payers in
    `revenue_entries`, or a manual metric);
  - retention: active users by signup month from app-data connectors, or
    repeat customer rate from commerce connectors (or a manual metric);
  - organic share: a "How they found you" field on the customer board;
  - brick and mortar: daily takings against break-even (from the break-even
    worksheet), rent under 10% of takings, repeat customer share;
  - physical product: pre-orders and retailer reorders (board counts).
- Each fit template lists its criteria with thresholds and a minimum sample in
  config. Stages: Idea, Talking to customers, First paying customers, Repeat
  customers, Fit evidence (most criteria met), Fit (all required criteria met
  for 2 months in a row). See question 6.
- The dashboard shows met, missing and "not enough data yet", and the next
  step from config.
- E-commerce switches to Floor when repeat sales are met two months running;
  the member is asked to confirm the switch rather than it happening silently.
- Tests with fixtures: a SaaS with retention data, a café with daily takings
  and rent, plus an e-commerce store crossing to Floor.

### PR 5: Progress that comes to them

- Weekly job (same shape as `src/digest.js`, same `email_log` dedupe):
  snapshot every active workspace, then send one email per member covering
  their workspaces: the stage, the main numbers and change since last time,
  the one next step, any stale connector. Pro weekly, Free monthly, with a
  one-click unsubscribe link and a setting on the Account page.
- Alerts in `workspace_alerts` (and the bell through `notifications`): a
  source down more than 30% month over month, a connector failing, the floor
  crossing need, a fit criterion met. Each fires once per dedupe key.
- Tests: email content from fixtures, dedupe, unsubscribe, alert rules.

### PR 6: Community, trimmed

- `FLAGS.socialFeed` (off) hides the feed, reposts, forums and Q&A, public
  group browsing, friendships, co-working, skill swaps and the wins wall.
  Removed from navigation; routes, tables and data stay. Private cohort
  groups are not affected.
- "Get feedback on this" button on worksheets, canvases, pricing scenarios
  and the Proof Page: share to the help board or a cohort, reusing
  `workspace_shares`, `help_posts`, `peer_reviews`, and the personal-info
  filter.
- Programs (Accelerator Cohort template): facilitator creates a private
  cohort, assigns worksheets, boards or checklists, reviews submissions, sees
  Fit or Floor stage only for members who opt in (`share_progress`), and
  exports outcomes as CSV from snapshots. Participants get Pro while enrolled.
- Challenges reworded as finish-line sprints ("Run 10 customer interviews in
  14 days", "Add a second income source in 30 days"), tagged per template.
- Navigation: Workspaces, Money, Connections, Templates, Programs (if in
  one), Help board, Account. Connections becomes one page listing every
  connector, its status and last sync (today they are split between Money and
  App data).
- The hidden parts come back when there are roughly 500 weekly active
  members.

### PR 7: Security and trust

Recommended to land right after PR 2, before the Floor engine starts pulling
more people into connecting accounts. It touches the same connector code and
is small.

- Application-layer AES-256-GCM in `src/crypto.js`, key from
  `DATA_ENCRYPTION_KEY` (32 bytes, base64), with a key id prefix so the key can
  be rotated. Tokens are encrypted in Node before they reach the database;
  the Vault store functions then hold ciphertext. A database leak alone no
  longer reveals any token. The 3 existing secrets are re-encrypted by a
  one-off script (service key + new env var), not by SQL.
- `app_secrets`: these are shared secrets the database compares against what
  the server sends, so they cannot be encrypted with a key the database does
  not have. Store a SHA-256 hash instead and compare hashes.
- Read-only scopes checked for every connector. Known exception: Supabase
  OAuth only offers database write; NoBossly only calls the read-only query
  endpoint as a read-only user (documented already).
- Check that every disconnect deletes the Vault secret (Plaid already calls
  `/item/remove` through `removeItem()` in `src/connections/plaid.js`).
- Data export (everything a member owns, as a ZIP of CSVs) and delete-my-data
  (builds on `profiles.delete_requested_at`).
- Public `/security` page in plain English.
- Plaid stays on the Trial plan (10 Items, permanent cap) and Pro only; the
  connect page counts Items and falls back to CSV at the cap.
- Also from the Supabase security advisor: turn on leaked password protection
  (a dashboard toggle) and review the SECURITY DEFINER functions callable
  without signing in (all look intentional: public survey, proof page,
  shared doc by token, error logging).

### Connector order per template

Each template's `connectors` list follows this priority, filtered to what fits
the template:

1. Stripe, PayPal, Gumroad
2. Amazon CSV, impact.com, CJ, Awin, PartnerStack
3. Shopify, Square
4. Plaid (Pro, trial cap)
5. App-data connectors, suggested only by Startup / Software

No new connectors are built in this project (see question 2 on PayPal).

---

## 5. How the acceptance checks are met

| Check | How |
|---|---|
| Signup to a templated workspace with a number on screen in under 5 minutes | Quiz (5 taps) or gallery, then setup with one "first number" question saved as a metric entry. Timed in a Playwright test |
| Every member's docs, boards, metrics and checklists survive | Backfill in PR 1a, fixture test, plus row counts compared before and after on the live database and listed in the PR |
| Flag off: everyone sees and uses everything; on: free limits and Pro badges | Entitlement matrix test |
| Fit and Floor computed by tested functions | `test/floor.js`, `test/fit.js` with the five named fixtures and edge cases |
| No new table without RLS; no plain-text secret | `test/db` check that every public table has RLS and a policy; PR 7 for secrets |
| American English | PR 0 sweep, plus a test that fails on a short list of British spellings in views |

---

## 6. Open questions for Dillon

1. **Pro price.** Replace today's $5/month, $48/year and $200 lifetime with
   $12/month and $99/year? Nobody holds a paid plan, so nobody is affected.
   Keep lifetime at all?
2. **PayPal income.** There is no PayPal income connector today (only billing
   and CSV import). The brief lists it first and also says not to add new
   connectors. Build a PayPal connector (Transaction Search API, read-only,
   needs a PayPal app review), or keep PayPal as CSV for now?
3. **Encryption.** Recommended: encrypt in the app and keep Vault as the
   storage, so tokens are encrypted twice and the key never touches the
   database. Alternative: move tokens out of Vault into an encrypted column.
   OK with the recommendation? You will need to set `DATA_ENCRYPTION_KEY` on
   Hostinger and keep a copy somewhere safe; losing it means everyone
   reconnects.
4. **Income across workspaces.** One money ledger per member, with each
   workspace choosing which sources count (default: all). OK, or should
   income rows be assigned to a workspace?
5. **Floor numbers.** Volatility as coefficient of variation with the Low /
   Medium / High bands above; "Growing" as Steady plus 10% growth over three
   months. Different thresholds?
6. **When is it "Fit"?** Recommended: all required criteria met for 2 months
   in a row; "Fit evidence" when at least three quarters are met. Stricter or
   looser?
7. **Quit-Date Planner.** Bring it back as a block (it was folded into Money in
   PR #47)? Floor needs the monthly number it computes.
8. **E-commerce switch** from Fit to Floor: ask the member to confirm
   (recommended), or switch on its own?
9. **Programs.** Per program per month, $99 to $249: one price row per tier
   (for example $99 up to 15 participants, $249 up to 50), or a custom price
   per org? Do participants keep Pro for a grace period after the program
   ends?
10. **Proof Page.** Should a member be able to show their Fit or Floor stage
    on their public Proof Page? Off by default either way.
11. **Splitting Phase 1** into 1a (data move, no visible change) and 1b (the
    new UI). OK?
12. **Security before Floor.** Move PR 7 up to right after PR 2. OK?
13. **Free sync frequency.** Daily for Free and every 6 hours for Pro (today
    everyone is every 6 hours). OK?
