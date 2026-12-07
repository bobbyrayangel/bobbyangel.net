/* UI controller: file loading, column mapping, rendering of results. */
(function () {
  'use strict';
  var P = TA.csv, D = TA.detect, A = TA.analysis, C = TA.charts, fin = A.fin;

  var S = {
    trades: { table: null, name: '', map: null, how: null },
    ohlc: { table: null, name: '', map: null, how: null },
    opts: { currency: '$', dateOrder: 'auto', pointValue: 1, subtractFees: false },
    ohlcAssign: '',
    risk: { balance: null, riskPerTrade: null },
    res: null
  };

  // ---------- helpers ----------
  function $(s) { return document.querySelector(s); }
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function cur() { return esc(S.opts.currency); }
  function money(v, signed) {
    if (!fin(v)) return '–';
    var s = Math.abs(v).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    return (v < 0 ? '−' : (signed && v > 0 ? '+' : '')) + cur() + s;
  }
  function moneyShort(v) {
    if (!fin(v)) return '';
    var a = Math.abs(v), s;
    if (a >= 1e6) s = (a / 1e6).toFixed(a >= 1e7 ? 0 : 1) + 'M';
    else if (a >= 1e3) s = (a / 1e3).toFixed(a >= 1e4 ? 0 : 1).replace(/\.0$/, '') + 'k';
    else s = String(Math.round(a * 100) / 100);
    return (v < 0 ? '−' : '') + S.opts.currency + s;
  }
  function signCls(v) { return v > 0 ? 'pos-t' : v < 0 ? 'neg-t' : ''; }
  function moneyHtml(v, signed) { return '<span class="' + signCls(v) + '">' + money(v, signed) + '</span>'; }
  function price(v) {
    if (!fin(v)) return '–';
    var a = Math.abs(v), d = a >= 10 ? 2 : a >= 1 ? 3 : 5;
    return Number(v.toFixed(d)).toLocaleString('en-US', { maximumFractionDigits: d });
  }
  /** Price distance with a unit: "4.5 points", or "20 pips" for currency pairs like EURUSD. */
  function dist(v, symbol, ref, short) {
    if (!fin(v)) return '–';
    var k = A.symKey(symbol);
    if (/^[A-Z]{6}$/.test(k) && fin(ref) && ref < 1000) {
      var pip = ref > 20 ? 0.01 : 0.0001;
      return num(v / pip, 1) + ' pips';
    }
    return price(v) + (short ? ' pts' : ' points');
  }
  function pct(v, d) { return fin(v) ? (v * 100).toFixed(d == null ? 0 : d) + '%' : '–'; }
  function num(v, d) { return fin(v) ? Number(v.toFixed(d == null ? 2 : d)).toLocaleString('en-US') : '–'; }
  function rfmt(v, signed) { return fin(v) ? ((signed && v > 0 ? '+' : v < 0 ? '−' : '') + Math.abs(v).toFixed(2) + 'R') : '–'; }
  function pf(v) { return v === Infinity ? '∞' : fin(v) ? v.toFixed(2) : '–'; }
  function dur(ms) {
    if (!fin(ms)) return '–';
    var m = Math.round(ms / 60000);
    if (m < 1) return '<1m';
    if (m < 60) return m + 'm';
    var h = Math.floor(m / 60), mm = m % 60;
    if (h < 24) return h + 'h' + (mm ? ' ' + mm + 'm' : '');
    var d = Math.floor(h / 24), hh = h % 24;
    return d + 'd' + (hh ? ' ' + hh + 'h' : '');
  }
  function pad(n) { return (n < 10 ? '0' : '') + n; }
  function dt(ms) { if (!fin(ms)) return '–'; var d = new Date(ms); return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()) + ' ' + pad(d.getHours()) + ':' + pad(d.getMinutes()); }
  function dateLong(ms) { return new Date(ms).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }); }
  function hourLbl(h) { return pad(h) + ':00'; }
  var DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  function sideWord(s) { return s === 1 ? 'Long' : s === -1 ? 'Short' : '?'; }

  // ---------- file loading ----------
  function readFile(file, cb) {
    var r = new FileReader();
    r.onload = function () { cb(String(r.result)); };
    r.onerror = function () { cb(null); };
    r.readAsText(file);
  }

  function setStatus(kind, text, cls) {
    var el = $('#status-' + kind);
    el.textContent = text; el.className = 'status' + (cls ? ' ' + cls : '');
  }

  function loadText(kind, text, name) {
    if (text == null) { setStatus(kind, 'Could not read that file.', 'err'); return; }
    var table = P.parseTable(text);
    if (!table.headers.length || !table.rows.length) { setStatus(kind, name + ': no rows found. Is it a CSV file?', 'err'); return; }
    var det = kind === 'trades' ? D.detectTrades(table) : D.detectOhlc(table);
    S[kind] = { table: table, name: name, map: det.map, how: det.how };
    if (kind === 'trades') { S.risk = { balance: null, riskPerTrade: null }; S.ohlcAssign = ''; }
    setStatus(kind, name + ': ' + table.rows.length.toLocaleString('en-US') + ' rows, ' + table.headers.length + ' columns', 'ok');
    renderMapping(kind);
    analyze();
    if (kind === 'trades') $('#results').scrollIntoView && setTimeout(function () { if (!$('#results').hidden) $('#mapping').scrollIntoView({ behavior: 'smooth', block: 'start' }); }, 50);
  }

  function wireDrop(kind) {
    var zone = $('#drop-' + kind), input = $('#file-' + kind);
    input.addEventListener('change', function () { if (input.files[0]) { var f = input.files[0]; readFile(f, function (t) { loadText(kind, t, f.name); }); } input.value = ''; });
    ['dragenter', 'dragover'].forEach(function (ev) { zone.addEventListener(ev, function (e) { e.preventDefault(); zone.classList.add('over'); }); });
    ['dragleave', 'drop'].forEach(function (ev) { zone.addEventListener(ev, function (e) { e.preventDefault(); zone.classList.remove('over'); }); });
    zone.addEventListener('drop', function (e) {
      var f = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0];
      if (f) readFile(f, function (t) { loadText(kind, t, f.name); });
    });
  }

  // ---------- column mapping ----------
  function requirementsMet() {
    var m = S.trades.map;
    return m.pnl >= 0 || (m.entryPrice >= 0 && m.exitPrice >= 0 && (m.side >= 0 || m.sl >= 0 || m.tp >= 0));
  }

  function renderMapping(kind) {
    var st = S[kind], fields = kind === 'trades' ? D.TRADE_FIELDS : D.OHLC_FIELDS;
    var found = 0;
    $('#map-' + kind).innerHTML = fields.map(function (f) {
      var col = st.map[f.key], how = st.how[f.key];
      if (col >= 0) found++;
      var chip = col >= 0 ? (how === 'manual' ? '<span class="chip manual">your choice</span>' : '<span class="chip found">found</span>') : '<span class="chip missing">not found</span>';
      var opts = '<option value="-1">— not in my file —</option>' + st.table.headers.map(function (h, i) {
        return '<option value="' + i + '"' + (i === col ? ' selected' : '') + '>' + esc(h) + '</option>';
      }).join('');
      var sample = col >= 0 ? D.sampleValues(st.table, col, 3).map(esc).join(' · ') : '';
      return '<div class="map-item"><div class="top-line"><span>' + esc(f.label) + '</span>' + chip + '</div>' +
        '<select data-kind="' + kind + '" data-key="' + f.key + '" aria-label="Column for ' + esc(f.label) + '">' + opts + '</select>' +
        '<div class="sample">' + (sample ? 'e.g. ' + sample : '&nbsp;') + '</div></div>';
    }).join('');
    // preview
    var t = st.table, rows = t.rows.slice(0, 5);
    $('#preview-' + kind).innerHTML = '<thead><tr>' + t.headers.map(function (h) { return '<th>' + esc(h) + '</th>'; }).join('') + '</tr></thead><tbody>' +
      rows.map(function (r) { return '<tr>' + r.map(function (v) { return '<td>' + esc(v) + '</td>'; }).join('') + '</tr>'; }).join('') + '</tbody>';
    var sec = $(kind === 'trades' ? '#mapping' : '#mapping-ohlc');
    sec.hidden = false;
    var sumEl = $(kind === 'trades' ? '#mapping-summary' : '#mapping-ohlc-summary');
    var details = $(kind === 'trades' ? '#mapping-details' : '#mapping-ohlc-details');
    var ok = kind === 'trades' ? requirementsMet() : (st.map.time >= 0 && st.map.high >= 0 && st.map.low >= 0);
    if (ok) {
      sumEl.innerHTML = '<span class="chip found">' + found + ' of ' + fields.length + ' fields matched</span> Click to check or change.';
    } else {
      sumEl.innerHTML = '<span class="chip missing">needs your help</span> ' + (kind === 'trades'
        ? 'Pick the profit/loss column, or entry price + exit price + direction.'
        : 'Pick the time, high and low columns.');
      details.open = true;
    }
  }

  document.addEventListener('change', function (e) {
    var el = e.target;
    if (el.matches && el.matches('select[data-kind]')) {
      var kind = el.getAttribute('data-kind'), key = el.getAttribute('data-key');
      S[kind].map[key] = +el.value; S[kind].how[key] = 'manual';
      renderMapping(kind); analyze();
    }
  });

  function readOpts() {
    S.opts.currency = $('#opt-currency').value.replace(/[<>&"'`]/g, '').trim() || '';
    S.opts.dateOrder = $('#opt-date').value;
    var pv = parseFloat($('#opt-pv').value);
    S.opts.pointValue = pv > 0 ? pv : 1;
    S.opts.subtractFees = $('#opt-fees').checked;
  }
  ['#opt-currency', '#opt-date', '#opt-pv', '#opt-fees'].forEach(function (id) {
    $(id).addEventListener(id === '#opt-currency' ? 'input' : 'change', function () { analyze(); });
  });

  // ---------- analysis ----------
  function analyze() {
    if (!S.trades.table) return;
    readOpts();
    var built = A.buildTrades(S.trades.table, S.trades.map, S.opts);
    if (!built.trades.length) {
      $('#results').hidden = true;
      setStatus('trades', S.trades.name + ': no trades could be read. Check the column matches below.', 'err');
      $('#mapping-details').open = true;
      return;
    }
    var trades = built.trades;
    var stats = A.computeStats(trades), strat = A.strategy(trades), exc = null;
    if (S.ohlc.table && S.ohlc.map.time >= 0 && S.ohlc.map.high >= 0 && S.ohlc.map.low >= 0) {
      var bars = A.buildBars(S.ohlc.table, S.ohlc.map, S.opts);
      renderAssign(bars, strat);
      exc = A.excursions(trades, bars, { assignSymbol: S.ohlcAssign });
      exc.bars = bars;
    }
    S.res = { trades: trades, stats: stats, strat: strat, exc: exc, built: built };
    $('#results').hidden = false;
    renderNarrative(); renderKpis(); renderEquity(); renderHist(); renderProfile(); renderRisk(); renderMae(); renderTradeTable();
  }

  function renderAssign(bars, strat) {
    var wrap = $('#ohlc-assign-wrap'), sel = $('#ohlc-assign');
    if (bars.symbols.length === 1 && bars.symbols[0] === '*') {
      wrap.hidden = false;
      var syms = strat.symbols.map(function (s) { return s.symbol; });
      if (S.ohlcAssign === '' && syms.length > 1) S.ohlcAssign = syms[0];
      if (S.ohlcAssign && syms.indexOf(S.ohlcAssign) < 0) S.ohlcAssign = syms[0] || '';
      sel.innerHTML = (syms.length <= 1 ? '<option value="">All trades</option>' : '') + syms.map(function (s) {
        return '<option value="' + esc(s) + '"' + (s === S.ohlcAssign ? ' selected' : '') + '>' + esc(s) + ' trades</option>';
      }).join('');
    } else { wrap.hidden = true; }
  }
  $('#ohlc-assign').addEventListener('change', function (e) { S.ohlcAssign = e.target.value; analyze(); });

  // ---------- narrative ----------
  function renderNarrative() {
    var R = S.res, s = R.stats, st = R.strat, items = [];
    function add(html, cls) { items.push('<li' + (cls ? ' class="' + cls + '"' : '') + '>' + html + '</li>'); }

    var ov = 'You made <b>' + s.n + ' trades</b>';
    if (fin(st.first)) ov += ' between ' + dateLong(st.first) + ' and ' + dateLong(st.last);
    if (st.activeDays) ov += ', about <b>' + num(s.n / st.activeDays, 1) + ' per trading day</b>';
    ov += '. Net result: <b>' + moneyHtml(s.net, true) + '</b>.';
    add(ov);

    if (s.wins && s.losses) {
      var t = 'You win <b>' + pct(s.winRate) + '</b> of your trades. Your average win (' + money(s.avgWin) + ') is <b>' + num(s.payoff, 2) + '×</b> your average loss (' + money(-s.avgLoss) + '), so you only need to win <b>' + pct(s.breakEvenWinRate) + '</b> of trades to break even';
      t += s.winRate > s.breakEvenWinRate ? '. You are above that, which is why the strategy makes money.' : '. You are below that, which is why the strategy loses money.';
      add(t, s.winRate > s.breakEvenWinRate ? 'good' : 'warn');
      add('Profit factor <b>' + pf(s.pf) + '</b>: for every ' + money(1) + ' you lose, you make ' + money(fin(s.pf) ? s.pf : 0) + '. ' +
        (s.pf >= 1.5 ? 'That is a solid edge.' : s.pf >= 1.1 ? 'That is a modest edge; small changes in costs or execution matter.' : s.pf >= 1 ? 'That is roughly break-even.' : 'Below 1 means losses outweigh profits.'));
    } else if (s.wins && !s.losses) add('Every trade was a winner (' + s.n + ' trades). With no losses yet, ratios like profit factor can\'t be measured reliably.', 'warn');
    else if (!s.wins) add('None of these trades were profitable.', 'warn');

    if (st.sideKnown) {
      var lp = st.long.n / st.sideKnown, d;
      if (lp >= 0.65) d = 'You mostly trade <b>long</b> (' + pct(lp) + ' of trades).';
      else if (lp <= 0.35) d = 'You mostly trade <b>short</b> (' + pct(1 - lp) + ' of trades).';
      else d = 'You trade <b>both directions</b> fairly evenly (' + pct(lp) + ' long, ' + pct(1 - lp) + ' short).';
      if (st.long.n && st.short.n) d += ' Longs made ' + moneyHtml(st.long.net, true) + ' (win rate ' + pct(st.long.winRate) + '); shorts made ' + moneyHtml(st.short.net, true) + ' (win rate ' + pct(st.short.winRate) + ').';
      add(d);
    }

    var syms = st.symbols.filter(function (x) { return x.symbol !== '(none)'; });
    if (syms.length === 1) add('All trades are in <b>' + esc(syms[0].symbol) + '</b>.');
    else if (syms.length > 1) {
      var top = syms.slice(0, 3).map(function (x) { return '<b>' + esc(x.symbol) + '</b> (' + pct(x.share) + ')'; });
      add('You trade ' + syms.length + ' instruments. Most trades are in ' + top.join(', ') + (syms.length > 3 ? ' and others' : '') + '.');
    }

    var withSL = st.symbols.filter(function (x) { return x.slCount >= 3; }).slice(0, 2);
    if (withSL.length) {
      withSL.forEach(function (x) {
        var t = 'On <b>' + esc(x.symbol) + '</b> you usually risk about <b>' + dist(x.medSL, x.symbol, x.medEntry) + '</b> (entry to stop loss' + (fin(x.medEntry) ? ', ≈' + pct(x.medSL / x.medEntry, 2) + ' of price' : '') + ')';
        if (x.tpCount >= 3) t += ' and aim for about <b>' + dist(x.medTP, x.symbol, x.medEntry) + '</b>, a planned reward-to-risk of <b>' + num(x.medRR, 1) + ' : 1</b>';
        t += '.';
        if (fin(x.avgR)) t += ' On average a trade there returned <b>' + rfmt(x.avgR, true) + '</b>.';
        add(t);
      });
    } else if (s.losses) {
      add('Your file has no usable stop-loss prices, so risk is judged from results: the average losing trade costs <b>' + money(-s.avgLoss) + '</b> and the average winner makes <b>' + money(s.avgWin) + '</b>.' +
        (syms[0] && fin(syms[0].medPoints) ? ' A typical ' + esc(syms[0].symbol) + ' trade moves about ' + dist(syms[0].medPoints, syms[0].symbol, syms[0].medEntry) + ' from entry to exit.' : ''));
    }

    var ex = { 'Stop loss': 0, 'Take profit': 0, 'Other / manual': 0 }, known = 0;
    R.trades.forEach(function (t) { if (t.exitReason) { ex[t.exitReason]++; known++; } });
    if (known >= 5) {
      add('<b>' + pct(ex['Take profit'] / known) + '</b> of trades hit the profit target, <b>' + pct(ex['Stop loss'] / known) + '</b> were stopped out and <b>' + pct(ex['Other / manual'] / known) + '</b> were closed some other way (by hand, at a time limit or a moved stop).');
    }

    if (st.peakWindow && st.timedCount >= 5) {
      var w = st.peakWindow, tt = 'Most of your entries are between <b>' + hourLbl(w.start) + ' and ' + hourLbl(w.end) + '</b> (' + pct(w.share) + ' of trades).';
      var hrs = st.hours.filter(function (h) { return h.n >= 3; });
      if (hrs.length >= 2) {
        var best = hrs.slice().sort(function (a, b) { return b.net - a.net; })[0], worst = hrs.slice().sort(function (a, b) { return a.net - b.net; })[0];
        if (best.net > 0) tt += ' Your best hour is <b>' + hourLbl(best.hour) + '</b> (' + moneyHtml(best.net, true) + ' over ' + best.n + ' trades)';
        if (worst.net < 0) tt += (best.net > 0 ? ', your weakest is ' : ' Your weakest hour is ') + '<b>' + hourLbl(worst.hour) + '</b> (' + moneyHtml(worst.net, true) + ' over ' + worst.n + ' trades)';
        if (best.net > 0 || worst.net < 0) tt += '.';
      }
      add(tt);
    }
    var days = st.days.filter(function (d) { return d.n >= 3; });
    if (days.length >= 2) {
      var busiest = days.slice().sort(function (a, b) { return b.n - a.n; })[0];
      var bestD = days.slice().sort(function (a, b) { return b.net - a.net; })[0], worstD = days.slice().sort(function (a, b) { return a.net - b.net; })[0];
      var dd = 'Your busiest day is <b>' + DAYS[busiest.day] + '</b>.';
      if (bestD.net > 0) dd += ' ' + DAYS[bestD.day] + 's are your best (' + moneyHtml(bestD.net, true) + ')';
      if (worstD.net < 0 && worstD !== bestD) dd += (bestD.net > 0 ? ', ' : ' ') + DAYS[worstD.day] + 's your weakest (' + moneyHtml(worstD.net, true) + ')';
      if (bestD.net > 0 || worstD.net < 0) dd += '.';
      add(dd);
    }

    if (fin(st.holdAll)) {
      var hd = 'A typical trade lasts <b>' + dur(st.holdAll) + '</b>';
      if (fin(st.holdWin) && fin(st.holdLoss)) {
        hd += ' (winners ' + dur(st.holdWin) + ', losers ' + dur(st.holdLoss) + ').';
        if (st.holdLoss > st.holdWin * 1.25) { hd += ' You keep losing trades open longer than winners, a common sign of hoping losers come back.'; add(hd, 'warn'); }
        else if (st.holdWin > st.holdLoss * 1.25) { hd += ' You cut losers faster than you close winners, which is good discipline.'; add(hd, 'good'); }
        else add(hd);
      } else add(hd + '.');
    }
    if (S.trades.map.qty >= 0 && fin(st.medQty)) add('Your usual position size is <b>' + num(st.medQty, 2) + '</b> (contracts / shares / lots).');
    if (s.losses) add('Your longest losing streak was <b>' + s.maxConsecLosses + ' trades in a row</b>, and the deepest drawdown was <b>' + moneyHtml(s.maxDrawdown) + '</b> (after trade #' + (s.maxDrawdownAt + 1) + ').');

    $('#narrative').innerHTML = items.join('');

    var b = R.built, notes = ['Read ' + s.n + ' trades from ' + esc(S.trades.name) + '.'];
    if (b.skipped) notes.push(b.skipped + ' row(s) skipped (no profit/loss could be read, or balance/deposit rows).');
    if (b.inferredSide) notes.push('Direction was worked out from prices for ' + b.inferredSide + ' trade(s).');
    if (b.computedPnl) notes.push('Profit/loss was calculated from entry/exit prices for ' + b.computedPnl + ' trade(s) using a point value of ' + S.opts.pointValue + '.');
    notes.push('Stop/target distances are in price units ("points"), or pips for currency pairs.');
    $('#data-notes').innerHTML = notes.join(' ');
  }

  // ---------- KPI tiles ----------
  function renderKpis() {
    var s = S.res.stats;
    function tile(label, value, sub, hero) {
      return '<div class="kpi' + (hero ? ' hero' : '') + '"><div class="label">' + label + '</div><div class="value">' + value + '</div>' + (sub ? '<div class="sub">' + sub + '</div>' : '') + '</div>';
    }
    $('#kpis').innerHTML = [
      tile('Net profit / loss', moneyHtml(s.net, true), s.n + ' trades', true),
      tile('Profit factor', pf(s.pf), 'gross profit ÷ gross loss', true),
      tile('Win rate', pct(s.winRate, 1), s.wins + ' wins · ' + s.losses + ' losses' + (s.breakeven ? ' · ' + s.breakeven + ' flat' : ''), true),
      tile('Number of trades', s.n.toLocaleString('en-US')),
      tile('Gross profit', moneyHtml(s.grossProfit), 'sum of all winners'),
      tile('Gross loss', moneyHtml(s.grossLoss), 'sum of all losers'),
      tile('Average win', moneyHtml(s.avgWin)),
      tile('Average loss', moneyHtml(s.avgLoss)),
      tile('Payoff ratio', fin(s.payoff) ? num(s.payoff, 2) + '×' : '–', 'avg win ÷ avg loss'),
      tile('Expectancy', moneyHtml(s.expectancy, true), 'average result per trade'),
      tile('Break-even win rate', pct(s.breakEvenWinRate, 1), 'needed with your payoff ratio'),
      tile('Max drawdown', moneyHtml(s.maxDrawdown), 'deepest fall from a peak'),
      tile('Largest win', moneyHtml(s.largestWin)),
      tile('Largest loss', moneyHtml(s.largestLoss)),
      tile('Longest streaks', s.maxConsecWins + ' W / ' + s.maxConsecLosses + ' L', 'consecutive wins / losses'),
      tile('Average R per trade', s.rCount ? rfmt(s.avgR, true) : '–', s.rCount ? 'from ' + s.rCount + ' trades with a stop' : 'needs stop-loss prices')
    ].join('');
  }

  // ---------- charts ----------
  function tradeTip(t, extra) {
    return '<b>Trade #' + t.n + '</b> · ' + esc(t.symbol) + ' ' + sideWord(t.side).toLowerCase() + '<br>' +
      (fin(t.exitTime) ? dt(t.exitTime) + '<br>' : '') + 'Result: ' + moneyHtml(t.pnl, true) + (extra ? '<br>' + extra : '');
  }

  function renderEquity() {
    var R = S.res, s = R.stats, tr = R.trades;
    var pts = [[0, 0]].concat(s.equity.map(function (e, i) { return [i + 1, e]; }));
    C.line($('#chart-equity'), {
      series: [{ points: pts, color: 's1', width: 2 }],
      xMin: 0, xMax: tr.length, xFmt: function (v) { return String(Math.round(v)); }, xLabel: 'Trade number',
      yFmt: moneyShort,
      tooltip: function (i) { if (i === 0) return '<b>Start</b>'; var t = tr[i - 1]; return tradeTip(t, 'Running total: <b>' + money(s.equity[i - 1], true) + '</b>'); }
    });
    var dd = [[0, 0]].concat(s.drawdown.map(function (e, i) { return [i + 1, e]; }));
    C.line($('#chart-dd'), {
      series: [{ points: dd, color: 'neg', width: 1.5, fill: true, fillAlpha: 0.22 }],
      xMin: 0, xMax: tr.length, xFmt: function (v) { return String(Math.round(v)); },
      yFmt: moneyShort, yTicks: 3,
      tooltip: function (i) { return i === 0 ? '<b>Start</b>' : '<b>After trade #' + i + '</b><br>Below previous peak: ' + moneyHtml(s.drawdown[i - 1]); }
    });
  }

  function histogram(values, preferredWidth) {
    var min = Math.min.apply(null, values), max = Math.max.apply(null, values);
    var k = Math.min(30, Math.max(8, Math.ceil(Math.sqrt(values.length) * 1.6)));
    var width = preferredWidth || C.niceStep((max - min) || 1, k);
    var start = Math.floor(min / width) * width, n = Math.max(1, Math.ceil((max - start) / width + 1e-9));
    if (start + n * width <= max) n++;
    var bins = [];
    for (var i = 0; i < n; i++) bins.push({ lo: start + i * width, hi: start + (i + 1) * width, n: 0 });
    values.forEach(function (v) { var j = Math.min(n - 1, Math.floor((v - start) / width + 1e-9)); bins[j].n++; });
    return bins;
  }

  function renderHist() {
    var tr = S.res.trades;
    var bins = histogram(tr.map(function (t) { return t.pnl; }));
    C.bars($('#chart-hist'), {
      labels: bins.map(function (b) { return moneyShort(b.lo); }), values: bins.map(function (b) { return b.n; }),
      color: function (v, i) { return bins[i].lo + bins[i].hi > 0 ? 'pos' : 'neg'; },
      yFmt: function (v) { return String(Math.round(v)); }, yLabel: 'Trades', xLabel: 'Profit / loss per trade',
      tooltip: function (i) { var b = bins[i]; return '<b>' + money(b.lo) + ' to ' + money(b.hi) + '</b><br>' + b.n + ' trade' + (b.n === 1 ? '' : 's'); }
    });
    var rs = tr.map(function (t) { return t.R; }).filter(fin);
    $('#r-hist-wrap').hidden = rs.length < 5;
    if (rs.length >= 5) {
      var rb = histogram(rs, 0.5);
      C.bars($('#chart-rhist'), {
        labels: rb.map(function (b) { return (b.lo > 0 ? '+' : '') + b.lo + 'R'; }), values: rb.map(function (b) { return b.n; }),
        color: function (v, i) { return rb[i].lo + rb[i].hi > 0 ? 'pos' : 'neg'; },
        yFmt: function (v) { return String(Math.round(v)); }, yLabel: 'Trades',
        tooltip: function (i) { var b = rb[i]; return '<b>' + rfmt(b.lo, true) + ' to ' + rfmt(b.hi, true) + '</b><br>' + b.n + ' trade' + (b.n === 1 ? '' : 's'); }
      });
    }
  }

  // ---------- strategy profile ----------
  function renderProfile() {
    var st = S.res.strat;
    var head = '<thead><tr><th>Instrument</th><th class="num">Trades</th><th class="num">Win rate</th><th class="num">Net P&amp;L</th><th class="num">Profit factor</th>' +
      '<th class="num">Typical stop</th><th class="num">Typical target</th><th class="num">Planned R:R</th><th class="num">Avg result</th><th>Exits (target / stop / other)</th><th class="num">Typical size</th><th class="num">% long</th></tr></thead>';
    $('#tbl-symbols').innerHTML = head + '<tbody>' + st.symbols.map(function (x) {
      var ex = x.exitsKnown ? pct(x.exits['Take profit'] / x.exitsKnown) + ' / ' + pct(x.exits['Stop loss'] / x.exitsKnown) + ' / ' + pct(x.exits['Other / manual'] / x.exitsKnown) : '–';
      return '<tr><td>' + esc(x.symbol) + '</td><td class="num">' + x.n + '</td><td class="num">' + pct(x.winRate) + '</td><td class="num">' + moneyHtml(x.net, true) + '</td><td class="num">' + pf(x.pf) + '</td>' +
        '<td class="num">' + dist(x.medSL, x.symbol, x.medEntry, true) + '</td><td class="num">' + dist(x.medTP, x.symbol, x.medEntry, true) + '</td><td class="num">' + (fin(x.medRR) ? num(x.medRR, 1) + ' : 1' : '–') + '</td>' +
        '<td class="num">' + rfmt(x.avgR, true) + '</td><td>' + ex + '</td><td class="num">' + num(x.medQty, 2) + '</td><td class="num">' + pct(x.longShare) + '</td></tr>';
    }).join('') + '</tbody>';

    function sideRow(name, g) {
      return '<tr><td>' + name + '</td><td class="num">' + g.n + '</td><td class="num">' + pct(g.winRate) + '</td><td class="num">' + moneyHtml(g.net, true) + '</td><td class="num">' + pf(g.pf) + '</td><td class="num">' + moneyHtml(g.avgWin) + '</td><td class="num">' + moneyHtml(g.avgLoss) + '</td></tr>';
    }
    $('#tbl-sides').innerHTML = '<thead><tr><th>Direction</th><th class="num">Trades</th><th class="num">Win rate</th><th class="num">Net P&amp;L</th><th class="num">Profit factor</th><th class="num">Avg win</th><th class="num">Avg loss</th></tr></thead><tbody>' +
      (st.long.n ? sideRow('Long', st.long) : '') + (st.short.n ? sideRow('Short', st.short) : '') +
      (S.res.trades.length - st.sideKnown ? '<tr><td colspan="7" class="muted">' + (S.res.trades.length - st.sideKnown) + ' trade(s) with unknown direction</td></tr>' : '') + '</tbody>';

    $('#timing-charts').hidden = !st.timedCount;
    if (!st.timedCount) return;
    var hourBox = $('#chart-hour').parentNode;
    hourBox.hidden = !st.hasTimeOfDay;
    if (st.hasTimeOfDay) {
      var used = st.hours.filter(function (h) { return h.n; });
      var lo = used[0].hour, hi = used[used.length - 1].hour, hrs = st.hours.slice(lo, hi + 1);
      C.bars($('#chart-hour'), {
        labels: hrs.map(function (h) { return pad(h.hour); }), values: hrs.map(function (h) { return h.net; }),
        color: function (v) { return v >= 0 ? 'pos' : 'neg'; }, yFmt: moneyShort, xLabel: 'Hour of entry',
        tooltip: function (i) { var h = hrs[i]; return h.n ? '<b>' + hourLbl(h.hour) + '–' + pad(h.hour) + ':59</b><br>' + h.n + ' trades · win rate ' + pct(h.winRate) + '<br>Net: ' + moneyHtml(h.net, true) : '<b>' + hourLbl(h.hour) + '</b><br>No trades'; }
      });
    }
    var order = [1, 2, 3, 4, 5, 6, 0].filter(function (d) { return d >= 1 && d <= 5 || st.days[d].n; });
    var ds = order.map(function (d) { return st.days[d]; });
    C.bars($('#chart-dow'), {
      labels: ds.map(function (d) { return DAYS[d.day].slice(0, 3); }), values: ds.map(function (d) { return d.net; }),
      color: function (v) { return v >= 0 ? 'pos' : 'neg'; }, yFmt: moneyShort, labelEvery: 1, xLabel: 'Day of entry',
      tooltip: function (i) { var d = ds[i]; return '<b>' + DAYS[d.day] + '</b><br>' + d.n + ' trades' + (d.n ? ' · win rate ' + pct(d.winRate) + '<br>Net: ' + moneyHtml(d.net, true) : ''); }
    });
  }

  // ---------- risk of ruin ----------
  function niceRound(x) { if (!(x > 0)) return 10000; var m = Math.pow(10, Math.floor(Math.log10(x))); return Math.round(x / m * 2) / 2 * m; }

  function renderRisk() {
    var R = S.res, s = R.stats, out = $('#ror-out');
    if (!s.losses) {
      out.innerHTML = '<p class="placeholder">Risk of ruin needs at least one losing trade to measure how big losses are.</p>';
      $('#chart-ror').hidden = true; return;
    }
    $('#chart-ror').hidden = false;
    var avgLoss = -s.avgLoss;
    var balEl = $('#ror-balance'), riskEl = $('#ror-risk');
    if (S.risk.balance == null) { balEl.value = niceRound(avgLoss * 100); }
    if (S.risk.riskPerTrade == null) { riskEl.value = Math.round(avgLoss * 100) / 100; }
    var bal = parseFloat(balEl.value), risk = parseFloat(riskEl.value), lvl = parseFloat($('#ror-level').value);
    var H = Math.min(5000, Math.max(10, parseInt($('#ror-horizon').value, 10) || 500));
    if (!(bal > 0)) { out.innerHTML = '<p class="placeholder">Enter your account size to estimate risk of ruin.</p>'; return; }
    var rr = A.riskOfRuin(R.trades, { balance: bal, ruinPct: lvl, horizon: H, riskPerTrade: risk > 0 ? risk : avgLoss, sims: H > 1000 ? 2000 : 5000 });
    var mcCls = rr.ruinP >= 0.2 ? 'neg-t' : rr.ruinP >= 0.05 ? '' : 'pos-t';
    var html = '<div class="callouts">' +
      '<div class="callout"><span class="big ' + mcCls + '">' + pct(rr.ruinP, 1) + '</span>chance of losing ' + pct(lvl) + ' of the account at some point in the next ' + H.toLocaleString('en-US') + ' trades (simulation)</div>' +
      '<div class="callout"><span class="big">' + (rr.analytic < 0.0005 ? '<0.1%' : pct(rr.analytic, 1)) + '</span>long-run estimate if you kept trading forever (formula: e<sup>−2·μ·D/σ²</sup>)</div>' +
      '<div class="callout"><span class="big">' + pct(rr.riskPctOfBalance, 2) + '</span>of the account risked per trade (' + money(rr.riskPerTrade) + ', the size of an average loss' + (Math.abs(rr.scale - 1) > 0.005 ? ', results scaled ×' + num(rr.scale, 2) : '') + ')</div>' +
      '<div class="callout"><span class="big">' + money(rr.finalP50) + '</span>typical (median) account after ' + H.toLocaleString('en-US') + ' trades. Unlucky 5%: ' + money(rr.finalP5) + ', lucky 5%: ' + money(rr.finalP95) + '</div>' +
      '</div>';
    if (!(rr.mu > 0)) html += '<p class="placeholder">⚠ On average these trades lose money, so if nothing changes the account will eventually be wiped out. Risk of ruin is effectively 100% in the long run.</p>';
    html += '<div class="table-scroll"><table class="data ror-table"><thead><tr><th>Account falls by at least…</th>' + rr.levels.map(function (l) { return '<th class="num">' + pct(l.level) + '</th>'; }).join('') +
      '</tr></thead><tbody><tr><td>Chance within ' + H.toLocaleString('en-US') + ' trades</td>' + rr.levels.map(function (l) { return '<td class="num">' + pct(l.p, 1) + '</td>'; }).join('') + '</tr></tbody></table></div>' +
      '<p class="muted small">Based on ' + rr.sims.toLocaleString('en-US') + ' simulated futures, each drawing ' + H.toLocaleString('en-US') + ' trades at random from your ' + R.trades.length + ' real ones (fixed position size, no compounding). Account size defaults to 100× your average loss (about 1% risk per trade); enter your real account size. The chart shows 40 of the simulated futures; the red dashed line is the ruin level.</p>';
    out.innerHTML = html;
    var series = rr.paths.map(function (p) { return { points: p.map(function (v, i) { return [i * rr.stride, v]; }), color: 's1', width: 1, alpha: 0.3 }; });
    C.line($('#chart-ror'), {
      series: series, includeZero: false, xMin: 0, xMax: H, xFmt: function (v) { return String(Math.round(v)); }, xLabel: 'Future trade number',
      yFmt: moneyShort, hlines: [{ y: bal * (1 - lvl), color: 'ruin', label: 'ruin: −' + pct(lvl) }, { y: bal, color: 'axis', dash: [2, 3], label: 'start' }]
    });
  }
  ['#ror-balance', '#ror-risk'].forEach(function (id) {
    $(id).addEventListener('change', function () { S.risk[id === '#ror-balance' ? 'balance' : 'riskPerTrade'] = parseFloat($(id).value); if (S.res) renderRisk(); });
  });
  ['#ror-level', '#ror-horizon'].forEach(function (id) { $(id).addEventListener('change', function () { if (S.res) renderRisk(); }); });

  // ---------- MAE / MFE ----------
  function renderMae() {
    var R = S.res, e = R.exc, out = $('#mae-out'), charts = $('#mae-charts');
    charts.hidden = true;
    if (!S.ohlc.table) {
      out.innerHTML = '<div class="placeholder"><b>Add price data to unlock this section.</b> Upload an OHLC file in step 2 (time, open, high, low, close) that covers the dates and instruments you traded. ' +
        'Exports from TradingView, MetaTrader, NinjaTrader or your data vendor all work; 1- to 15-minute bars give the most accurate results. Want to see it first? Click <i>Try sample prices</i> (it matches the sample trades).</div>';
      return;
    }
    if (!e) { out.innerHTML = '<div class="placeholder">The price file is missing a time, high or low column. Pick them under "Columns we found in your price file".</div>'; return; }
    var bars = e.bars, symList = bars.symbols.filter(function (k) { return k !== '*'; });
    var barMin = Math.round(A.median(bars.symbols.map(function (k) { return bars.info[k].barMs; })) / 60000);
    if (!e.covered) {
      var why = [];
      if (e.noSeries) why.push(e.noSeries + ' trade(s) are for instruments not in the price file' + (symList.length ? ' (price file has: ' + symList.map(esc).join(', ') + ')' : ''));
      if (e.noBars) why.push(e.noBars + ' trade(s) fall outside the time range of the price data');
      if (e.noPrice) why.push(e.noPrice + ' trade(s) have no entry price, time or direction');
      out.innerHTML = '<div class="placeholder">None of your trades could be matched to the price data. ' + why.join('; ') + '. Check that both files use the same time zone and symbol names.</div>';
      return;
    }
    var u = e.unit, f = function (v) { return u === 'R' ? num(v, 2) + 'R' : price(v) + ' pts'; };
    var c = [];
    c.push('<div class="callout"><span class="big">' + e.covered + ' / ' + e.total + '</span>trades matched to price data (' + bars.count.toLocaleString('en-US') + ' bars, ~' + barMin + ' min each)</div>');
    if (fin(e.winMaeMed)) c.push('<div class="callout"><span class="big">' + f(e.winMaeMed) + '</span>how far a typical <b>winning</b> trade went against you first. 90% of winners stayed within ' + f(e.winMaeP90) + '.</div>');
    if (fin(e.beyondWinRate) && e.beyondCount >= 3) c.push('<div class="callout"><span class="big">' + pct(e.beyondWinRate) + '</span>win rate of the ' + e.beyondCount + ' trades that went more than ' + f(e.winMaeP90) + ' against you. Once a trade goes that far, it rarely recovers.</div>');
    if (fin(e.lossMfeMed)) c.push('<div class="callout"><span class="big">' + f(e.lossMfeMed) + '</span>how far a typical <b>losing</b> trade was in your favor before it turned' + (fin(e.losersReached1R) ? '. ' + pct(e.losersReached1R) + ' of losers were at least +1R up at some point' : '') + '.</div>');
    if (fin(e.captured)) c.push('<div class="callout"><span class="big">' + pct(e.captured) + '</span>of the best available move that you kept, on average, on winning trades (exit efficiency).</div>');
    var notes = [];
    if (!e.useR) notes.push('Shown in price points for ' + esc(e.symbol) + ' because stop-loss prices are missing; add a stop-loss column to compare in R across instruments.');
    if (e.noSeries) notes.push(e.noSeries + ' trade(s) had no matching instrument in the price file.');
    if (e.noBars) notes.push(e.noBars + ' trade(s) fell outside the price data dates.');
    notes.push('Accuracy depends on bar size: the bar you entered in is counted from its start (can overstate slightly), and for the bar you exited in only your exit price is used.');
    out.innerHTML = '<div class="callouts">' + c.join('') + '</div><p class="muted small">' + notes.join(' ') + '</p>';

    charts.hidden = false;
    var pool = R.trades.filter(function (t) { return u === 'R' ? fin(t.maeR) : (fin(t.mae) && t.symbol === e.symbol); });
    var yOf = function (t) { return u === 'R' ? t.R : t.pnl; };
    var yLab = u === 'R' ? 'Result (R)' : 'Result (' + S.opts.currency + ')';
    var yFmt = u === 'R' ? function (v) { return num(v, 1) + 'R'; } : moneyShort;
    var xFmt = u === 'R' ? function (v) { return num(v, 1) + 'R'; } : function (v) { return price(v); };
    function pts(key) {
      return pool.filter(function (t) { return fin(yOf(t)); }).map(function (t) {
        var x = u === 'R' ? t[key + 'R'] : t[key];
        return { x: x, y: yOf(t), color: t.pnl >= 0 ? 'pos' : 'neg', html: tradeTip(t, 'MAE ' + f(u === 'R' ? t.maeR : t.mae) + ' · MFE ' + f(u === 'R' ? t.mfeR : t.mfe) + (u === 'R' ? '<br>Result ' + rfmt(t.R, true) : '')) };
      });
    }
    $('#mae-title').innerHTML = 'MAE (worst move against you) vs result <span class="key pos"></span> win <span class="key neg"></span> loss';
    $('#mfe-title').innerHTML = 'MFE (best move in your favor) vs result';
    var vl = u === 'R' ? [{ x: 1, color: 'neg', label: 'stop (1R)' }] : [];
    C.scatter($('#chart-mae'), { points: pts('mae'), xLabel: 'MAE (' + u + ')', yLabel: yLab, xFmt: xFmt, yFmt: yFmt, vlines: vl, hlines: [{ y: 0, color: 'axis', dash: [1, 0] }] });
    C.scatter($('#chart-mfe'), { points: pts('mfe'), xLabel: 'MFE (' + u + ')', yLabel: yLab, xFmt: xFmt, yFmt: yFmt, hlines: [{ y: 0, color: 'axis', dash: [1, 0] }] });
  }

  // ---------- trades table ----------
  function renderTradeTable() {
    var R = S.res, hasExc = R.exc && R.exc.covered, rows = R.trades.slice(0, 2000);
    var head = ['#', 'Symbol', 'Side', 'Size', 'Entry time', 'Entry', 'Exit time', 'Exit', 'Stop', 'Target', 'P&amp;L', 'R', 'Exit type', 'Held'].concat(hasExc ? ['MAE', 'MFE'] : []);
    var numCols = { 0: 1, 3: 1, 5: 1, 7: 1, 8: 1, 9: 1, 10: 1, 11: 1, 14: 1, 15: 1 };
    $('#tbl-trades').innerHTML = '<thead><tr>' + head.map(function (h, i) { return '<th' + (numCols[i] ? ' class="num"' : '') + '>' + h + '</th>'; }).join('') + '</tr></thead><tbody>' +
      rows.map(function (t) {
        var cells = [t.n, esc(t.symbol), sideWord(t.side) + (t.sideInferred ? '*' : ''), fin(t.qty) ? num(t.qty, 2) : '–', dt(t.entryTime), price(t.entryPrice), dt(t.exitTime), price(t.exitPrice),
          price(t.sl), price(t.tp), moneyHtml(t.pnl, true), rfmt(t.R, true), t.exitReason || '–', dur(t.holdMs)];
        if (hasExc) cells.push(fin(t.mae) ? price(t.mae) : '–', fin(t.mfe) ? price(t.mfe) : '–');
        return '<tr>' + cells.map(function (c, i) { return '<td' + (numCols[i] ? ' class="num"' : '') + '>' + c + '</td>'; }).join('') + '</tr>';
      }).join('') + '</tbody>' +
      (R.trades.length > rows.length ? '<tfoot><tr><td colspan="' + head.length + '" class="muted">Showing the first ' + rows.length + ' of ' + R.trades.length + ' trades.</td></tr></tfoot>' : '');
  }

  // ---------- wiring ----------
  wireDrop('trades'); wireDrop('ohlc');
  $('#sample-trades').addEventListener('click', function () { loadText('trades', window.SAMPLE_TRADES_CSV, 'sample-trades.csv'); });
  $('#sample-ohlc').addEventListener('click', function () {
    if (!S.trades.table) loadText('trades', window.SAMPLE_TRADES_CSV, 'sample-trades.csv');
    loadText('ohlc', window.SAMPLE_OHLC_CSV, 'sample-ohlc.csv');
  });

  window.TA.app = { state: S, loadText: loadText, analyze: analyze };
})();
