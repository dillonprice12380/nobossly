// A channel's page: one pane at a time. The address keeps the pane (#leads), and
// a link to anything inside a pane (#manage-links) opens the pane it is in.
(function () {
  var nav = document.querySelector('[data-panes]'); if (!nav) return;
  var panes = [].slice.call(document.querySelectorAll('[data-pane]')), tabs = [].slice.call(nav.querySelectorAll('a'));
  function show(hash, scroll) {
    var id = String(hash || '').replace('#', ''), el = id && document.getElementById(id), pane = el && el.closest('[data-pane]');
    if (!pane) pane = document.getElementById(nav.getAttribute('data-first')) || panes[0];
    panes.forEach(function (p) { p.hidden = p !== pane; });
    tabs.forEach(function (t) { if (t.getAttribute('href') === '#' + pane.id) t.setAttribute('aria-current', 'true'); else t.removeAttribute('aria-current'); });
    if (scroll && el) (el === pane ? nav : el).scrollIntoView({ block: 'start' });
  }
  document.addEventListener('click', function (e) {
    var a = e.target.closest && e.target.closest('a[href^="#"]');
    var t = a && document.getElementById(a.getAttribute('href').slice(1));
    if (!t || !t.closest('[data-pane]')) return;
    e.preventDefault(); history.replaceState(null, '', a.getAttribute('href')); show(a.getAttribute('href'), tabs.indexOf(a) < 0);
  });
  window.addEventListener('hashchange', function () { show(location.hash, true); });
  // Changing the period stays on the same pane.
  var f = document.querySelector('[data-keep-hash] select');
  if (f) { f.removeAttribute('onchange'); f.addEventListener('change', function () { location.href = location.pathname + '?w=' + f.value + location.hash; }); }
  show(location.hash, !!location.hash);
})();

// Connected account: the network picked in the dropdown decides which
// connect button (and which saved accounts) show.
(function () {
  document.querySelectorAll('[data-net-picker]').forEach(function (box) {
    var sel = box.querySelector('[data-net-select]');
    if (!sel) return;
    var show = function () {
      box.querySelectorAll('[data-net]').forEach(function (p) { p.hidden = p.getAttribute('data-net') !== sel.value; });
    };
    sel.addEventListener('change', show);
    show();
  });
})();
