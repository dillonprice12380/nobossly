// The made-up kits at /media-kit-example and /press-kit-example, built with
// the same code as real ones. Every page that shows them says so.
const KIT = require('./kits');

const ago = n => new Date(Date.now() - n * 86400000).toISOString();
const work = (title, kind, client_name, result, by, days, description) => ({
  title, kind, client_name, result, description, done_on: ago(days).slice(0, 10), created_at: ago(days),
  confirmed_at: by ? ago(days - 5) : null, confirmed_name: by && by[0], confirmed_role: by && by[1], confirmed_domain: by && by[2]
});
const quote = (quote, author_name, author_context, relationship, attested = true) => ({
  source: attested ? 'form' : 'self', quote, author_name, author_context, relationship, consent_public: true, displayed: true,
  email_confirmed_at: attested ? ago(20) : null, created_at: ago(20)
});

function media() {
  const days = [];
  [['ig', 18420, 9400], ['tt', 41200, null], ['yt', 6310, 2100]].forEach(([id, followers, perDay]) => {
    for (let i = 29; i >= 1; i--) days.push({ connection_id: id, day: ago(i).slice(0, 10), views: perDay == null ? null : perDay + ((i * 37) % 9) * 60, followers_total: i === 1 ? followers : null });
  });
  const channels = [['Instagram', 'ig'], ['TikTok', 'tt'], ['YouTube', 'yt']].map(([name, connection_id]) => ({ name, connection_id }));
  const conns = [['ig', 'instagram', '@example.trailmix'], ['tt', 'tiktok', '@example.trailmix'], ['yt', 'youtube', 'Trailmix Kitchen']].map(([id, provider, account_name]) => ({ id, provider, account_name }));
  return KIT.build('media', {
    project: { name: 'Trailmix Kitchen', slug: 'example', kind: 'creator', one_liner: '' }, owner: { display_name: 'Sam (example)' },
    content: {
      headline: 'One-pan camp cooking for people who would rather be outside', topics: 'Camp cooking, budget meals, outdoor gear, van kitchens',
      about: 'Sam films simple meals on a single burner, usually somewhere windy. Brands hire Trailmix Kitchen for product videos that look like a friend showing you something useful.',
      audience: 'Mostly 25 to 44, in the US and Canada. They camp four or more weekends a year and ask about gear in the comments.',
      show_work: true, show_quotes: true, show_rates: true, contact_email: 'sam@example.com',
      rates: [{ name: 'One UGC video', price: 'From $250', detail: 'Up to 30 seconds, one hook, one round of edits, 30 days of paid use' }, { name: 'Three-video bundle', price: 'From $650', detail: 'Three hooks for testing, delivered in ten days' }, { name: 'Recipe video on my channels', price: 'From $900', detail: 'Posted to Instagram and TikTok, with a link for 7 days' }]
    },
    audience: KIT.audience(channels, conns, days),
    work: [
      work('Five-minute chili on the Ridge stove', 'ugc_video', 'Ridge Camp Stoves', '212,000 views in the first week', ['Dana R.', 'Marketing manager', 'ridgestoves.example'], 30, 'A 28-second video filmed at a lakeside site, with three openings for ads.'),
      work('Spring cookware photo set', 'photo', 'Tin & Timber', '14 photos used on the product page', ['Luis M.', 'Founder', 'tinandtimber.example'], 75, 'Styled at camp and in a small kitchen.'),
      work('What I pack for a week of dinners', 'video', null, '41,000 views', null, 110, 'A longer video on my own channel, with no sponsor.')
    ],
    testimonials: [quote('The video arrived early and needed one small change. We ran it as an ad for two months.', 'Dana R.', 'Ridge Camp Stoves', 'client'), quote('Sam understood the pan better than our own team did.', 'Luis M.', 'Tin & Timber', 'client')]
  });
}

function press() {
  return KIT.build('press', {
    project: { name: 'Shiftly', slug: 'example', kind: 'startup', one_liner: '' }, owner: { display_name: 'Maya (example)' },
    content: {
      headline: 'Shift schedules for small clinics, sorted in an afternoon',
      about: 'Shiftly is a scheduling app for clinics with 5 to 40 staff. Managers build a month of shifts in one sitting, and staff swap shifts from their phones without a group chat. It was started by a former clinic manager who kept the schedule on a whiteboard for six years.',
      founded: '2025', location: 'Springfield, Massachusetts', metrics: ['a', 'b'], show_work: true, show_quotes: true,
      people: [{ name: 'Maya Ortiz', role: 'Founder', bio: 'Managed a dental clinic for six years before building Shiftly. Available for interviews about staffing in small clinics.' }],
      facts: [{ label: 'Team', value: '2 people' }, { label: 'Funding', value: 'Self-funded' }],
      mentions: [{ title: 'The clinic manager who retired her whiteboard', outlet: 'Example Valley Business News' }],
      contact_name: 'Maya Ortiz', contact_email: 'press@example.com'
    },
    metrics: [{ id: 'a', label: 'Active users, last 30 days', unit: 'number', source: 'app_tracker' }, { id: 'b', label: 'Clinics paying', unit: 'number' }],
    tracked: { a: [{ metric_id: 'a', day: ago(1).slice(0, 10), value: 612 }] }, values: [{ metric_id: 'b', day: ago(3).slice(0, 10), value: 87 }],
    work: [work('Moving a 14-person clinic off paper', 'product', 'Lantern Dental', 'Schedule time cut from 6 hours a month to 1', ['Priya S.', 'Office manager', 'lanterndental.example'], 60, 'Three months of shifts moved over in an afternoon.')],
    testimonials: [quote('We moved our whole schedule over in an afternoon. I check it before I check email now.', 'Priya S.', 'Lantern Dental', 'paid_customer')]
  });
}

module.exports = { media, press };
