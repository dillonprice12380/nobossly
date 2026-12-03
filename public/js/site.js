// The little bit of script the site needs: the mobile menu, closing open
// menus, copy buttons and confirm prompts. Everything works without it.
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
  document.addEventListener('submit', function (e) {
    var msg = e.target.getAttribute && e.target.getAttribute('data-confirm');
    if (msg && !window.confirm(msg)) e.preventDefault();
  });
})();
