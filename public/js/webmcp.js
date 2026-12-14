/*
 * WebMCP tools for NoBossly.
 *
 * Registers read-only tools with the browser's model context
 * (navigator.modelContext, and document.modelContext where newer Chrome puts
 * it), so an agent in the visitor's own browser can learn what NoBossly is,
 * read the blog and open a calculator without scraping the page. The reading
 * tools fetch the site's own Markdown answers (Accept: text/markdown, see
 * src/agent.js). Nothing here signs in, posts or changes anything.
 */
(function () {
  if (window.__nobosslyWebMcp) return;
  window.__nobosslyWebMcp = true;

  var CALCS = ['quit-number', 'freelance-rate', 'tax-set-aside', 'break-even', 'customer-cost'];

  function md(path, signal) {
    return fetch(path, { headers: { Accept: 'text/markdown' }, credentials: 'omit', signal: signal }).then(function (r) {
      return r.text().then(function (t) {
        if (!r.ok) throw new Error('NoBossly returned HTTP ' + r.status);
        return t;
      });
    });
  }

  var tools = [
    {
      name: 'about_nobossly',
      title: 'About NoBossly',
      description: 'What NoBossly is, who it is for, how it works, what it costs and how to contact it, as Markdown.',
      inputSchema: { type: 'object', properties: {} },
      annotations: { readOnlyHint: true },
      execute: function (input, ctx) { return md('/', ctx && ctx.signal); }
    },
    {
      name: 'list_blog_posts',
      title: 'List NoBossly blog posts',
      description: 'Published NoBossly blog posts with links and one-line answers, newest first, as Markdown.',
      inputSchema: { type: 'object', properties: {} },
      annotations: { readOnlyHint: true },
      execute: function (input, ctx) { return md('/blog', ctx && ctx.signal); }
    },
    {
      name: 'get_blog_post',
      title: 'Read a NoBossly blog post',
      description: 'The full text of one NoBossly blog post as Markdown. Takes the slug, the part of the URL after /blog/.',
      inputSchema: { type: 'object', properties: { slug: { type: 'string', description: 'The part of the post URL after /blog/' } }, required: ['slug'] },
      annotations: { readOnlyHint: true },
      execute: function (input, ctx) {
        var slug = String((input && input.slug) || '').replace(/^.*\/blog\//, '').replace(/[?#].*$/, '');
        if (!/^[a-z0-9-]+$/.test(slug)) return Promise.resolve('Pass the slug, the part of the post URL after /blog/.');
        return md('/blog/' + slug, ctx && ctx.signal);
      }
    },
    {
      name: 'open_calculator',
      title: 'Open a NoBossly calculator',
      description: 'Open one of the free NoBossly calculators in this tab: quit-number (quit-your-job number), freelance-rate, tax-set-aside, break-even or customer-cost.',
      inputSchema: { type: 'object', properties: { calculator: { type: 'string', enum: CALCS } }, required: ['calculator'] },
      execute: function (input) {
        var c = input && input.calculator;
        if (CALCS.indexOf(c) === -1) return Promise.resolve('Choose one of: ' + CALCS.join(', '));
        window.location.assign('/calculators/' + c);
        return Promise.resolve('Opening /calculators/' + c);
      }
    },
    {
      name: 'get_contact_info',
      title: 'NoBossly contact details',
      description: 'Email, phone and postal address for NoBossly.',
      inputSchema: { type: 'object', properties: {} },
      annotations: { readOnlyHint: true },
      execute: function () {
        return Promise.resolve([
          'NoBossly, a product of EnRoute Jobs, LLC',
          'Email: hello@nobossly.com',
          'Phone: +1 (413) 310-7015',
          'Address: 59 Lehigh St, Ludlow, MA 01056, USA',
          'Contact page: https://nobossly.com/contact'
        ].join('\n'));
      }
    }
  ];

  function register(ctx) {
    if (!ctx || typeof ctx.registerTool !== 'function') return;
    tools.forEach(function (tool) {
      try {
        var r = ctx.registerTool(tool);
        if (r && typeof r.catch === 'function') r.catch(function () {});
      } catch (e) { /* already registered, or an older API shape */ }
    });
  }

  var seen = [];
  [navigator.modelContext, document.modelContext].forEach(function (ctx) {
    if (ctx && seen.indexOf(ctx) === -1) { seen.push(ctx); register(ctx); }
  });
})();
