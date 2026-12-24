// A project with a spread of channels, for test/leads.js. All of it made up.
const day = n => new Date(Date.now() - n * 86400000).toISOString().slice(0, 10);
function build({ ANA, P1, CH, TOK }) {
  const uid = n => `000000${String(n).padStart(2, '0')}-1111-4111-8111-111111111111`;
  const nets = [['Instagram', 'social', 'instagram', '@anabakes', { posts: 45, followers: 1330 }], ['Facebook', 'social', 'facebook', 'Ana Bakes', { followers: 820 }], ['TikTok', 'social', 'tiktok', '@anabakes', { posts: 61, followers: 4100, likes_total: 52000 }],
    ['YouTube', 'video', 'youtube', 'Ana Bakes', { posts: 18, followers: 230 }], ['Google search', 'search', 'search_console', 'anabakes.test', { top_queries: [{ k: 'sourdough near me', clicks: 41, impressions: 900, position: 4.2 }, { k: 'ana bakes', clicks: 30, impressions: 60, position: 1 }], top_pages: [{ k: 'https://anabakes.test/menu', clicks: 50 }] }],
    ['Website', 'content', 'google_analytics', 'anabakes.test', { top_channels: [{ k: 'Organic Search', sessions: 420, conversions: 9 }, { k: 'Direct', sessions: 180 }], top_sources: [{ k: 'google', sessions: 400 }] }], ['Newsletter', 'email', 'mailchimp', 'Ana Bakes weekly', { followers: 640, posts: 12 }], ['Resend', 'email', 'custom', 'Resend', { link: 'https://api.resend.com', map: { fields: { reach: 'opened', clicks: 'clicked', leads: 'signups' }, date: 'day' } }]];
  const db = { projects: [{ id: P1, user_id: ANA, name: 'Ana Bakes', kind: 'startup', one_liner: 'Sourdough for offices, delivered on Thursdays.', slug: 'ana-bakes', goal_monthly: 4500, archived_at: null, opened_at: day(1), created_at: day(200) }],
    profiles: [{ id: ANA, display_name: 'Ana', username: 'ana', account_status: 'active' }], channels: [], channel_connections: [], channel_connection_days: [], channel_media: [], channel_entries: [], channel_links: [], channel_link_days: [], leads: [], revenue_entries: [], payment_connections: [{ id: uid(90), user_id: ANA, provider: 'stripe', status: 'active', last_synced_at: new Date().toISOString(), imported_count: 42 }], data_connections: [], bank_connections: [] };
  nets.forEach(([name, kind, provider, account, meta], i) => {
    const k = uid(10 + i), id = i ? uid(30 + i) : CH;
    db.channel_connections.push({ id: k, user_id: ANA, provider, account_name: account, status: 'active', last_synced_at: new Date().toISOString(), meta, created_at: day(60) });
    db.channels.push({ id, project_id: P1, user_id: ANA, name, kind, connection_id: k, lead_token: i ? String(i).repeat(24) : TOK, lead_views: 0, created_at: day(60 - i) });
    for (let n = 1; n <= 80; n++) {
      const v = 40 + ((n * 37 + i * 11) % 90), r = { connection_id: k, day: day(n) };
      if (provider !== 'tiktok') r.views = v;
      if (['instagram', 'pinterest'].includes(provider)) Object.assign(r, { reach: v - 9, link_taps: n % 30 === 0 ? 1 : 0, likes: n % 7, comments: n % 3, saves: n % 4, shares: n % 2 });
      if (provider === 'youtube') Object.assign(r, { likes: n % 5, comments: n % 2, shares: 0 });
      if (provider === 'search_console') r.link_taps = n % 6;
      if (provider === 'google_analytics') Object.assign(r, { reach: v - 5, interactions: v - 30, conversions: 0 });
      if (provider === 'mailchimp') Object.assign(r, { reach: v * 3, link_taps: n % 9 });
      if (provider === 'custom') Object.assign(r, { link_taps: n % 20, conversions: n % 5 });
      if (['instagram', 'tiktok', 'youtube', 'mailchimp'].includes(provider)) r.followers_total = (meta.followers || 0) - n;
      if (provider === 'tiktok') r.likes_total = 52000 - n * 40;
      db.channel_connection_days.push(r);
    }
    if (['instagram', 'facebook', 'tiktok', 'youtube', 'mailchimp'].includes(provider)) for (let n = 0; n < 7; n++) db.channel_media.push({ connection_id: k, media_id: 'm' + n, posted_at: new Date(Date.now() - (n * 9 + 2) * 86400000).toISOString(), permalink: 'https://example.com/' + n, caption: ['Thursday loaves are out of the oven', 'How we score a boule, slowly', 'Office orders for January are open'][n % 3], likes: 20 + n * 3, comments: n, shares: n % 3, views: 400 + n * 120, reach: 380 + n * 100, saves: provider === 'instagram' ? n : null, interactions: 25 + n * 4 });
  });
  db.channels.push({ id: uid(50), project_id: P1, user_id: ANA, name: 'LinkedIn', kind: 'social', connection_id: null, lead_token: 'c'.repeat(24), lead_views: 0, created_at: day(3) });
  db.channels.push({ id: uid(51), project_id: P1, user_id: ANA, name: 'Farmers market', kind: 'events', connection_id: null, lead_token: 'd'.repeat(24), lead_views: 0, created_at: day(2) });
  return db;
}
module.exports = { build };
