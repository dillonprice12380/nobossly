// The little bit of script the site needs: the mobile menu, closing open
// menus, copy buttons, confirm prompts and the homepage video. Everything works without it.
(function () {
  var toggle = document.querySelector('[data-nav-toggle]');
  var links = document.getElementById('nav-links');
  if (toggle && links) {
    toggle.addEventListener('click', function () {
      var open = links.classList.toggle('open');
      toggle.setAttribute('aria-expanded', open ? 'true' : 'false');
    });
  }
  document.addEventListener('click', function (e) {
    document.querySelectorAll('details.menu[open]').forEach(function (d) {
      if (!d.contains(e.target)) d.removeAttribute('open');
    });
    var copy = e.target.closest && e.target.closest('[data-copy]');
    if (copy) {
      var src = document.querySelector(copy.getAttribute('data-copy'));
      var text = src ? (src.value || src.textContent || '').trim() : '';
      if (text && navigator.clipboard) {
        navigator.clipboard.writeText(text).then(function () {
          var was = copy.textContent; copy.textContent = 'Copied';
          setTimeout(function () { copy.textContent = was; }, 1500);
        });
      }
    }
  });
  // Back link: goes to the page you were last on in this tab. The link already
  // points one level up, for a page opened directly or without JavaScript.
  // Arriving at the page before the last one counts as going back.
  try {
    var KEY = 'nb_trail', trail = JSON.parse(sessionStorage.getItem(KEY) || '[]');
    var path = location.pathname, h1 = document.querySelector('h1');
    if (document.body.hasAttribute('data-trail')) {
      var last = trail[trail.length - 1], prev = trail[trail.length - 2];
      if (prev && prev.path === path) trail.pop();
      else if (!last || last.path !== path) trail.push({});
      trail[trail.length - 1] = { path: path, search: location.search.replace(/([?&])msg=[^&]*&?/, '$1').replace(/[?&]$/, ''), title: (h1 ? h1.textContent : document.title).trim().slice(0, 40) };
      trail = trail.slice(-30);
      sessionStorage.setItem(KEY, JSON.stringify(trail));
    }
    var backLink = document.querySelector('[data-back]'), from = trail[trail.length - 2];
    if (backLink && from) {
      backLink.href = from.path + (from.search || '');
      backLink.querySelector('[data-back-to]').textContent = 'Back to ' + from.title;
    }
  } catch (_) { /* storage off: the link still goes one level up */ }
  // Homepage video: plays muted while on screen (unless the visitor prefers
  // less motion), pauses when scrolled away, and offers sound from the start.
  var video = document.querySelector('[data-home-video]');
  if (video) {
    var sound = document.querySelector('[data-video-sound]');
    var still = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    var userPaused = false;
    video.addEventListener('pause', function () { if (!video.dataset.auto) userPaused = true; delete video.dataset.auto; });
    if (!still && 'IntersectionObserver' in window) {
      new IntersectionObserver(function (entries) {
        entries.forEach(function (en) {
          if (en.isIntersecting && !userPaused) { var p = video.play(); if (p && p.catch) p.catch(function () {}); }
          else if (!en.isIntersecting && !video.paused) { video.dataset.auto = '1'; video.pause(); }
        });
      }, { threshold: 0.35 }).observe(video);
    }
    if (sound) {
      sound.hidden = false;
      var label = function () { sound.textContent = video.muted ? 'Turn sound on' : 'Mute'; };
      sound.addEventListener('click', function () {
        if (video.muted) { video.muted = false; video.loop = false; video.currentTime = 0; userPaused = false; video.play(); }
        else { video.muted = true; }
        label();
      });
      video.addEventListener('volumechange', label);
    }
  }
  // Background loops: decorative and silent. Big screens load the full file,
  // phones, tablets and data-saver visitors the light copy. They stay still
  // for visitors who prefer less motion, and anyone can pause them.
  document.querySelectorAll('[data-bg-video]').forEach(function (bg) {
    var hero = bg.closest('[data-hero-sync]') || bg.parentNode;
    var btn = hero.querySelector('[data-bg-pause]');
    var still = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    var conn = navigator.connection || {};
    var light = window.innerWidth < 1024 || conn.saveData || /(^|-)2g|3g/.test(conn.effectiveType || '');
    var src = (light ? bg.getAttribute('data-src-small') : bg.getAttribute('data-src-large')) || bg.getAttribute('data-src-small');
    if (!still && src) {
      bg.src = src;
      bg.addEventListener('error', function () {        // the big file failed: fall back to the light copy
        var small = bg.getAttribute('data-src-small');
        if (small && bg.src.indexOf(small) === -1) { bg.src = small; bg.play(); }
      }, { once: true });
      var p = bg.play(); if (p && p.catch) p.catch(function () {});
    }
    if (btn) {
      btn.hidden = false;
      var label = function () { btn.textContent = bg.paused ? 'Play background' : 'Pause background'; };
      btn.addEventListener('click', function () {
        if (!bg.src) bg.src = bg.getAttribute('data-src-small');
        if (bg.paused) { var q = bg.play(); if (q && q.catch) q.catch(function () {}); } else bg.pause();
        label();
      });
      bg.addEventListener('play', label); bg.addEventListener('pause', label); label();
    }
    if (hero.hasAttribute('data-hero-sync') && !still) heroSync(hero, bg);
  });

  // Hero text that follows the loop: the title rises in word by word as the
  // video starts, a marigold bar sweeps on every cut, the words lift a little
  // with the cut, and a light passes over them when it passes in the video.
  function heroSync(hero, video) {
    var title = hero.querySelector('[data-hero-words]');
    var bar = hero.querySelector('.hero-beat i');
    var nums = function (a) { return (hero.getAttribute(a) || '').split(',').map(Number).filter(function (n) { return n >= 0; }); };
    var beats = nums('data-beats'), glints = nums('data-glints');
    var words = [];
    if (title) {
      var text = title.textContent.trim();
      title.setAttribute('aria-label', text);
      title.textContent = '';
      text.split(/\s+/).forEach(function (w, i) {
        var o = document.createElement('span'); o.className = 'w'; o.setAttribute('aria-hidden', 'true');
        var n = document.createElement('span'); n.textContent = w; n.style.transitionDelay = (i * 0.06) + 's';
        o.appendChild(n); title.appendChild(o); title.appendChild(document.createTextNode(' '));
        words.push(n);
      });
    }
    hero.classList.add('hero-live');
    var started = false;
    var start = function () { if (started) return; started = true; requestAnimationFrame(function () { hero.classList.add('is-in'); }); };
    video.addEventListener('playing', start);
    setTimeout(start, 900);                      // never wait long for a slow video
    var settled = 0;                             // the intro transitions finish before the beat lifts take over
    setTimeout(function () { words.forEach(function (n) { n.style.transition = 'none'; }); settled = 1; }, 900 + 800 + words.length * 60);

    var ease = function (x) { return x < .5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2; };
    var clamp = function (x) { return Math.max(0, Math.min(1, x)); };
    var visible = true;
    if ('IntersectionObserver' in window) new IntersectionObserver(function (e) { visible = e[0].isIntersecting; }).observe(hero);

    function frame() {
      requestAnimationFrame(frame);
      if (!visible || !started) return;
      var t = video.currentTime || 0, len = video.duration || 24;
      // the bar: rests as a short dash, sweeps across on each cut
      var sweep = null;
      beats.forEach(function (b) { var d = t - b; if (d > -.35 && d < .35) sweep = d; });
      if (bar) {
        if (sweep === null) { bar.style.left = '0px'; bar.style.width = '56px'; bar.style.background = ''; }
        else {
          var W = bar.parentNode.clientWidth, k;
          if (sweep < 0) { k = ease(clamp((sweep + .35) / .35)); bar.style.left = '0px'; bar.style.width = (56 + k * (W - 56)) + 'px'; }
          else { k = ease(clamp(sweep / .35)); bar.style.left = (k * W) + 'px'; bar.style.width = ((1 - k) * W + 56 * k) + 'px'; }
          bar.style.background = 'linear-gradient(90deg, var(--pine) 0%, var(--pine) 70%, var(--marigold) 70%)';
        }
      }
      if (!settled || !words.length) return;
      // the lift: each word rises 6px and settles, left to right, right after a cut
      var lift = null;
      beats.forEach(function (b) { var d = t - b; if (d >= 0 && d < 1) lift = d; });
      // the light: a soft highlight passes over the words, left to right
      var light = null;
      glints.forEach(function (g) { var d = t - g; if (d >= 0 && d < 1.3) light = d / 1.3; });
      var first = words[0].getBoundingClientRect(), last = words[words.length - 1].getBoundingClientRect();
      var x0 = Math.min(first.left, last.left), x1 = Math.max(first.right, last.right) || x0 + 1;
      words.forEach(function (n, i) {
        var y = 0;
        if (lift !== null) { var u = clamp((lift - i * .035) / .5); y = -Math.sin(u * Math.PI) * 6; }
        n.style.transform = y ? 'translateY(' + y.toFixed(2) + 'px)' : '';
        var glow = 0;
        if (light !== null) {
          var r = n.getBoundingClientRect(), c = ((r.left + r.right) / 2 - x0) / (x1 - x0);
          glow = Math.max(0, 1 - Math.abs(c - (light * 1.4 - .2)) / .22);
        }
        n.style.color = glow ? 'rgb(255,' + Math.round(255 - 14 * glow) + ',' + Math.round(255 - 39 * glow) + ')' : '';
        n.style.textShadow = glow ? '0 0 ' + (18 * glow).toFixed(1) + 'px rgba(242,179,61,' + (.55 * glow).toFixed(2) + ')' : '';
      });
      if (t > len) return;
    }
    requestAnimationFrame(frame);
  }
  document.addEventListener('submit', function (e) {
    var msg = e.target.getAttribute && e.target.getAttribute('data-confirm');
    if (msg && !window.confirm(msg)) e.preventDefault();
  });
})();
