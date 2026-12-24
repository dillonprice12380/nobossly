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
  resend: { mod: require('../connections/resend'), label: 'Resend', where: 'If you pasted an API key, delete it in Resend under API Keys to shut it off completely.' },
  custom: { mod: require('../connections/custom'), label: 'Custom connection', where: 'If you made an API key for it, delete it on that platform to shut it off completely.' }
};
const EMAIL = ['mailchimp', 'kit', 'beehiiv', 'resend'];
const RE = Object.keys(NETS).join('|');
const ID = /^[0-9a-f-]{36}$/i;
const STATE = { cookie: 'nb_ch_state', path: '/' };
const BACK = 'nb_ch_back';
const cookieOpts = { httpOnly: true, secure: process.env.NODE_ENV === 'production', sameSite: 'lax', maxAge: 15 * 60 * 1000, path: '/' };

const service = () => { try { return serviceClient(); } catch (_) { return null; } };
// The message goes before any #section, or the browser would read it as part of the section's name.
const go = (res, path, m) => { const [u, hash] = path.split('#'); res.redirect(u + (m ? (u.includes('?') ? '&' : '?') + 'msg=' + encodeURIComponent(m) : '') + (hash ? '#' + hash : '')); };
const safeBack = b => (/^\/app\/p\/[0-9a-f-]{36}\/channels(\/[0-9a-f-]{36})?$/.test(String(b || '')) || String(b || '') === '/connections' ? String(b) : '/app');

// Instagram's reader returns one account; the others may return several Pages.
function accountsFrom(p, t) {
  if (p !== 'instagram') return t.accounts || [];
  return [{ account_id: t.account.id, name: t.account.username ? '@' + t.account.username : 'Instagram', token: t.token, expires: t.expires, meta: { account_type: t.account.account_type } }];
}

router.get('/connect/:provider(' + RE + ')/start', (req, res) => {
  const p = req.params.provider, n = NETS[p], back = safeBack(req.query.back);
  if (!n.mod.configured()) return go(res, back, 'Connecting ' + n.label + ' is being switched on. Check back shortly.');
  if ((n.mod.usesKey && !n.mod.keyToo) || !n.mod.authUrl) return go(res, back);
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
    if (!n.mod.usesKey || !n.mod.fromKey) return go(res, back);
    const sc = service();
    if (!sc) return go(res, back, 'Connecting is not switched on right now. Try again later.');
    const t = await n.mod.fromKey(req.body.key);
    if (t.error) return go(res, back, t.error);
    await finishConnect(p, t, req, res, sc, ctx, back);
  } catch (e) { next(e); }
});

// ---------------------------------------------------------------- custom
// Any platform with a JSON API: the member gives the address and sign-in,
// NoBossly tests it, then the member picks which numbers mean what.
const C = require('../connections/custom');
const { CHANNEL_KINDS } = require('../proof/numbers');
async function ownProject(req, id) {
  if (!ID.test(String(id || ''))) return null;
  const { data } = await req.sb.from('projects').select('id').eq('id', id).eq('user_id', req.user.id).maybeSingle();
  return data ? data.id : null;
}
const customBack = (b, cid) => safeBack(b) + (ID.test(String(cid || '')) ? '?c=' + cid + '#ch-' + cid : '');
async function ownCustom(sc, req, id) {
  if (!sc || !ID.test(String(id || ''))) return null;
  const { data } = await sc.from('channel_connections').select('*').eq('id', id).eq('user_id', req.user.id).eq('provider', 'custom').maybeSingle();
  return data || null;
}

router.get('/custom/new', async (req, res, next) => {
  try {
    const sc = service();
    const conn = await ownCustom(sc, req, req.query.cid);
    const m = (conn && conn.meta) || {};
    const channel = ID.test(String(req.query.channel || '')) ? String(req.query.channel) : '';
    const project = !conn && !channel ? await ownProject(req, req.query.project) : null;
    res.render('app/channel_custom', { title: conn ? 'Edit custom connection' : 'Custom connection', step: 'setup', error: null, C, KINDS: CHANNEL_KINDS, project, back: safeBack(req.query.back), channel,
      cid: conn ? conn.id : '', f: { name: conn ? conn.account_name : '', url: m.url || '', auth: m.auth || 'bearer', key_name: m.key_name || '', kind: 'other' }, hasSecret: !!conn });
  } catch (e) { next(e); }
});

router.post('/custom/save', async (req, res, next) => {
  try {
    const b = req.body || {}, sc = service();
    const back = safeBack(b.back), channel = ID.test(String(b.channel || '')) ? String(b.channel) : '';
    const conn = await ownCustom(sc, req, b.cid);
    const f = { name: String(b.name || '').trim().slice(0, 100), url: String(b.url || '').trim(), auth: String(b.auth || 'none'), key_name: String(b.key_name || '').trim(), kind: CHANNEL_KINDS[b.kind] ? String(b.kind) : 'other' };
    const project = !conn && !channel ? await ownProject(req, b.project) : null;
    const again = error => res.status(400).render('app/channel_custom', { title: 'Custom connection', step: 'setup', error, C, KINDS: CHANNEL_KINDS, project, back, channel, cid: conn ? conn.id : '', f, hasSecret: !!conn });
    if (!sc) return again('Connecting is not switched on right now. Try again later.');
    if (!f.name) return again('Give the platform a name, like the one you\'d use on the channel.');
    const u = C.checkUrl(f.url);
    if (u.error) return again(u.error);
    const a = C.checkAuth(f);
    if (a.error) return again(a.error);
    // Keep the saved secret when the fields are left blank on an edit.
    let secret = { t: String(b.token || '').trim() || null, u: String(b.username || '').trim() || null, p: String(b.password || '') || null };
    if (conn && !secret.t && !secret.u && !secret.p) { const { data } = await sc.rpc('channel_connection_secret', { p_id: conn.id }); secret = C.unpackSecret(data); }
    if ((a.auth === 'bearer' || a.auth === 'header' || a.auth === 'query') && !secret.t) return again('Add the key or token.');
    if (a.auth === 'basic' && !secret.u) return again('Add the username.');
    const meta = { url: u.url, auth: a.auth, key_name: a.key_name, link: new URL(C.fillUrl(u.url)).origin };
    const r = await C.fetchJson(meta, secret);
    if (r.error) return again(r.error);
    let id = conn && conn.id;
    if (conn) {
      if (String(b.token || b.username || b.password || '')) await sc.rpc('channel_connection_update_secret', { p_id: conn.id, p_secret: C.packSecret(secret), p_expires: null });
      await sc.from('channel_connections').update({ account_name: f.name, meta: Object.assign({}, conn.meta || {}, meta), status: 'active', last_error: null }).eq('id', conn.id).eq('user_id', req.user.id);
    } else {
      const { data, error } = await sc.rpc('channel_connection_store', { p_user: req.user.id, p_provider: 'custom', p_account_id: C.accountId(req.user.id, u.url, f.name), p_account_name: f.name, p_secret: C.packSecret(secret), p_expires: null, p_meta: meta });
      if (error || !data) return again('Could not save the connection. Please try again.');
      id = data;
    }
    // Added from "Add a custom connection": the channel is made here, named after the platform.
    let ch = channel;
    if (project) {
      const name = f.name.slice(0, 60);
      const ins = await req.sb.from('channels').insert({ project_id: project, user_id: req.user.id, name, kind: f.kind }).select('id').single();
      if (ins.data) ch = ins.data.id;
      else {
        // Same name already there: use it, unless it already reads from something else.
        const { data: same } = await req.sb.from('channels').select('id, connection_id').eq('project_id', project).eq('name', name).maybeSingle();
        if (same && !same.connection_id) ch = same.id;
      }
    }
    res.redirect('/app/channels/custom/' + id + '/map?back=' + encodeURIComponent(back) + (ch ? '&channel=' + ch : ''));
  } catch (e) { next(e); }
});

router.get('/custom/:cid/map', async (req, res, next) => {
  try {
    const sc = service(), back = safeBack(req.query.back), channel = ID.test(String(req.query.channel || '')) ? String(req.query.channel) : '';
    const conn = await ownCustom(sc, req, req.params.cid);
    if (!conn) return go(res, back);
    const { data: raw } = await sc.rpc('channel_connection_secret', { p_id: conn.id });
    const r = await C.fetchJson(conn.meta || {}, C.unpackSecret(raw));
    res.render('app/channel_custom', { title: 'Pick the numbers', step: 'map', error: r.error || (typeof req.query.msg === 'string' ? req.query.msg.slice(0, 200) : null), C, back, channel, cid: conn.id, conn, found: r.error ? { numbers: [], lists: [] } : C.discover(r.body), map: (conn.meta && conn.meta.map) || {} });
  } catch (e) { next(e); }
});

router.post('/custom/:cid/map', async (req, res, next) => {
  try {
    const sc = service(), b = req.body || {}, back = safeBack(b.back), channel = ID.test(String(b.channel || '')) ? String(b.channel) : '';
    const conn = await ownCustom(sc, req, req.params.cid);
    if (!conn) return go(res, back);
    const m = C.checkMap(b);
    if (m.error) return res.redirect('/app/channels/custom/' + conn.id + '/map?back=' + encodeURIComponent(back) + (channel ? '&channel=' + channel : '') + '&msg=' + encodeURIComponent(m.error));
    // A new mapping starts its running totals fresh.
    const meta = Object.assign({}, conn.meta || {}, { map: m.map, last_totals: null, day_start: null });
    await sc.from('channel_connections').update({ meta }).eq('id', conn.id).eq('user_id', req.user.id);
    if (channel) await req.sb.from('channels').update({ connection_id: conn.id }).eq('id', channel).eq('user_id', req.user.id);
    const r = await C.sync(sc, Object.assign({}, conn, { meta }));
    go(res, customBack(back, channel), conn.account_name + ' connected, read-only. ' + (r.error ? r.error : (r.days ? r.days + (r.days === 1 ? ' day' : ' days') + ' of numbers brought in' : 'Numbers start adding up from today') + (r.followers != null ? ', with ' + r.followers + ' followers' : '') + '. NoBossly reads it again every six hours.') + (channel ? '' : ' Pick the project it belongs to below.'));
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

// Puts an account connected from the Connections page on a project: a channel
// with that name if there is one free, or a new channel.
const KIND_OF = { youtube: 'video', search_console: 'search', google_analytics: 'content', mailchimp: 'email', kit: 'email', beehiiv: 'email', resend: 'email', custom: 'other' };
router.post('/use', async (req, res, next) => {
  try {
    const project = await ownProject(req, req.body.project), aid = String(req.body.connection_id || '');
    if (!project || !ID.test(aid)) return go(res, '/connections', 'Pick a project.');
    const { data: conn } = await req.sb.from('channel_connections').select('id, provider, account_name').eq('id', aid).eq('user_id', req.user.id).maybeSingle();
    if (!conn || !NETS[conn.provider]) return go(res, '/connections', 'That account was not found.');
    const label = conn.provider === 'custom' ? String(conn.account_name || 'Custom').slice(0, 60) : NETS[conn.provider].label;
    const { data: list } = await req.sb.from('channels').select('id, name, connection_id, archived_at').eq('project_id', project);
    const same = n => (list || []).find(c => c.name.toLowerCase() === n.toLowerCase());
    const free = same(label);
    let id = null;
    if (free && !free.connection_id && !free.archived_at) {
      const { error } = await req.sb.from('channels').update({ connection_id: conn.id }).eq('id', free.id).eq('user_id', req.user.id);
      if (!error) id = free.id;
    } else {
      const name = (free ? label + ' ' + String(conn.account_name || '2') : label).slice(0, 60);
      const { data, error } = await req.sb.from('channels').insert({ project_id: project, user_id: req.user.id, name, kind: KIND_OF[conn.provider] || 'social', connection_id: conn.id }).select('id').single();
      if (!error && data) id = data.id;
    }
    if (!id) return go(res, '/connections', 'That did not save. Please try again.');
    go(res, '/app/p/' + project + '/channels/' + id, (conn.account_name || label) + ' now feeds this channel.');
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
