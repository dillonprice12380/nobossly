// Channels page: the period tabs on a connected Instagram card.
(function () {
  [].forEach.call(document.querySelectorAll('[data-ig-card]'), function (card) {
    var tabs = [].slice.call(card.querySelectorAll('[data-ig-tab]'));
    var show = function (key) {
      tabs.forEach(function (t) { t.setAttribute('aria-selected', t.getAttribute('data-ig-tab') === key ? 'true' : 'false'); });
      [].forEach.call(card.querySelectorAll('[data-ig-panel]'), function (p) { p.hidden = p.getAttribute('data-ig-panel') !== key; });
    };
    tabs.forEach(function (t, i) {
      t.addEventListener('click', function () { show(t.getAttribute('data-ig-tab')); });
      t.addEventListener('keydown', function (e) {
        if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
        var n = tabs[(i + (e.key === 'ArrowRight' ? 1 : tabs.length - 1)) % tabs.length]; n.focus(); show(n.getAttribute('data-ig-tab'));
      });
    });
  });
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
