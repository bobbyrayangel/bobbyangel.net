/* Small dependency-free canvas charts with hover tooltips (line, bars, scatter). */
var TA = window.TA || (window.TA = {});

TA.charts = (function () {
  'use strict';
  var FONT = '11px "JetBrains Mono",ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
  var registry = [];

  function theme() {
    var cs = getComputedStyle(document.documentElement);
    function v(n) { return cs.getPropertyValue(n).trim(); }
    return {
      surface: v('--surface'), text: v('--text'), text2: v('--text-2'), muted: v('--muted'),
      grid: v('--grid'), axis: v('--axis'), pos: v('--pos'), neg: v('--neg'), s1: v('--series-1'),
      s2: v('--series-2'), s3: v('--series-3'), ruin: v('--critical')
    };
  }

  function niceStep(span, count) {
    var raw = span / Math.max(1, count), mag = Math.pow(10, Math.floor(Math.log10(raw))), e = raw / mag;
    return (e >= 7.5 ? 10 : e >= 3.5 ? 5 : e >= 1.5 ? 2 : 1) * mag;
  }
  function niceTicks(min, max, count) {
    if (!isFinite(min) || !isFinite(max)) { min = 0; max = 1; }
    if (min === max) { var d = Math.abs(min) * 0.1 || 1; min -= d; max += d; }
    var step = niceStep(max - min, count || 5);
    var lo = Math.floor(min / step) * step, hi = Math.ceil(max / step) * step, ticks = [];
    for (var x = lo; x <= hi + step / 2; x += step) ticks.push(Math.abs(x) < step / 1e6 ? 0 : x);
    return { lo: lo, hi: hi, ticks: ticks, step: step };
  }

  function setup(container) {
    var canvas = container.querySelector('canvas');
    if (!canvas) { canvas = document.createElement('canvas'); container.appendChild(canvas); }
    var w = container.clientWidth, h = parseInt(container.getAttribute('data-height') || '260', 10);
    var dpr = window.devicePixelRatio || 1;
    canvas.width = Math.max(1, Math.round(w * dpr)); canvas.height = Math.round(h * dpr);
    canvas.style.width = w + 'px'; canvas.style.height = h + 'px';
    var ctx = canvas.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);
    ctx.font = FONT;
    return { ctx: ctx, w: w, h: h };
  }

  function tipEl(container) {
    var tip = container.querySelector('.chart-tip');
    if (!tip) { tip = document.createElement('div'); tip.className = 'chart-tip'; tip.setAttribute('role', 'status'); container.appendChild(tip); }
    return tip;
  }

  function mount(container, draw) {
    var entry = { container: container, draw: draw, hit: null };
    entry.render = function (hover) {
      if (!container.isConnected || container.clientWidth === 0) return;
      var env = setup(container);
      var res = draw(env.ctx, env.w, env.h, hover, theme());
      entry.hit = res && res.hit;
    };
    container._chart = entry;
    if (!container._bound) {
      container._bound = true;
      container.addEventListener('mousemove', function (e) {
        var cur = container._chart; if (!cur || !cur.hit) return;
        var r = container.getBoundingClientRect(), mx = e.clientX - r.left, my = e.clientY - r.top;
        var h = cur.hit(mx, my), tip = tipEl(container);
        cur.render(h);
        if (h) {
          tip.innerHTML = h.html; tip.style.display = 'block';
          var tw = tip.offsetWidth, th = tip.offsetHeight;
          var x = (h.px != null ? h.px : mx) + 14, y = (h.py != null ? h.py : my) - th - 10;
          if (x + tw > container.clientWidth) x = (h.px != null ? h.px : mx) - tw - 14;
          if (y < 0) y = (h.py != null ? h.py : my) + 14;
          tip.style.left = Math.max(0, x) + 'px'; tip.style.top = y + 'px';
        } else tip.style.display = 'none';
      });
      container.addEventListener('mouseleave', function () {
        var cur = container._chart; if (cur) cur.render(null);
        tipEl(container).style.display = 'none';
      });
    }
    registry = registry.filter(function (e) { return e.container !== container; });
    registry.push(entry);
    entry.render(null);
  }

  function rerenderAll() { registry = registry.filter(function (e) { return e.container.isConnected; }); registry.forEach(function (e) { e.render(null); }); }
  var rt;
  window.addEventListener('resize', function () { clearTimeout(rt); rt = setTimeout(rerenderAll, 120); });
  if (window.matchMedia) {
    var mq = window.matchMedia('(prefers-color-scheme: dark)');
    if (mq.addEventListener) mq.addEventListener('change', rerenderAll);
  }

  /** Axes + horizontal grid. Returns scales. */
  function frame(ctx, w, h, o, th) {
    var yt = niceTicks(o.yMin, o.yMax, o.yTicks || 5);
    var maxLabel = 0;
    yt.ticks.forEach(function (t) { maxLabel = Math.max(maxLabel, ctx.measureText(o.yFmt(t)).width); });
    var pad = { l: Math.ceil(maxLabel) + 14 + (o.yLabel ? 16 : 0), r: 12, t: 10, b: o.xLabel ? 42 : 26 };
    var x0 = pad.l, x1 = w - pad.r, y0 = h - pad.b, y1 = pad.t;
    var X = function (v) { return x0 + (v - o.xMin) / ((o.xMax - o.xMin) || 1) * (x1 - x0); };
    var Y = function (v) { return y0 - (v - yt.lo) / ((yt.hi - yt.lo) || 1) * (y0 - y1); };
    ctx.lineWidth = 1;
    ctx.textAlign = 'right'; ctx.textBaseline = 'middle';
    yt.ticks.forEach(function (t) {
      var y = Math.round(Y(t)) + 0.5;
      ctx.strokeStyle = t === 0 ? th.axis : th.grid;
      ctx.beginPath(); ctx.moveTo(x0, y); ctx.lineTo(x1, y); ctx.stroke();
      ctx.fillStyle = th.muted; ctx.fillText(o.yFmt(t), x0 - 6, y);
    });
    ctx.strokeStyle = th.axis;
    ctx.beginPath(); ctx.moveTo(x0, Math.round(y0) + 0.5); ctx.lineTo(x1, Math.round(y0) + 0.5); ctx.stroke();
    ctx.fillStyle = th.muted;
    if (o.xLabel) { ctx.textAlign = 'center'; ctx.textBaseline = 'alphabetic'; ctx.fillText(o.xLabel, (x0 + x1) / 2, h - 6); }
    if (o.yLabel) {
      ctx.save(); ctx.translate(11, (y0 + y1) / 2); ctx.rotate(-Math.PI / 2);
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(o.yLabel, 0, 0); ctx.restore();
    }
    return { X: X, Y: Y, x0: x0, x1: x1, y0: y0, y1: y1, yt: yt };
  }

  function xTicks(ctx, f, o, th) {
    if (!o.xFmt) return;
    var xt = o.xTickValues || niceTicks(o.xMin, o.xMax, Math.max(2, Math.floor((f.x1 - f.x0) / 80))).ticks;
    ctx.fillStyle = th.muted; ctx.textAlign = 'center'; ctx.textBaseline = 'top';
    xt.forEach(function (v) {
      if (v < o.xMin - 1e-9 || v > o.xMax + 1e-9) return;
      ctx.fillText(o.xFmt(v), f.X(v), f.y0 + 6);
    });
  }

  function hline(ctx, f, y, color, dash, label) {
    var py = Math.round(f.Y(y)) + 0.5;
    ctx.save(); ctx.strokeStyle = color; ctx.lineWidth = 1.5; ctx.setLineDash(dash || [5, 4]);
    ctx.beginPath(); ctx.moveTo(f.x0, py); ctx.lineTo(f.x1, py); ctx.stroke(); ctx.restore();
    if (label) { ctx.fillStyle = color; ctx.textAlign = 'right'; ctx.textBaseline = 'bottom'; ctx.fillText(label, f.x1 - 4, py - 3); }
  }
  function vline(ctx, f, x, color, dash, label) {
    var px = Math.round(f.X(x)) + 0.5;
    ctx.save(); ctx.strokeStyle = color; ctx.lineWidth = 1.5; ctx.setLineDash(dash || [5, 4]);
    ctx.beginPath(); ctx.moveTo(px, f.y0); ctx.lineTo(px, f.y1); ctx.stroke(); ctx.restore();
    if (label) { ctx.fillStyle = color; ctx.textAlign = 'left'; ctx.textBaseline = 'top'; ctx.fillText(label, px + 4, f.y1 + 2); }
  }

  /**
   * Line chart. o = { series: [{ points:[[x,y]], color, width, alpha, fill }], xMin, xMax, yFmt, xFmt,
   *   xLabel, yLabel, hlines: [{y, color, label}], tooltip: function(i) -> html (for series[0]), includeZero }
   */
  function line(container, o) {
    mount(container, function (ctx, w, h, hover, th) {
      var ys = [], xs = [];
      o.series.forEach(function (s) { s.points.forEach(function (p) { xs.push(p[0]); ys.push(p[1]); }); });
      (o.hlines || []).forEach(function (l) { ys.push(l.y); });
      if (o.includeZero !== false) ys.push(0);
      var xMin = o.xMin != null ? o.xMin : Math.min.apply(null, xs), xMax = o.xMax != null ? o.xMax : Math.max.apply(null, xs);
      var oo = Object.assign({}, o, { xMin: xMin, xMax: xMax, yMin: Math.min.apply(null, ys), yMax: Math.max.apply(null, ys) });
      var f = frame(ctx, w, h, oo, th);
      xTicks(ctx, f, oo, th);
      o.series.forEach(function (s) {
        var col = th[s.color] || s.color;
        if (s.fill) {
          ctx.save(); ctx.globalAlpha = s.fillAlpha || 0.18; ctx.fillStyle = col;
          ctx.beginPath(); ctx.moveTo(f.X(s.points[0][0]), f.Y(0));
          s.points.forEach(function (p) { ctx.lineTo(f.X(p[0]), f.Y(p[1])); });
          ctx.lineTo(f.X(s.points[s.points.length - 1][0]), f.Y(0)); ctx.closePath(); ctx.fill(); ctx.restore();
        }
        ctx.save(); ctx.globalAlpha = s.alpha || 1; ctx.strokeStyle = col; ctx.lineWidth = s.width || 2; ctx.lineJoin = 'round';
        ctx.beginPath();
        s.points.forEach(function (p, i) { var px = f.X(p[0]), py = f.Y(p[1]); if (i) ctx.lineTo(px, py); else ctx.moveTo(px, py); });
        ctx.stroke(); ctx.restore();
      });
      (o.hlines || []).forEach(function (l) { hline(ctx, f, l.y, th[l.color] || l.color, l.dash, l.label); });
      var main = o.series[0];
      if (hover && main) {
        var p = main.points[hover.i];
        var px = f.X(p[0]), py = f.Y(p[1]);
        ctx.strokeStyle = th.axis; ctx.lineWidth = 1;
        ctx.beginPath(); ctx.moveTo(Math.round(px) + 0.5, f.y1); ctx.lineTo(Math.round(px) + 0.5, f.y0); ctx.stroke();
        ctx.fillStyle = th[main.color] || main.color; ctx.strokeStyle = th.surface; ctx.lineWidth = 2;
        ctx.beginPath(); ctx.arc(px, py, 4.5, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      }
      return {
        hit: o.tooltip && main ? function (mx, my) {
          if (mx < f.x0 - 4 || mx > f.x1 + 4 || my < f.y1 || my > f.y0) return null;
          var best = 0, bd = Infinity;
          main.points.forEach(function (p, i) { var d = Math.abs(f.X(p[0]) - mx); if (d < bd) { bd = d; best = i; } });
          var pp = main.points[best];
          return { i: best, html: o.tooltip(best), px: f.X(pp[0]), py: f.Y(pp[1]) };
        } : null
      };
    });
  }

  /** Bar chart. o = { labels, values, color: function(v,i) -> theme key/colour, yFmt, tooltip(i), labelEvery, xLabel, yLabel } */
  function bars(container, o) {
    mount(container, function (ctx, w, h, hover, th) {
      var vals = o.values;
      var f = frame(ctx, w, h, { xMin: 0, xMax: vals.length, yMin: Math.min(0, Math.min.apply(null, vals)), yMax: Math.max(0, Math.max.apply(null, vals)), yFmt: o.yFmt, xLabel: o.xLabel, yLabel: o.yLabel }, th);
      var band = (f.x1 - f.x0) / vals.length, bw = Math.max(2, Math.min(48, band - 2));
      var every = o.labelEvery || Math.max(1, Math.ceil(vals.length / Math.max(1, Math.floor((f.x1 - f.x0) / 46))));
      ctx.fillStyle = th.muted; ctx.textAlign = 'center'; ctx.textBaseline = 'top';
      o.labels.forEach(function (lab, i) { if (i % every === 0) ctx.fillText(lab, f.x0 + band * (i + 0.5), f.y0 + 6); });
      var zero = f.Y(0);
      vals.forEach(function (v, i) {
        if (!v) return;
        var x = f.x0 + band * i + (band - bw) / 2, y = f.Y(v), top = Math.min(y, zero), hh = Math.max(1, Math.abs(zero - y));
        var col = o.color ? o.color(v, i) : 's1';
        ctx.fillStyle = th[col] || col;
        ctx.globalAlpha = hover && hover.i !== i ? 0.55 : 1;
        var r = Math.min(4, bw / 2, hh);
        ctx.beginPath();
        if (ctx.roundRect) ctx.roundRect(x, top, bw, hh, v > 0 ? [r, r, 0, 0] : [0, 0, r, r]); else ctx.rect(x, top, bw, hh);
        ctx.fill();
        ctx.globalAlpha = 1;
      });
      return {
        hit: o.tooltip ? function (mx, my) {
          if (mx < f.x0 || mx > f.x1 || my < f.y1 - 6 || my > f.y0 + 20) return null;
          var i = Math.floor((mx - f.x0) / band);
          if (i < 0 || i >= vals.length) return null;
          var html = o.tooltip(i); if (!html) return null;
          return { i: i, html: html, px: f.x0 + band * (i + 0.5), py: Math.min(f.Y(vals[i]), zero) };
        } : null
      };
    });
  }

  /** Scatter. o = { points: [{x, y, color, html}], xLabel, yLabel, xFmt, yFmt, vlines, hlines } */
  function scatter(container, o) {
    mount(container, function (ctx, w, h, hover, th) {
      var xs = o.points.map(function (p) { return p.x; }), ys = o.points.map(function (p) { return p.y; });
      (o.vlines || []).forEach(function (l) { xs.push(l.x); });
      (o.hlines || []).forEach(function (l) { ys.push(l.y); });
      xs.push(0); ys.push(0);
      var xt = niceTicks(Math.min.apply(null, xs), Math.max.apply(null, xs), 6);
      var oo = Object.assign({}, o, { xMin: xt.lo, xMax: xt.hi, xTickValues: xt.ticks, yMin: Math.min.apply(null, ys), yMax: Math.max.apply(null, ys) });
      var f = frame(ctx, w, h, oo, th);
      xTicks(ctx, f, oo, th);
      (o.hlines || []).forEach(function (l) { hline(ctx, f, l.y, th[l.color] || l.color, l.dash, l.label); });
      (o.vlines || []).forEach(function (l) { vline(ctx, f, l.x, th[l.color] || l.color, l.dash, l.label); });
      o.points.forEach(function (p, i) {
        ctx.fillStyle = th[p.color] || p.color; ctx.strokeStyle = th.surface; ctx.lineWidth = 2;
        ctx.globalAlpha = hover && hover.i !== i ? 0.6 : 1;
        ctx.beginPath(); ctx.arc(f.X(p.x), f.Y(p.y), hover && hover.i === i ? 6 : 4.5, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      });
      ctx.globalAlpha = 1;
      return {
        hit: function (mx, my) {
          var best = -1, bd = 14 * 14;
          o.points.forEach(function (p, i) { var dx = f.X(p.x) - mx, dy = f.Y(p.y) - my, d = dx * dx + dy * dy; if (d < bd) { bd = d; best = i; } });
          if (best < 0) return null;
          var p = o.points[best];
          return { i: best, html: p.html, px: f.X(p.x), py: f.Y(p.y) };
        }
      };
    });
  }

  return { line: line, bars: bars, scatter: scatter, niceStep: niceStep, rerenderAll: rerenderAll };
})();
