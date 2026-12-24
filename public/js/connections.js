// Connections page: filter the "Add a connector" list as you type.
(function () {
  var input = document.querySelector('[data-find]'); if (!input) return;
  document.querySelector('[data-find-wrap]').hidden = false;
  var none = document.querySelector('[data-find-none]');
  input.addEventListener('input', function () {
    var q = input.value.trim().toLowerCase(), any = false;
    document.querySelectorAll('[data-group]').forEach(function (g) {
      var shown = 0;
      g.querySelectorAll('[data-name]').forEach(function (li) { var on = li.getAttribute('data-name').indexOf(q) >= 0; li.hidden = !on; if (on) shown++; });
      g.hidden = !shown; if (shown) any = true;
    });
    none.hidden = any;
  });
})();
