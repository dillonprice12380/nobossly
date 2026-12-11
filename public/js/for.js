// Builder pages (/for/...): the screenshot versus proof slider, the "where your
// numbers come from" diagram and the example card you can try settings on.
// The page reads fine without any of this; it only adds motion and controls.
(function () {
  var still = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  var COLORS = { verified: ['#0b6b4f', '#dcf0e7'], imported: ['#2f5da8', '#e3ebf8'], attested: ['#6b3fa0', '#efe8f8'], connected: ['#8a5200', '#fbeedb'], self: ['#5f6b76', '#eef1f4'] };
  var NAMES = { verified: 'Verified', imported: 'Imported', attested: 'Attested', connected: 'Connected', self: 'Self-reported' };
  var onView = function (el, fn, threshold) {
    if (!('IntersectionObserver' in window)) { fn(); return; }
    var io = new IntersectionObserver(function (e) { if (e[0].isIntersecting) { io.disconnect(); fn(); } }, { threshold: threshold || 0.35 });
    io.observe(el);
  };
  var ease = function (x) { return x < .5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2; };

  // ---------------------------------------------------------------- slider
  document.querySelectorAll('[data-ba]').forEach(function (fig) {
    var range = fig.querySelector('.ba-range');
    var touched = false;
    var set = function (v) { fig.style.setProperty('--x', v + '%'); };
    range.addEventListener('input', function () { touched = true; set(range.value); });
    range.addEventListener('pointerdown', function () { touched = true; });
    if (still) return;
    onView(fig, function () {
      var keys = [[0, 50], [700, 80], [1500, 22], [2200, 50]], t0 = performance.now();
      (function step(now) {
        if (touched) return;
        var t = now - t0, v = 50;
        for (var i = 1; i < keys.length; i++) {
          if (t <= keys[i][0]) { var a = keys[i - 1], b = keys[i]; v = a[1] + (b[1] - a[1]) * ease((t - a[0]) / (b[0] - a[0])); break; }
          v = keys[i][1];
        }
        set(v); range.value = v;
        if (t < keys[keys.length - 1][0]) requestAnimationFrame(step);
      })(t0);
    }, 0.5);
  });

  // ---------------------------------------------------------------- flow diagram
  document.querySelectorAll('[data-flow]').forEach(function (box) {
    var sources; try { sources = JSON.parse(box.getAttribute('data-sources')); } catch (e) { return; }
    var caption = box.parentNode.querySelector('[data-flow-caption]');
    var labels = ['verified', 'imported', 'connected', 'self', 'attested'];
    var NS = 'http://www.w3.org/2000/svg';
    var el = function (tag, attrs, parent) { var n = document.createElementNS(NS, tag); for (var k in attrs) n.setAttribute(k, attrs[k]); if (parent) parent.appendChild(n); return n; };
    var svg, wires = [], dots = [], nodes = [], chips = {}, active = -1, auto = !still, layout = '';

    function build() {
      var narrow = box.clientWidth < 700;
      if (layout === (narrow ? 'n' : 'w') && svg) return;
      layout = narrow ? 'n' : 'w';
      box.innerHTML = ''; wires = []; dots = []; nodes = []; chips = {};
      var W, H, src = [], hub, chip = {};
      if (!narrow) {
        W = 1000; H = Math.max(360, sources.length * 78 + 30);
        sources.forEach(function (s, i) { src.push({ x: 0, y: 30 + i * ((H - 60) / (sources.length - 1 || 1)) - 26, w: 240, h: 52 }); });
        hub = { x: 400, y: H / 2 - 40, w: 200, h: 80 };
        labels.forEach(function (l, i) { chip[l] = { x: 770, y: 40 + i * ((H - 80) / 3) - 24, w: 200, h: 48 }; });
      } else {
        W = 360; var rows = Math.ceil(sources.length / 2);
        sources.forEach(function (s, i) { src.push({ x: (i % 2) * 184, y: Math.floor(i / 2) * 58, w: 176, h: 46 }); });
        var hy = rows * 58 + 50;
        hub = { x: 90, y: hy, w: 180, h: 64 };
        labels.forEach(function (l, i) { chip[l] = { x: (i % 2) * 184, y: hy + 64 + 60 + Math.floor(i / 2) * 58, w: 176, h: 46 }; });
        H = hy + 64 + 60 + 2 * 58;
      }
      svg = el('svg', { viewBox: '0 0 ' + W + ' ' + H, role: 'group', 'aria-label': 'Sources of your numbers and the label each one gets' }, box);
      var gW = el('g', {}, svg), gD = el('g', {}, svg), gN = el('g', {}, svg);
      var mid = function (r, side) {
        if (side === 'r') return [r.x + r.w, r.y + r.h / 2];
        if (side === 'l') return [r.x, r.y + r.h / 2];
        if (side === 'b') return [r.x + r.w / 2, r.y + r.h];
        return [r.x + r.w / 2, r.y];
      };
      var curve = function (a, b, vertical) {
        if (vertical) { var my = (a[1] + b[1]) / 2; return 'M' + a[0] + ' ' + a[1] + ' C' + a[0] + ' ' + my + ' ' + b[0] + ' ' + my + ' ' + b[0] + ' ' + b[1]; }
        var mx = (a[0] + b[0]) / 2; return 'M' + a[0] + ' ' + a[1] + ' C' + mx + ' ' + a[1] + ' ' + mx + ' ' + b[1] + ' ' + b[0] + ' ' + b[1];
      };
      sources.forEach(function (s, i) {
        var a = narrow ? mid(src[i], 'b') : mid(src[i], 'r'), b = narrow ? mid(hub, 't') : mid(hub, 'l');
        var c = narrow ? mid(hub, 'b') : mid(hub, 'r'), d = narrow ? mid(chip[s.label], 't') : mid(chip[s.label], 'l');
        var p1 = el('path', { d: curve(a, b, narrow), class: 'wire' }, gW), p2 = el('path', { d: curve(c, d, narrow), class: 'wire' }, gW);
        wires.push([p1, p2]);
        var dot = el('circle', { r: 5, fill: COLORS[s.label][0], opacity: .85 }, gD);
        dots.push({ el: dot, a: p1, b: p2, ph: i / sources.length, la: p1.getTotalLength(), lb: p2.getTotalLength() });
      });
      sources.forEach(function (s, i) {
        var r = src[i], g = el('g', { class: 'node', tabindex: 0, role: 'button', 'aria-label': s.name + ', labeled ' + NAMES[s.label] }, gN);
        el('rect', { x: r.x, y: r.y, width: r.w, height: r.h, rx: 12 }, g);
        el('circle', { cx: r.x + 22, cy: r.y + r.h / 2, r: 7, fill: COLORS[s.label][0] }, g);
        var t = el('text', { x: r.x + 40, y: r.y + r.h / 2 + 5 }, g); t.textContent = s.name;
        g.addEventListener('click', function () { auto = false; pick(i); });
        g.addEventListener('keydown', function (e) { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); auto = false; pick(i); } });
        g.addEventListener('mouseenter', function () { if (!auto) pick(i); });
        nodes.push(g);
      });
      var hg = el('g', { class: 'hub' }, gN);
      el('rect', { x: hub.x, y: hub.y, width: hub.w, height: hub.h, rx: 18 }, hg);
      var ht = el('text', { x: hub.x + hub.w / 2, y: hub.y + hub.h / 2 + 6, 'text-anchor': 'middle' }, hg); ht.textContent = 'Your proof page';
      labels.forEach(function (l) {
        var r = chip[l], g = el('g', { class: 'chip' }, gN);
        el('rect', { x: r.x, y: r.y, width: r.w, height: r.h, rx: r.h / 2, fill: COLORS[l][1], stroke: COLORS[l][0], 'stroke-dasharray': l === 'self' ? '6 5' : 'none' }, g);
        el('circle', { cx: r.x + 22, cy: r.y + r.h / 2, r: 6, fill: l === 'self' ? 'none' : COLORS[l][0], stroke: COLORS[l][0], 'stroke-width': 2.5 }, g);
        var t = el('text', { x: r.x + 38, y: r.y + r.h / 2 + 5, fill: COLORS[l][0] }, g); t.textContent = NAMES[l];
        chips[l] = g;
      });
      if (active >= 0) { var a0 = active; active = -1; pick(a0); }
    }

    function pick(i) {
      if (i === active) return;
      active = i;
      var s = sources[i];
      nodes.forEach(function (n, j) { n.classList.toggle('is-on', j === i); n.setAttribute('aria-pressed', j === i ? 'true' : 'false'); });
      wires.forEach(function (w, j) {
        var on = j === i, col = on ? COLORS[sources[j].label][0] : '';
        [w[0], w[1]].forEach(function (p) { p.classList.toggle('is-on', on); p.style.stroke = col; });
      });
      labels.forEach(function (l) { chips[l].classList.toggle('is-on', l === s.label); });
      if (caption) caption.innerHTML = '<strong>' + s.name.replace(/</g, '&lt;') + '.</strong> ' + s.text.replace(/</g, '&lt;');
    }

    build();
    pick(0);
    var resizeT; window.addEventListener('resize', function () { clearTimeout(resizeT); resizeT = setTimeout(build, 150); });

    var visible = false;
    if ('IntersectionObserver' in window) new IntersectionObserver(function (e) { visible = e[0].isIntersecting; }).observe(box);
    var last = performance.now(), sinceSwitch = 0;
    function frame(now) {
      requestAnimationFrame(frame);
      var dt = Math.min(64, now - last); last = now;
      if (!visible) return;
      if (auto) { sinceSwitch += dt; if (sinceSwitch > 3200) { sinceSwitch = 0; pick((active + 1) % sources.length); } }
      if (still) return;
      dots.forEach(function (d, j) {
        var speed = j === active ? 0.00045 : 0.00028;
        d.ph = (d.ph + dt * speed) % 1;
        var tot = d.la + d.lb, pos = d.ph * tot;
        var pt = pos < d.la ? d.a.getPointAtLength(pos) : d.b.getPointAtLength(pos - d.la);
        d.el.setAttribute('cx', pt.x); d.el.setAttribute('cy', pt.y);
        d.el.setAttribute('r', j === active ? 7 : 4.5);
        d.el.setAttribute('opacity', j === active || active < 0 ? .95 : .35);
      });
    }
    requestAnimationFrame(frame);
  });

  // ---------------------------------------------------------------- the example card
  var card = document.querySelector('[data-try-card]');
  var controls = document.querySelector('[data-try-controls]');
  if (!card || !controls) return;
  controls.hidden = false;
  var rows = [].slice.call(card.querySelectorAll('.proof-row'));
  var quote = card.querySelector('.proof-quote');
  var share = card.querySelector('[data-try-share]');
  var note = card.querySelector('[data-try-note]');
  var rangeBox = controls.querySelector('[data-try-range]');
  var filters = [].slice.call(controls.querySelectorAll('[data-try-filter]'));
  var EYE = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/></svg>';
  var EYE_OFF = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 3l18 18"/><path d="M10.6 5.1A10.8 10.8 0 0 1 12 5c6.4 0 10 7 10 7a17 17 0 0 1-3 3.9M6.1 6.2C3.6 8 2 12 2 12s3.6 7 10 7a10 10 0 0 0 4.2-.9"/><path d="M9.9 9.9a3 3 0 0 0 4.2 4.2"/></svg>';

  var parse = function (s) {
    var m = /^(\$?)([\d,]+(?:\.\d+)?)(%?)$/.exec(String(s).trim());
    if (!m) return null;
    return { money: m[1] === '$', pct: m[3] === '%', v: parseFloat(m[2].replace(/,/g, '')), dec: (m[2].split('.')[1] || '').length };
  };
  var fmt = function (p, v) {
    var n = v.toLocaleString('en-US', { minimumFractionDigits: p.dec, maximumFractionDigits: p.dec });
    return (p.money ? '$' : '') + n + (p.pct ? '%' : '');
  };
  var asRange = function (p) {
    var v = p.v, step = v < 100 ? 10 : v < 1000 ? 100 : v < 10000 ? 500 : 1000;
    var lo = Math.floor(v / step) * step, hi = lo + step;
    return '$' + lo.toLocaleString('en-US') + ' to $' + hi.toLocaleString('en-US');
  };

  rows.forEach(function (r) {
    var name = r.querySelector('span').textContent;
    var b = document.createElement('button');
    b.type = 'button'; b.className = 'eye'; b.innerHTML = EYE; b.setAttribute('aria-pressed', 'false'); b.setAttribute('aria-label', 'Hide ' + name);
    b.addEventListener('click', function () {
      var off = !r.classList.contains('is-off');
      r.classList.toggle('is-off', off);
      b.innerHTML = off ? EYE_OFF : EYE; b.setAttribute('aria-pressed', off ? 'true' : 'false'); b.setAttribute('aria-label', (off ? 'Show ' : 'Hide ') + name);
      update();
    });
    r.appendChild(b);
  });

  function values() {
    rows.forEach(function (r) {
      var b = r.querySelector('b'), p = parse(b.getAttribute('data-value'));
      if (!p) return;
      b.textContent = p.money && rangeBox.checked ? asRange(p) : fmt(p, p.v);
    });
  }
  function update() {
    var tot = 0, ver = 0, hidden = 0;
    rows.forEach(function (r) {
      if (r.classList.contains('is-off')) { hidden++; return; }
      var p = parse(r.querySelector('b').getAttribute('data-value'));
      if (p && p.money) { tot += p.v; if (r.getAttribute('data-label') === 'verified') ver += p.v; }
    });
    if (share) { share.hidden = !tot; share.textContent = Math.round(ver / (tot || 1) * 100) + '% of income verified'; }
    note.hidden = !hidden;
    note.textContent = hidden === 1 ? "1 number hidden. It isn't sent to the page." : hidden + " numbers hidden. They aren't sent to the page.";
  }
  rangeBox.addEventListener('change', values);
  filters.forEach(function (f) {
    f.addEventListener('click', function () {
      var on = f.getAttribute('aria-pressed') !== 'true';
      filters.forEach(function (g) { g.setAttribute('aria-pressed', g === f && on ? 'true' : 'false'); });
      var l = on ? f.getAttribute('data-try-filter') : null;
      rows.concat(quote ? [quote] : []).forEach(function (r) {
        var lit = l && r.getAttribute('data-label') === l;
        r.classList.toggle('is-lit', !!lit); r.classList.toggle('is-dim', !!l && !lit);
      });
    });
  });
  update();

  // first time the card is on screen: the labels stamp on and the numbers count up
  if (!still) onView(card, function () {
    card.classList.add('is-anim');
    rows.forEach(function (r, i) { r.querySelector('.pv').style.animationDelay = (0.15 + i * 0.12) + 's'; });
    var t0 = performance.now();
    (function step(now) {
      var k = Math.min(1, (now - t0) / 1100), e = 1 - Math.pow(1 - k, 3);
      rows.forEach(function (r) {
        var b = r.querySelector('b'), p = parse(b.getAttribute('data-value'));
        if (!p || (p.money && rangeBox.checked)) return;
        b.textContent = fmt(p, p.dec ? +(p.v * e).toFixed(p.dec) : Math.round(p.v * e));
      });
      if (k < 1) requestAnimationFrame(step); else values();
    })(t0);
  });
})();
