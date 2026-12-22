# NoBossly: the proof workspace

NoBossly is a free workspace for people building their own income. They write
down what they need to prove, log what customers say, connect real numbers and
publish a proof page where every number and quote is labeled by where it came
from. It is a tool only: it does not teach, coach, run programs or host a
community. It links to no coaching partner; old `/go/` links redirect home.

## The five labels

| Label | Means | Where it comes from in code |
|---|---|---|
| Verified | Read from a third-party source by a read-only connection | `revenue_entries.external_id` set (connectors) and `from_owner` not true |
| Imported | From a file a platform exported | `revenue_entries.origin = 'csv'` |
| Attested | A customer wrote it, or a client confirmed the work, and confirmed their email | `testimonials.source = 'form'`, `email_confirmed_at` set, and not from the owner's email; `work_items.confirmed_at` |
| Connected | Read automatically from a system the owner runs | `metrics.source = 'app_tracker'`, channels fed by a `custom` connection |
| Self-reported | Typed by the owner, or paid from the owner's own email | everything else, including `revenue_entries.from_owner = true` |

Payments are marked `from_owner` when the payer email the source reports
(Stripe, Gumroad, Square) matches the owner's login email
(`markOwner` in `src/connections/common.js`). The migration sets
`payment_connections.owner_recheck` once, so the next sync re-reads the last
year and flags older payments, without re-adding payments the owner deleted. Shopify, affiliate networks and
banks don't report a payer email, so they are not checked. The testimonial form
refuses the owner's own email and signed-in owner, and a public page treats any
older one from that email as self-reported. The income badge only uses the
verified style when at least `VERIFIED_BADGE_MIN` (80%) of income is verified.

## Weekly check-in email

`src/weekly.js` sends each member one email a week, from Monday 13:00 UTC to
the end of Tuesday, from the connector-sync cron pass (`src/sync_runner.js`).
For up to 3 active projects it shows last week's goal and how far it got,
last week's income, new leads, testimonials and notes, and this week's goal
or a link to set one. It skips members who haven't opened a project in 60 days, deactivated or
deleting accounts, `unsubscribed_all`, and `weekly_digest_enabled = false`
(the switch in account settings and the signed link in the email,
`/email/weekly-off`). Any `email_log` row of type `weekly_checkin` this week,
sent or failed, means no second try. Needs `RESEND_API_KEY`.

## Snapshots and customer counts

A snapshot (`src/proof/snapshot.js`, table `proof_snapshots`) freezes a proof
page on a date for a reader such as a landlord, lender, sponsor or client. The
owner takes one on the Proof page tab. The app builds it with the service key
exactly as the public page reads it; members can read and delete their own but
never write or edit one. Each has:

- a link, `/snapshot/<code>`, that anyone with it can open (published page or
  not; noindex), plus `/snapshot/<code>.pdf` and `/snapshot/<code>.json`;
- a SHA-256 fingerprint of `{"code","model","v":1}` as JSON with sorted keys,
  printed on the page, the PDF and the JSON. The page re-checks it on every
  view and warns if it does not match.

A page showing income as a range keeps exact amounts out of its snapshot.
Up to `PER_DAY` (10) snapshots a project a day. Archiving the project, closing
the account or deleting the snapshot turns the link off.

Income shows how many customers paid in the last 12 months and the largest
one's share (`customers` in `src/proof/numbers.js`). It uses verified payments
whose source reports a payer (Stripe, Gumroad, Square), stored as
`revenue_entries.payer_key`: a hash of the payer's email salted with the
member's id, never the email. Owner payments are left out. The migration sets
`owner_recheck` again so the next sync gives older payments their key.

Rules every proof page keeps (`src/proof/page.js`): testimonial counts always
state collected and shown; each testimonial states the relationship; sections
the owner turns off are not built at all; income can show as a range.

## Proof requests

A reader asks a member for proof, and the member answers with a snapshot
(`src/proof/requests.js`, `src/routes/requests.js`, table `proof_requests`,
read and written with the service key only; billing is off).

1. The reader fills in `/request`: name, company, email, what it's for, 3, 6
   or 12 months of income, a note, and the member's email. From a published
   proof page's "Ask for a dated snapshot" link (`/request?to=<slug>`) it goes
   to that page's owner instead, with no email needed.
2. The reader confirms their email (a link that opens a page with a button,
   so mail scanners don't confirm it). Unconfirmed requests lapse after a day.
3. The member gets an email linking to `/app/requests`. Someone without an
   account is told to sign up with that address; the request is waiting.
4. The member sends a new snapshot of one of their projects, or one they
   already took, or declines. Open requests close after 30 days.
5. The reader gets an email and a private status page, `/r/<code>`, with the
   snapshot link and how far back its verified income goes against what they
   asked for.

The member's email is never stored: `to_hash` is an HMAC of it keyed with the
service key, and the confirm link carries it sealed (AES-GCM) so the member
can be emailed once. Limits: 5 requests a reader a day, 3 confirmed requests a
member a day, 10 form posts an address an hour.

## Portfolio and kits

`src/proof/kits.js`, `src/routes/kits.js`, `views/app/work.ejs`,
`views/app/kits.ejs`, `views/proof/kit.ejs`; tables `work_items`,
`work_confirmations` and `kits` (`migrations/2026-12-22_work_and_kits.sql`).

- A piece of work is Self-reported until the client confirms it. The owner
  sends `/w/<token>`; the client fills in a form, then confirms from an email.
  The code is in `work_confirmations`, which only the service key can read,
  and members have no write access to the `confirmed_*` columns.
- A confirmation is for the version the client read. Editing the work clears
  it (a database trigger), and a confirmation started on an older version is
  refused (`seenHash`).
- Each project has one media kit (`/media-kit/<slug>`) and one press kit
  (`/press-kit/<slug>`), published apart from the proof page, each with a PDF.
  They reuse the project's numbers, work and testimonials. Income never shows.
- Connected accounts show in a media kit only when the owner ticks them.
  Private rates are never sent to the page; it says they are on request.

## Where the line is

NoBossly documents results. It does not develop founders: no courses, coaching,
cohorts, competitions, leaderboards, readiness scores, or investor and mentor
matching. Copy says "show investors your numbers", never "get funded".

## Self-employed income

A builder type, `income` ("Self-employed income"), for freelancers, gig
workers and creators proving personal income to landlords and lenders.

- Its proof page, snapshots and PDF use the income statement layout
  (`P.statement`, `statementView` in `src/proof/page.js`): the last 12 full
  months with a label for each, 12, 6 and 3-month averages, months with
  income, the lowest and highest month, customers and sources.
- New projects of this type show exact amounts by default. Only then does the
  page carry raw averages for the reader's rent check, which runs in the
  browser and sends nothing.
- Bank income: deposits read through Plaid that the member marked as income in
  the bank inbox (`/budget/review`). They are Verified (read from the source)
  and the statement says the owner chose them. The inbox already warns when a
  deposit looks like a payout from a payment app, so it isn't counted twice.
- The bank connection shows as coming soon until `PLAID_CLIENT_ID` and
  `PLAID_SECRET` are set; a CSV export works meanwhile.
- `/for/income` is the page for renters and borrowers, `/landlords-and-lenders`
  the page for readers. Rental and loan requests point members without an
  income project to one.
- Needs `migrations/2026-12-13_income_kind.sql`, which adds `income` to
  `projects.kind`.

## Code map

| Area | Files |
|---|---|
| Arithmetic (pure) | `src/proof/numbers.js`: provenance, income and goal pace, metric summaries, channel tests, lead stats, slugs, first steps |
| Builder types | `src/proof/kinds.js`: startup, creator, freelance, local, ecommerce, publisher, income, other |
| Proof page model (pure) | `src/proof/page.js` |
| Database reads | `src/proof/store.js` |
| Workspace pages | `src/routes/app.js`, `views/app/*` (mounted at `/app`) |
| Public proof pages, badge, testimonial form | `src/routes/proof_public.js`, `views/proof/*` |
| Proof requests | `src/proof/requests.js`, `src/routes/requests.js`, `views/request/*` |
| Public site, calculators, blog, redirects | `src/routes/site.js`, `views/site/*`, `content/blog/*.md`, `public/js/calculators.js` |
| Income log and connections (kept) | `src/routes/budget.js`, `src/routes/connect.js`, `src/connections/*`, `src/stripe_sync.js`, `src/app_data/*`, `src/sync_runner.js` |
| Surveys (kept) | `src/routes/surveys.js`, `src/surveys.js` (a survey can belong to a project) |
| Design | `public/css/site.css` (one stylesheet), `public/js/site.js` |

Blog posts are Markdown files with a small front matter block (`title`,
`description`, `date`, optional `draft: true`). Old CMS blog URLs redirect to
`/blog`. Terms and privacy still come from `cms_contents` and are edited in
`/admin/content`.

## Database

`migrations/2026-12-03_proof_workspace.sql` adds `projects`, `claims`,
`experiments`, `evidence`, `testimonials`, `metrics`, `metric_values`,
`channel_tests`, `leads`, `checkins`, `outbound_clicks`, plus
`surveys.project_id`, `revenue_entries.origin` and the `testimonial_confirm`
email type. It only adds, is safe to re-run, and has row-security tests in
`test/db/proof_workspace.sql` (`npm run test:db`).

Every new table is owner-only. Public proof pages and the testimonial form use
the service key on the server and read only what a published page shows.

## What was removed (2026-12-03)

Gamification (XP, levels, ladder, trophies, quests, sprints, streaks, check-ins),
the community (feed, forum, groups, messages, co-working, collaborations, help
board, peer reviews, wins wall, member profiles), courses and the program
marketplace, path news, path pages and dashboards, worksheets, boards,
checklists, the old tools, the state and country guides, and the unapplied
workspaces migration. Their tables are untouched in the database; drop them
later once nothing needs the data. Their URLs redirect (`GONE` in
`src/routes/site.js`).

## Deploying

1. Run `migrations/2026-12-03_proof_workspace.sql` in the Supabase SQL editor
   first. The new code writes `revenue_entries.origin` on CSV imports, so the
   column must exist before it ships.
2. Run `migrations/2026-12-03_connector_sync_cron.sql` if it has not been run
   (from the connector sync fix).
3. Deploy, run `npm install` (the blog adds `marked`), restart.
4. Check `/`, `/proof-example`, `/blog`, sign up, create a project, publish a
   proof page, and send yourself a testimonial link.
5. Regenerate `test/schema-snapshot.json` and empty `test/schema-pending.json`.

## Next

- Gumroad, Square, PayPal, YouTube, Google Analytics and Search Console
  connections (keys and app reviews).
- A weekly check-in email.
- Private investor links with view tracking (a likely paid feature).
