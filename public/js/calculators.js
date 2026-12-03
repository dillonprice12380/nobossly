// The free calculators (/calculators/:key). Everything runs in the browser;
// nothing typed is sent anywhere. The math is plain arithmetic, kept here
// and mirrored in test/proof.js.
(function () {
  var root = document.querySelector('[data-calc]');
  if (!root) return;
  var key = root.getAttribute('data-calc');
  var form = root.querySelector('form');
  var out = function (name) { return root.querySelector('[data-out="' + name + '"]'); };
  var num = function (name) {
    var el = form.elements[name];
    var v = el ? parseFloat(String(el.value).replace(/[$,%\s]/g, '')) : NaN;
    return isFinite(v) ? v : 0;
  };
  var money = function (n) {
    if (!isFinite(n)) return '-';
    return n.toLocaleString('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: Math.abs(n) >= 100 ? 0 : 2 });
  };
  var whole = function (n) { return isFinite(n) ? Math.ceil(n).toLocaleString('en-US') : '-'; };
  var lines = function (rows) {
    out('lines').innerHTML = rows.map(function (r) { return '<div><span>' + r[0] + '</span><strong>' + r[1] + '</strong></div>'; }).join('');
  };

  var CALC = {
    'quit-number': function () {
      var keep = 1 - Math.min(90, Math.max(0, num('tax'))) / 100;
      var need = (num('pay') + num('benefits')) / keep + num('costs');
      out('label').textContent = 'Your business needs to bring in about';
      out('big').textContent = money(need) + ' a month';
      out('sub').textContent = money(need * 12) + ' a year, before taxes and after business costs are covered.';
      lines([['Pay and benefits to replace', money(num('pay') + num('benefits'))], ['Set aside for taxes', money((num('pay') + num('benefits')) / keep - (num('pay') + num('benefits')))], ['Business costs', money(num('costs'))]]);
    },
    'freelance-rate': function () {
      var keep = 1 - Math.min(90, Math.max(0, num('tax'))) / 100;
      var gross = num('income') / keep + num('costs');
      var hours = num('hours') * Math.max(0, 52 - num('off'));
      out('label').textContent = 'Charge at least';
      out('big').textContent = hours > 0 ? money(gross / hours) + ' an hour' : '-';
      out('sub').textContent = 'To earn ' + money(num('income')) + ' a year after taxes and costs.';
      lines([['Billable hours a year', whole(hours)], ['Revenue needed a year', money(gross)], ['Day rate (8 billable hours)', hours > 0 ? money(gross / hours * 8) : '-']]);
    },
    'tax-set-aside': function () {
      var rate = Math.min(90, Math.max(0, num('tax'))) / 100;
      out('label').textContent = 'Put aside';
      out('big').textContent = money(num('amount') * rate);
      out('sub').textContent = 'from this payment, at ' + (rate * 100).toFixed(0) + '%.';
      lines([['Keep to spend', money(num('amount') * (1 - rate))], ['Set aside so far this year', money(num('ytd') * rate)], ['Each quarter, roughly', money(num('ytd') * rate / 4)]]);
    },
    'break-even': function () {
      var margin = num('price') - num('unit');
      var units = margin > 0 ? num('fixed') / margin : Infinity;
      out('label').textContent = 'You break even at';
      out('big').textContent = margin > 0 ? whole(units) + ' sales a month' : 'Price must be above cost';
      out('sub').textContent = margin > 0 ? 'About ' + whole(units / 4.33) + ' a week.' : '';
      lines([['Profit per sale', money(margin)], ['Revenue at break-even', margin > 0 ? money(Math.ceil(units) * num('price')) : '-'], ['Fixed costs', money(num('fixed'))]]);
    },
    'customer-cost': function () {
      var cost = num('cash') + num('hours') * num('rate');
      var cac = num('customers') > 0 ? cost / num('customers') : Infinity;
      var ltv = num('sale') * (num('margin') / 100) * num('freq') * num('years');
      out('label').textContent = 'Each customer cost you';
      out('big').textContent = isFinite(cac) ? money(cac) : '-';
      out('sub').textContent = 'and brings in about ' + money(ltv) + ' in profit over the time they stay.';
      lines([['Total cost, time included', money(cost)], ['Lifetime profit per customer', money(ltv)], ['Profit per customer after cost to win', isFinite(cac) ? money(ltv - cac) : '-'], ['Lifetime profit per dollar spent', isFinite(cac) && cac > 0 ? (ltv / cac).toFixed(1) : '-']]);
    }
  };
  var run = CALC[key];
  if (!run) return;
  form.addEventListener('input', run);
  run();
})();
