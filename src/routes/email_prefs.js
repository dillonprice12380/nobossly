// Turning the weekly check-in email off from the link in it, without logging
// in (src/weekly.js signs the link). GET shows a button, so link scanners
// that open every URL don't unsubscribe anyone; POST turns it off, and also
// answers mail apps' one-click unsubscribe (RFC 8058).

const router = require('express').Router();
const weekly = require('../weekly');
const { serviceClient } = require('../supabase');

const bad = res => res.status(400).render('error', { title: 'Link not valid', message: 'This link is not valid. You can turn weekly emails off in your account settings.' });

router.get('/email/weekly-off', (req, res) => {
  const { u, t } = req.query;
  if (!weekly.checkToken(u, t)) return bad(res);
  res.set('Cache-Control', 'no-store').render('email_off', { title: 'Weekly emails', u, t, done: false, noindex: true, noAnalytics: true });
});

router.post('/email/weekly-off', async (req, res, next) => {
  try {
    const u = req.query.u || req.body.u, t = req.query.t || req.body.t;
    if (!weekly.checkToken(u, t)) return bad(res);
    let db;
    try { db = serviceClient(); } catch (_) { return res.status(503).render('error', { title: 'Unavailable', message: 'Please try again later, or turn weekly emails off in your account settings.' }); }
    const { error } = await db.from('profiles').update({ weekly_digest_enabled: false }).eq('id', u);
    if (error) return next(error);
    res.set('Cache-Control', 'no-store').render('email_off', { title: 'Weekly emails', u, t, done: true, noindex: true, noAnalytics: true });
  } catch (e) { next(e); }
});

module.exports = router;
