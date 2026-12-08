// Shared by the email connectors (Mailchimp, Kit, beehiiv): each campaign or
// broadcast becomes a row in channel_media, and the days they went out add up
// into channel_connection_days, so a channel's reach is opens and its clicks
// are email clicks.
const S = require('./social_common');

// One channel_media row per email sent.
function emailRow(conn, e, now) {
  return {
    connection_id: conn.id, media_id: String(e.id).slice(0, 64), posted_at: new Date(e.sentAt).toISOString(), media_type: 'EMAIL', product_type: e.product,
    permalink: S.safeUrl(e.url), caption: S.snippet(e.subject), thumb_url: S.safeUrl(e.thumb),
    reach: S.n(e.recipients), views: S.n(e.opens), interactions: S.n(e.clicks), updated_at: now.toISOString(), insights_at: now.toISOString()
  };
}

// Emails summed into the day they went out: recipients, opens and clicks.
function daysFromEmails(conn, emails, now) {
  const by = {};
  emails.forEach(e => {
    const d = S.dayKey(new Date(e.sentAt));
    const o = by[d] = by[d] || { recipients: 0, opens: 0, clicks: 0 };
    o.recipients += Number(e.recipients) || 0; o.opens += Number(e.opens) || 0; o.clicks += Number(e.clicks) || 0;
  });
  return Object.keys(by).map(day => ({ connection_id: conn.id, day, reach: by[day].recipients, views: by[day].opens, link_taps: by[day].clicks, updated_at: now.toISOString() }));
}

module.exports = { emailRow, daysFromEmails };
