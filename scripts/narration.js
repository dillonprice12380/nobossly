// Prints the narration script for a blog post as JSON, one entry per section:
// [{ id, title, paras: [text, ...] }]. Used by scripts/narrate.py.
//   node scripts/narration.js <slug>
process.env.SUPABASE_URL = process.env.SUPABASE_URL || 'http://127.0.0.1:9';
process.env.SUPABASE_ANON_KEY = process.env.SUPABASE_ANON_KEY || 'x';
const site = require('../src/routes/site');
const slug = process.argv[2];
const p = site.allPosts().find(x => x.slug === slug);
if (!p) { console.error('No post ' + slug); process.exit(1); }

const ent = s => s.replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&nbsp;/g, ' ');
const say = s => ent(s.replace(/<[^>]+>/g, ''))
  .replace(/\$(\d[\d,]*)(\.\d+)?/g, (m, a, b) => a + (b || '') + ' dollars')
  .replace(/(\d)%/g, '$1 percent')
  .replace(/\s+/g, ' ').trim();

// Widgets are visual: drop them, but keep any quote text they carry.
const html = p.html.replace(/<div class="bw[^"]*" data-widget="scrub-quote">([\s\S]*?)<\/div>/g, '$1').replace(/<div class="bw[^"]*"[^>]*><\/div>/g, '');
const sections = [{ id: 'top', title: p.title, paras: [p.title + '.', 'By Dillon, founder of NoBossly.'] }];
if (p.answer) sections.push({ id: 'short-answer', title: 'The short answer', paras: ['The short answer.', say(p.answer)] });
let cur = { id: 'intro', title: 'Introduction', paras: [] }; sections.push(cur);
const re = /<(h2|h3|p|li)(\s[^>]*)?>([\s\S]*?)<\/\1>/g;
let m;
while ((m = re.exec(html))) {
  const [, tag, attrs, inner] = m;
  const id = ((attrs || '').match(/id="([^"]*)"/) || [])[1];
  if (tag === 'h2') { cur = { id, title: say(inner), paras: [say(inner) + '.'] }; sections.push(cur); continue; }
  let t = say(inner);
  if (!t) continue;
  if (tag === 'h3') t = t.replace(/^(\d+)\.\s*/, 'Number $1. ') + '.';
  cur.paras.push(t);
}
sections.push({ id: 'end', title: 'The end', paras: ['That’s the end of the article. The interactive check, the sources and the frequently asked questions are on the page at nobossly dot com. Thanks for listening.'] });
console.log(JSON.stringify(sections.filter(s => s.paras.length), null, 1));
