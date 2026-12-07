/* Trade normalisation, performance statistics, strategy profile, risk of ruin and MAE/MFE. */
var TA = window.TA || (window.TA = {});

TA.analysis = (function () {
  'use strict';
  var P = TA.csv;

  // ---------- small math helpers ----------
  function fin(x) { return typeof x === 'number' && isFinite(x); }
  function nums(a) { return a.filter(fin); }
  function sum(a) { return a.reduce(function (s, x) { return s + x; }, 0); }
  function mean(a) { a = nums(a); return a.length ? sum(a) / a.length : NaN; }
  function quantile(a, q) {
    a = nums(a).sort(function (x, y) { return x - y; });
    if (!a.length) return NaN;
    var pos = (a.length - 1) * q, lo = Math.floor(pos), hi = Math.ceil(pos);
    return a[lo] + (a[hi] - a[lo]) * (pos - lo);
  }
  function median(a) { return quantile(a, 0.5); }
  function std(a) {
    a = nums(a); if (a.length < 2) return NaN;
    var m = mean(a);
    return Math.sqrt(sum(a.map(function (x) { return (x - m) * (x - m); })) / (a.length - 1));
  }
  function symKey(s) { return String(s || '').toUpperCase().replace(/[^A-Z0-9]/g, ''); }

  function resolveDayFirst(table, col, order) {
    if (order === 'dmy') return true;
    if (order === 'mdy') return false;
    if (col < 0) return undefined;
    return P.guessDayFirst(TA.detect.sampleValues(table, col, 500));
  }

  // ---------- trades ----------
  /**
   * Turn CSV rows into trade objects.
   * opt: { pointValue, subtractFees, dateOrder: 'auto'|'dmy'|'mdy' }
   */
  function buildTrades(table, map, opt) {
    var dfE = resolveDayFirst(table, map.entryTime, opt.dateOrder);
    var dfX = resolveDayFirst(table, map.exitTime, opt.dateOrder);
    var trades = [], skipped = 0, computedPnl = 0, inferredSide = 0;
    var pv = fin(opt.pointValue) && opt.pointValue > 0 ? opt.pointValue : 1;

    table.rows.forEach(function (row, r) {
      function g(k) { return map[k] >= 0 ? row[map[k]] : undefined; }
      var sideRaw = g('side');
      if (/^(balance|deposit|withdraw|credit|bonus|transfer|dividend|interest)/i.test(String(sideRaw || '').trim())) { skipped++; return; }
      var t = {
        row: r + 1,
        symbol: String(g('symbol') || '').trim() || '(none)',
        side: P.parseSide(sideRaw), sideInferred: false,
        qty: Math.abs(P.parseNumber(g('qty'))),
        entryPrice: P.parseNumber(g('entryPrice')), exitPrice: P.parseNumber(g('exitPrice')),
        sl: P.parseNumber(g('sl')), tp: P.parseNumber(g('tp')),
        entryTime: P.parseDate(g('entryTime'), dfE), exitTime: P.parseDate(g('exitTime'), dfX),
        commission: P.parseNumber(g('commission')), swap: P.parseNumber(g('swap'))
      };
      if (!(t.sl > 0)) t.sl = NaN;          // MetaTrader writes 0 for "no stop"
      if (!(t.tp > 0)) t.tp = NaN;
      var q = t.qty > 0 ? t.qty : 1;
      var fees = fin(t.commission) ? Math.abs(t.commission) : 0;
      var swap = fin(t.swap) ? t.swap : 0;
      var entry = t.entryPrice, exit = t.exitPrice;

      if (!t.side && fin(entry)) {
        if (fin(t.sl) && t.sl !== entry) t.side = t.sl < entry ? 1 : -1;
        else if (fin(t.tp) && t.tp !== entry) t.side = t.tp > entry ? 1 : -1;
        if (t.side) t.sideInferred = true;
      }
      var pnl = P.parseNumber(g('pnl'));
      if (fin(pnl)) {
        if (opt.subtractFees) pnl = pnl - fees + swap;
      } else if (fin(entry) && fin(exit) && t.side) {
        pnl = (exit - entry) * t.side * q * pv - fees + swap;
        t.pnlComputed = true; computedPnl++;
      }
      if (!fin(pnl)) { skipped++; return; }
      if (!t.side && fin(entry) && fin(exit) && exit !== entry && pnl !== 0) {
        t.side = (exit - entry) * pnl > 0 ? 1 : -1; t.sideInferred = true;
      }
      if (t.sideInferred) inferredSide++;
      t.pnl = pnl;

      // price-based derived fields (in price units, e.g. points)
      t.points = fin(entry) && fin(exit) && t.side ? (exit - entry) * t.side : NaN;
      t.slDist = fin(t.sl) && fin(entry) && t.side && (entry - t.sl) * t.side > 0 ? Math.abs(entry - t.sl) : NaN;
      t.tpDist = fin(t.tp) && fin(entry) && t.side && (t.tp - entry) * t.side > 0 ? Math.abs(t.tp - entry) : NaN;
      t.plannedRR = fin(t.slDist) && fin(t.tpDist) ? t.tpDist / t.slDist : NaN;
      t.R = fin(t.slDist) && fin(t.points) ? t.points / t.slDist : NaN;
      t.exitReason = '';
      if (fin(exit) && (fin(t.sl) || fin(t.tp))) {
        var tol = fin(t.slDist) ? t.slDist * 0.1 : (fin(t.tpDist) ? t.tpDist * 0.05 : 0);
        if (fin(t.sl) && Math.abs(exit - t.sl) <= tol) t.exitReason = 'Stop loss';
        else if (fin(t.tp) && Math.abs(exit - t.tp) <= tol) t.exitReason = 'Take profit';
        else t.exitReason = 'Other / manual';
      }
      t.holdMs = fin(t.entryTime) && fin(t.exitTime) && t.exitTime >= t.entryTime ? t.exitTime - t.entryTime : NaN;
      trades.push(t);
    });

    // chronological order for the equity curve (falls back to file order)
    var keyOf = function (t) { return fin(t.exitTime) ? t.exitTime : t.entryTime; };
    if (trades.length && trades.every(function (t) { return fin(keyOf(t)); })) {
      trades.sort(function (a, b) { return keyOf(a) - keyOf(b) || a.row - b.row; });
    }
    trades.forEach(function (t, i) { t.n = i + 1; });
    return { trades: trades, skipped: skipped, computedPnl: computedPnl, inferredSide: inferredSide };
  }

  // ---------- performance statistics ----------
  function groupStats(arr) {
    var w = arr.filter(function (t) { return t.pnl > 0; }), l = arr.filter(function (t) { return t.pnl < 0; });
    var gp = sum(w.map(function (t) { return t.pnl; })), gl = sum(l.map(function (t) { return t.pnl; }));
    return {
      n: arr.length, wins: w.length, losses: l.length, breakeven: arr.length - w.length - l.length,
      winRate: arr.length ? w.length / arr.length : NaN,
      grossProfit: gp, grossLoss: gl, net: gp + gl,
      pf: gl < 0 ? gp / -gl : (gp > 0 ? Infinity : NaN),
      avgWin: w.length ? gp / w.length : NaN, avgLoss: l.length ? gl / l.length : NaN
    };
  }

  function computeStats(trades) {
    var s = groupStats(trades);
    s.payoff = fin(s.avgWin) && fin(s.avgLoss) ? s.avgWin / -s.avgLoss : NaN;
    s.expectancy = s.n ? s.net / s.n : NaN;
    s.breakEvenWinRate = fin(s.payoff) ? 1 / (1 + s.payoff) : NaN;
    var pnls = trades.map(function (t) { return t.pnl; });
    s.largestWin = pnls.length ? Math.max.apply(null, pnls) : NaN;
    s.largestLoss = pnls.length ? Math.min.apply(null, pnls) : NaN;
    s.std = std(pnls);
    var eq = 0, peak = 0, maxDD = 0, ddAt = 0, cw = 0, cl = 0, mcw = 0, mcl = 0;
    s.equity = []; s.drawdown = [];
    trades.forEach(function (t, i) {
      eq += t.pnl;
      if (eq > peak) peak = eq;
      var dd = eq - peak;
      if (dd < maxDD) { maxDD = dd; ddAt = i; }
      s.equity.push(eq); s.drawdown.push(dd);
      if (t.pnl > 0) { cw++; cl = 0; } else if (t.pnl < 0) { cl++; cw = 0; } else { cw = 0; cl = 0; }
      mcw = Math.max(mcw, cw); mcl = Math.max(mcl, cl);
    });
    s.maxDrawdown = maxDD; s.maxDrawdownAt = ddAt;
    s.maxConsecWins = mcw; s.maxConsecLosses = mcl;
    s.avgR = mean(trades.map(function (t) { return t.R; }));
    s.rCount = nums(trades.map(function (t) { return t.R; })).length;
    return s;
  }

  // ---------- strategy profile ----------
  function strategy(trades) {
    var out = {};
    // symbols
    var bySym = {};
    trades.forEach(function (t) { (bySym[t.symbol] = bySym[t.symbol] || []).push(t); });
    out.symbols = Object.keys(bySym).map(function (k) {
      var arr = bySym[k], g = groupStats(arr);
      var reasons = { 'Stop loss': 0, 'Take profit': 0, 'Other / manual': 0 }, known = 0;
      arr.forEach(function (t) { if (t.exitReason) { reasons[t.exitReason]++; known++; } });
      g.symbol = k;
      g.share = arr.length / trades.length;
      g.medSL = median(arr.map(function (t) { return t.slDist; }));
      g.medTP = median(arr.map(function (t) { return t.tpDist; }));
      g.medRR = median(arr.map(function (t) { return t.plannedRR; }));
      g.avgR = mean(arr.map(function (t) { return t.R; }));
      g.medEntry = median(arr.map(function (t) { return t.entryPrice; }));
      g.medQty = median(arr.map(function (t) { return t.qty; }));
      g.medPoints = median(arr.map(function (t) { return Math.abs(t.points); }));
      g.slCount = nums(arr.map(function (t) { return t.slDist; })).length;
      g.tpCount = nums(arr.map(function (t) { return t.tpDist; })).length;
      g.longShare = arr.filter(function (t) { return t.side === 1; }).length / arr.length;
      g.exits = reasons; g.exitsKnown = known;
      return g;
    }).sort(function (a, b) { return b.n - a.n; });

    // direction
    var longs = trades.filter(function (t) { return t.side === 1; }), shorts = trades.filter(function (t) { return t.side === -1; });
    out.long = groupStats(longs); out.short = groupStats(shorts);
    out.sideKnown = longs.length + shorts.length;

    // timing
    var timed = trades.filter(function (t) { return fin(t.entryTime); });
    out.timedCount = timed.length;
    out.hasTimeOfDay = timed.some(function (t) { var d = new Date(t.entryTime); return d.getHours() || d.getMinutes(); });
    out.hours = []; for (var h = 0; h < 24; h++) out.hours.push({ hour: h, trades: [] });
    out.days = []; for (var d = 0; d < 7; d++) out.days.push({ day: d, trades: [] });
    timed.forEach(function (t) {
      var dt = new Date(t.entryTime);
      out.hours[dt.getHours()].trades.push(t);
      out.days[dt.getDay()].trades.push(t);
    });
    out.hours.forEach(function (b) { var g = groupStats(b.trades); b.n = g.n; b.net = g.net; b.winRate = g.winRate; });
    out.days.forEach(function (b) { var g = groupStats(b.trades); b.n = g.n; b.net = g.net; b.winRate = g.winRate; });
    var dayKeys = {};
    timed.forEach(function (t) { dayKeys[new Date(t.entryTime).toDateString()] = 1; });
    out.activeDays = Object.keys(dayKeys).length;
    out.first = timed.length ? Math.min.apply(null, timed.map(function (t) { return t.entryTime; })) : NaN;
    out.last = timed.length ? Math.max.apply(null, timed.map(function (t) { return fin(t.exitTime) ? t.exitTime : t.entryTime; })) : NaN;

    // busiest 2-hour window
    if (out.hasTimeOfDay) {
      var best = -1, bestH = 0;
      for (var hh = 0; hh < 24; hh++) {
        var c = out.hours[hh].n + out.hours[(hh + 1) % 24].n;
        if (c > best) { best = c; bestH = hh; }
      }
      out.peakWindow = { start: bestH, end: (bestH + 2) % 24, share: timed.length ? best / timed.length : 0 };
    }

    // holding time
    out.holdAll = median(trades.map(function (t) { return t.holdMs; }));
    out.holdWin = median(trades.filter(function (t) { return t.pnl > 0; }).map(function (t) { return t.holdMs; }));
    out.holdLoss = median(trades.filter(function (t) { return t.pnl < 0; }).map(function (t) { return t.holdMs; }));
    out.medQty = median(trades.map(function (t) { return t.qty; }));
    return out;
  }

  // ---------- risk of ruin ----------
  function mulberry32(a) {
    return function () {
      a |= 0; a = a + 0x6D2B79F5 | 0;
      var t = Math.imul(a ^ a >>> 15, 1 | a);
      t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
      return ((t ^ t >>> 14) >>> 0) / 4294967296;
    };
  }

  /**
   * Monte-Carlo bootstrap of the trader's own trade results, plus a closed-form estimate.
   * opt: { balance, ruinPct (0..1), horizon, riskPerTrade (currency; scales all trades so the
   *        average loss equals this amount), sims }
   */
  function riskOfRuin(trades, opt) {
    var pnls = trades.map(function (t) { return t.pnl; });
    var losses = pnls.filter(function (x) { return x < 0; });
    var avgLoss = losses.length ? -mean(losses) : NaN;
    var scale = opt.riskPerTrade > 0 && avgLoss > 0 ? opt.riskPerTrade / avgLoss : 1;
    var arr = pnls.map(function (x) { return x * scale; });
    var n = arr.length, sims = opt.sims || 5000, H = Math.max(1, Math.round(opt.horizon || 500));
    var bal = opt.balance, rng = mulberry32(1234567);
    var levels = [0.1, 0.2, 0.3, 0.5, 1].concat([opt.ruinPct]).filter(function (v, i, a) { return a.indexOf(v) === i; }).sort(function (a, b) { return a - b; });
    var hits = levels.map(function () { return 0; });
    var finals = [], paths = [], keep = 40, stride = Math.max(1, Math.ceil(H / 300));
    for (var s = 0; s < sims; s++) {
      var eq = bal, minEq = bal, path = s < keep ? [bal] : null;
      for (var i = 0; i < H; i++) {
        eq += arr[(rng() * n) | 0];
        if (eq < minEq) minEq = eq;
        if (path && (i + 1) % stride === 0) path.push(eq);
        if (eq <= 0) { if (path) { while (path.length < Math.floor(H / stride) + 1) path.push(eq); } break; }
      }
      finals.push(eq);
      if (path) paths.push(path);
      var lost = (bal - minEq) / bal;
      for (var k = 0; k < levels.length; k++) if (lost >= levels[k] - 1e-12) hits[k]++;
    }
    var mu = mean(arr), sd = std(arr), dist = bal * opt.ruinPct;
    var analytic = !(mu > 0) ? 1 : Math.exp(-2 * mu * dist / (sd * sd));
    return {
      scale: scale, avgLoss: avgLoss, riskPerTrade: avgLoss * scale, mu: mu, sd: sd,
      levels: levels.map(function (L, i) { return { level: L, p: hits[i] / sims }; }),
      ruinP: hits[levels.indexOf(opt.ruinPct)] / sims,
      analytic: analytic, horizon: H, sims: sims, stride: stride, paths: paths,
      finalP5: quantile(finals, 0.05), finalP50: quantile(finals, 0.5), finalP95: quantile(finals, 0.95),
      riskPctOfBalance: avgLoss * scale / bal
    };
  }

  // ---------- OHLC price data & MAE / MFE ----------
  function buildBars(table, map, opt) {
    var df = resolveDayFirst(table, map.time, opt.dateOrder);
    var series = {}, count = 0, bad = 0;
    table.rows.forEach(function (row) {
      var ts = map.time2 >= 0 ? row[map.time] + ' ' + row[map.time2] : row[map.time];
      var t = P.parseDate(ts, df);
      var h = P.parseNumber(row[map.high]), l = P.parseNumber(row[map.low]);
      var c = map.close >= 0 ? P.parseNumber(row[map.close]) : NaN;
      var o = map.open >= 0 ? P.parseNumber(row[map.open]) : NaN;
      if (!fin(t) || !fin(h) || !fin(l)) { bad++; return; }
      var key = map.symbol >= 0 ? symKey(row[map.symbol]) : '*';
      (series[key] = series[key] || []).push({ t: t, o: o, h: Math.max(h, l), l: Math.min(h, l), c: c });
      count++;
    });
    var info = {};
    Object.keys(series).forEach(function (k) {
      var arr = series[k].sort(function (a, b) { return a.t - b.t; });
      var diffs = [];
      for (var i = 1; i < arr.length && diffs.length < 2000; i++) { var d = arr[i].t - arr[i - 1].t; if (d > 0) diffs.push(d); }
      info[k] = { bars: arr.length, barMs: median(diffs) || 60000, from: arr[0].t, to: arr[arr.length - 1].t };
    });
    return { series: series, info: info, symbols: Object.keys(series), count: count, bad: bad };
  }

  function findSeries(bars, symbol, assign) {
    var keys = bars.symbols;
    if (keys.length === 1 && keys[0] === '*') {
      if (!assign || symKey(assign) === symKey(symbol)) return '*';
      return null;
    }
    var k = symKey(symbol);
    if (bars.series[k]) return k;
    for (var i = 0; i < keys.length; i++) {
      var o = keys[i];
      if (k.length >= 2 && o.length >= 2 && (o.indexOf(k) === 0 || k.indexOf(o) === 0)) return o;
    }
    return null;
  }

  /** Adds mae / mfe (price units) and maeR / mfeR to each trade that has price data covering it. */
  function excursions(trades, bars, opt) {
    var covered = 0, noSeries = 0, noBars = 0, noPrice = 0;
    trades.forEach(function (t) {
      t.mae = t.mfe = t.maeR = t.mfeR = t.captured = NaN;
      if (!fin(t.entryPrice) || !t.side || !fin(t.entryTime)) { noPrice++; return; }
      var key = findSeries(bars, t.symbol, opt.assignSymbol);
      if (key == null) { noSeries++; return; }
      var arr = bars.series[key], bm = bars.info[key].barMs;
      var end = fin(t.exitTime) ? t.exitTime : t.entryTime;
      // first bar whose period contains the entry time
      var lo = 0, hi = arr.length;
      while (lo < hi) { var mid = (lo + hi) >> 1; if (arr[mid].t + bm <= t.entryTime) lo = mid + 1; else hi = mid; }
      if (lo >= arr.length || arr[lo].t > t.entryTime + bm) { noBars++; return; }
      var hiP = -Infinity, loP = Infinity;
      for (var i = lo; i < arr.length && arr[i].t <= end; i++) {
        // The bar in which the trade closed (if it isn't also the entry bar) may contain moves made
        // after the exit, so only the exit price (added below) is used for it.
        if (i > lo && arr[i].t + bm > end && fin(t.exitPrice)) break;
        if (arr[i].h > hiP) hiP = arr[i].h;
        if (arr[i].l < loP) loP = arr[i].l;
      }
      if (!fin(hiP)) { noBars++; return; }
      // The exit price is a real traded price too, so the range always includes it.
      if (fin(t.exitPrice)) { hiP = Math.max(hiP, t.exitPrice); loP = Math.min(loP, t.exitPrice); }
      hiP = Math.max(hiP, t.entryPrice); loP = Math.min(loP, t.entryPrice);
      if (t.side === 1) { t.mae = t.entryPrice - loP; t.mfe = hiP - t.entryPrice; }
      else { t.mae = hiP - t.entryPrice; t.mfe = t.entryPrice - loP; }
      if (fin(t.slDist)) { t.maeR = t.mae / t.slDist; t.mfeR = t.mfe / t.slDist; }
      if (t.mfe > 0 && fin(t.points)) t.captured = t.points / t.mfe;
      covered++;
    });

    var cov = trades.filter(function (t) { return fin(t.mae); });
    var withR = cov.filter(function (t) { return fin(t.maeR); });
    var res = { covered: covered, total: trades.length, noSeries: noSeries, noBars: noBars, noPrice: noPrice };
    if (!cov.length) return res;
    // Express in R when stops are known (comparable across symbols); otherwise in price units for the main symbol.
    var useR = withR.length >= Math.max(5, cov.length * 0.6);
    var pool = useR ? withR : cov;
    if (!useR) {
      var counts = {};
      cov.forEach(function (t) { counts[t.symbol] = (counts[t.symbol] || 0) + 1; });
      var main = Object.keys(counts).sort(function (a, b) { return counts[b] - counts[a]; })[0];
      pool = cov.filter(function (t) { return t.symbol === main; });
      res.symbol = main;
    }
    var mae = function (t) { return useR ? t.maeR : t.mae; }, mfe = function (t) { return useR ? t.mfeR : t.mfe; };
    var W = pool.filter(function (t) { return t.pnl > 0; }), L = pool.filter(function (t) { return t.pnl < 0; });
    res.useR = useR; res.unit = useR ? 'R' : 'pts'; res.pool = pool.length;
    res.winners = W.length; res.losers = L.length;
    res.winMaeMed = median(W.map(mae)); res.winMaeP90 = quantile(W.map(mae), 0.9);
    res.lossMaeMed = median(L.map(mae));
    res.winMfeMed = median(W.map(mfe)); res.lossMfeMed = median(L.map(mfe));
    res.captured = mean(W.map(function (t) { return Math.min(1, Math.max(0, t.captured)); }));
    if (fin(res.winMaeP90)) {
      var beyond = pool.filter(function (t) { return mae(t) > res.winMaeP90; });
      res.beyondCount = beyond.length;
      res.beyondWinRate = beyond.length ? beyond.filter(function (t) { return t.pnl > 0; }).length / beyond.length : NaN;
    }
    if (useR) {
      res.losersReached1R = L.length ? L.filter(function (t) { return t.mfeR >= 1; }).length / L.length : NaN;
      res.losersReachedHalfR = L.length ? L.filter(function (t) { return t.mfeR >= 0.5; }).length / L.length : NaN;
    }
    res.medianAvgLoss = median(L.map(function (t) { return Math.abs(t.points); }));
    return res;
  }

  return {
    fin: fin, mean: mean, median: median, quantile: quantile, std: std, symKey: symKey,
    buildTrades: buildTrades, computeStats: computeStats, groupStats: groupStats, strategy: strategy,
    riskOfRuin: riskOfRuin, buildBars: buildBars, excursions: excursions
  };
})();
