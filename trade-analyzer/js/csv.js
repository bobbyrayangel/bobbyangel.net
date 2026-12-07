/* CSV, number, date and side parsing. Everything runs locally in the browser. */
var TA = window.TA || (window.TA = {});

TA.csv = (function () {
  'use strict';

  function parseRows(text, delim) {
    var rows = [], row = [], field = '', inQ = false, i = 0, n = text.length, c;
    while (i < n) {
      c = text[i];
      if (inQ) {
        if (c === '"') {
          if (text[i + 1] === '"') { field += '"'; i += 2; continue; }
          inQ = false; i++; continue;
        }
        field += c; i++; continue;
      }
      if (c === '"' && field.trim() === '') { field = ''; inQ = true; i++; continue; }
      if (c === delim) { row.push(field); field = ''; i++; continue; }
      if (c === '\r') { i++; continue; }
      if (c === '\n') { row.push(field); rows.push(row); row = []; field = ''; i++; continue; }
      field += c; i++;
    }
    if (field !== '' || row.length) { row.push(field); rows.push(row); }
    return rows.filter(function (r) { return r.some(function (v) { return String(v).trim() !== ''; }); });
  }

  function detectDelimiter(text) {
    var sample = text.slice(0, 20000);
    var best = ',', bestScore = -1;
    [',', ';', '\t', '|'].forEach(function (d) {
      var rows = parseRows(sample, d).slice(0, 15);
      if (!rows.length) return;
      var counts = rows.map(function (r) { return r.length; });
      var max = Math.max.apply(null, counts);
      if (max < 2) return;
      var same = counts.filter(function (c) { return c === max; }).length;
      var score = same * 100 + max;
      if (score > bestScore) { bestScore = score; best = d; }
    });
    return best;
  }

  /** Parse CSV text into {headers, rows, delimiter}. Finds the header row and de-duplicates names. */
  function parseTable(text) {
    if (text.charCodeAt(0) === 0xFEFF) text = text.slice(1);
    var delim = detectDelimiter(text);
    var rows = parseRows(text, delim);
    if (!rows.length) return { headers: [], rows: [], delimiter: delim };
    var maxLen = Math.max.apply(null, rows.slice(0, 50).map(function (r) { return r.length; }));
    var hi = 0;
    for (var i = 0; i < Math.min(rows.length, 30); i++) {
      var r = rows[i];
      var filled = r.filter(function (v) { return String(v).trim() !== ''; });
      var textual = filled.filter(function (v) { return !isFinite(parseNumber(v)) && !isFinite(parseDate(v)); });
      if (r.length >= maxLen * 0.8 && filled.length >= 2 && textual.length >= filled.length * 0.6) { hi = i; break; }
    }
    var seen = {};
    var headers = rows[hi].map(function (h, j) {
      var name = String(h).trim() || ('Column ' + (j + 1));
      if (seen[name]) { seen[name]++; name = name + ' (' + seen[name] + ')'; } else seen[name] = 1;
      return name;
    });
    while (headers.length < maxLen) headers.push('Column ' + (headers.length + 1));
    var body = rows.slice(hi + 1).map(function (r) {
      var out = r.map(function (v) { return String(v).trim(); });
      while (out.length < headers.length) out.push('');
      return out;
    });
    return { headers: headers, rows: body, delimiter: delim };
  }

  /** "1,234.50", "(12.5)", "$-3", "1.234,5", "12.5 USD" -> number (NaN if not numeric). */
  function parseNumber(v) {
    if (v == null) return NaN;
    if (typeof v === 'number') return v;
    var s = String(v).trim();
    if (!s) return NaN;
    var neg = false;
    if (/^\(.*\)$/.test(s)) { neg = true; s = s.slice(1, -1); }
    s = s.replace(/[\s$€£¥₹'" +]/g, '').replace(/^[A-Za-z]{3}(?=[-\d.])/, '').replace(/[A-Za-z]{3}$/, '').replace(/%$/, '');
    if (/-$/.test(s) && !/^-/.test(s)) { neg = !neg; s = s.slice(0, -1); }
    if (!/^-?[\d.,]+(e-?\d+)?$/i.test(s)) return NaN;
    var lc = s.lastIndexOf(','), ld = s.lastIndexOf('.');
    if (lc > -1 && ld > -1) {
      s = lc > ld ? s.replace(/\./g, '').replace(',', '.') : s.replace(/,/g, '');
    } else if (lc > -1) {
      s = /^-?\d{1,3}(,\d{3})+$/.test(s) ? s.replace(/,/g, '') : s.replace(',', '.');
    } else if ((s.match(/\./g) || []).length > 1) {
      s = s.replace(/\./g, ''); // 1.234.567
    }
    var x = Number(s);
    if (!isFinite(x)) return NaN;
    return neg ? -x : x;
  }

  function mk(y, mo, d, h, mi, sec, frac, ampm) {
    h = +h || 0;
    if (ampm) { var pm = /p/i.test(ampm); if (pm && h < 12) h += 12; if (!pm && h === 12) h = 0; }
    if (mo < 1 || mo > 12 || d < 1 || d > 31) return NaN;
    var ms = frac ? Math.round(Number('0.' + frac) * 1000) : 0;
    return new Date(y, mo - 1, d, h, +mi || 0, +sec || 0, ms).getTime();
  }

  var RE_YMD = /^(\d{4})[-./](\d{1,2})[-./](\d{1,2})(?:[T\s,]+(\d{1,2}):(\d{2})(?::(\d{2})(?:[.,](\d+))?)?\s*([AaPp][Mm])?)?/;
  var RE_DMY = /^(\d{1,2})[-./](\d{1,2})[-./](\d{2,4})(?:[T\s,]+(\d{1,2}):(\d{2})(?::(\d{2})(?:[.,](\d+))?)?\s*([AaPp][Mm])?)?/;

  /**
   * Parse a timestamp to local epoch ms. Times are read as written (no time-zone shifting),
   * so trades and price data line up as long as both files use the same clock.
   * dayFirst: true = DD/MM/YYYY, false = MM/DD/YYYY, undefined = guess per value.
   */
  function parseDate(v, dayFirst) {
    if (v == null) return NaN;
    var s = String(v).trim();
    if (!s) return NaN;
    if (/^\d{9,13}(\.\d+)?$/.test(s)) { var x = Number(s); return x < 1e11 ? x * 1000 : x; }
    if (/^-?[\d.,]+$/.test(s)) return NaN;
    var m = s.match(RE_YMD);
    if (m) return mk(+m[1], +m[2], +m[3], m[4], m[5], m[6], m[7], m[8]);
    m = s.match(RE_DMY);
    if (m) {
      var a = +m[1], b = +m[2], y = +m[3];
      if (y < 100) y += 2000;
      var df = dayFirst === true || (dayFirst !== false && a > 12);
      return df ? mk(y, b, a, m[4], m[5], m[6], m[7], m[8]) : mk(y, a, b, m[4], m[5], m[6], m[7], m[8]);
    }
    if (!/[a-z]{3}/i.test(s)) return NaN;
    var t = Date.parse(s);
    return isNaN(t) ? NaN : t;
  }

  /** Look at a column's values to decide whether "05/08/2026" means 5 Aug (true) or May 8 (false). */
  function guessDayFirst(values) {
    var firstBig = 0, secondBig = 0;
    values.forEach(function (v) {
      var m = String(v || '').trim().match(RE_DMY);
      if (!m) return;
      if (+m[1] > 12) firstBig++;
      if (+m[2] > 12) secondBig++;
    });
    if (firstBig && !secondBig) return true;
    return false;
  }

  function isTimeOnly(v) { return /^\d{1,2}:\d{2}(:\d{2}(\.\d+)?)?\s*([AaPp][Mm])?$/.test(String(v || '').trim()); }

  /** "Buy", "LONG", "Sell short", "B" -> 1 / -1; anything else -> 0 */
  function parseSide(v) {
    var s = String(v == null ? '' : v).toLowerCase().replace(/[^a-z0-9-]/g, '');
    if (!s) return 0;
    if (/^(buy|long|bot|bought|b|l|lng|bto|1)$/.test(s) || /^(buy|long)/.test(s)) return 1;
    if (/^(sell|short|sld|sold|s|sh|sht|sto|ss|-1)$/.test(s) || /^(sell|short)/.test(s)) return -1;
    return 0;
  }

  return {
    parseTable: parseTable, parseNumber: parseNumber, parseDate: parseDate,
    guessDayFirst: guessDayFirst, isTimeOnly: isTimeOnly, parseSide: parseSide
  };
})();
