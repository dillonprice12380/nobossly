// The terms and privacy pages come from content/legal/. This checks that they
// load, are dated, and keep the statements the site and connected platforms
// rely on (18+, YouTube, Google Limited Use, the pricing promise).
//
//   node test/legal.js

const fs = require('fs');
const path = require('path');
const express = require('express');

let fail = 0;
const ok = (name, cond) => { if (!cond) fail++; console.log(`  ${cond ? '✓' : '✗'} ${name}`); };
const ROOT = path.join(__dirname, '..');

const app = express();
app.set('view engine', 'ejs');
app.set('views', path.join(ROOT, 'views'));
app.use((req, res, next) => {
  res.render = (view, data) => res.json({ view, title: data.title, updated: data.updated, body: data.body });
  next();
});
app.use(require('../src/routes/site'));

const server = app.listen(0, '127.0.0.1', async () => {
  try {
    const get = async p => (await fetch(`http://127.0.0.1:${server.address().port}${p}`)).json();
    const terms = await get('/terms'), privacy = await get('/privacy');
    for (const [name, p] of [['terms', terms], ['privacy', privacy]]) {
      ok(name + ' renders with a valid date', p.view === 'site/legal' && p.body.includes('<h2') && !isNaN(new Date(p.updated)));
      ok(name + ' says 18 and older', /\b18\b/.test(p.body));
      ok(name + ' has no long dashes', !/[—–]/.test(p.body));
    }
    ok('terms link the YouTube terms', terms.body.includes('https://www.youtube.com/t/terms'));
    ok('terms keep the 60-day pricing promise', terms.body.includes('60 days'));
    ok('privacy covers YouTube API Services and the Google Privacy Policy', privacy.body.includes('YouTube API Services') && privacy.body.includes('https://policies.google.com/privacy'));
    ok('privacy has the Limited Use statement', privacy.body.includes('Limited Use requirements'));
    ok('privacy covers people who fill in a contact form', privacy.body.includes('Contact forms:') && privacy.body.includes('Contact form messages'));
    for (const v of ['signup.ejs', 'choose-username.ejs']) {
      const s = fs.readFileSync(path.join(ROOT, 'views', v), 'utf8');
      ok(v + ' asks for 18+ and links both pages', s.includes('18 or older') && s.includes('href="/terms"') && s.includes('href="/privacy"'));
    }
  } catch (e) { fail++; console.error(e); }
  server.close();
  console.log(fail ? `\n${fail} failed` : '\nAll good');
  process.exit(fail ? 1 : 0);
});
