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
  // Background loops: decorative and silent. They stay still for visitors
  // who prefer less motion, and anyone can pause them.
  document.querySelectorAll('[data-bg-video]').forEach(function (bg) {
    var btn = bg.parentNode.querySelector('[data-bg-pause]');
    var still = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (still) { bg.removeAttribute('autoplay'); bg.pause(); }
    if (btn) {
      btn.hidden = false;
      var label = function () { btn.textContent = bg.paused ? 'Play background' : 'Pause background'; };
      btn.addEventListener('click', function () { if (bg.paused) { var p = bg.play(); if (p && p.catch) p.catch(function () {}); } else bg.pause(); label(); });
      bg.addEventListener('play', label); bg.addEventListener('pause', label); label();
    }
  });
  document.addEventListener('submit', function (e) {
    var msg = e.target.getAttribute && e.target.getAttribute('data-confirm');
    if (msg && !window.confirm(msg)) e.preventDefault();
  });
})();
