# One-click connections: what each needs once

Step-by-step sheets with every field filled in: docs/connector-signup-sheets.md.

Each "Connect with …" button shows "Coming soon" (with the paste-a-key way
still working) until its two environment variables are set. Register
NoBossly once with each provider, using the redirect URI listed.

| Provider | Where to register | Environment variables | Redirect URI | Ask for |
|---|---|---|---|---|
| WordPress | Nothing to register | none | — | — |
| Supabase | Organization settings → OAuth Apps → Add application | `SUPABASE_OAUTH_CLIENT_ID`, `SUPABASE_OAUTH_CLIENT_SECRET` | `https://nobossly.com/app-data/oauth/supabase/callback` | Projects: Read, Database: Read and write (Supabase only allows queries with write; NoBossly only calls its read-only query endpoint, which runs as a read-only database user) |
| Google (Firebase) | Google Cloud console → APIs & Services → Credentials → OAuth client (Web application); consent screen with the `firebase` scope | `GOOGLE_OAUTH_CLIENT_ID`, `GOOGLE_OAUTH_CLIENT_SECRET` | `https://nobossly.com/app-data/oauth/google/callback` | `https://www.googleapis.com/auth/firebase` (Google reviews this scope; until then up to 100 test users) |
| PlanetScale | Organization settings → OAuth applications | `PLANETSCALE_OAUTH_CLIENT_ID`, `PLANETSCALE_OAUTH_CLIENT_SECRET` | `https://nobossly.com/app-data/oauth/planetscale/callback` | Read databases, read branches, create branch passwords / roles |
| Shopify | Shopify Dev Dashboard → create a public app (needs App Store review before other stores can install) | `SHOPIFY_CLIENT_ID`, `SHOPIFY_CLIENT_SECRET` (optional `SHOPIFY_ALL_ORDERS=1` once Shopify approves read_all_orders) | `https://nobossly.com/budget/connect/shopify/callback`; privacy webhooks to `https://nobossly.com/webhooks/shopify` | `read_orders` |
| Stripe | A Stripe App with OAuth (`stripe apps create`, `stripe_api_access_type: oauth`, `distribution_type: public`), read-only permissions for charges, payment intents and invoices; marketplace review before public install | `STRIPE_APP_CLIENT_ID`, `STRIPE_APP_SECRET_KEY` | `https://nobossly.com/budget/connect/stripe/callback` | read-only charge, payment intent and invoice permissions |
| Instagram (channels) | Meta for Developers → app with the Instagram use case → API setup with Instagram login → Business login settings. Add the redirect URI, the deauthorize and data-deletion callback URLs, and Instagram testers until App Review grants Advanced Access (Business Verification for EnRoute Jobs, LLC needed for that) | `INSTAGRAM_APP_SECRET` (and `INSTAGRAM_APP_ID` if it isn't 1499167165611015) | `https://nobossly.com/budget/connect/instagram/callback`; deauthorize `https://nobossly.com/webhooks/instagram/deauthorize`; data deletion `https://nobossly.com/webhooks/instagram/data-deletion` | `instagram_business_basic`, `instagram_business_manage_insights` (nothing else; a token with more is refused) |
| Facebook Pages (channels) | The same Meta app → Add use case → "Manage everything on your Page" (Facebook Login for Business). In Facebook Login for Business → Settings add the redirect URI; in App settings → Basic set the data-deletion URL; under Facebook Login → Settings set the deauthorize URL. Optional: make a Login configuration with just these three permissions and put its ID in `FACEBOOK_LOGIN_CONFIG_ID`. App Review (Advanced Access) for the three permissions before members outside the app's roles can connect | `FACEBOOK_APP_ID`, `FACEBOOK_APP_SECRET` (the main Meta app ID and secret from App settings → Basic, not the Instagram ones), optional `FACEBOOK_LOGIN_CONFIG_ID` | `https://nobossly.com/app/channels/connect/facebook/callback`; deauthorize `https://nobossly.com/webhooks/facebook/deauthorize`; data deletion `https://nobossly.com/webhooks/facebook/data-deletion` | `pages_show_list`, `pages_read_engagement`, `read_insights` (a token that could post is refused) |
| TikTok (channels) | developers.tiktok.com → Manage apps → Create app → add Login Kit (web) with the redirect URI, then add the scopes. Sandbox works for up to 10 test accounts; submit for review to go live (needs the site URL, privacy policy and terms, and a demo video) | `TIKTOK_CLIENT_KEY`, `TIKTOK_CLIENT_SECRET` | `https://nobossly.com/app/channels/connect/tiktok/callback` | `user.info.basic`, `user.info.profile`, `user.info.stats`, `video.list` (a token with `video.publish` or anything else is refused) |
| LinkedIn Pages (channels) | linkedin.com/developers → Create app (tied to the NoBossly company Page, verified by a Page admin) → Products → request Community Management API (Development tier first, then Standard). Auth tab: add the redirect URI | `LINKEDIN_CLIENT_ID`, `LINKEDIN_CLIENT_SECRET`; optional `LINKEDIN_SCOPES`, `LINKEDIN_VERSION` (default 202511) | `https://nobossly.com/app/channels/connect/linkedin/callback` | `r_organization_social`, `rw_organization_admin` (LinkedIn keeps Page reporting behind the admin permission; NoBossly only sends GET requests, and a token with `w_` scopes is refused) |
| Admitad | Admitad publisher account → API applications | `ADMITAD_CLIENT_ID`, `ADMITAD_CLIENT_SECRET` | `https://nobossly.com/budget/connect/admitad/callback` | `statistics` |

Already built and waiting on keys from earlier: Square (`SQUARE_APP_ID`,
`SQUARE_APP_SECRET`), Gumroad (`GUMROAD_CLIENT_ID`, `GUMROAD_CLIENT_SECRET`),
banks through Plaid (`PLAID_CLIENT_ID`, `PLAID_SECRET`, `PLAID_ENV`).

No one-click exists for: impact.com, CJ, Awin, Rakuten, PartnerStack,
ClickBank, Travelpayouts (API keys only), Neon and PayPal (partner programs),
and plain Postgres/MySQL hosts (connection strings).
