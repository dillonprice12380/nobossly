// Site copy is American English with no em dashes (2026-11-30). This keeps it
// that way: visible text in views/, and quoted strings in src/ that a member
// can read. Comments are left out, and so are stored keys that kept their old
// spelling on purpose (renaming a key would orphan saved rows).
//
//   node test/copy.js

const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
let fail = 0;
const ok = (name, cond, detail) => {
  if (!cond) fail++;
  console.log(`  ${cond ? '✓' : '✗'} ${name}${detail ? '  (' + detail + ')' : ''}`);
};

const walk = (dir, ext) => fs.readdirSync(dir, { withFileTypes: true }).flatMap(e => {
  const p = path.join(dir, e.name);
  return e.isDirectory() ? walk(p, ext) : p.endsWith(ext) ? [p] : [];
});
const rel = p => path.relative(ROOT, p);

const BRITISH = /\b(licen[cs]es?|licence[ds]?|monetis\w*|programmes?|organis(e|ed|es|ing|ation)\w*|colours?|favourite\w*|catalogues?|behaviours?|neighbour\w*|labour|labell(ed|ing)|recognis\w*|realis(e|ed|es|ing)|prioritis\w*|customis\w*|optimis\w*|authoris\w*|judgement|cheques?|cancelled|cancelling|fulfilment|enquir(y|ies)|centre)\b/i;
const isBritish = s => {
  const m = BRITISH.exec(s);
  // "license(s)" is the American spelling and matches the first alternative.
  return m && !/^licenses?$/i.test(m[0]) ? m[0] : null;
};

// Stored keys that keep the old spelling: checklist items, board stages,
// worksheet fields, database columns, external API names.
const KEYS = /\b(business_licence|staff_licences|loc_licences|trade_licence|licences|neighbours|back_catalogue|fulfilment|enquiry|cancelled_at|cancelledAt|programmes\?relationship)\b/g;

// --- views: what a visitor can see ---------------------------------------
const visible = src => src
  .replace(/<%#[\s\S]*?%>/g, ' ')          // EJS comments
  .replace(/<!--[\s\S]*?-->/g, ' ')         // HTML comments
  .replace(/\/\*[\s\S]*?\*\//g, ' ')        // CSS and JS block comments
  .replace(/^\s*\/\/.*$/gm, ' ')            // JS line comments in <% %>
  .replace(/aria-labelledby/g, ' ')
  .replace(KEYS, ' ');

const viewDash = [], viewBrit = [];
walk(path.join(ROOT, 'views'), '.ejs').forEach(f => {
  const text = visible(fs.readFileSync(f, 'utf8'));
  if (text.includes('—')) viewDash.push(rel(f));
  const b = isBritish(text.replace(/cancelled/g, (m, i, s) => (/['"]cancelled['"]/.test(s.slice(i - 1, i + 10)) ? ' ' : m)));
  if (b) viewBrit.push(rel(f) + ': ' + b);
});
ok('no em dashes in visible view text', !viewDash.length, viewDash.join(', '));
ok('no British spellings in visible view text', !viewBrit.length, viewBrit.join(', '));

// --- src: quoted strings, outside comments ---------------------------------
// Server log lines and values compared in code are not copy.
const NOT_COPY = /'CANCELLED'|console\.(log|warn|error|info)\(|===?\s*'cancelled'|'cancelled'\s*===?|cancell\?ed|\/programmes|\/cheque/;
const strings = line => line.match(/'(?:[^'\\]|\\.)*'|"(?:[^"\\]|\\.)*"|`(?:[^`\\]|\\.)*`/g) || [];

const srcDash = [], srcBrit = [];
walk(path.join(ROOT, 'src'), '.js').forEach(f => {
  let inBlock = false;
  fs.readFileSync(f, 'utf8').split('\n').forEach((raw, i) => {
    let line = raw;
    if (inBlock) { if (!line.includes('*/')) return; line = line.slice(line.indexOf('*/') + 2); inBlock = false; }
    line = line.replace(/\/\*[\s\S]*?\*\//g, ' ');
    if (line.includes('/*')) { line = line.slice(0, line.indexOf('/*')); inBlock = true; }
    if (/^\s*(\/\/|\*)/.test(line) || NOT_COPY.test(line)) return;
    strings(line.replace(/\s\/\/\s.*$/, '')).forEach(s => {
      const text = s.replace(KEYS, ' ');
      if (text.includes('—') || text.includes('&mdash;')) srcDash.push(rel(f) + ':' + (i + 1));
      const b = isBritish(text);
      if (b) srcBrit.push(rel(f) + ':' + (i + 1) + ' ' + b);
    });
  });
});
ok('no em dashes in strings members can read (src)', !srcDash.length, srcDash.join(', '));
ok('no British spellings in strings members can read (src)', !srcBrit.length, srcBrit.join(', '));

// --- the old saved answers are reworded by the migration ---------------------
const mig = fs.readFileSync(path.join(ROOT, 'migrations/2026-11-30_answers_plain_punctuation.sql'), 'utf8');
const pairs = [...mig.matchAll(/\['([^']+)',\s+'([^']+)'\]/g)].map(m => [m[1], m[2]]);
const paths = fs.readFileSync(path.join(ROOT, 'src/paths.js'), 'utf8');
ok('every reworded option has a migration from its old saved wording',
  pairs.length >= 13 && pairs.every(([o, n]) => !paths.includes("'" + o + "'") && paths.includes("'" + n + "'")));

console.log(fail ? `\n${fail} failed` : '\nAll good');
process.exit(fail ? 1 : 0);
