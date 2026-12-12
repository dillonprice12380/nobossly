const router = require('express').Router();
const pwned = require('../pwned');
const { planOf, clearSessionCookies } = require('../middleware/auth');

router.get('/', async (req, res, next) => {
  try {
    let tierName = null;
    if (req.profile.subscription_tier) {
      const { data: t } = await req.sb.from('pricing_tiers').select('name').eq('key', req.profile.subscription_tier).maybeSingle();
      tierName = t ? t.name : req.profile.subscription_tier;
    }
    res.render('account', {
      title: 'Account settings',
      p: req.profile, plan: planOf(req.profile), tierName,
      msg: req.query.m || (req.query.sub === 'success' ? 'Subscription activated. Welcome aboard! 🎉'
        : req.query.sub === 'canceled' ? 'Your subscription will end at the close of the current billing period.'
        : req.query.sub === 'switched' ? 'You are now on Annual. The unused part of this month was credited against the annual price.'
        : req.query.sub === 'switchpending' ? 'Plan change sent to PayPal. Your account moves to Annual when PayPal applies it.'
        : req.query.sub === 'pending' ? 'Payment is still processing. Your plan will activate shortly.' : null),
      err: req.query.e || null
    });
  } catch (e) { next(e); }
});

// Update email (Supabase sends confirmation links)
router.post('/email', async (req, res) => {
  const email = String(req.body.email || '').trim();
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return res.redirect('/account?e=' + encodeURIComponent('Enter a valid email address.'));
  const { error } = await req.sb.auth.updateUser({ email });
  if (error) return res.redirect('/account?e=' + encodeURIComponent(error.message));
  res.redirect('/account?m=' + encodeURIComponent('Check both your old and new inbox to confirm the email change.'));
});

// Change password
router.post('/password', async (req, res) => {
  const { password, password2 } = req.body;
  if (!password || password.length < 8) return res.redirect('/account?e=' + encodeURIComponent('Password must be at least 8 characters.'));
  if (password !== password2) return res.redirect('/account?e=' + encodeURIComponent('Passwords do not match.'));
  const leaked = await pwned.refusal(password);
  if (leaked) return res.redirect('/account?e=' + encodeURIComponent(leaked));
  const { error } = await req.sb.auth.updateUser({ password });
  if (error) return res.redirect('/account?e=' + encodeURIComponent(error.message));
  res.redirect('/account?m=' + encodeURIComponent('Password updated.'));
});

// Profile visibility
// The name shown on proof pages.
router.post('/name', async (req, res, next) => {
  try {
    const name = String(req.body.display_name || '').replace(/\s+/g, ' ').trim().slice(0, 60);
    const { error } = await req.sb.from('profiles').update({ display_name: name || null }).eq('id', req.user.id);
    res.redirect('/account?' + (error ? 'e=' + encodeURIComponent('Could not save your name.') : 'm=' + encodeURIComponent('Name saved.')));
  } catch (e) { next(e); }
});

router.post('/emails', async (req, res, next) => {
  try {
    const on = req.body.weekly === 'on';
    const { error } = await req.sb.from('profiles').update({ weekly_digest_enabled: on }).eq('id', req.user.id);
    res.redirect('/account?' + (error ? 'e=' + encodeURIComponent('Could not save your email settings.') : 'm=' + encodeURIComponent(on ? 'Weekly check-in emails are on.' : 'Weekly check-in emails are off.')));
  } catch (e) { next(e); }
});

// Deactivate (logging back in reactivates)
router.post('/deactivate', async (req, res, next) => {
  try {
    await req.sb.from('profiles').update({ account_status: 'deactivated' }).eq('id', req.user.id);
    clearSessionCookies(res);
    res.redirect('/login?m=' + encodeURIComponent('Account deactivated. Log in any time to reactivate it.'));
  } catch (e) { next(e); }
});

// Request deletion (7-day grace period)
router.post('/delete', async (req, res, next) => {
  try {
    if (req.body.confirm !== 'DELETE') return res.redirect('/account?e=' + encodeURIComponent('Type DELETE to confirm.'));
    await req.sb.from('profiles').update({ delete_requested_at: new Date().toISOString(), account_status: 'pending_deletion' }).eq('id', req.user.id);
    clearSessionCookies(res);
    res.redirect('/login?m=' + encodeURIComponent('Your account is scheduled for permanent deletion in 7 days. Log in before then and cancel from Account settings if you change your mind.'));
  } catch (e) { next(e); }
});

// Cancel a pending deletion
router.post('/cancel-deletion', async (req, res, next) => {
  try {
    await req.sb.from('profiles').update({ delete_requested_at: null, account_status: 'active' }).eq('id', req.user.id);
    res.redirect('/account?m=' + encodeURIComponent('Deletion canceled. Welcome back!'));
  } catch (e) { next(e); }
});

module.exports = router;
