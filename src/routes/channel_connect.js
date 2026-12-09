// Read-only connections for Channels & leads: social networks, Google search
// and analytics, and email platforms (src/connections/<network>.js). Mounted at
// /app/channels behind requireAuth, so every address is
//   /app/channels/connect/<network>/start | callback | <id>/sync | <id>/disconnect
// Instagram alone comes back to /budget/connect/instagram/callback, the
// address already registered with Meta; src/routes/connect.js hands that
// request to instagramCallback below.

const router = require('express').Router();
const { serviceClient } = require('../supabase');
const common = require('../connections/common');

const NETS = {
  instagram: { mod: require('../connections/instagram'), label: 'Instagram', where: 'You can also remove NoBossly under Instagram settings > Apps and websites.' },
  facebook: { mod: require('../connections/facebook'), label: 'Facebook', where: 'You can also remove NoBossly in Facebook under Settings > Business integrations.' },
  tiktok: { mod: require('../connections/tiktok'), label: 'TikTok', where: 'You can also remove NoBossly in TikTok under Settings > Security > Manage app permissions.' },
  linkedin: { mod: require('../connections/linkedin'), label: 'LinkedIn', where: 'You can also remove NoBossly in LinkedIn under Settings > Data privacy > Permitted services.' },
  youtube: { mod: require('../connections/youtube'), label: 'YouTube', where: 'You can also remove NoBossly in your Google Account under Security > Your connections to third-party apps.' },
  threads: { mod: require('../connections/threads'), label: 'Threads', where: 'You can also remove NoBossly in Threads under Settings > Account > Website permissions.' },
  pinterest: { mod: require('../connections/pinterest'), label: 'Pinterest', where: 'You can also remove NoBossly in Pinterest under Settings > Security and logins > Apps.' },
  search_console: { mod: require('../connections/search_console'), label: 'Search Console', where: 'You can also remove NoBossly in your Google Account under Security > Your connections to third-party apps.' },
  google_analytics: { mod: require('../connections/google_analytics'), label: 'Google Analytics', where: 'You can also remove NoBossly in your Google Account under Security > Your connections to third-party apps.' },
  mailchimp: { mod: require('../connections/mailchimp'), label: 'Mailchimp', where: 'You can also remove NoBossly in Mailchimp under Account & billing > Extras > Connected sites, apps and integrations.' },
  kit: { mod: require('../connections/kit'), label: 'Kit', where: 'You can also remove NoBossly in Kit under Settings > Apps.' },
  beehiiv: { mod: require('../connections/beehiiv'), label: 'beehiiv', where: 'To shut the key off completely, delete it in beehiiv under Settings > API.' },
  resend: { mod: require('../connections/resend'), label: 'Resend', where: 'If you pasted an API key, delete it in Resend under API Keys to shut it off completely.' }
};
const EMAIL = ['mailchimp', 'kit', 'beehiiv', 'resend'];
const RE = Object.keys(NETS).join('|');
const ID = /^[0-9a-f-]{36}$/i;
const STATE = { cookie: 'nb_ch_state', path: '/' };
const BACK = 'nb_ch_back';
const cookieOpts = { httpOnly: true, secure: process.env.NODE_ENV === 'production', sameSite: 'lax', maxAge: 15 * 60 * 1000, path: '/' };

const service = () => { try { return serviceClient(); } catch (_) { return null; } };
const go = (res, path, m) => res.redirect(path + (m ? (path.includes('?') ? '&' : '?') + 'msg=' + encodeURIComponent(m) : ''));
const safeBack = b => (/^\/app\/p\/[0-9a-f-]{36}\/channels$/.test(String(b || '')) ? String(b) : '/app');

// Instagram's reader returns one account; the others may return several Pages.
function accountsFrom(p, t) {
  if (p !== 'instagram') return t.accounts || [];
  return [{ account_id: t.account.id, name: t.account.username ? '@' + t.account.username : 'Instagram', token: t.token, expires: t.expires, meta: { account_type: t.account.account_type } }];
}

router.get('/connect/:provider(' + RE + ')/start', (req, res) => {
  const p = req.params.provider, n = NETS[p], back = safeBack(req.query.back);
  if (!n.mod.configured()) return go(res, back, 'Connecting ' + n.label + ' is being switched on. Check back shortly.');
  if (n.mod.usesKey && !n.mod.keyToo) return go(res, back);
  res.cookie(BACK, JSON.stringify({ p, back, channel: ID.test(String(req.query.channel || '')) ? String(req.query.channel) : null }), cookieOpts);
  res.redirect(n.mod.authUrl(common.newState(res, p, STATE), { req, res }));
});

// Saves the accounts a sign-in (or a pasted key) brought, attaches the first to
// the channel (or sends the member to the picker), reads it once and reports back.
async function finishConnect(p, t, req, res, sc, ctx, back) {
  const n = NETS[p];
  const saved = [];
  for (const acct of accountsFrom(p, t)) {
    const { data: id, error } = await sc.rpc('channel_connection_store', {
      p_user: req.user.id, p_provider: p, p_account_id: String(acct.account_id), p_account_name: String(acct.name).slice(0, 100), p_secret: acct.token,
      p_expires: acct.expires ? new Date(acct.expires).toISOString() : null, p_meta: acct.meta || {}
    });
    if (!error && id) saved.push({ id, name: acct.name });
  }
  if (!saved.length) return go(res, back, 'Could not save the ' + n.label + ' connection. Please try again.');
  // Several Pages came through: let the member choose which one this channel reads.
  if (saved.length > 1 && ID.test(String(ctx.channel || ''))) {
    return res.redirect('/app/channels/connect/' + p + '/pick?channel=' + ctx.channel + '&back=' + encodeURIComponent(safeBack(ctx.back)) + '&new=' + saved.length);
  }
  if (ID.test(String(ctx.channel || ''))) await req.sb.from('channels').update({ connection_id: saved[0].id }).eq('id', ctx.channel).eq('user_id', req.user.id);
  const { data: conn } = await sc.from('channel_connections').select('*').eq('id', saved[0].id).maybeSingle();
  const r = conn ? await n.mod.sync(sc, conn) : { days: 0 };
  const count = r.posts != null ? r.posts : r.media;
  const others = saved.length > 1 ? ' ' + (saved.length - 1) + ' more ' + (saved.length === 2 ? 'Page is' : 'Pages are') + ' ready to pick on your other channels.' : '';
  if (p === 'resend' && !r.error) return go(res, back, 'Resend (' + saved[0].name + ') connected, read-only. ' + (r.emails ? r.emails + ' sent emails' : 'No sent emails yet') + (count ? ', ' + count + ' broadcasts' : '') + (r.followers != null ? ' and ' + r.followers + ' subscribed contacts' : '') + ' brought in.');
  if (EMAIL.includes(p) && !r.error) return go(res, back, saved[0].name + ' connected, read-only. ' + (count ? count + ' ' + (p === 'kit' ? 'broadcasts' : p === 'beehiiv' ? 'posts' : 'campaigns') : 'No sent emails yet') + (r.followers != null ? ' and ' + r.followers + ' subscribers' : '') + ' brought in.' + (saved.length > 1 ? ' ' + (saved.length - 1) + ' more ' + (p === 'beehiiv' ? (saved.length === 2 ? 'publication is' : 'publications are') : (saved.length === 2 ? 'audience is' : 'audiences are')) + ' ready to pick on your other channels.' : ''));
  if (p === 'search_console' && !r.error) return go(res, back, saved[0].name + ' connected, read-only. ' + (r.days ? r.days + ' days of Google search clicks and impressions brought in.' : 'Google has no search numbers for it yet.') + others);
  if (p === 'google_analytics' && !r.error) return go(res, back, saved[0].name + ' connected, read-only. ' + (r.days ? r.days + ' days of website visits brought in.' : 'Google Analytics has no visits for it yet.') + (saved.length > 1 ? ' ' + (saved.length - 1) + ' more ' + (saved.length === 2 ? 'property is' : 'properties are') + ' ready to pick on your other channels.' : ''));
  go(res, back, saved[0].name + ' connected, read-only. ' + (r.error ? r.error
    : (count != null ? count + (p === 'tiktok' ? ' videos' : ' posts') : '') + (r.followers != null ? (count != null ? ' and ' : '') + r.followers + ' followers' : '') + ' brought in.'
      + (r.days > 1 ? ' Plus ' + (r.days - 1) + ' days of activity' + (p === 'instagram' ? '; older days keep filling in, back to three months.' : '.') : '')) + others);
}

async function callback(p, req, res, next) {
  try {
    const n = NETS[p];
    let ctx = { back: '/app', channel: null };
    try { ctx = Object.assign(ctx, JSON.parse((req.cookies && req.cookies[BACK]) || '{}')); } catch (_) { /* default */ }
    res.clearCookie(BACK, { path: '/' });
    const back = safeBack(ctx.back) + (ID.test(String(ctx.channel || '')) ? '?c=' + ctx.channel + '#ch-' + ctx.channel : '');
    if (ctx.p !== p || !common.checkState(req, res, p, STATE)) return go(res, back, 'That ' + n.label + ' connection did not finish. Try again.');
    if (/unauthorized_scope/i.test(String(req.query.error || ''))) return go(res, back, n.label + ' hasn\'t switched on NoBossly\'s access to Page numbers yet. ' + (p === 'linkedin' ? 'LinkedIn is reviewing the request and will email when it\'s approved; connect again after that.' : 'Try again later.'));
    if (req.query.error || !req.query.code) return go(res, back, n.label + ' was not connected' + (/denied|cancel/i.test(String(req.query.error || '') + String(req.query.error_reason || '')) ? ' (you said no).' : '.'));
    const sc = service();
    if (!sc) return go(res, back, 'Connecting is not switched on right now. Try again later.');
    const t = await n.mod.exchange(String(req.query.code), { req, res });
    if (t.error) return go(res, back, t.error);
    await finishConnect(p, t, req, res, sc, ctx, back);
  } catch (e) { next(e); }
}
router.get('/connect/:provider(' + RE + ')/callback', (req, res, next) => callback(req.params.provider, req, res, next));

// Services with no sign-in for NoBossly (beehiiv): the member pastes an API key once.
router.post('/connect/:provider(' + RE + ')/key', async (req, res, next) => {
  try {
    const p = req.params.provider, n = NETS[p];
    const cid = ID.test(String(req.body.channel || '')) ? String(req.body.channel) : null;
    const ctx = { back: safeBack(req.body.back), channel: cid };
    const back = ctx.back + (cid ? '?c=' + cid + '#ch-' + cid : '');
    if (!n.mod.usesKey) return go(res, back);
    const sc = service();
    if (!sc) return go(res, back, 'Connecting is not switched on right now. Try again later.');
    const t = await n.mod.fromKey(req.body.key);
    if (t.error) return go(res, back, t.error);
    await finishConnect(p, t, req, res, sc, ctx, back);
  } catch (e) { next(e); }
});

// Choose which connected account (Facebook Page, LinkedIn Page...) a channel reads.
router.get('/connect/:provider(' + RE + ')/pick', async (req, res, next) => {
  try {
    const p = req.params.provider, back = safeBack(req.query.back), cid = String(req.query.channel || '');
    if (!ID.test(cid)) return go(res, back);
    const { data: channel } = await req.sb.from('channels').select('id, name, project_id, connection_id').eq('id', cid).eq('user_id', req.user.id).maybeSingle();
    if (!channel) return go(res, back);
    const { data: accounts } = await req.sb.from('channel_connections').select('id, account_name, meta, status, last_synced_at, created_at').eq('user_id', req.user.id).eq('provider', p).order('created_at');
    if (!accounts || !accounts.length) return go(res, back, 'No ' + NETS[p].label + ' accounts are connected yet.');
    res.render('app/channel_pick', { title: p === 'google_analytics' ? 'Choose a property' : p === 'search_console' ? 'Choose a site' : p === 'mailchimp' ? 'Choose a Mailchimp audience' : p === 'beehiiv' ? 'Choose a beehiiv publication' : 'Choose a ' + NETS[p].label + (p === 'facebook' || p === 'linkedin' ? ' Page' : ' account'), provider: p, label: NETS[p].label, channel, accounts, back: '/app/p/' + channel.project_id + '/channels', fresh: Number(req.query.new) || 0 });
  } catch (e) { next(e); }
});

router.post('/connect/:provider(' + RE + ')/pick', async (req, res, next) => {
  try {
    const p = req.params.provider, cid = String(req.body.channel || ''), aid = String(req.body.connection_id || '');
    if (!ID.test(cid) || !ID.test(aid)) return go(res, '/app');
    const { data: channel } = await req.sb.from('channels').select('id, project_id').eq('id', cid).eq('user_id', req.user.id).maybeSingle();
    const { data: own } = await req.sb.from('channel_connections').select('id').eq('id', aid).eq('user_id', req.user.id).eq('provider', p).maybeSingle();
    if (!channel || !own) return go(res, '/app');
    const back = '/app/p/' + channel.project_id + '/channels?c=' + cid + '#ch-' + cid;
    await req.sb.from('channels').update({ connection_id: aid }).eq('id', cid).eq('user_id', req.user.id);
    const sc = service();
    const { data: conn } = sc ? await sc.from('channel_connections').select('*').eq('id', aid).maybeSingle() : { data: null };
    let note = '';
    if (conn && !conn.last_synced_at) { const r = await NETS[p].mod.sync(sc, conn); note = r.error ? ' ' + r.error : ''; }
    go(res, back, (conn && conn.account_name ? conn.account_name : NETS[p].label) + ' is now this channel\'s account.' + note);
  } catch (e) { next(e); }
});

router.post('/connect/:provider(' + RE + ')/:cid/sync', async (req, res, next) => {
  try {
    const p = req.params.provider, back = safeBack(req.body.back);
    const sc = service();
    if (!sc || !ID.test(req.params.cid)) return go(res, back);
    const { data: conn } = await sc.from('channel_connections').select('*').eq('id', req.params.cid).eq('user_id', req.user.id).eq('provider', p).maybeSingle();
    if (!conn) return go(res, back);
    if (conn.last_synced_at && Date.now() - new Date(conn.last_synced_at).getTime() < 60000) return go(res, back, 'Read less than a minute ago.');
    const r = await NETS[p].mod.sync(sc, conn);
    go(res, back, r.error || NETS[p].label + ' read again.');
  } catch (e) { next(e); }
});

router.post('/connect/:provider(' + RE + ')/:cid/disconnect', async (req, res, next) => {
  try {
    const p = req.params.provider, back = safeBack(req.body.back);
    if (!ID.test(req.params.cid)) return go(res, back);
    const sc = service();
    if (sc && NETS[p].mod.revoke) {
      const { data: conn } = await sc.from('channel_connections').select('*').eq('id', req.params.cid).eq('user_id', req.user.id).maybeSingle();
      if (conn) await NETS[p].mod.revoke(sc, conn).catch(() => {});
    }
    await req.sb.rpc('channel_disconnect', { p_id: req.params.cid });
    go(res, back, NETS[p].label + ' disconnected. NoBossly deleted its access. ' + NETS[p].where);
  } catch (e) { next(e); }
});

module.exports = router;
module.exports.instagramCallback = (req, res, next) => callback('instagram', req, res, next);
module.exports.NETS = NETS;
