// Builder types. Each project picks one; it decides the numbers a project
// starts with and which connections are suggested first. Templates hold short
// labels and empty fields only: NoBossly never explains a method (see
// /what-we-dont-do).

const KINDS = {
  startup: {
    key: 'startup', label: 'Startup or app', short: 'Startup',
    blurb: 'Software, apps and new products people sign up for.',
    metrics: [
      { label: 'Signups', unit: 'number' },
      { label: 'Active users (30 days)', unit: 'number' },
      { label: 'Paying customers', unit: 'number' }
    ],
    connect: ['stripe', 'app_data', 'lemon'],
    claimHints: ['People with this problem will sign up from a landing page', 'Users come back in their second week', 'Customers will pay $__ a month'],
    proofFor: 'customers, partners and investors'
  },
  creator: {
    key: 'creator', label: 'Content creator', short: 'Creator',
    blurb: 'Video, newsletters, podcasts, social and the income they bring.',
    metrics: [
      { label: 'Subscribers or followers', unit: 'number' },
      { label: 'Email list', unit: 'number' },
      { label: 'Average views per post', unit: 'number' }
    ],
    connect: ['affiliate', 'gumroad', 'stripe'],
    claimHints: ['My audience will buy a $__ product', 'A sponsor will pay $__ for a mention', 'Posting __ times a week grows the list'],
    proofFor: 'sponsors, brand partners and your own audience'
  },
  freelance: {
    key: 'freelance', label: 'Freelancer or service', short: 'Freelance',
    blurb: 'Consultants, designers, coaches and anyone selling their skills.',
    metrics: [
      { label: 'Active clients', unit: 'number' },
      { label: 'Average project value', unit: 'money' },
      { label: 'Repeat clients', unit: 'percent' }
    ],
    connect: ['stripe', 'square', 'csv'],
    claimHints: ['Clients in __ will pay $__ for __', 'Referrals bring in a client a month', 'A packaged offer closes faster than hourly'],
    proofFor: 'new clients and agencies'
  },
  local: {
    key: 'local', label: 'Local business', short: 'Local',
    blurb: 'Shops, studios, food, trades and services in one place.',
    metrics: [
      { label: 'Weekly sales', unit: 'money' },
      { label: 'Repeat customers', unit: 'percent' },
      { label: 'Reviews', unit: 'number' }
    ],
    connect: ['square', 'stripe', 'csv'],
    claimHints: ['People within __ miles will come back weekly', 'A __ offer brings in new customers', 'Customers will pay $__ for __'],
    proofFor: 'customers, landlords, lenders and local partners'
  },
  ecommerce: {
    key: 'ecommerce', label: 'Online store or product', short: 'Store',
    blurb: 'Physical and digital products sold online.',
    metrics: [
      { label: 'Orders', unit: 'number' },
      { label: 'Average order value', unit: 'money' },
      { label: 'Repeat purchase rate', unit: 'percent' }
    ],
    connect: ['shopify', 'gumroad', 'stripe'],
    claimHints: ['Shoppers will buy at $__', 'Customers reorder within __ days', '__ ads bring buyers at under $__ each'],
    proofFor: 'buyers, wholesalers, marketplaces and lenders'
  },
  publisher: {
    key: 'publisher', label: 'Publisher or affiliate', short: 'Publisher',
    blurb: 'Websites and newsletters earning from affiliate links and ads.',
    metrics: [
      { label: 'Monthly visitors', unit: 'number' },
      { label: 'Search clicks', unit: 'number' },
      { label: 'Earnings per 1,000 visitors', unit: 'money' }
    ],
    connect: ['affiliate', 'csv', 'stripe'],
    claimHints: ['Readers searching for __ click affiliate links', 'Comparison pages earn more than reviews', 'The newsletter drives __ clicks a week'],
    proofFor: 'advertisers, affiliate managers and site buyers'
  },
  income: {
    key: 'income', label: 'Self-employed income', short: 'Income',
    blurb: 'Freelance, gig and creator income in one statement for renting or borrowing.',
    metrics: [],
    connect: ['bank', 'stripe', 'csv'],
    claimHints: ['I earn at least $__ a month', 'My income has held for __ months'],
    proofFor: 'landlords, lenders and brokers'
  },
  other: {
    key: 'other', label: 'Something else', short: 'Other',
    blurb: 'Start blank and add your own numbers.',
    metrics: [],
    connect: ['stripe', 'csv'],
    claimHints: ['People will pay for __', '__ is how customers will find me'],
    proofFor: 'anyone who needs to see it working'
  }
};
// ---------------------------------------------------------------- tabs by path
// Each path decides what its project tabs are called, their order, which start
// hidden, what a lead is called and the weekly goal it suggests. The data
// under a tab is the same for every path; only the framing changes. A member
// can show or hide tabs in Settings (projects.hidden_tabs).
const TAB_KEYS = ['evidence', 'numbers', 'channels', 'proof', 'work', 'kits'];
const TAB_PATH = { evidence: '/evidence', numbers: '/numbers', channels: '/channels', proof: '/proof', work: '/work', kits: '/kits' };
const TAB_DEFAULTS = { evidence: 'Feedback', numbers: 'Numbers', channels: 'Channels & leads', proof: 'Proof page', work: 'Portfolio', kits: 'Kits' };
const PATHS = {
  startup:   { order: ['numbers', 'evidence', 'channels', 'work', 'proof', 'kits'], labels: { proof: 'Traction page', work: 'Case studies' }, hidden: ['work'], lead: ['lead', 'leads'], goal: 'leads',
               proofFor: 'customers and investors' },
  creator:   { order: ['work', 'channels', 'numbers', 'kits', 'proof', 'evidence'], labels: { channels: 'Audience & deals' }, hidden: ['evidence'], lead: ['brand deal', 'brand deals'], goal: 'leads',
               proofFor: 'sponsors and brands' },
  freelance: { order: ['work', 'channels', 'evidence', 'numbers', 'proof', 'kits'], labels: { channels: 'Clients & channels', evidence: 'Testimonials', proof: 'Track record' }, hidden: [], lead: ['client lead', 'client leads'], goal: 'customers',
               proofFor: 'new clients' },
  local:     { order: ['numbers', 'evidence', 'channels', 'work', 'proof', 'kits'], labels: { evidence: 'Reviews', channels: 'Channels & inquiries', proof: 'Business snapshot' }, hidden: ['work'], lead: ['inquiry', 'inquiries'], goal: 'income',
               proofFor: 'lenders, landlords and partners' },
  ecommerce: { order: ['numbers', 'channels', 'proof', 'kits', 'evidence', 'work'], labels: { proof: 'Store snapshot' }, hidden: ['evidence', 'work'], lead: ['wholesale lead', 'wholesale leads'], goal: 'income',
               proofFor: 'wholesale buyers and investors' },
  publisher: { order: ['channels', 'numbers', 'kits', 'proof', 'evidence', 'work'], labels: { channels: 'Traffic & advertisers' }, hidden: ['evidence', 'work'], lead: ['advertiser', 'advertisers'], goal: 'income',
               proofFor: 'advertisers and affiliate partners' },
  income:    { order: ['numbers', 'proof', 'evidence', 'channels', 'work', 'kits'], labels: { numbers: 'Income', proof: 'Income statement', evidence: 'References' }, hidden: ['channels', 'evidence', 'work', 'kits'], lead: ['lead', 'leads'], goal: 'income',
               proofFor: 'landlords, lenders and brokers' },
  other:     { order: ['numbers', 'channels', 'evidence', 'work', 'proof', 'kits'], labels: {}, hidden: [], lead: ['lead', 'leads'], goal: 'leads', proofFor: 'anyone who needs to see it working' }
};
const pathOf = p => PATHS[isKind(p && p.kind) ? p.kind : 'other'];
const hiddenTabs = p => (p && Array.isArray(p.hidden_tabs) ? p.hidden_tabs : pathOf(p).hidden).filter(k => TAB_KEYS.includes(k));
const tabLabel = (p, key) => pathOf(p).labels[key] || TAB_DEFAULTS[key];
// The project's tabs in order, each with its label, address and whether it shows.
function tabsFor(p) {
  const hidden = hiddenTabs(p), path = pathOf(p);
  return path.order.map(key => ({ key, label: tabLabel(p, key), href: '/app/p/' + (p && p.id) + TAB_PATH[key], hidden: hidden.includes(key) }));
}
const tabShown = (p, key) => !hiddenTabs(p).includes(key);
// What a lead is called on this path: lead(p) "lead", lead(p, true) "leads", cap for a capital first letter.
const leadWord = (p, many, cap) => { const w = pathOf(p).lead[many ? 1 : 0]; return cap ? w.charAt(0).toUpperCase() + w.slice(1) : w; };
const goalDefault = p => pathOf(p).goal;

const LIST = Object.values(KINDS);
const isKind = k => Object.prototype.hasOwnProperty.call(KINDS, k);
const get = k => KINDS[isKind(k) ? k : 'other'];

// Where each suggested connection lives in the app.
const CONNECT = {
  stripe: { label: 'Stripe', href: '/budget/connect/stripe' },
  shopify: { label: 'Shopify', href: '/budget/connect/shopify' },
  gumroad: { label: 'Gumroad', href: '/budget/connect', soon: true },
  square: { label: 'Square', href: '/budget/connect', soon: true },
  lemon: { label: 'Stripe or other payments', href: '/budget/connect' },
  affiliate: { label: 'Affiliate networks', href: '/budget/connect' },
  app_data: { label: 'Your app database', href: '/app-data' },
  csv: { label: 'Import a CSV', href: '/budget/import' },
  bank: { label: 'Your bank', href: '/budget/connect/bank', get soon() { return !require('../connections/plaid').configured(); } }
};

const CLAIM_KINDS = {
  demand: 'Demand', value: 'Value', price: 'Price', channel: 'Channel', retention: 'Retention', audience: 'Audience', other: 'Other'
};
const RELATIONSHIPS = {
  paid_customer: 'Paying customer', client: 'Client', free_user: 'Free user', trial: 'Trial user',
  friend_family: 'Friend or family', colleague: 'Colleague', other: 'Other'
};
const EVIDENCE_KINDS = { interview: 'Interview', note: 'Note', quote: 'Quote', link: 'Link', observation: 'Observation' };

module.exports = { KINDS, LIST, isKind, get, CONNECT, CLAIM_KINDS, RELATIONSHIPS, EVIDENCE_KINDS, TAB_KEYS, TAB_DEFAULTS, PATHS, tabsFor, tabLabel, tabShown, hiddenTabs, leadWord, goalDefault };
