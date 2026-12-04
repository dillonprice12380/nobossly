// How it works: small demos you can play with. The page reads fine without
// them; the diagram and the proof card come from for.js.
(function () {
  var still = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  var money = function (v) { return '$' + Math.round(v).toLocaleString('en-US'); };
  var onView = function (el, fn, threshold) {
    if (!('IntersectionObserver' in window)) { fn(); return; }
    var io = new IntersectionObserver(function (e) { if (e[0].isIntersecting) { io.disconnect(); fn(); } }, { threshold: threshold || 0.4 });
    io.observe(el);
  };
  var watch = function (el, cb) {   // calls cb(true/false) as el enters and leaves the screen
    if (!('IntersectionObserver' in window)) { cb(true); return; }
    new IntersectionObserver(function (e) { cb(e[0].isIntersecting); }, { threshold: 0.35 }).observe(el);
  };

  // ------------------------------------------------------------ goal pace
  var goal = document.querySelector('[data-goal]');
  if (goal) {
    var inp = function (k) { return goal.querySelector('[data-in="' + k + '"]'); };
    var out = function (k) { return goal.querySelector('[data-out="' + k + '"]'); };
    var bar = goal.querySelector('[data-bar]'), note = goal.querySelector('[data-spike-note]');
    var shown = 0, target = 0, raf = null;
    var draw = function () {
      ['goal', 'm1', 'm2', 'm3'].forEach(function (k) { out(k).textContent = money(+inp(k).value); });
      var avg = (+inp('m1').value + +inp('m2').value + +inp('m3').value) / 3, g = +inp('goal').value;
      target = Math.min(100, avg / g * 100);
      out('avg').textContent = money(avg);
      out('pct').textContent = Math.round(avg / g * 100) + '%';
      note.hidden = !inp('spike').checked;
      if (still) { bar.style.width = target + '%'; return; }
      if (!raf) raf = requestAnimationFrame(function step() {
        shown += (target - shown) * 0.18;
        if (Math.abs(target - shown) < 0.1) shown = target;
        bar.style.width = shown + '%';
        raf = shown === target ? null : requestAnimationFrame(step);
      });
    };
    goal.addEventListener('input', draw); goal.addEventListener('change', draw);
    onView(goal, draw);
  }

  // ------------------------------------------------------------ claims: risk, sort, result
  var claims = document.querySelector('[data-claims]');
  if (claims) {
    var list = claims.querySelector('.claim-list');
    var items = function () { return [].slice.call(list.querySelectorAll('[data-claim]')); };
    var STATUS = { supported: ['status-supported', 'Held up', 'Marked as held up. Your proof page shows the test and the date it finished.'],
      refuted: ['status-refuted', 'Didn\'t hold up', "Marked as didn't hold up. That's useful too: you know before spending more on it."],
      mixed: ['status-mixed', 'Mixed', 'Marked mixed. Write down what you learned and run a sharper test.'] };
    items().forEach(function (li) {
      var box = li.querySelector('.claim-risk');
      for (var n = 1; n <= 5; n++) (function (n) {
        var b = document.createElement('button');
        b.type = 'button'; b.setAttribute('aria-label', 'Matters ' + n + ' of 5');
        b.addEventListener('click', function () { li.setAttribute('data-risk', n); paint(li); });
        box.appendChild(b);
      })(n);
      paint(li);
    });
    function paint(li) {
      var r = +li.getAttribute('data-risk');
      [].slice.call(li.querySelectorAll('.claim-risk button')).forEach(function (b, i) { b.classList.toggle('on', i < r); b.setAttribute('aria-pressed', i < r ? 'true' : 'false'); });
    }
    // sort with a FLIP animation so the rows visibly slide into place
    claims.querySelector('[data-sort]').addEventListener('click', function () {
      var rows = items(), first = rows.map(function (r) { return r.getBoundingClientRect().top; });
      rows.slice().sort(function (a, b) { return b.getAttribute('data-risk') - a.getAttribute('data-risk'); }).forEach(function (r) { list.appendChild(r); });
      if (still) return;
      rows.forEach(function (r, i) {
        var d = first[i] - r.getBoundingClientRect().top;
        if (!d) return;
        r.style.transition = 'none'; r.style.transform = 'translateY(' + d + 'px)';
        requestAnimationFrame(function () { requestAnimationFrame(function () { r.style.transition = 'transform .5s cubic-bezier(.2,.8,.2,1)'; r.style.transform = ''; }); });
      });
    });
    var noteEl = claims.querySelector('[data-result-note]');
    [].slice.call(claims.querySelectorAll('[data-result]')).forEach(function (b) {
      b.addEventListener('click', function () {
        var top = items().slice().sort(function (a, c) { return c.getAttribute('data-risk') - a.getAttribute('data-risk'); })[0];
        var s = STATUS[b.getAttribute('data-result')], pill = top.querySelector('[data-status]');
        pill.className = 'status ' + s[0]; pill.textContent = s[1];
        if (!still) { pill.classList.remove('stamp-in'); void pill.offsetWidth; pill.classList.add('stamp-in'); }
        [].slice.call(claims.querySelectorAll('[data-result]')).forEach(function (x) { x.setAttribute('aria-pressed', x === b ? 'true' : 'false'); });
        noteEl.textContent = '“' + top.querySelector('.claim-text').textContent + '”: ' + s[2];
      });
    });
  }

  // ------------------------------------------------------------ testimonial steps
  var steps = document.querySelector('[data-steps]');
  if (steps) {
    var tabs = [].slice.call(steps.querySelectorAll('[data-step]'));
    var parts = [].slice.call(steps.querySelectorAll('[data-show]'));
    var caption = steps.querySelector('[data-caption]');
    var typer = steps.querySelector('[data-type]'), full = typer.getAttribute('data-type');
    var CAP = ["You send the customer your project's testimonial link by email, text or on a receipt.",
      'They write in their own words and pick how they know you. No account needed.',
      'They confirm their email, so you know a real person wrote it.',
      'It shows on your proof page labeled Attested, and counts toward the total whether you show it or not.'];
    var cur = 0, auto = !still, t0 = 0, typeT = null;
    function show(i, typing) {
      cur = i;
      tabs.forEach(function (t, j) { t.setAttribute('aria-selected', j === i ? 'true' : 'false'); t.classList.toggle('done', j < i); });
      parts.forEach(function (p) { var on = p.getAttribute('data-show').split(' ').indexOf(String(i)) > -1; p.classList.toggle('on', on); });
      caption.textContent = CAP[i];
      clearInterval(typeT);
      if (i === 1 && typing && !still) {
        var n = 0; typer.textContent = '';
        typeT = setInterval(function () { n += 2; typer.textContent = full.slice(0, n); if (n >= full.length) clearInterval(typeT); }, 28);
      } else typer.textContent = full;
    }
    tabs.forEach(function (t, j) { t.addEventListener('click', function () { auto = false; show(j, true); }); });
    show(0);
    var vis = false;
    watch(steps, function (v) { vis = v; });
    if (!still) setInterval(function () { if (auto && vis) show((cur + 1) % 4, true); }, 2600);
  }

  // ------------------------------------------------------------ channel test
  var ch = document.querySelector('[data-channels]');
  if (ch) {
    var rate = ch.querySelector('[data-rate]'), barsBox = ch.querySelector('[data-ch-bars]');
    var rows = [].slice.call(ch.querySelectorAll('[data-ch]'));
    function calc() {
      var r = Math.max(0, +rate.value || 0);
      var res = rows.map(function (row) {
        var g = function (k) { return Math.max(0, +row.querySelector('[data-k="' + k + '"]').value || 0); };
        var cost = g('cash') + g('hours') * r, cust = g('cust');
        return { name: row.firstElementChild.textContent, cost: cost, per: cust ? cost / cust : null };
      });
      var valid = res.filter(function (x) { return x.per !== null; });
      var max = Math.max.apply(null, valid.map(function (x) { return x.per; }).concat([1]));
      var best = valid.length ? valid.reduce(function (a, b) { return b.per < a.per ? b : a; }) : null;
      barsBox.innerHTML = res.map(function (x) {
        var w = x.per === null ? 0 : Math.max(4, x.per / max * 100);
        var win = best && x === best;
        return '<div class="ch-bar' + (win ? ' win' : '') + '"><span class="ch-name">' + x.name + '</span><span class="ch-track"><i style="width:' + (still ? w : 0) + '%" data-w="' + w + '"></i></span><span class="ch-val">' +
          (x.per === null ? 'no customers yet' : money(x.per) + ' per customer') + (win ? ' <b>Best value</b>' : '') + '</span></div>';
      }).join('');
      if (!still) requestAnimationFrame(function () { [].slice.call(barsBox.querySelectorAll('i')).forEach(function (i) { i.style.width = i.getAttribute('data-w') + '%'; }); });
    }
    ch.addEventListener('input', calc);
    onView(ch, calc);
    if (!('IntersectionObserver' in window)) calc();
  }

  // ------------------------------------------------------------ weekly check-in
  var ci = document.querySelector('[data-checkin]');
  if (ci && !still) {
    var items2 = [].slice.call(ci.querySelectorAll('[data-ci]'));
    var answers = [].slice.call(ci.querySelectorAll('[data-ci-type]'));
    var running = false, visible = false;
    watch(ci, function (v) { visible = v; if (v && !running) play(); });
    function play() {
      running = true; ci.classList.add('ci-live');
      items2.forEach(function (li) { li.classList.remove('on'); });
      answers.forEach(function (a) { a.textContent = ''; a.classList.remove('typing'); });
      var t = 400;
      items2.forEach(function (li) { setTimeout(function () { li.classList.add('on'); }, t); t += 650; });
      answers.forEach(function (a) {
        var txt = a.getAttribute('data-ci-type');
        setTimeout(function () {
          a.classList.add('typing'); var n = 0;
          var iv = setInterval(function () { n++; a.textContent = txt.slice(0, n); if (n >= txt.length) { clearInterval(iv); a.classList.remove('typing'); } }, 32);
        }, t);
        t += txt.length * 32 + 600;
      });
      setTimeout(function () { running = false; if (visible) setTimeout(function () { if (visible && !running) play(); }, 3500); }, t + 400);
    }
  }
})();
