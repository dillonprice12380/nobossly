// "How to Tell If Your Side Business Is Actually Working": feelings vs facts
// cards, the five numbers, the smoothing chart, the side business check, the
// survival bars and the twelve-month timeline.
(function () {
  var NB = window.NB; if (!NB) return;
  var esc = NB.esc, money = NB.money;

  // ------------------------------------------------------------ feelings and facts
  NB.widget('feel-fact', function (el) {
    var cards = [
      ['I’m always busy', 'Money left after costs, divided by the hours you worked.', null],
      ['People love it', 'How many of them paid, and how many paid twice.', null],
      ['That was a great month', 'The average of your last three full months.', null],
      ['Sales are picking up', 'This quarter against last quarter, after costs.', null],
      ['I could quit soon', 'Your quit-your-job number, worked out properly.', ['/calculators/quit-number', 'Work it out']]
    ];
    el.innerHTML = '<div class="bw-card"><p class="bw-h">Tap a feeling to see what to check</p><div class="ff" style="margin-top:1rem">' + cards.map(function (c, i) {
      return '<button type="button" class="ff-card" aria-pressed="false" data-i="' + i + '"><span class="ff-face ff-front"><q>' + esc(c[0]) + '</q><span>Tap to see the number</span></span>' +
        '<span class="ff-face ff-back"><span><b>Check instead</b>' + esc(c[1]) + '</span>' + (c[2] ? '<a href="' + c[2][0] + '">' + esc(c[2][1]) + '</a>' : '<span class="small muted">Tap to turn back</span>') + '</span></button>';
    }).join('') + '</div></div>';
    el.addEventListener('click', function (e) {
      if (e.target.closest('a')) return;
      var b = e.target.closest('.ff-card'); if (!b) return;
      var on = b.classList.toggle('flip'); b.setAttribute('aria-pressed', on ? 'true' : 'false');
    });
    // Turn the first card once, so people see that they move.
    if (!NB.still) NB.onView(el, function () { var f = el.querySelector('.ff-card'); setTimeout(function () { f.classList.add('flip'); setTimeout(function () { f.classList.remove('flip'); }, 1600); }, 600); }, .6);
  });

  // ------------------------------------------------------------ the five numbers strip
  NB.widget('five', function (el) {
    var I = {
      cash: '<path d="M3 7h18v10H3z M12 9.5a2.5 2.5 0 1 0 0 5a2.5 2.5 0 0 0 0-5z" fill="none" stroke="currentColor" stroke-width="1.8"/>',
      avg: '<path d="M3 17l5-6 4 3 5-7 4 4" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>',
      back: '<path d="M4 12a8 8 0 1 0 3-6.2M4 4v4h4" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/>',
      hour: '<circle cx="12" cy="12" r="8.5" fill="none" stroke="currentColor" stroke-width="1.8"/><path d="M12 7v5l3 2" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/>',
      cost: '<circle cx="9" cy="9" r="3.5" fill="none" stroke="currentColor" stroke-width="1.8"/><path d="M3 20c.8-3.6 3.2-5.5 6-5.5s5.2 1.9 6 5.5M17 6v8M14 10h6" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/>'
    };
    var items = [['cash', 'Money left after costs'], ['avg', 'Three-month average'], ['back', 'Customers who come back'], ['hour', 'What you earn per hour'], ['cost', 'What a customer costs']];
    el.innerHTML = '<div class="five">' + items.map(function (it, i) { return '<div style="--i:' + i + '"><svg viewBox="0 0 24 24">' + I[it[0]] + '</svg><b>' + (i + 1) + '</b><span>' + it[1] + '</span></div>'; }).join('') + '</div>';
    NB.onView(el, function () { el.querySelector('.five').classList.add('in'); }, .4);
  });

  // ------------------------------------------------------------ single months against the three-month average
  NB.widget('smooth', function (el) {
    var M = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    var v = [600, 450, 350, 630, 690, 350, 700, 880, 590, 840, 1210, 820];
    var avg = v.map(function (x, i) { return i < 2 ? null : (v[i] + v[i - 1] + v[i - 2]) / 3; });
    var W = 640, H = 240, pad = 28, max = 1300, bw = (W - pad * 2) / 12;
    var y = function (x) { return H - 26 - x / max * (H - 50); };
    var bars = v.map(function (x, i) {
      var cls = x === Math.max.apply(null, v) ? ' hi' : (x === Math.min.apply(null, v) ? ' lo' : '');
      return '<rect class="sm-bar' + cls + '" x="' + (pad + i * bw + bw * .18) + '" width="' + (bw * .64) + '" y="' + y(0) + '" height="0" rx="4" data-h="' + x + '"><title>' + M[i] + ': ' + money(x) + '</title></rect>' +
        '<text class="sm-lbl" x="' + (pad + i * bw + bw / 2) + '" y="' + (H - 8) + '" text-anchor="middle">' + M[i] + '</text>';
    }).join('');
    var path = avg.map(function (a, i) { return a == null ? null : (pad + i * bw + bw / 2) + ',' + y(a); }).filter(Boolean);
    el.innerHTML = '<div class="bw-card"><div class="sm-top"><p class="bw-h">A year of profit, one month at a time</p>' +
      '<label class="switch"><input type="checkbox" data-sm-toggle> <span>Show the three-month average</span></label></div>' +
      '<div class="sm-chart"><svg viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="Bar chart of monthly profit with an optional three-month average line">' + bars +
      '<polyline class="sm-avg" points="' + path.join(' ') + '" pathLength="100" stroke-dasharray="100" stroke-dashoffset="100"/></svg></div>' +
      '<p class="sm-read" aria-live="polite"></p><p class="bw-note">Example figures. November’s holiday rush looks like a breakthrough and June looks like a disaster. The average never falls once: it shows a business growing steadily.</p></div>';
    var rects = NB.$$('.sm-bar', el), line = el.querySelector('.sm-avg'), read = el.querySelector('.sm-read'), tog = el.querySelector('[data-sm-toggle]');
    function grow() { rects.forEach(function (r, i) { var h = +r.getAttribute('data-h'); setTimeout(function () { NB.tween(700, function (x) { r.setAttribute('y', y(h * x)); r.setAttribute('height', y(0) - y(h * x)); }); }, NB.still ? 0 : i * 60); }); }
    function show() {
      var on = tog.checked;
      line.style.strokeDashoffset = on ? 0 : 100;
      rects.forEach(function (r) { r.style.opacity = on ? .45 : 1; });
      read.innerHTML = on ? 'Averaged, the year climbs from about <b>' + money(avg[2]) + '</b> a month in March to <b>' + money(avg[11]) + '</b> in December. That’s the number to judge.' :
        'Month by month, profit swings between <b>' + money(Math.min.apply(null, v)) + '</b> and <b>' + money(Math.max.apply(null, v)) + '</b>. Read any one of them alone and you’ll either celebrate or despair.';
    }
    tog.addEventListener('change', show); show();
    NB.onView(el, function () { grow(); if (!NB.still) setTimeout(function () { if (!tog.checked) { tog.checked = true; show(); } }, 2400); }, .4);
  });

  // ------------------------------------------------------------ the side business check
  NB.widget('check', function (el) {
    var F = [
      ['rev', 'Average monthly sales', 'Before any costs, last three full months', 1800, true],
      ['cost', 'Average monthly costs', 'Fees, materials, software, ads, shipping', 650, true],
      ['hours', 'Hours a week on it', null, 10, false],
      ['floor', 'Lowest hourly rate you’d accept', 'From an employer, for the same hours', 20, true],
      ['back', 'Sales from returning or referred customers (%)', null, 25, false],
      ['months', 'Months of records you have', null, 4, false]
    ];
    el.innerHTML = '<div class="bw-card"><div class="ck"><div class="ck-in"><p class="bw-h">Your numbers</p>' +
      F.map(function (f) {
        return '<label>' + esc(f[1]) + (f[2] ? ' <span class="hint">' + esc(f[2]) + '</span>' : '') + '<span class="' + (f[4] ? 'money' : '') + '"><input type="number" inputmode="decimal" min="0" step="any" data-k="' + f[0] + '" value="' + f[3] + '"></span></label>';
      }).join('') + '</div>' +
      '<div class="ck-out" aria-live="polite"><div class="ck-verdict"><svg class="ck-dial" viewBox="0 0 80 80" aria-hidden="true"><circle class="trk" cx="40" cy="40" r="32"/><circle class="val" cx="40" cy="40" r="32" stroke-dasharray="201" stroke-dashoffset="201"/><text x="40" y="41">0/4</text></svg><p class="ck-word"></p></div><ul class="ck-list"></ul></div></div>' +
      '<p class="bw-note">Rough figures are fine. Nothing you type is sent anywhere or saved.</p></div>';
    var get = function (k) { var v = parseFloat(el.querySelector('[data-k="' + k + '"]').value); return isFinite(v) ? Math.max(0, v) : 0; };
    var dial = el.querySelector('.val'), dialTxt = el.querySelector('.ck-dial text'), word = el.querySelector('.ck-word'), list = el.querySelector('.ck-list');
    var last = '';
    function run() {
      var profit = get('rev') - get('cost'), hrs = get('hours') * 4.33, rate = hrs > 0 ? profit / hrs : 0, back = Math.min(100, get('back')), mo = get('months');
      var rows = [
        [profit > 0 ? 'ok' : 'no', 'Money left after costs', money(profit) + ' a month', profit > 0 ? 'The business pays for itself.' : 'It’s costing you money to keep.'],
        [rate >= get('floor') && profit > 0 ? 'ok' : (rate >= get('floor') / 2 && profit > 0 ? 'wait' : 'no'), 'What you earn per hour', (hrs > 0 ? money(rate) : '$0') + ' an hour', rate >= get('floor') ? 'At or above your floor of ' + money(get('floor')) + '.' : 'Below your floor of ' + money(get('floor')) + '.'],
        [back >= 20 ? 'ok' : (back >= 10 ? 'wait' : 'no'), 'Returning or referred', Math.round(back) + '% of sales', back >= 20 ? 'People come back or send friends.' : 'Few sales come back around yet.'],
        [mo >= 3 ? 'ok' : 'wait', 'Months of records', Math.round(mo) + (Math.round(mo) === 1 ? ' month' : ' months'), mo >= 6 ? 'Enough to see a trend.' : (mo >= 3 ? 'Enough for a first honest average.' : 'Too early to judge. Keep recording.')]
      ];
      var score = rows.filter(function (r) { return r[0] === 'ok'; }).length;
      var v = profit <= 0 ? ['Not working yet', 'The money in doesn’t cover the money out.'] : mo < 3 ? ['Too early to tell', 'Promising, but you need three full months of records.'] : score === 4 ? ['Working', 'Every sign points the same way. Keep the record going.'] : score >= 2 ? ['Promising, not proven', 'Profitable, with ' + (4 - score) + ' sign' + (4 - score === 1 ? '' : 's') + ' still to come good.'] : ['Not working yet', 'It pays, but not enough to count on.'];
      word.innerHTML = esc(v[0]) + '<small>' + esc(v[1]) + '</small>';
      dial.style.strokeDashoffset = 201 - 201 * score / 4;
      dial.style.stroke = score === 4 ? '#8fd6ba' : '#f2b33d';
      dialTxt.textContent = score + '/4';
      var html = rows.map(function (r) { return '<li class="' + r[0] + '"><span class="st" aria-hidden="true">' + (r[0] === 'ok' ? '✓' : r[0] === 'wait' ? '…' : '✕') + '</span><span>' + esc(r[1]) + '<small>' + esc(r[3]) + '</small></span><b>' + esc(r[2]) + '</b></li>'; }).join('');
      if (html !== last) {
        var old = NB.$$('li', list).map(function (li) { return li.className; });
        list.innerHTML = html; last = html;
        NB.$$('li', list).forEach(function (li, i) { if (old[i] && old[i] !== li.className && !NB.still) li.classList.add('bump'); });
      }
    }
    el.addEventListener('input', run); run();
  });

  // ------------------------------------------------------------ share of 2013 businesses still open
  NB.widget('survival', function (el) {
    var rows = [['Opened, 2013', 100], ['One year later', 79.6], ['Ten years later', 34.7]];
    el.innerHTML = '<div class="bw-card"><p class="bw-h">Business establishments that opened in March 2013, still operating</p><div class="sv" style="margin-top:1rem">' +
      rows.map(function (r, i) { return '<div class="sv-row" style="--i:' + i + '"><span>' + r[0] + '</span><span class="sv-track"><span class="sv-fill" data-w="' + r[1] + '"></span></span><span class="sv-num" data-n="' + r[1] + '">0%</span></div>'; }).join('') +
      '</div><p class="bw-note">Source: U.S. Bureau of Labor Statistics. The one-year figure is 100 minus the 20.4-point first-year drop. Counts establishments with employees.</p></div>';
    NB.onView(el, function () {
      NB.$$('.sv-fill', el).forEach(function (f) { f.style.width = f.getAttribute('data-w') + '%'; });
      NB.$$('.sv-num', el).forEach(function (n, i) { var to = +n.getAttribute('data-n'); setTimeout(function () { NB.tween(1200, function (x) { n.textContent = (to * x).toFixed(to % 1 ? 1 : 0) + '%'; }); }, NB.still ? 0 : i * 180); });
    }, .4);
  });

  // ------------------------------------------------------------ the first twelve months
  NB.widget('timeline', function (el) {
    var S = [
      ['Months 1 to 3', 'Write everything down', 'Record every sale, cost and hour. Too early to judge, so don’t.'],
      ['Month 3', 'Your first honest average', 'Three full months give you a number worth comparing.'],
      ['Month 6', 'A trend you can trust', 'Is the average rising? This is the point for larger decisions.'],
      ['Month 12', 'Compare like with like', 'Set each month beside the same month last year, so seasons stop fooling you.']
    ];
    el.innerHTML = '<div class="bw-card"><p class="bw-h">A fair first year</p><div class="tl"><span class="tl-rail" aria-hidden="true"><span></span></span><ol class="tl-steps" style="list-style:none;margin:0;padding:0">' +
      S.map(function (s, i) { return '<li class="tl-step" data-i="' + i + '"><span class="tl-mo">' + s[0] + '</span><span class="tl-node" aria-hidden="true"></span><span><strong>' + s[1] + '</strong><p>' + s[2] + '</p></span></li>'; }).join('') +
      '</ol></div></div>';
    var steps = NB.$$('.tl-step', el), rail = el.querySelector('.tl-rail span');
    function upd() {
      var r = el.getBoundingClientRect(), x = Math.max(0, Math.min(1, (innerHeight * .8 - r.top) / (r.height + innerHeight * .25)));
      if (NB.still) x = 1;
      rail.style.width = (x * 100) + '%'; rail.style.setProperty('--h', (x * 100) + '%');
      steps.forEach(function (s, i) { s.classList.toggle('on', x >= i / (steps.length - 1) * .92); });
    }
    addEventListener('scroll', upd, { passive: true }); upd();
  });
})();
