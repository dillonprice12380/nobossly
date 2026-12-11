// Small interactive pieces for the public pages: the label quiz, the type
// picker, the pricing checklist, the "one place" graphic on About, the "does
// NoBossly do this?" sorter, the connection permissions on Security, help
// search, reading progress on posts and the mini calculator. Each one looks
// for its own data attribute and does nothing if it isn't on the page.
(function () {
  var still = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  var $$ = function (sel, root) { return [].slice.call((root || document).querySelectorAll(sel)); };
  var esc = function (s) { return String(s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); };
  var data = function (el, name) { try { return JSON.parse(el.getAttribute(name)); } catch (e) { return null; } };
  var onView = function (el, fn, th) {
    if (!('IntersectionObserver' in window)) { fn(); return; }
    var io = new IntersectionObserver(function (e) { if (e[0].isIntersecting) { io.disconnect(); fn(); } }, { threshold: th || 0.35 });
    io.observe(el);
  };
  var LB = { verified: ['pv-verified', 'Verified'], imported: ['pv-imported', 'Imported'], attested: ['pv-attested', 'Attested'], connected: ['pv-connected', 'Connected'], self: ['pv-self', 'Self-reported'] };
  var pill = function (l, big) { return '<span class="pv ' + LB[l][0] + (big ? ' pv-lg' : '') + '">' + LB[l][1] + '</span>'; };
  var restamp = function (el) { if (still || !el) return; el.classList.remove('stamp-in'); void el.offsetWidth; el.classList.add('stamp-in'); };

  // Sections that only make sense with JavaScript start hidden.
  $$('[data-types-wrap],[data-sorter-wrap],[data-perms-wrap],[data-freecheck-wrap],[data-help-search-wrap],[data-mini-calc-wrap]').forEach(function (el) { el.hidden = false; });

  // ------------------------------------------------------------ home: the example card fills in once
  $$('[data-hero-card]').forEach(function (card) {
    if (still) return;
    card.classList.add('hc-anim');
    $$('[data-countup]', card).forEach(function (el) {
      var to = +el.getAttribute('data-countup'), pre = el.getAttribute('data-prefix') || '', t0 = performance.now(), dur = 1400;
      (function step(now) {
        var x = Math.min(1, (now - t0) / dur), v = Math.round(to * (1 - Math.pow(1 - x, 3)));
        el.textContent = pre + v.toLocaleString('en-US');
        if (x < 1) requestAnimationFrame(step);
      })(t0);
    });
  });

  // ------------------------------------------------------------ which label would it get?
  $$('[data-quiz]').forEach(function (box) {
    var qs = data(box, 'data-quiz') || [];
    var i = 0, score = 0, answered = false;
    box.innerHTML = '<div class="quiz-top"><span class="quiz-count"></span><span class="quiz-dots"></span></div>' +
      '<div class="quiz-card"><p class="quiz-q"></p><div class="quiz-opts" role="group" aria-label="Pick a label"></div><p class="quiz-why" aria-live="polite"></p></div>' +
      '<div class="quiz-foot"><button type="button" class="btn btn-sm btn-primary quiz-next" hidden>Next</button></div>';
    var q = box.querySelector('.quiz-q'), opts = box.querySelector('.quiz-opts'), why = box.querySelector('.quiz-why');
    var next = box.querySelector('.quiz-next'), count = box.querySelector('.quiz-count'), dots = box.querySelector('.quiz-dots'), card = box.querySelector('.quiz-card');
    dots.innerHTML = qs.map(function () { return '<i></i>'; }).join('');
    function show() {
      answered = false;
      if (i >= qs.length) {
        count.textContent = 'Done';
        q.innerHTML = 'You got <strong>' + score + ' of ' + qs.length + '</strong>. ' + (score === qs.length ? 'You could explain the labels to anyone.' : 'The rule of thumb: read from the source is Verified, a file is Imported, a confirmed customer is Attested, the owner's own system is Connected, and anything typed in is Self-reported.');
        opts.innerHTML = ''; why.textContent = '';
        next.hidden = false; next.textContent = 'Try again';
        return;
      }
      count.textContent = 'Question ' + (i + 1) + ' of ' + qs.length;
      q.textContent = qs[i].q;
      opts.innerHTML = ['verified', 'imported', 'attested', 'connected', 'self'].map(function (l) { return '<button type="button" class="pv pv-lg ' + LB[l][0] + '" data-l="' + l + '">' + LB[l][1] + '</button>'; }).join('');
      why.textContent = ''; next.hidden = true;
      if (!still) { card.classList.remove('slide-in'); void card.offsetWidth; card.classList.add('slide-in'); }
    }
    opts.addEventListener('click', function (e) {
      var b = e.target.closest('[data-l]'); if (!b || answered) return;
      answered = true;
      var right = b.getAttribute('data-l') === qs[i].a;
      if (right) score++;
      $$('[data-l]', opts).forEach(function (x) {
        var l = x.getAttribute('data-l');
        x.classList.toggle('is-right', l === qs[i].a); x.classList.toggle('is-wrong', x === b && !right); x.disabled = true;
      });
      restamp(opts.querySelector('.is-right'));
      dots.children[i].className = right ? 'ok' : 'no';
      why.innerHTML = '<strong>' + (right ? 'Right.' : 'Not quite, it’s ' + LB[qs[i].a][1] + '.') + '</strong> ' + esc(qs[i].why);
      next.hidden = false; next.textContent = i === qs.length - 1 ? 'See your score' : 'Next';
      next.focus({ preventScroll: true });
    });
    next.addEventListener('click', function () {
      if (i >= qs.length) { i = 0; score = 0; $$('i', dots).forEach(function (d) { d.className = ''; }); } else i++;
      show();
    });
    show();
  });

  // ------------------------------------------------------------ type picker (/for)
  $$('[data-types]').forEach(function (box) {
    var types = data(box, 'data-types') || [];
    var tabs = box.querySelector('.tp-tabs'), panel = box.querySelector('.tp-panel');
    tabs.innerHTML = types.map(function (t, i) { return '<button type="button" role="tab" aria-selected="' + (i ? 'false' : 'true') + '" data-i="' + i + '">' + esc(t.label) + '</button>'; }).join('');
    function show(i) {
      var t = types[i];
      $$('[role=tab]', tabs).forEach(function (b, j) { b.setAttribute('aria-selected', j === i ? 'true' : 'false'); });
      panel.innerHTML = '<div class="tp-copy"><p class="tp-kicker">' + esc(t.label) + '</p><h3>' + esc(t.h1) + '</h3><p>' + esc(t.lead) + '</p>' +
        '<p class="tp-sub">Starts with</p><div class="tp-chips">' + t.metrics.map(function (m, j) { return '<span style="--d:' + (j * 90) + 'ms">' + esc(m) + '</span>'; }).join('') + '</div>' +
        '<p style="margin-top:1.2rem"><a class="btn btn-primary" href="/for/' + t.key + '">See NoBossly for ' + esc(t.plural) + '</a></p></div>' +
        '<div class="proof-card tp-card"><div class="proof-card-head"><div><strong>' + esc(t.example.name) + '</strong><span class="small muted">Example data</span></div></div><div class="proof-card-body"><div class="proof-rows">' +
        t.example.rows.slice(0, 4).map(function (r, j) { return '<div class="proof-row" style="--d:' + (120 + j * 110) + 'ms"><span>' + esc(r[0]) + '</span><b>' + esc(r[1]) + '</b>' + pill(r[2]) + '</div>'; }).join('') +
        '</div></div></div>';
      if (!still) { panel.classList.remove('tp-in'); void panel.offsetWidth; panel.classList.add('tp-in'); }
    }
    tabs.addEventListener('click', function (e) { var b = e.target.closest('[data-i]'); if (b) show(+b.getAttribute('data-i')); });
    tabs.addEventListener('keydown', function (e) {
      if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
      var cur = $$('[role=tab]', tabs).findIndex(function (b) { return b.getAttribute('aria-selected') === 'true'; });
      var n = (cur + (e.key === 'ArrowRight' ? 1 : types.length - 1)) % types.length;
      show(n); tabs.children[n].focus();
    });
    show(0);
  });

  // ------------------------------------------------------------ pricing: pick what you'd use
  $$('[data-freecheck]').forEach(function (box) {
    var boxes = $$('input[type=checkbox]', box), total = box.querySelector('[data-fc-total]'), count = box.querySelector('[data-fc-count]');
    function upd() {
      var n = boxes.filter(function (b) { return b.checked; }).length;
      count.textContent = n === 1 ? '1 thing picked' : n + ' things picked';
      if (!still) { total.classList.remove('bump'); void total.offsetWidth; total.classList.add('bump'); }
    }
    box.addEventListener('change', upd); upd();
    $$('[data-fc-all]', box).forEach(function (b) { b.addEventListener('click', function () { boxes.forEach(function (x) { x.checked = true; }); upd(); }); });
  });

  // ------------------------------------------------------------ About: from scattered to one place
  $$('[data-converge]').forEach(function (box) {
    var btn = box.querySelector('[data-cv-go]');
    var go = function () { box.classList.remove('is-one'); void box.offsetWidth; box.classList.add('is-one'); btn.textContent = 'Play it again'; };
    btn.addEventListener('click', go);
    if (still) box.classList.add('is-one'); else onView(box, function () { setTimeout(go, 500); }, 0.5);
  });

  // ------------------------------------------------------------ does NoBossly do this?
  $$('[data-sorter]').forEach(function (box) {
    var items = data(box, 'data-sorter') || [];
    var list = box.querySelector('.sort-list'), scoreEl = (box.closest('section') || document).querySelector('.sort-score');
    var done = 0, right = 0;
    list.innerHTML = items.map(function (it, i) {
      return '<li class="sort-item" data-i="' + i + '"><span class="sort-text">' + esc(it.t) + '</span><span class="sort-btns"><button type="button" data-a="1">Yes</button><button type="button" data-a="0">No</button></span><span class="sort-ans" aria-live="polite"></span></li>';
    }).join('');
    list.addEventListener('click', function (e) {
      var b = e.target.closest('[data-a]'); if (!b) return;
      var li = b.closest('.sort-item'), it = items[+li.getAttribute('data-i')];
      if (li.classList.contains('answered')) return;
      var guess = b.getAttribute('data-a') === '1', ok = guess === it.yes;
      done++; if (ok) right++;
      li.classList.add('answered', it.yes ? 'is-yes' : 'is-no', ok ? 'got-it' : 'missed');
      li.querySelector('.sort-ans').innerHTML = '<strong>' + (it.yes ? 'Yes, it does.' : 'No, it doesn’t.') + '</strong> ' + esc(it.why);
      scoreEl.textContent = done === items.length ? 'You got ' + right + ' of ' + items.length + '.' : right + ' right so far, ' + (items.length - done) + ' to go.';
    });
    scoreEl.textContent = items.length + ' to go.';
  });

  // ------------------------------------------------------------ Security: what each connection can do
  $$('[data-perms]').forEach(function (box) {
    var conns = data(box, 'data-perms') || [];
    var tabs = box.querySelector('.pm-tabs'), body = box.querySelector('.pm-body');
    tabs.innerHTML = conns.map(function (c, i) { return '<button type="button" role="tab" aria-selected="' + (i ? 'false' : 'true') + '" data-i="' + i + '">' + esc(c.name) + '</button>'; }).join('');
    function show(i) {
      var c = conns[i];
      $$('[role=tab]', tabs).forEach(function (b, j) { b.setAttribute('aria-selected', j === i ? 'true' : 'false'); });
      body.innerHTML = '<p class="pm-how">' + esc(c.how) + '</p><ul class="pm-list">' + c.rows.map(function (r, j) {
        return '<li class="' + (r[1] ? 'can' : 'cannot') + '" style="--d:' + (j * 90) + 'ms"><span class="pm-icon" aria-hidden="true"></span><span>' + esc(r[0]) + '</span><span class="pm-word">' + (r[1] ? 'Reads' : 'Never') + '</span></li>';
      }).join('') + '</ul>';
      if (!still) { body.classList.remove('tp-in'); void body.offsetWidth; body.classList.add('tp-in'); }
    }
    tabs.addEventListener('click', function (e) { var b = e.target.closest('[data-i]'); if (b) show(+b.getAttribute('data-i')); });
    show(0);
  });
  // the key turning into its last four characters
  $$('[data-vault]').forEach(function (box) {
    var key = box.querySelector('.vault-key'), full = key.getAttribute('data-full'), iv = null;
    var run = function () {
      if (iv) clearInterval(iv);
      key.textContent = full; box.classList.remove('locked');
      if (still) { key.textContent = '••••••••' + full.slice(-4); box.classList.add('locked'); return; }
      var n = 0;
      iv = setInterval(function () {
        n++;
        key.textContent = '•'.repeat(Math.min(n, full.length - 4)) + full.slice(Math.min(n, full.length - 4));
        if (n >= full.length - 4) { clearInterval(iv); box.classList.add('locked'); }
      }, 45);
    };
    var again = box.querySelector('[data-vault-go]'); if (again) again.addEventListener('click', run);
    onView(box, run, 0.6);
  });

  // ------------------------------------------------------------ help search
  $$('[data-help-search]').forEach(function (input) {
    var root = document.querySelector(input.getAttribute('data-help-search'));
    var items = $$('details', root), heads = $$('h2', root), empty = document.querySelector('[data-help-empty]'), count = document.querySelector('[data-help-count]');
    items.forEach(function (d) { d._html = d.innerHTML; });
    input.addEventListener('input', function () {
      var q = input.value.trim().toLowerCase(), words = q.split(/\s+/).filter(Boolean), n = 0;
      items.forEach(function (d) {
        d.innerHTML = d._html;
        var hit = !words.length || words.every(function (w) { return d.textContent.toLowerCase().indexOf(w) > -1; });
        d.hidden = !hit; if (hit) n++;
        d.open = !!words.length && hit;
        if (hit && words.length) {
          var walk = document.createTreeWalker(d, NodeFilter.SHOW_TEXT), nodes = [];
          while (walk.nextNode()) nodes.push(walk.currentNode);
          var re = new RegExp('(' + words.map(function (w) { return w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); }).join('|') + ')', 'gi');
          nodes.forEach(function (t) {
            if (!re.test(t.nodeValue)) return; re.lastIndex = 0;
            var span = document.createElement('span'); span.innerHTML = esc(t.nodeValue).replace(re, '<mark>$1</mark>');
            t.parentNode.replaceChild(span, t);
          });
        }
      });
      heads.forEach(function (h) {
        var el = h.nextElementSibling, any = false;
        while (el && el.tagName === 'DETAILS') { if (!el.hidden) any = true; el = el.nextElementSibling; }
        h.hidden = !any;
      });
      empty.hidden = n > 0;
      count.textContent = words.length ? (n === 1 ? '1 answer' : n + ' answers') : '';
    });
  });

  // ------------------------------------------------------------ reading progress on posts
  var bar = document.querySelector('[data-read-progress]');
  if (bar) {
    var art = document.querySelector('article');
    var upd = function () {
      var r = art.getBoundingClientRect(), total = r.height - window.innerHeight;
      bar.style.transform = 'scaleX(' + Math.max(0, Math.min(1, total > 0 ? -r.top / total : 1)) + ')';
    };
    window.addEventListener('scroll', upd, { passive: true }); window.addEventListener('resize', upd); upd();
  }

  // ------------------------------------------------------------ mini quit-number calculator (/calculators)
  $$('[data-mini-calc]').forEach(function (box) {
    var get = function (k) { return +box.querySelector('[data-in="' + k + '"]').value; };
    var put = function (k, v) { box.querySelector('[data-out="' + k + '"]').textContent = v; };
    var money = function (v) { return '$' + Math.round(v).toLocaleString('en-US'); };
    function upd() {
      var keep = 1 - get('tax') / 100, base = get('pay') + get('benefits'), tax = base / keep - base, need = base + tax + get('costs');
      ['pay', 'benefits', 'costs'].forEach(function (k) { put(k, money(get(k))); });
      put('tax', get('tax') + '%');
      put('need', money(need));
      var seg = function (k, v) { box.querySelector('[data-seg="' + k + '"]').style.flexGrow = Math.max(0.001, v); };
      seg('pay', get('pay')); seg('benefits', get('benefits')); seg('tax', tax); seg('costs', get('costs'));
    }
    box.addEventListener('input', upd); upd();
  });

  // ------------------------------------------------------------ calculator pages: the big number nudges when it changes
  $$('[data-calc] [data-out="big"]').forEach(function (big) {
    if (still || !('MutationObserver' in window)) return;
    var last = big.textContent;
    new MutationObserver(function () { if (big.textContent !== last) { last = big.textContent; big.classList.remove('bump'); void big.offsetWidth; big.classList.add('bump'); } })
      .observe(big, { childList: true, characterData: true, subtree: true });
  });
})();
