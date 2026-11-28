dash.calc('zone_stats', {
  title: 'Stats per third and year',
  description: 'For each third of the overnight range (and all days), per year and all years: how often RTH breaks the overnight high/low, which breaks first, how far it extends, and where it closes.',
  inputs: ['days'],
  fn: (days) => {
    const g = new Map();
    const add = (zone, year, r) => { const k = zone + '|' + year; if (!g.has(k)) g.set(k, {zone, year, list: []}); g.get(k).list.push(r); };
    for (const r of days) { const y = r.date.slice(0, 4); add(r.zone, 'All', r); add(r.zone, y, r); add('All days', 'All', r); add('All days', y, r); }
    const total = new Map();
    for (const v of g.values()) if (v.zone === 'All days') total.set(v.year, v.list.length);
    const pct = (a, n) => Math.round(1000 * a / n) / 10;
    const med = (a) => { const s = [...a].sort((x, y) => x - y), m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
    const N = Number;
    return [...g.values()].map(({zone, year, list}) => {
      const n = list.length, up = zone !== 'Bottom third';
      const pastHi = list.map((r) => N(r.rth_high) - N(r.on_high)), pastLo = list.map((r) => N(r.on_low) - N(r.rth_low));
      const ext = up ? pastHi : pastLo;
      const closeUp = list.filter((r) => N(r.rth_close) > N(r.open)).length, closeDn = list.filter((r) => N(r.rth_close) < N(r.open)).length;
      return {key: zone + '|' + year, zone, year, days: n, pct_of_days: pct(n, total.get(year)),
        close_up_pct: pct(closeUp, n), close_down_pct: pct(closeDn, n),
        break_high_pct: pct(pastHi.filter((x) => x > 0).length, n), break_low_pct: pct(pastLo.filter((x) => x > 0).length, n),
        high_first_pct: pct(list.filter((r) => r.first_break === 'high').length, n), low_first_pct: pct(list.filter((r) => r.first_break === 'low').length, n),
        near_break_pct: pct(ext.filter((x) => x > 0).length, n),
        near_first_pct: pct(list.filter((r) => r.first_break === (up ? 'high' : 'low')).length, n),
        ext5_pct: pct(ext.filter((x) => x >= 5).length, n), ext10_pct: pct(ext.filter((x) => x >= 10).length, n),
        close_beyond_pct: pct(list.filter((r) => (up ? N(r.rth_close) > N(r.on_high) : N(r.rth_close) < N(r.on_low))).length, n),
        close_with_open_pct: pct(up ? closeUp : closeDn, n),
        median_pts_to_near: med(list.map((r) => (up ? N(r.on_high) - N(r.open) : N(r.open) - N(r.on_low)))),
        median_on_range: med(list.map((r) => N(r.on_range)))};
    });
  },
});

dash.calc('trade_stats', {
  title: '1:1 backtest results',
  description: 'Trades, positive %, net points, net dollars, profit factor and max drawdown for each 1:1 version, per year and all years.',
  inputs: ['trades'],
  fn: (trades) => {
    const g = new Map();
    const add = (v, y, r) => { const k = v + '|' + y; if (!g.has(k)) g.set(k, {version: v, year: y, list: []}); g.get(k).list.push(r); };
    for (const r of trades) { add(r.version, 'All', r); add(r.version, r.date.slice(0, 4), r); }
    return [...g.values()].map(({version, year, list}) => {
      list.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
      const u = list.map((r) => Number(r.usd)), p = list.map((r) => Number(r.pts));
      const gw = u.filter((x) => x > 0).reduce((a, b) => a + b, 0), gl = -u.filter((x) => x <= 0).reduce((a, b) => a + b, 0);
      let eq = 0, pk = 0, dd = 0; for (const x of u) { eq += x; pk = Math.max(pk, eq); dd = Math.min(dd, eq - pk); }
      return {key: version + '|' + year, version, year, trades: list.length,
        win_pct: Math.round(1000 * p.filter((x) => x > 0).length / list.length) / 10,
        pts: Math.round(p.reduce((a, b) => a + b, 0) * 10) / 10, usd: Math.round(u.reduce((a, b) => a + b, 0)),
        pf: gl > 0 ? Math.round(100 * gw / gl) / 100 : null, max_dd_usd: Math.round(dd)};
    });
  },
});

dash.calc('orb_stats', {
  title: '15m range: first extreme vs first break',
  description: 'For days where the high or the low of the 9:30–9:45 MNQ range formed first, per year and all years: how often the first break is down or up, and how often it is the side away from the extreme that formed first.',
  inputs: ['orb_days'],
  fn: (orb_days) => {
    const names = {high: 'High formed first', low: 'Low formed first'};
    const g = new Map();
    const add = (first, year, r) => { const k = first + '|' + year; if (!g.has(k)) g.set(k, {first, year, list: []}); g.get(k).list.push(r); };
    for (const r of orb_days) { const y = r.date.slice(0, 4), f = names[r.first_extreme]; add(f, 'All', r); add(f, y, r); add('All days', 'All', r); add('All days', y, r); }
    const pct = (a, n) => Math.round(1000 * a / n) / 10;
    const away = (r, col) => r[col] === (r.first_extreme === 'high' ? 'down' : 'up');
    return [...g.values()].map(({first, year, list}) => {
      const n = list.length;
      return {key: first + '|' + year, first, year, days: n,
        down_first_pct: pct(list.filter((r) => r.touch_break === 'down').length, n),
        up_first_pct: pct(list.filter((r) => r.touch_break === 'up').length, n),
        other_touch_pct: pct(list.filter((r) => away(r, 'touch_break')).length, n),
        other_close_pct: pct(list.filter((r) => away(r, 'close_break')).length, n),
        other_1100_pct: pct(list.filter((r) => away(r, 'touch_break_1100')).length, n),
        both_pct: pct(list.filter((r) => Number(r.both_sides_touched) === 1).length, n)};
    });
  },
});

const P = () => ({z: dash.params().zone || 'Top third', y: dash.params().year || 'All'});
const fmt = {int: d3.format(','), pct: (v) => d3.format('.1f')(v) + '%', pts: d3.format(',.2f'), p1: d3.format(',.1f'),
  usd: (v) => (v < 0 ? '−$' : '$') + d3.format(',')(Math.abs(v)), pf: d3.format('.2f')};
const enc = (v) => encodeURIComponent(v);

document.querySelectorAll('.on-zone').forEach((el) => el.addEventListener('change', () => dash.setParams({zone: el.value})));
document.querySelectorAll('.on-year').forEach((el) => el.addEventListener('change', () => dash.setParams({year: el.value})));
dash.onData(() => {
  document.querySelectorAll('.on-zone').forEach((el) => { el.value = P().z; });
  document.querySelectorAll('.on-year').forEach((el) => { el.value = P().y; });
});

dash.draw('z-name', (el) => { el.textContent = P().z.toLowerCase() + ' of its overnight range'; });
dash.draw('z-edge', (el) => { el.textContent = P().z === 'Bottom third' ? 'low' : 'high'; });

dash.draw('kpi', (el) => {
  const {z, y} = P(), d = dash.data('zone_stats'), k = z + '|' + y;
  el.setAttribute('data-where', 'key=' + enc(k));
  const row = d.status === 'ok' ? d.data.find((r) => r.key === k) : null;
  el.textContent = row && row[el.dataset.k] != null ? fmt[el.dataset.fmt](row[el.dataset.k]) : '—';
});

dash.draw('zones', (el) => {
  el.replaceChildren();
  const d = dash.data('zone_stats');
  if (d.status !== 'ok') return;
  const {z, y} = P();
  const order = ['Top third', 'Middle third', 'Bottom third', 'Above overnight high', 'Below overnight low', 'All days'];
  const rows = d.data.filter((r) => r.year === y).sort((a, b) => order.indexOf(a.zone) - order.indexOf(b.zone));
  for (const r of rows) {
    const tr = document.createElement('tr'); tr.dataset.key = r.key;
    if (r.zone === z) tr.className = 'sel';
    [r.zone, fmt.int(r.days), fmt.pct(r.pct_of_days), fmt.pct(r.close_up_pct), fmt.pct(r.close_down_pct), fmt.pct(r.break_high_pct),
     fmt.pct(r.break_low_pct), fmt.pct(r.high_first_pct), fmt.pct(r.low_first_pct), fmt.pts(r.median_on_range)].forEach((c) => {
      const td = document.createElement('td'); td.textContent = c; tr.appendChild(td);
    });
    if (r.zone === 'Top third' || r.zone === 'Bottom third') tr.addEventListener('click', () => dash.setParams({zone: r.zone}));
    el.appendChild(tr);
  }
});

dash.draw('sw0', (el) => { el.style.background = dash.colors[0]; });
dash.draw('sw1', (el) => { el.style.background = dash.colors[1]; });
dash.draw('sw2', (el) => { el.style.background = dash.colors[2]; });

dash.draw('years', (el) => {
  el.replaceChildren();
  const d = dash.data('zone_stats');
  if (d.status !== 'ok') return;
  const {z} = P();
  const rows = d.data.filter((r) => r.zone === z && r.year !== 'All').sort((a, b) => a.year.localeCompare(b.year));
  if (!rows.length) return;
  const keys = [['near_break_pct', 'Takes out near extreme'], ['ext10_pct', 'Goes 10+ pts beyond'], ['close_with_open_pct', "Closes in open's direction"]];
  const W = Math.max(el.clientWidth, 280), H = 260, ml = 40, mr = 8, mt = 10, mb = 24;
  const svg = d3.select(el).append('svg').attr('width', '100%').attr('viewBox', `0 0 ${W} ${H}`);
  const x0 = d3.scaleBand(rows.map((r) => r.year), [ml, W - mr]).padding(0.25);
  const x1 = d3.scaleBand(keys.map((k) => k[0]), [0, x0.bandwidth()]).padding(0.1);
  const y = d3.scaleLinear([0, 100], [H - mb, mt]);
  const ticks = [0, 25, 50, 75, 100];
  svg.append('g').selectAll('line').data(ticks).join('line').attr('x1', ml).attr('x2', W - mr).attr('y1', y).attr('y2', y).attr('stroke', 'var(--cds-chart-grid)');
  svg.append('g').selectAll('text').data(ticks).join('text').attr('x', ml - 6).attr('y', (t) => y(t)).attr('dy', '0.32em').attr('text-anchor', 'end')
    .attr('fill', 'var(--color-fg-muted)').attr('font-size', 'var(--cds-font-size-caption)').text((t) => t + '%');
  const tip = d3.select(el).append('div').attr('class', 'on-tip').style('display', 'none');
  const bw = Math.min(x1.bandwidth(), 32);
  const g = svg.append('g').selectAll('g').data(rows).join('g').attr('transform', (r) => `translate(${x0(r.year)},0)`);
  g.selectAll('rect').data((r) => keys.map((k, i) => ({r, k: k[0], i}))).join('rect')
    .attr('x', (o) => x1(o.k) + (x1.bandwidth() - bw) / 2).attr('width', bw)
    .attr('y', (o) => y(o.r[o.k])).attr('height', (o) => y(0) - y(o.r[o.k])).attr('rx', 2).attr('fill', (o) => dash.colors[o.i]);
  g.append('rect').attr('x', 0).attr('y', mt).attr('width', x0.bandwidth()).attr('height', H - mt - mb).attr('fill', 'transparent')
    .on('pointermove', (ev, r) => {
      tip.selectAll('*').remove();
      tip.append('div').attr('class', 'd').text(r.year + ' · ' + d3.format(',')(r.days) + ' days');
      keys.forEach((k, i) => { const ln = tip.append('div'); ln.append('i').attr('class', 'on-sw').style('background', dash.colors[i]); ln.append('span').text(k[1] + ': ' + d3.format('.1f')(r[k[0]]) + '%'); });
      const tw = tip.style('display', null).node().offsetWidth;
      const cx = (x0(r.year) + x0.bandwidth() / 2) / W * el.clientWidth;
      tip.style('left', Math.min(Math.max(cx - tw / 2, 0), el.clientWidth - tw) + 'px').style('top', '0px');
    })
    .on('pointerleave', () => tip.style('display', 'none'));
  svg.append('line').attr('x1', ml).attr('x2', W - mr).attr('y1', y(50)).attr('y2', y(50)).attr('stroke', 'var(--cds-chart-reference)').attr('stroke-dasharray', '4 3');
  svg.append('line').attr('x1', ml).attr('x2', W - mr).attr('y1', y(0)).attr('y2', y(0)).attr('stroke', 'var(--cds-chart-axis)');
  svg.append('g').selectAll('text').data(rows).join('text').attr('x', (r) => x0(r.year) + x0.bandwidth() / 2).attr('y', H - 6)
    .attr('text-anchor', 'middle').attr('fill', 'var(--color-fg-muted)').attr('font-size', 'var(--cds-font-size-caption)').text((r) => r.year);
});

dash.draw('orb-kpi', (el) => {
  const k = el.dataset.first + '|' + P().y, d = dash.data('orb_stats');
  el.setAttribute('data-where', 'key=' + enc(k));
  const row = d.status === 'ok' ? d.data.find((r) => r.key === k) : null;
  el.textContent = row && row[el.dataset.k] != null ? fmt[el.dataset.fmt](row[el.dataset.k]) : '—';
});

dash.draw('orb-rows', (el) => {
  el.replaceChildren();
  const d = dash.data('orb_stats');
  if (d.status !== 'ok') return;
  const order = ['High formed first', 'Low formed first', 'All days'];
  for (const r of d.data.filter((r) => r.year === P().y).sort((a, b) => order.indexOf(a.first) - order.indexOf(b.first))) {
    const tr = document.createElement('tr'); tr.dataset.key = r.key;
    [r.first, fmt.int(r.days), fmt.pct(r.down_first_pct), fmt.pct(r.up_first_pct), fmt.pct(r.other_touch_pct), fmt.pct(r.other_close_pct), fmt.pct(r.other_1100_pct), fmt.pct(r.both_pct)].forEach((c) => {
      const td = document.createElement('td'); td.textContent = c; tr.appendChild(td);
    });
    el.appendChild(tr);
  }
});

dash.draw('orb-sw0', (el) => { el.style.background = dash.colors[0]; });
dash.draw('orb-sw1', (el) => { el.style.background = dash.colors[1]; });

dash.draw('orb-years', (el) => {
  el.replaceChildren();
  const d = dash.data('orb_stats');
  if (d.status !== 'ok') return;
  const series = [['High formed first', 'down_first_pct', 'High formed first, low breaks first'], ['Low formed first', 'up_first_pct', 'Low formed first, high breaks first']];
  const years = [...new Set(d.data.filter((r) => r.year !== 'All').map((r) => r.year))].sort();
  if (!years.length) return;
  const rows = years.map((yr) => ({year: yr, vals: series.map((s) => d.data.find((r) => r.key === s[0] + '|' + yr)), n: d.data.filter((r) => r.year === yr && r.first !== 'All days').reduce((a, r) => a + r.days, 0)}));
  const W = Math.max(el.clientWidth, 280), H = 260, ml = 40, mr = 8, mt = 10, mb = 24;
  const svg = d3.select(el).append('svg').attr('width', '100%').attr('viewBox', `0 0 ${W} ${H}`);
  const x0 = d3.scaleBand(years, [ml, W - mr]).padding(0.25);
  const x1 = d3.scaleBand([0, 1], [0, x0.bandwidth()]).padding(0.1);
  const y = d3.scaleLinear([0, 100], [H - mb, mt]);
  const ticks = [0, 25, 50, 75, 100];
  svg.append('g').selectAll('line').data(ticks).join('line').attr('x1', ml).attr('x2', W - mr).attr('y1', y).attr('y2', y).attr('stroke', 'var(--cds-chart-grid)');
  svg.append('g').selectAll('text').data(ticks).join('text').attr('x', ml - 6).attr('y', (t) => y(t)).attr('dy', '0.32em').attr('text-anchor', 'end')
    .attr('fill', 'var(--color-fg-muted)').attr('font-size', 'var(--cds-font-size-caption)').text((t) => t + '%');
  const tip = d3.select(el).append('div').attr('class', 'on-tip').style('display', 'none');
  const bw = Math.min(x1.bandwidth(), 32);
  const g = svg.append('g').selectAll('g').data(rows).join('g').attr('transform', (r) => `translate(${x0(r.year)},0)`);
  g.selectAll('rect').data((r) => r.vals.map((v, i) => ({v, i}))).join('rect')
    .attr('x', (o) => x1(o.i) + (x1.bandwidth() - bw) / 2).attr('width', bw)
    .attr('y', (o) => y(o.v ? o.v[series[o.i][1]] : 0)).attr('height', (o) => y(0) - y(o.v ? o.v[series[o.i][1]] : 0)).attr('rx', 2).attr('fill', (o) => dash.colors[o.i]);
  g.append('rect').attr('x', 0).attr('y', mt).attr('width', x0.bandwidth()).attr('height', H - mt - mb).attr('fill', 'transparent')
    .on('pointermove', (ev, r) => {
      tip.selectAll('*').remove();
      tip.append('div').attr('class', 'd').text(r.year + ' · ' + d3.format(',')(r.n) + ' days');
      series.forEach((s, i) => { const ln = tip.append('div'); ln.append('i').attr('class', 'on-sw').style('background', dash.colors[i]); ln.append('span').text(s[2] + ': ' + (r.vals[i] ? d3.format('.1f')(r.vals[i][s[1]]) + '% of ' + d3.format(',')(r.vals[i].days) : '—')); });
      const tw = tip.style('display', null).node().offsetWidth;
      const cx = (x0(r.year) + x0.bandwidth() / 2) / W * el.clientWidth;
      tip.style('left', Math.min(Math.max(cx - tw / 2, 0), el.clientWidth - tw) + 'px').style('top', '0px');
    })
    .on('pointerleave', () => tip.style('display', 'none'));
  svg.append('line').attr('x1', ml).attr('x2', W - mr).attr('y1', y(50)).attr('y2', y(50)).attr('stroke', 'var(--cds-chart-reference)').attr('stroke-dasharray', '4 3');
  svg.append('line').attr('x1', ml).attr('x2', W - mr).attr('y1', y(0)).attr('y2', y(0)).attr('stroke', 'var(--cds-chart-axis)');
  svg.append('g').selectAll('text').data(rows).join('text').attr('x', (r) => x0(r.year) + x0.bandwidth() / 2).attr('y', H - 6)
    .attr('text-anchor', 'middle').attr('fill', 'var(--color-fg-muted)').attr('font-size', 'var(--cds-font-size-caption)').text((r) => r.year);
});

dash.draw('bt', (el) => {
  el.replaceChildren();
  const d = dash.data('trade_stats');
  if (d.status !== 'ok') return;
  const {y} = P();
  for (const r of d.data.filter((r) => r.year === y).sort((a, b) => a.version.localeCompare(b.version))) {
    const tr = document.createElement('tr'); tr.dataset.key = r.key;
    [r.version, fmt.int(r.trades), fmt.pct(r.win_pct), fmt.p1(r.pts), fmt.usd(r.usd), r.pf == null ? '—' : fmt.pf(r.pf), fmt.usd(r.max_dd_usd)].forEach((c, i) => {
      const td = document.createElement('td'); td.textContent = c;
      if (i === 3 || i === 4) td.className = r.usd < 0 ? 'neg' : 'pos';
      tr.appendChild(td);
    });
    el.appendChild(tr);
  }
});

dash.draw('log', (el) => {
  el.replaceChildren();
  const d = dash.data('days');
  if (d.status !== 'ok') return;
  const {z, y} = P();
  const rows = d.data.filter((r) => r.zone === z && (y === 'All' || r.date.slice(0, 4) === y)).sort((a, b) => (a.date < b.date ? 1 : -1));
  for (const r of rows) {
    const tr = document.createElement('tr');
    [r.date, fmt.pts(Number(r.on_high)), fmt.pts(Number(r.on_low)), fmt.pts(Number(r.on_range)), fmt.pts(Number(r.open)), fmt.p1(Number(r.open_pos_pct)),
     fmt.pts(Number(r.rth_high)), fmt.pts(Number(r.rth_low)), fmt.pts(Number(r.rth_close)), r.first_break].forEach((c) => {
      const td = document.createElement('td'); td.textContent = c; tr.appendChild(td);
    });
    el.appendChild(tr);
  }
});

dash.calc('fail_stats', {
  title: 'Failed opening-range break stats',
  description: 'Per opening range (15m, 30m), break side and year: break days, share that fail, how often and how fast price reaches the 50% midpoint after the failure close, how often before a new extreme, and a stop-at-extreme, target-at-50% simulation.',
  inputs: ['fail_days'],
  fn: (fail_days) => {
    const g = new Map();
    const add = (r, y) => { const k = r.range + '|' + r.side + '|' + y; if (!g.has(k)) g.set(k, {range: r.range, side: r.side, year: y, list: []}); g.get(k).list.push(r); };
    for (const r of fail_days) { add(r, 'All'); add(r, r.date.slice(0, 4)); }
    const pct = (a, n) => (n ? Math.round(1000 * a / n) / 10 : null);
    const med = (a) => { if (!a.length) return null; const s = [...a].sort((x, y) => x - y), m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
    const mean = (a) => (a.length ? Math.round(10 * a.reduce((x, y) => x + y, 0) / a.length) / 10 : null);
    const N = Number, has = (x) => x !== '' && x != null;
    return [...g.values()].map(({range, side, year, list}) => {
      const failed = list.filter((r) => N(r.failed) === 1), v = failed.filter((r) => N(r.already_mid) === 0);
      const mins = v.filter((r) => has(r.mins_to_mid)).map((r) => N(r.mins_to_mid));
      const u = v.map((r) => N(r.usd));
      const gw = u.filter((x) => x > 0).reduce((a, b) => a + b, 0), gl = -u.filter((x) => x <= 0).reduce((a, b) => a + b, 0);
      return {key: range + '|' + side + '|' + year, range, side, year, side_label: side === 'high' ? 'High (price falls back)' : 'Low (price rises back)',
        break_days: list.length, failed_pct: pct(failed.length, list.length), failures: v.length,
        hit_pct: pct(mins.length, v.length), w30_pct: pct(mins.filter((x) => x <= 30).length, v.length), w60_pct: pct(mins.filter((x) => x <= 60).length, v.length),
        before_ext_pct: pct(v.filter((r) => N(r.mid_before_ext) === 1).length, v.length), median_min: med(mins),
        avg_risk: mean(v.map((r) => N(r.risk_pts))), avg_reward: mean(v.map((r) => N(r.reward_pts))),
        pf: gl > 0 ? Math.round(100 * gw / gl) / 100 : null, net_usd: Math.round(u.reduce((a, b) => a + b, 0))};
    });
  },
});

dash.draw('fail-kpi', (el) => {
  const k = el.dataset.r + '|' + el.dataset.s + '|' + P().y, d = dash.data('fail_stats');
  el.setAttribute('data-where', 'key=' + enc(k));
  el.setAttribute('data-field', el.dataset.k);
  const row = d.status === 'ok' ? d.data.find((r) => r.key === k) : null;
  el.textContent = row && row[el.dataset.k] != null ? fmt.pct(row[el.dataset.k]) : '—';
});

dash.draw('fail-rows', (el) => {
  el.replaceChildren();
  const d = dash.data('fail_stats');
  if (d.status !== 'ok') return;
  const order = ['15m|high', '15m|low', '30m|high', '30m|low'];
  const rows = d.data.filter((r) => r.year === P().y).sort((a, b) => order.indexOf(a.range + '|' + a.side) - order.indexOf(b.range + '|' + b.side));
  const num = (v, f) => (v == null ? '—' : f(v));
  for (const r of rows) {
    const tr = document.createElement('tr'); tr.dataset.key = r.key;
    [r.range, r.side_label, fmt.int(r.break_days), num(r.failed_pct, fmt.pct), fmt.int(r.failures), num(r.hit_pct, fmt.pct), num(r.w30_pct, fmt.pct), num(r.w60_pct, fmt.pct),
     num(r.before_ext_pct, fmt.pct), num(r.median_min, (v) => fmt.int(Math.round(v))), num(r.avg_risk, fmt.p1), num(r.avg_reward, fmt.p1), num(r.pf, fmt.pf), num(r.net_usd, fmt.usd)].forEach((c, i) => {
      const td = document.createElement('td'); td.textContent = c;
      if (i === 13 && r.net_usd != null) td.className = r.net_usd < 0 ? 'neg' : 'pos';
      tr.appendChild(td);
    });
    el.appendChild(tr);
  }
});

dash.calc('candle_stats', {
  title: 'First candle direction stats',
  description: 'For the first 1-min and 5-min MNQ candles, by body size and year: how often the 15m, 30m and 1h ranges break first in the candle\'s direction, and how often the day closes that way.',
  inputs: ['candle_days'],
  fn: (candle_days) => {
    const cands = [['1-min', 'c1'], ['5-min', 'c5']];
    const buckets = [['Any body', 0, 2], ['Under 30%', 0, 0.3], ['30–50%', 0.3, 0.5], ['50–70%', 0.5, 0.7], ['70% and up', 0.7, 2], ['80% and up', 0.8, 2], ['90% and up', 0.9, 2]];
    const years = ['All', ...new Set(candle_days.map((r) => r.date.slice(0, 4)))];
    const pct = (a, n) => Math.round(1000 * a / n) / 10;
    const out = [];
    for (const [cn, c] of cands) for (const [bn, lo, hi] of buckets) for (const y of years) {
      const list = candle_days.filter((r) => r[c + '_dir'] !== 'flat' && Number(r[c + '_body']) >= lo && Number(r[c + '_body']) < hi && (y === 'All' || r.date.slice(0, 4) === y));
      if (!list.length) continue;
      const same = (col) => pct(list.filter((r) => r[col] === r[c + '_dir']).length, list.length);
      out.push({key: [cn, bn, y].join('|'), candle: cn, body: bn, year: y, days: list.length,
        brk15_pct: same('brk_15m'), brk30_pct: same('brk_30m'), brk1h_pct: same('brk_1h'),
        close_from_candle_pct: same(c === 'c1' ? 'day_vs_c1close' : 'day_vs_c5close'), close_from_open_pct: same('day_dir')});
    }
    return out;
  },
});

dash.draw('fc-kpi', (el) => {
  const k = el.dataset.c + '|' + P().y, d = dash.data('candle_stats');
  el.setAttribute('data-where', 'key=' + enc(k));
  el.setAttribute('data-field', el.dataset.k);
  const row = d.status === 'ok' ? d.data.find((r) => r.key === k) : null;
  el.textContent = row && row[el.dataset.k] != null ? (el.dataset.fmt === 'int' ? fmt.int(row[el.dataset.k]) : fmt.pct(row[el.dataset.k])) : '—';
});

dash.draw('fc-rows', (el) => {
  el.replaceChildren();
  const d = dash.data('candle_stats');
  if (d.status !== 'ok') return;
  const y = P().y;
  for (const r of d.data.filter((r) => r.year === y)) {
    const tr = document.createElement('tr'); tr.dataset.key = r.key;
    if (r.body === '80% and up') tr.className = 'sel';
    [r.candle, r.body, fmt.int(r.days), fmt.pct(r.brk15_pct), fmt.pct(r.brk30_pct), fmt.pct(r.brk1h_pct), fmt.pct(r.close_from_candle_pct), fmt.pct(r.close_from_open_pct)].forEach((c) => {
      const td = document.createElement('td'); td.textContent = c; tr.appendChild(td);
    });
    el.appendChild(tr);
  }
});
