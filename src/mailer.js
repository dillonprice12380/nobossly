// Outbound email. There was none at all: no welcome, no reminder that a
// path was still unpicked, nothing to bring a founder back once
// they closed the tab. Every drop-off was permanent by construction.
//
// Sending is gated on RESEND_API_KEY. With the key unset the module is inert —
// nothing is sent, nothing throws, and the app behaves exactly as it did before.
// Every attempt (sent or failed) is recorded in email_log, which already carried
// a resend_id column waiting for exactly this.

const { serviceClient } = require('./supabase');

const API = 'https://api.resend.com/emails';
const FROM = process.env.EMAIL_FROM || 'NoBossly <hello@nobossly.com>';
const SITE = (process.env.SITE_URL || 'https://nobossly.com').replace(/\/$/, '');

const enabled = () => !!process.env.RESEND_API_KEY;

// Service role is needed for the sweep (it reads across users) and for logging
// sends that happen outside any request. Absent key = sweeps stay off.
function admin() {
  try { return serviceClient(); } catch (_) { return null; }
}

const esc = v => String(v == null ? '' : v)
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

// One shell for every email, so they all look like they came from the same place.
function shell(heading, bodyHtml, ctaLabel, ctaHref, why) {
  return `<!doctype html><html><body style="margin:0;background:#f2f5f8;padding:28px 12px;font-family:Arial,Helvetica,sans-serif;color:#14284b">
  <table role="presentation" cellpadding="0" cellspacing="0" style="max-width:520px;margin:0 auto;background:#ffffff;border:1px solid #d8dfe7;border-radius:14px">
    <tr><td style="padding:28px 30px 8px">
      <p style="margin:0 0 18px;font-size:13px;letter-spacing:.14em;text-transform:uppercase;color:#0b6b4f;font-weight:700">NoBossly</p>
      <h1 style="margin:0 0 14px;font-size:23px;line-height:1.25;color:#14284b">${heading}</h1>
      ${bodyHtml}
    </td></tr>
    <tr><td style="padding:6px 30px 30px">
      <a href="${esc(ctaHref)}" style="display:inline-block;background:#0b6b4f;color:#ffffff;text-decoration:none;font-weight:700;font-size:15px;padding:12px 22px;border-radius:9px">${esc(ctaLabel)}</a>
    </td></tr>
    <tr><td style="padding:0 30px 26px;border-top:1px solid #e8edf2">
      <p style="margin:16px 0 0;font-size:12px;line-height:1.6;color:#6b7684">
        ${why || `You're getting this because you started a NoBossly account.
        <a href="${SITE}/account" style="color:#6b7684">Email settings</a>`}
      </p>
    </td></tr>
  </table></body></html>`;
}

const p = t => `<p style="margin:0 0 13px;font-size:15px;line-height:1.62;color:#3b4756">${t}</p>`;

const TEMPLATES = {
  welcome: name => ({
    subject: 'Welcome to NoBossly',
    html: shell(
      `Welcome, ${esc(name)}.`,
      p('NoBossly is free. Start a project, set the monthly income you are working toward, and connect one source of income so the numbers fill in by themselves.')
      + p('When you are ready, publish your proof page: one link with your numbers and what customers say, each labeled by where it came from.'),
      'Open my projects', SITE + '/app')
  }),

  resume_questionnaire: name => ({
    subject: 'One step left: start your first project',
    html: shell(
      `Pick up where you left off, ${esc(name)}.`,
      p('Your account is ready. Start your first project: pick what you are building and set the monthly income you are working toward. It takes about a minute.'),
      'Start my first project', SITE + '/app/new?first=1')
  }),

  comeback: name => ({
    subject: 'Your workspace is where you left it',
    html: shell(
      `Still here when you are, ${esc(name)}.`,
      p('Your projects, numbers and proof pages are exactly where you left them. Connected numbers kept updating while you were away.'),
      'Open my projects', SITE + '/app')
  }),

  // The weekly news digest (src/digest.js). opts: { items, pathLabel }; each
  // item is a path_news row. Headlines link to the publisher.
  weekly_brief: (name, o = {}) => {
    const items = Array.isArray(o.items) ? o.items : [];
    const who = o.pathLabel ? o.pathLabel.toLowerCase() + 's' : 'people building their own thing';
    const groups = [];
    items.forEach(n => {
      let g = groups.find(x => x.label === n.label);
      if (!g) groups.push(g = { label: n.label, items: [] });
      g.items.push(n);
    });
    const safeUrl = u => (/^https:\/\/\S+$/i.test(String(u || '')) ? u : SITE + '/news');
    const list = groups.map(g =>
      `<p style="margin:18px 0 6px;font-size:12px;letter-spacing:.08em;text-transform:uppercase;color:#0b6b4f;font-weight:700">${esc(g.label)}</p>`
      + g.items.map(n => `<p style="margin:0 0 10px;font-size:15px;line-height:1.45"><a href="${esc(safeUrl(n.url))}" style="color:#14284b;font-weight:600;text-decoration:none">${esc(n.title)}</a><br><span style="font-size:12px;color:#6b7684">${esc(n.publisher || 'News')}</span></p>`).join('')
    ).join('');
    const top = items[0] ? String(items[0].title) : 'your week in news';
    return {
      subject: 'This week for ' + who + ': ' + (top.length > 70 ? top.slice(0, 67).trim() + '…' : top),
      html: shell(
        `Your week, ${esc(name)}.`,
        p(`The news that matters to ${esc(who)}, from the last seven days.`) + list,
        'See all the news', SITE + '/news',
        `You're getting this because the weekly digest is on. <a href="${SITE}/account" style="color:#6b7684">Turn it off</a> in account settings.`)
    };
  },

  // The weekly check-in (src/weekly.js). opts: { projects, week, off }; each
  // project is a weekly.summarize() result.
  weekly_checkin: (name, o = {}) => {
    const projects = Array.isArray(o.projects) ? o.projects : [];
    const small = t => `<p style="margin:0 0 6px;font-size:14px;line-height:1.5;color:#3b4756">${t}</p>`;
    const money = n => '$' + Number(n).toLocaleString('en-US', { maximumFractionDigits: 2 });
    const blocks = projects.map(x => {
      const g = x.lastGoal;
      const goalLine = !g ? 'No goal last week.'
        : `Last week's goal, &ldquo;${esc(g.text)}&rdquo;: ` + (g.done ? '<strong style="color:#0b6b4f">done</strong>.'
          : g.target != null && g.measure !== 'none' ? `${esc(g.def && g.def.money ? money(g.value) : g.value)} of ${esc(g.def && g.def.money ? money(g.target) : g.target)}.` : 'not done.');
      const parts = [];
      if (x.last.income > 0) parts.push(money(x.last.income) + ' income');
      if (x.last.leads) parts.push(x.last.leads + ' new lead' + (x.last.leads === 1 ? '' : 's'));
      if (x.last.testimonials) parts.push(x.last.testimonials + ' testimonial' + (x.last.testimonials === 1 ? '' : 's'));
      if (x.last.notes) parts.push(x.last.notes + ' note' + (x.last.notes === 1 ? '' : 's'));
      return `<div style="margin:0 0 16px;padding:14px 16px;border:1px solid #e1e7ee;border-radius:10px">
        <p style="margin:0 0 8px;font-size:16px;font-weight:700"><a href="${esc(x.url)}" style="color:#14284b;text-decoration:none">${esc(x.name)}</a></p>
        ${small(goalLine)}${small('Last week: ' + (parts.length ? esc(parts.join(', ')) + '.' : 'nothing logged.'))}
        ${small(x.thisGoal ? `This week: &ldquo;${esc(x.thisGoal)}&rdquo;.` : `<strong>No goal yet this week.</strong> <a href="${esc(x.url)}" style="color:#0b6b4f">Set one</a>.`)}
      </div>`;
    }).join('');
    const first = projects[0] || { name: 'your project', url: SITE + '/app' };
    const unset = projects.find(x => !x.thisGoal);
    return {
      subject: unset ? 'Your week: set a goal for ' + String(unset.name).slice(0, 60) : 'Your week on NoBossly: ' + String(first.name).slice(0, 60),
      html: shell(
        `Your week, ${esc(name)}.`,
        p('Here is how last week went, and what you are working on this week.') + blocks,
        unset ? 'Set this week\'s goal' : 'Open my project', (unset || first).url,
        `You're getting this because weekly check-in emails are on. <a href="${esc(o.off || SITE + '/account')}" style="color:#6b7684">Turn them off</a>.`)
    };
  },

  // A customer wrote a testimonial through a project's link. opts: { project, owner, link }.
  testimonial_confirm: (name, o = {}) => ({
    subject: `Confirm your testimonial for ${String(o.project || 'a NoBossly project').slice(0, 80)}`,
    html: shell(
      `Thanks for the kind words, ${esc(name)}.`,
      p(`You wrote a testimonial for <strong>${esc(o.project || 'a project')}</strong>${o.owner ? ' by ' + esc(o.owner) : ''}. Confirm it came from you and it will be labeled <strong>Attested</strong>, which tells readers a real customer wrote it.`)
      + p('If you did not write it, ignore this email and it stays unconfirmed.'),
      'Confirm my testimonial', o.link || SITE,
      'You are getting this because this address was entered on a NoBossly testimonial form. Nothing else will be sent.')
  }),

  // A client confirms a piece of work (src/routes/kits.js). opts: { work, owner, link }.
  work_confirm: (name, o = {}) => ({
    subject: `Confirm the work ${String(o.owner || 'a NoBossly member').slice(0, 60)} did with you`,
    html: shell(
      `One more step, ${esc(name)}.`,
      p(`You said <strong>${esc(o.owner || 'a NoBossly member')}</strong> did this work with you: <strong>${esc(o.work || 'a piece of work')}</strong>. Confirm it's you and it will be labeled <strong>Attested</strong> in their portfolio.`)
      + p('If you did not fill in that form, ignore this email and nothing is confirmed.'),
      'Confirm this work', o.link || SITE,
      'You are getting this because this address was entered on a NoBossly work confirmation form. Nothing else will be sent.')
  }),

  // Lead links (src/routes/leads_public.js). To the person: confirm it was you.
  lead_confirm: (name, o = {}) => ({
    subject: `Confirm your message to ${String(o.project || 'a NoBossly member').slice(0, 80)}`,
    html: shell(
      `One more step, ${esc(name)}.`,
      p(`You asked to hear from <strong>${esc(o.project || 'a NoBossly member')}</strong>. Confirm it was you, and they'll get your message and can reply.`)
      + p('If you did not fill in that form, ignore this email. Nothing is sent, and we delete the message after 7 days.'),
      'Confirm and send', o.link || SITE,
      'You are getting this because this address was entered on a contact form on NoBossly. NoBossly will not add you to any list.')
  }),

  // To the member: someone confirmed.
  lead_new: (_, o = {}) => ({
    subject: `New ${o.word || 'lead'}: ${String(o.lead || 'someone').slice(0, 60)}${o.channel ? ' from ' + String(o.channel).slice(0, 40) : ''}`,
    html: shell(
      `${esc(o.lead || 'Someone')} wants to hear from you.`,
      p(`<strong>Project:</strong> ${esc(o.project || '')}${o.channel ? '<br><strong>Came from:</strong> ' + esc(o.channel) : ''}<br><strong>Email:</strong> <a href="mailto:${esc(o.email)}" style="color:#0b6b4f">${esc(o.email)}</a> (confirmed)`)
      + (o.note ? p(`<strong>Their message:</strong> ${esc(o.note)}`) : '')
      + p('Reply to them directly, then mark it on NoBossly to keep track.'),
      'Open my list', o.link || SITE,
      'You are getting this because someone used the lead link on your NoBossly project.')
  }),

  // Proof requests (src/routes/requests.js). To the reader: confirm the request.
  proof_request_confirm: (name, o = {}) => ({
    subject: 'Confirm your request for proof',
    html: shell(
      `Confirm your request, ${esc(name)}.`,
      p(`You asked ${o.to ? '<strong>' + esc(o.to) + '</strong>' : 'a NoBossly member'} for a dated snapshot of their income and proof. Confirm it's you and we'll send the request.`)
      + p('If you did not ask for this, ignore this email and nothing is sent.'),
      'Confirm and send', o.link || SITE,
      'You are getting this because this address was entered on the NoBossly proof request form. Nothing else will be sent unless you confirm.')
  }),

  // To the member: someone asked for proof. They may not have an account yet.
  proof_request: (name, o = {}) => ({
    subject: `${String(o.reader || 'Someone').slice(0, 60)} asked you for proof of income`,
    html: shell(
      `${esc(o.reader || 'Someone')}${o.org ? ' at ' + esc(o.org) : ''} asked you for proof.`,
      p(`<strong>What for:</strong> ${esc(o.purpose || 'Not given')}<br><strong>How far back:</strong> ${esc(String(o.months || ''))} months of income${o.project ? '<br><strong>Which page:</strong> ' + esc(o.project) : ''}`)
      + (o.note ? p(`<strong>Their note:</strong> ${esc(o.note)}`) : '')
      + p('Answer with a dated snapshot of your proof page: a link and a PDF they can check, with every number labeled by where it came from. You choose what the page shows. The request stays open for 30 days.')
      + p(`No NoBossly account yet? Sign up free with this email address, connect where your income comes from, and the request will be waiting under Requests.`),
      'See the request', o.link || SITE,
      `You are getting this because ${esc(o.reader || 'someone')} (${esc(o.readerEmail || 'email confirmed')}) entered this address to ask you for proof. If you don't know them, ignore it.`)
  }),

  // To the reader: the member answered.
  proof_request_answered: (name, o = {}) => ({
    subject: o.declined ? `${String(o.from || 'They').slice(0, 60)} declined your request for proof` : `${String(o.from || 'They').slice(0, 60)} sent you a proof snapshot`,
    html: shell(
      o.declined ? `${esc(o.from || 'They')} declined your request.` : `${esc(o.from || 'They')} sent you a dated snapshot.`,
      (o.declined
        ? p('They chose not to send a snapshot this time. You can ask them directly, or send a new request later.')
        : p(`The snapshot was taken ${esc(o.taken || '')} and can't be changed. Every number is labeled by where it came from. ${esc(o.coverage || '')}`)
          + p('Download the PDF from the page if you need a copy. If a PDF you are sent says something different from the page, trust the page.')),
      o.declined ? 'See the request' : 'Open the snapshot', o.link || SITE,
      'You are getting this because you asked for proof on NoBossly.')
  }),

  // A worksheet shared by email. opts: { from, title, label, note, link }.
  doc_share: (name, o = {}) => ({
    subject: `${String(o.from || 'Someone').slice(0, 60)} shared "${String(o.title || 'a worksheet').slice(0, 80)}" with you`,
    html: shell(
      `${esc(o.from || 'Someone')} shared a ${esc(o.label || 'worksheet')} with you.`,
      p(`<strong>${esc(o.title || 'A worksheet')}</strong>: you can read it online or download it as a PDF. No account needed.`)
      + (o.note ? p(`&ldquo;${esc(o.note)}&rdquo;`) : '')
      + p('The link shows the latest version and works for 30 days.'),
      'Open it', o.link || SITE,
      `You're getting this because ${esc(o.from || 'a NoBossly member')} entered your address to share a document. Nothing else will be sent.`)
  })
};

// email_log is written with the service-role client. Without that key an email
// still sends, but leaves no trace in the log — which once made a working
// welcome email look like no email at all. Say so, once, in the server log.
let warnedNoLog = false;
async function record(sb, row) {
  if (!sb) {
    if (!warnedNoLog) {
      warnedNoLog = true;
      console.warn('[mailer] SUPABASE_SERVICE_ROLE_KEY unset — emails still send, but are not recorded in email_log, and the reminder sweep is off.');
    }
    return;
  }
  const { error } = await sb.from('email_log').insert(row).then(r => r, e => ({ error: e }));
  if (error) console.error('[mailer] email_log insert failed:', error.message);
}

// Sends one email and logs the outcome. Never throws — a failed send must never
// take down the request or sweep that triggered it.
async function send(type, to, name, opts = {}) {
  const sb = opts.sb || admin();
  const tpl = TEMPLATES[type];
  if (!tpl) return false;
  const { subject, html } = tpl(name || 'there', opts.template || {});

  if (!enabled()) {
    console.log('[mailer] RESEND_API_KEY unset — skipping "' + type + '" to ' + to);
    return false;
  }
  try {
    const r = await fetch(API, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + process.env.RESEND_API_KEY },
      body: JSON.stringify(Object.assign({ from: FROM, to: [to], subject, html }, opts.headers ? { headers: opts.headers } : {}))
    });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) {
      await record(sb, { user_id: opts.userId || null, to_email: to, email_type: type, subject, status: 'failed', error_msg: String(j.message || j.error || ('HTTP ' + r.status)).slice(0, 500) });
      return false;
    }
    await record(sb, { user_id: opts.userId || null, to_email: to, email_type: type, subject, resend_id: j.id || null, status: 'sent' });
    return true;
  } catch (e) {
    await record(sb, { user_id: opts.userId || null, to_email: to, email_type: type, subject, status: 'failed', error_msg: String(e.message).slice(0, 500) });
    return false;
  }
}

// True when this user has already been sent this type of email. Every nudge is
// once-only — a reminder that repeats is just spam with a nicer template.
async function alreadySent(sb, userId, type) {
  const { count } = await sb.from('email_log')
    .select('id', { count: 'exact', head: true }).eq('user_id', userId).eq('email_type', type);
  return (count || 0) > 0;
}

/**
 * Daily sweep for the two nudges that need to look across users:
 *  - resume_questionnaire: signed up, never finished onboarding, 1-14 days ago
 *  - comeback: onboarded, but nothing has happened for 10-45 days
 * Both are once-per-user for life. Needs the service role key; without it the
 * sweep is skipped rather than half-run.
 */
// The last sweep's outcome, for /debug: when it ran and what it did or why it
// did not run.
let lastSweep = null;

async function runSweep() {
  const out = await sweep();
  lastSweep = Object.assign({ at: new Date().toISOString() }, out);
  return out;
}

async function sweep() {
  if (!enabled()) return { skipped: 'RESEND_API_KEY unset' };
  const sb = admin();
  if (!sb) return { skipped: 'SUPABASE_SERVICE_ROLE_KEY unset' };

  const days = n => new Date(Date.now() - n * 86400000).toISOString();
  const out = { resume: 0, comeback: 0 };

  try {
    const { data: stalled } = await sb.from('profiles')
      .select('id, username, display_name, created_at')
      .eq('onboarding_completed', false)
      .lt('created_at', days(1)).gt('created_at', days(14))
      .limit(200);

    for (const prof of stalled || []) {
      if (await alreadySent(sb, prof.id, 'resume_questionnaire')) continue;
      const email = await emailOf(sb, prof.id);
      if (!email) continue;
      if (await send('resume_questionnaire', email, prof.display_name || prof.username, { sb, userId: prof.id })) out.resume++;
    }

    const { data: quiet } = await sb.from('profiles')
      .select('id, username, display_name, last_active_at')
      .eq('onboarding_completed', true)
      .lt('last_active_at', days(10)).gt('last_active_at', days(45))
      .limit(200);

    for (const prof of quiet || []) {
      if (await alreadySent(sb, prof.id, 'comeback')) continue;
      const email = await emailOf(sb, prof.id);
      if (!email) continue;
      if (await send('comeback', email, prof.display_name || prof.username, { sb, userId: prof.id })) out.comeback++;
    }
  } catch (e) {
    console.error('email sweep', e.message);
  }
  return out;
}

// Addresses live in auth.users, which only the service role can read.
async function emailOf(sb, userId) {
  try {
    const { data } = await sb.auth.admin.getUserById(userId);
    return (data && data.user && data.user.email) || null;
  } catch (_) { return null; }
}

// What /debug shows about email: which keys are set and how the last sweep went.
function status() {
  return {
    resendKey: enabled(),
    serviceRoleKey: !!admin(),
    from: FROM,
    site: SITE,
    lastSweep
  };
}

module.exports = { send, runSweep, enabled, status, emailOf, SITE, TEMPLATES };
