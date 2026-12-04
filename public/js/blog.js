// The blog: kinetic titles, the moving field behind the hero, scroll reveals,
// the table of contents, reading progress, the listen player and the closing
// call to action. Each article can add its own pieces with NB.widget(name, fn)
// from /js/posts/<slug>.js; they mount on any [data-widget="name"] element.
(function () {
  var still = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  var $$ = function (s, r) { return [].slice.call((r || document).querySelectorAll(s)); };
  var onView = function (el, fn, th) {
    if (!('IntersectionObserver' in window)) { fn(); return; }
    var io = new IntersectionObserver(function (e) { if (e[0].isIntersecting) { io.disconnect(); fn(); } }, { threshold: th == null ? .3 : th });
    io.observe(el);
  };
  var widgets = {};
  window.NB = {
    still: still, onView: onView, $$: $$,
    widget: function (name, fn) { widgets[name] = fn; },
    esc: function (s) { return String(s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); },
    money: function (n) { return (n < 0 ? '-$' : '$') + Math.round(Math.abs(n)).toLocaleString('en-US'); },
    tween: function (dur, fn, done) {
      if (still) { fn(1); if (done) done(); return; }
      var t0 = performance.now();
      (function step(now) { var x = Math.min(1, (now - t0) / dur); fn(1 - Math.pow(1 - x, 3)); if (x < 1) requestAnimationFrame(step); else if (done) done(); })(t0);
    }
  };

  function boot() {
    // ---------------------------------------------------------- kinetic title
    $$('[data-kinetic]').forEach(function (h) {
      if (still) return;
      var words = h.textContent.trim().split(/\s+/), n = words.length;
      h.setAttribute('aria-label', h.textContent.trim());
      h.innerHTML = words.map(function (w, i) {
        var hl = i >= n - 2;
        return '<span aria-hidden="true" class="kw' + (hl ? ' kw-hl' : '') + '" style="--i:' + i + ';--n:' + n + '">' + NB.esc(w) + '</span>';
      }).join(' ');
    });

    // ---------------------------------------------------------- the field behind the hero
    $$('[data-hero-field]').forEach(function (cv) {
      var ctx = cv.getContext('2d'), dpr = Math.min(2, window.devicePixelRatio || 1), W, H, pts = [], mouse = { x: -999, y: -999 };
      var COLS = ['#8fd6ba', '#f2b33d', '#9fb7e8', '#c4b0e6', '#ffffff'];
      function size() {
        W = cv.clientWidth; H = cv.clientHeight; cv.width = W * dpr; cv.height = H * dpr; ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        var n = Math.round(Math.min(70, W * H / 9000));
        pts = []; for (var i = 0; i < n; i++) pts.push({ x: Math.random() * W, y: Math.random() * H, vx: (Math.random() - .5) * .25, vy: (Math.random() - .5) * .25, r: Math.random() * 1.8 + .8, c: COLS[i % COLS.length] });
      }
      function draw() {
        ctx.clearRect(0, 0, W, H);
        for (var i = 0; i < pts.length; i++) {
          var p = pts[i];
          if (!still) { p.x += p.vx; p.y += p.vy; if (p.x < 0 || p.x > W) p.vx *= -1; if (p.y < 0 || p.y > H) p.vy *= -1; }
          var dx = p.x - mouse.x, dy = p.y - mouse.y, d = Math.sqrt(dx * dx + dy * dy);
          if (d < 120 && !still) { p.x += dx / d * .8; p.y += dy / d * .8; }
          for (var j = i + 1; j < pts.length; j++) {
            var q = pts[j], ex = p.x - q.x, ey = p.y - q.y, e = ex * ex + ey * ey;
            if (e < 12000) { ctx.strokeStyle = 'rgba(201,211,227,' + (.16 * (1 - e / 12000)) + ')'; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(p.x, p.y); ctx.lineTo(q.x, q.y); ctx.stroke(); }
          }
          ctx.globalAlpha = .75; ctx.fillStyle = p.c; ctx.beginPath(); ctx.arc(p.x, p.y, p.r, 0, 6.283); ctx.fill(); ctx.globalAlpha = 1;
        }
        if (!still && visible) requestAnimationFrame(draw);
      }
      var visible = true;
      size(); draw();
      window.addEventListener('resize', function () { size(); if (still) draw(); });
      cv.parentNode.addEventListener('pointermove', function (e) { var r = cv.getBoundingClientRect(); mouse.x = e.clientX - r.left; mouse.y = e.clientY - r.top; });
      cv.parentNode.addEventListener('pointerleave', function () { mouse.x = mouse.y = -999; });
      if ('IntersectionObserver' in window) new IntersectionObserver(function (e) { var was = visible; visible = e[0].isIntersecting; if (visible && !was && !still) draw(); }).observe(cv);
    });

    // ---------------------------------------------------------- reveals
    var rev = $$('.reveal, .bp-prose h2, .post-takeaways');
    $$('.post-takeaways li').forEach(function (li, i) { li.style.setProperty('--i', i); });
    if (still || !('IntersectionObserver' in window)) rev.forEach(function (el) { el.classList.add('in'); });
    else {
      var io = new IntersectionObserver(function (es) { es.forEach(function (e) { if (e.isIntersecting) { e.target.classList.add('in'); io.unobserve(e.target); } }); }, { threshold: .15, rootMargin: '0px 0px -40px 0px' });
      rev.forEach(function (el) { io.observe(el); });
    }

    // ---------------------------------------------------------- reading progress and table of contents
    var bar = document.querySelector('[data-read-progress]'), art = document.querySelector('.bp-main');
    var links = $$('.bp-toc a'), targets = links.map(function (a) { return document.getElementById(a.getAttribute('href').slice(1)); });
    function onScroll() {
      if (bar && art) {
        var r = art.getBoundingClientRect(), total = r.height - innerHeight;
        bar.style.transform = 'scaleX(' + Math.max(0, Math.min(1, total > 0 ? -r.top / total : 1)) + ')';
      }
      var cur = -1;
      targets.forEach(function (t, i) { if (t && t.getBoundingClientRect().top < 140) cur = i; });
      links.forEach(function (a, i) { a.classList.toggle('on', i === cur); });
    }
    addEventListener('scroll', onScroll, { passive: true }); addEventListener('resize', onScroll); onScroll();

    // ---------------------------------------------------------- word-by-word quotes that light up as you scroll
    $$('[data-widget="scrub-quote"] p').forEach(function (p) {
      var words = p.textContent.trim().split(/\s+/);
      p.setAttribute('aria-label', p.textContent.trim());
      p.innerHTML = words.map(function (w) { return '<span aria-hidden="true" class="sw' + (/reference|month|honest|proof|record/i.test(w) ? ' gold' : '') + '">' + NB.esc(w) + '</span>'; }).join(' ');
      var spans = $$('.sw', p);
      if (still) { spans.forEach(function (s) { s.classList.add('lit'); }); return; }
      function upd() {
        var r = p.getBoundingClientRect(), x = (innerHeight * .85 - r.top) / (innerHeight * .5);
        var k = Math.round(Math.max(0, Math.min(1, x)) * spans.length);
        spans.forEach(function (s, i) { s.classList.toggle('lit', i < k); });
      }
      addEventListener('scroll', upd, { passive: true }); upd();
    });

    // ---------------------------------------------------------- the call to action
    $$('[data-cta]').forEach(function (box) {
      onView(box, function () {
        box.classList.add('in');
        var num = box.querySelector('[data-cta-num]'), to = 4280;
        setTimeout(function () { NB.tween(1600, function (x) { num.textContent = NB.money(to * x); }); }, 500);
      }, .35);
    });

    // ---------------------------------------------------------- article widgets
    $$('[data-widget]').forEach(function (el) {
      var fn = widgets[el.getAttribute('data-widget')];
      if (fn) try { fn(el); } catch (e) { if (window.console) console.error(e); }
    });

    listen();
  }

  // ------------------------------------------------------------ listen to the article
  function listen() {
    var btn = document.querySelector('[data-listen]');
    if (!btn) return;
    var src = btn.getAttribute('data-src'), chapters = [];
    try { chapters = JSON.parse(btn.getAttribute('data-chapters') || '[]'); } catch (e) {}
    var audio = new Audio(); audio.preload = 'none'; audio.src = src;
    var ICON_PLAY = '<svg viewBox="0 0 16 16"><path d="M4 2.5v11l9-5.5z" fill="currentColor"/></svg>';
    var ICON_PAUSE = '<svg viewBox="0 0 16 16"><path d="M4 2.5h3v11H4zM9 2.5h3v11H9z" fill="currentColor"/></svg>';
    var pl = document.createElement('div');
    pl.className = 'player'; pl.setAttribute('role', 'region'); pl.setAttribute('aria-label', 'Article audio');
    pl.innerHTML = '<button type="button" class="pl-play" aria-label="Play">' + ICON_PLAY + '</button>' +
      '<div class="pl-top"><span class="pl-bars" aria-hidden="true"><i></i><i></i><i></i><i></i></span><span class="pl-now"><b>Listening</b></span></div>' +
      '<div class="pl-side"><span class="pl-time">0:00 / ' + btn.getAttribute('data-length') + '</span><button type="button" class="pl-btn pl-speed" aria-label="Playback speed">1x</button><button type="button" class="pl-btn pl-x" aria-label="Close player">✕</button></div>' +
      '<div class="pl-track"><span class="pl-rail"><span class="pl-fill"></span></span><input type="range" min="0" max="1000" value="0" aria-label="Seek"></div>';
    document.body.appendChild(pl);
    var play = pl.querySelector('.pl-play'), fill = pl.querySelector('.pl-fill'), seek = pl.querySelector('input'), time = pl.querySelector('.pl-time'), now = pl.querySelector('.pl-now'), speed = pl.querySelector('.pl-speed');
    var fmt = function (s) { s = Math.max(0, Math.floor(s || 0)); return Math.floor(s / 60) + ':' + ('0' + s % 60).slice(-2); };
    var cur = -1, seeking = false;
    function ticks() {
      if (!audio.duration || pl.querySelector('.pl-tick')) return;
      chapters.forEach(function (c) { if (c.t < 1) return; var t = document.createElement('span'); t.className = 'pl-tick'; t.style.left = (c.t / audio.duration * 100) + '%'; pl.querySelector('.pl-track').insertBefore(t, seek); });
    }
    function chapterAt(t) { var i = -1; chapters.forEach(function (c, j) { if (t >= c.t) i = j; }); return i; }
    function mark(i) {
      if (i === cur) return; cur = i;
      $$('.is-reading').forEach(function (el) { el.classList.remove('is-reading'); });
      var c = chapters[i]; if (!c) return;
      now.innerHTML = '<b>Now:</b> ' + NB.esc(c.title);
      var el = document.getElementById(c.id); if (el) el.classList.add('is-reading');
    }
    function state() {
      var p = !audio.paused;
      pl.classList.toggle('playing', p); play.innerHTML = p ? ICON_PAUSE : ICON_PLAY; play.setAttribute('aria-label', p ? 'Pause' : 'Play');
      btn.querySelector('.listen-ic').innerHTML = p ? ICON_PAUSE : ICON_PLAY;
      btn.querySelector('.listen-label').textContent = p ? 'Pause the article' : (audio.currentTime > 0 ? 'Resume listening' : 'Listen to this article');
    }
    function toggle() { pl.classList.add('on'); if (audio.paused) audio.play(); else audio.pause(); }
    btn.addEventListener('click', toggle); play.addEventListener('click', toggle);
    audio.addEventListener('play', state); audio.addEventListener('pause', state);
    audio.addEventListener('loadedmetadata', ticks);
    audio.addEventListener('timeupdate', function () {
      if (!audio.duration) return;
      if (!seeking) { seek.value = Math.round(audio.currentTime / audio.duration * 1000); fill.style.width = (audio.currentTime / audio.duration * 100) + '%'; }
      time.textContent = fmt(audio.currentTime) + ' / ' + fmt(audio.duration);
      mark(chapterAt(audio.currentTime));
    });
    audio.addEventListener('ended', function () { state(); mark(-1); now.innerHTML = '<b>Finished.</b> Thanks for listening.'; });
    seek.addEventListener('input', function () { seeking = true; fill.style.width = (seek.value / 10) + '%'; if (audio.duration) time.textContent = fmt(seek.value / 1000 * audio.duration) + ' / ' + fmt(audio.duration); });
    seek.addEventListener('change', function () { seeking = false; if (audio.duration) audio.currentTime = seek.value / 1000 * audio.duration; });
    var SP = [1, 1.25, 1.5, .85];
    speed.addEventListener('click', function () { var i = (SP.indexOf(audio.playbackRate) + 1) % SP.length; audio.playbackRate = SP[i]; speed.textContent = SP[i] + 'x'; });
    pl.querySelector('.pl-x').addEventListener('click', function () { audio.pause(); pl.classList.remove('on'); mark(-1); });
    // Jump to a section from the table of contents while listening.
    $$('.bp-toc a').forEach(function (a) {
      a.addEventListener('click', function () {
        if (audio.paused || !audio.duration) return;
        var id = a.getAttribute('href').slice(1); chapters.forEach(function (c) { if (c.id === id) audio.currentTime = c.t; });
      });
    });
  }

  // Wait for DOMContentLoaded so each article's own script (also deferred) has registered its widgets.
  var booted = false, once = function () { if (!booted) { booted = true; boot(); } };
  if (document.readyState === 'complete') once(); else { document.addEventListener('DOMContentLoaded', once); addEventListener('load', once); }
})();
