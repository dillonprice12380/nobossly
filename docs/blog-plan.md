# NoBossly blog: plan and house rules

One post a day. A post is published by its `publish:` time (America/New_York);
until then it is hidden from /blog, the post URL, the sitemap, RSS and llms.txt,
so posts can be written ahead and committed.

| # | Publish (ET)      | Slug                                              | Title (working)                                                    | Links to                         |
|---|-------------------|---------------------------------------------------|--------------------------------------------------------------------|----------------------------------|
| 1 | Dec 4, 3:30 PM    | how-to-tell-if-your-side-business-is-working      | How to Tell If Your Side Business Is Actually Working              | /how-it-works, calculators       |
| 2 | Dec 5, 9:00 AM    | how-much-money-to-quit-your-job                   | How Much Money Do You Need Before You Quit Your Job?               | /calculators/quit-number         |
| 3 | Dec 6, 9:00 AM    | how-to-ask-customers-for-testimonials             | How to Ask Customers for a Testimonial (Messages You Can Copy)     | testimonials, /proof-labels      |
| 4 | Dec 7, 9:00 AM    | ftc-fake-review-rule-small-business               | The FTC's Fake Review Rule, in Plain English                       | /proof-labels (not legal advice) |
| 5 | Dec 8, 9:00 AM    | proof-of-income-self-employed                     | How to Show Proof of Income When You're Self-Employed              | /security, /proof-labels         |
| 6 | Dec 9, 9:00 AM    | how-to-spot-fake-income-screenshots               | How to Spot Fake Income Screenshots                                | /proof-labels                    |
| 7 | Dec 10, 9:00 AM   | true-cost-of-getting-a-customer                   | What It Really Costs to Get a Customer, Counting Your Hours        | /calculators/customer-cost       |
| 8 | Dec 11, 9:00 AM   | how-to-set-your-freelance-rate                    | How to Set Your Freelance Rate So It Actually Pays the Bills       | /calculators/freelance-rate      |
| 9 | Dec 12, 9:00 AM   | how-much-to-set-aside-for-taxes-side-income       | How Much to Set Aside for Taxes From Side Income (not tax advice)  | /calculators/tax-set-aside       |
|10 | Dec 13, 9:00 AM   | how-to-test-a-business-idea-before-you-quit       | How to Test a Business Idea Before You Quit                        | /how-it-works                    |

## Voice
- Conversational American English, with Jane Austen's wit: dry, observant, a little ironic, never sneering.
- No em dashes or en dashes. No "it's not X, it's Y" or "X isn't Y, it's Z". No "here's the thing",
  "let's dive in", "in today's world", "game-changer", "unlock", "navigate", tidy rule-of-three lists.
- Short answer first (AEO), then the article. Facts with numbers get a link to the original source.
- NoBossly does not teach a method or coach. Posts measure and explain; they don't tell people what to build.

## Each post needs
- `content/blog/<slug>.md`: front matter `title`, `description` (under 160 chars), `date`, `publish`, `category`;
  Markdown body with raw-HTML widgets `<div class="bw" data-widget="name"></div>`.
- `content/blog/<slug>.json`: `answer`, `takeaways`, `keywords`, `about`, `faq` (4 to 6), `sources` (1+ external),
  optional `howto`, `cta` {kicker, h, p}.
- `public/js/posts/<slug>.js`: the post's widgets, registered with `NB.widget(name, fn)` (see public/js/blog.js).
  Respect `NB.still` (reduced motion). Pieces must read fine without JavaScript.
- At least one external source link and a few internal links in the body.
- Share image: `python3 scripts/og_image.py <slug>` (then quantize, see the first post).
- Narration: `node scripts/narration.js <slug> > /tmp/script.json && python3 scripts/narrate.py <slug> /tmp/script.json`
  (Kokoro voice af_heart, open weights, runs locally; model files from github.com/thewh1teagle/kokoro-onnx releases).
