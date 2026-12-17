// Minimal stand-in for the Claude dashboard runtime: loads the CSV datasets,
// runs the calculations and redraws the page when a filter changes.
(function () {
  'use strict';
  const files = {
    days: 'data/mes_overnight_days.csv',
    trades: 'data/mes_overnight_1R_trades.csv',
    orb_days: 'data/mnq_15m_range_first_extreme.csv',
    fail_days: 'data/mnq_failed_orb_breaks.csv',
    candle_days: 'data/mnq_first_candle_days.csv',
  };
  const rows = {};
  const calcs = {};
  const calcCache = {};
  const draws = {};
  const listeners = [];
  let params = {};
  let status = 'loading';
  let message = '';

  function data(id) {
    if (status !== 'ok') return {status, data: calcs[id] ? null : [], message};
    if (rows[id]) return {status: 'ok', data: rows[id], columns: rows[id].columns};
    if (calcs[id]) {
      if (!(id in calcCache)) calcCache[id] = calcs[id].fn(...calcs[id].inputs.map((i) => data(i).data));
      return {status: 'ok', data: calcCache[id]};
    }
    return {status: 'missing', data: []};
  }

  function render() {
    for (const [name, fn] of Object.entries(draws)) {
      document.querySelectorAll('[data-draw="' + name + '"]').forEach((el) => {
        try { fn(el); } catch (e) { console.error('draw ' + name, e); }
      });
    }
    for (const fn of listeners) {
      try { fn(); } catch (e) { console.error(e); }
    }
  }

  function readHash() {
    const p = new URLSearchParams(location.hash.slice(1));
    const out = {};
    for (const [k, v] of p) out[k] = v;
    return out;
  }

  function writeHash() {
    const p = new URLSearchParams(params).toString();
    history.replaceState(null, '', p ? '#' + p : location.pathname + location.search);
  }

  window.dash = {
    data,
    calc(id, spec) { calcs[id] = spec; },
    loader() {},
    draw(name, fn) { draws[name] = fn; },
    onData(fn) { listeners.push(fn); try { fn(); } catch (e) { /* not loaded yet */ } },
    params() { return params; },
    setParams(p) { params = Object.assign({}, params, p); writeHash(); render(); },
    resetParams() { params = {}; writeHash(); render(); },
    refresh() {},
    setLink() {},
    colors: ['#4de1d2', '#ff9f5a', '#a78bfa', '#a3e635'],
  };

  params = readHash();

  // Same result as d3.csvParse (array of row objects plus .columns), but without
  // d3's new Function() converter, so the page works under a CSP with no 'unsafe-eval'.
  function parseCsv(text) {
    const all = d3.csvParseRows(text);
    const columns = all.shift() || [];
    const out = all.map((r) => {
      const o = {};
      columns.forEach((c, i) => { o[c] = r[i] === undefined ? '' : r[i]; });
      return o;
    });
    out.columns = columns;
    return out;
  }


  function start() {
    Promise.all(Object.entries(files).map(([id, url]) =>
      fetch(url).then((r) => {
        if (!r.ok) throw new Error(url + ' ' + r.status);
        return r.text();
      }).then((t) => { rows[id] = parseCsv(t); })
    )).then(() => {
      status = 'ok';
      document.documentElement.classList.add('dash-ready');
      render();
    }).catch((e) => {
      status = 'error';
      message = String(e);
      const box = document.getElementById('dash-error');
      if (box) { box.hidden = false; box.textContent = 'The data could not be loaded. ' + message; }
    });

    let w = window.innerWidth;
    window.addEventListener('resize', () => {
      if (Math.abs(window.innerWidth - w) < 40) return;
      w = window.innerWidth;
      if (status === 'ok') render();
    });
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start);
  else start();
})();
