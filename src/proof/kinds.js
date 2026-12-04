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
    proofFor: 'customers, co-founders, accelerators and investors'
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
  other: {
    key: 'other', label: 'Something else', short: 'Other',
    blurb: 'Start blank and add your own numbers.',
    metrics: [],
    connect: ['stripe', 'csv'],
    claimHints: ['People will pay for __', '__ is how customers will find me'],
    proofFor: 'anyone who needs to see it working'
  }
};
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
  csv: { label: 'Import a CSV', href: '/budget/import' }
};

const CLAIM_KINDS = {
  demand: 'Demand', value: 'Value', price: 'Price', channel: 'Channel', retention: 'Retention', audience: 'Audience', other: 'Other'
};
const RELATIONSHIPS = {
  paid_customer: 'Paying customer', client: 'Client', free_user: 'Free user', trial: 'Trial user',
  friend_family: 'Friend or family', colleague: 'Colleague', other: 'Other'
};
const EVIDENCE_KINDS = { interview: 'Interview', note: 'Note', quote: 'Quote', link: 'Link', observation: 'Observation' };

module.exports = { KINDS, LIST, isKind, get, CONNECT, CLAIM_KINDS, RELATIONSHIPS, EVIDENCE_KINDS };
