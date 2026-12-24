// Everything a member can connect, for the "Add a connector" section on
// /connections. Built from the same lists the connect pages use, so a new
// connector shows up here by itself.
//
// Each item: { key, label, note, badge | emoji, count, how, href }
//   how   link   a button to href
//         key    a pasted API key, posted to href
//         soon   not switched on yet

const C = require('./connections');
const appData = require('./app_data');

function groups({ pay = [], data = [], chans = [], banks = [] } = {}) {
  const nets = require('./routes/app').netsReady();
  const n = (list, p) => list.filter(c => c.provider === p).length;
  const channel = x => {
    const start = '/app/channels/connect/' + x.key + '/start?back=%2Fconnections';
    const o = { key: x.key, label: x.label, badge: x.badge, note: NOTES[x.key] || '', count: n(chans, x.key), many: true };
    if (x.custom) return Object.assign(o, { how: 'link', href: '/app/channels/custom/new?back=%2Fconnections' });
    if (x.byKey && (!x.keyToo || !x.ready)) return Object.assign(o, { how: 'key', href: '/app/channels/connect/' + x.key + '/key', help: x.note });
    return Object.assign(o, x.ready ? { how: 'link', href: start } : { how: 'soon' });
  };
  const pick = keys => nets.filter(x => keys.includes(x.key)).map(channel);
  const SEARCH = ['search_console', 'google_analytics'], EMAIL = nets.filter(x => x.group === 'email').map(x => x.key);
  const provider = p => ({ key: p.key, label: p.label, emoji: p.emoji, note: p.blurb, count: n(pay, p.key), how: p.how === 'paste' || p.ready() ? 'link' : 'soon', href: '/budget/connect/' + p.key + (p.how === 'paste' ? '' : '/start'), manage: p.how === 'paste' ? '/budget/connect/' + p.key : '/budget/connect' });
  return [
    { title: 'Social', items: nets.filter(x => !x.group && !x.custom && !SEARCH.includes(x.key)).map(channel) },
    { title: 'Search and website', items: pick(SEARCH) },
    { title: 'Email', items: pick(EMAIL) },
    { title: 'Payments and stores', items: [
      { key: 'stripe', label: 'Stripe', emoji: '💳', note: 'Card payments and subscriptions.', count: n(pay, 'stripe'), how: 'link', href: '/budget/connect/stripe', manage: '/budget/connect/stripe' }
    ].concat(Object.values(C.PROVIDERS).map(provider)).concat([
      { key: 'bank', label: 'Your bank', emoji: '🏦', note: 'Deposits you mark as income.', count: banks.length, how: C.plaid.configured() ? 'link' : 'soon', href: '/budget/connect/bank', manage: '/budget/connect/bank' }
    ]) },
    { title: 'Affiliate networks', items: C.affiliates.list().map(a => ({ key: a.key, label: a.label, emoji: a.emoji, note: 'Approved commissions.', count: n(pay, a.key), how: 'link', href: '/budget/connect/affiliate/' + a.key, manage: '/budget/connect/affiliate/' + a.key })) },
    { title: 'Your app\'s sign-ups', items: Object.values(appData.PRESETS).map(p => ({ key: p.key, label: p.label, emoji: p.emoji, note: p.blurb, count: 0, how: 'link', href: '/app-data/connect/' + p.key })) },
    { title: 'Anything else', items: pick(['custom']).concat([{ key: 'csv', label: 'A CSV file', emoji: '📄', note: 'PayPal, Etsy, Amazon Associates, your bank and others.', count: 0, how: 'link', href: '/budget/import', verb: 'Import' }]) }
  ].filter(g => g.items.length);
}

const NOTES = {
  instagram: 'Followers, views and posts.', facebook: 'A Page you manage.', tiktok: 'Followers, likes and videos.', linkedin: 'A company Page you run.',
  youtube: 'Views, subscribers and videos.', threads: 'Views, replies and followers.', pinterest: 'Impressions, saves and clicks.',
  search_console: 'Google search clicks and top searches.', google_analytics: 'Visits, and sign-ups you track as key events.',
  mailchimp: 'Subscribers, opens and clicks.', kit: 'Subscribers and broadcasts.', beehiiv: 'Subscribers and posts.', resend: 'Emails sent, opens and clicks.',
  custom: 'Any platform with an API: you pick the numbers.'
};

module.exports = { groups };
