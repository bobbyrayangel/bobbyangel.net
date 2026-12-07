/* Automatic column detection: header aliases first, then a look at the values. */
var TA = window.TA || (window.TA = {});

TA.detect = (function () {
  'use strict';
  var P = TA.csv;
  function norm(s) { return String(s || '').toLowerCase().replace(/[^a-z0-9]/g, ''); }

  // Order inside each alias list = preference. Keep aliases normalised (lowercase, no spaces/punctuation).
  var TRADE_FIELDS = [
    { key: 'symbol', label: 'Symbol / instrument', kind: 'text',
      aliases: ['symbol', 'ticker', 'instrument', 'item', 'market', 'contract', 'asset', 'pair', 'security', 'underlying', 'product', 'sym', 'currencypair', 'stock', 'name'] },
    { key: 'side', label: 'Direction (long / short)', kind: 'side',
      aliases: ['side', 'direction', 'longshort', 'buysell', 'tradedirection', 'positiontype', 'marketposition', 'tradetype', 'position', 'type', 'action', 'dir', 'bs'] },
    { key: 'qty', label: 'Size (contracts / shares / lots)', kind: 'number',
      aliases: ['qty', 'quantity', 'size', 'volume', 'lots', 'lot', 'contracts', 'shares', 'units', 'positionsize', 'filledqty', 'tradesize', 'lotsize', 'vol', 'amount'] },
    { key: 'entryTime', label: 'Entry time', kind: 'date',
      aliases: ['entrytime', 'opentime', 'entrydate', 'opendate', 'entrydatetime', 'opendatetime', 'timeopen', 'dateopen', 'timein', 'datetimein', 'entered', 'opened', 'entrytimestamp', 'opentimestamp', 'buytime', 'starttime', 'datetime', 'date', 'time', 'timestamp', 'tradedate', 'start'] },
    { key: 'exitTime', label: 'Exit time', kind: 'date',
      aliases: ['exittime', 'closetime', 'exitdate', 'closedate', 'exitdatetime', 'closedatetime', 'timeclose', 'dateclose', 'timeout', 'datetimeout', 'exited', 'closed', 'exittimestamp', 'closetimestamp', 'selltime', 'endtime', 'end'] },
    { key: 'entryPrice', label: 'Entry price', kind: 'number',
      aliases: ['entryprice', 'openprice', 'priceopen', 'entry', 'avgentryprice', 'averageentryprice', 'entryavg', 'pricein', 'fillprice', 'openingprice', 'entrypx', 'openrate', 'price', 'avgprice', 'buyprice'] },
    { key: 'exitPrice', label: 'Exit price', kind: 'number',
      aliases: ['exitprice', 'closeprice', 'priceclose', 'exit', 'avgexitprice', 'averageexitprice', 'exitavg', 'priceout', 'closingprice', 'exitpx', 'closerate', 'price2', 'sellprice'] },
    { key: 'sl', label: 'Stop loss (price)', kind: 'number',
      aliases: ['stoploss', 'sl', 'stop', 'stopprice', 'initialstop', 'stoplevel', 'slprice', 'stoplossprice', 'protectivestop'] },
    { key: 'tp', label: 'Take profit (price)', kind: 'number',
      aliases: ['takeprofit', 'tp', 'target', 'targetprice', 'profittarget', 'tpprice', 'takeprofitprice', 'limitprice', 'profitlevel', 'limit'] },
    { key: 'pnl', label: 'Profit / loss', kind: 'number',
      aliases: ['netpnl', 'netpl', 'netprofit', 'pnl', 'pl', 'profit', 'profitloss', 'realizedpnl', 'realizedpl', 'realisedpnl', 'netprofitloss', 'gainloss', 'closedpnl', 'tradepnl', 'tradepl', 'pnlusd', 'profitusd', 'netamount', 'result', 'netresult', 'gain', 'realized', 'net'] },
    { key: 'commission', label: 'Commission / fees', kind: 'number',
      aliases: ['commission', 'commissions', 'comm', 'fees', 'fee', 'totalfees', 'brokerage'] },
    { key: 'swap', label: 'Swap / financing', kind: 'number',
      aliases: ['swap', 'swaps', 'rollover', 'financing', 'overnightfee'] }
  ];

  var OHLC_FIELDS = [
    { key: 'time', label: 'Bar time (or date)', kind: 'date',
      aliases: ['datetime', 'timestamp', 'time', 'date', 'datetimeutc', 'bartime', 'opentime', 'gmttime', 'localtime', 'timeutc', 'dateutc', 'day'] },
    { key: 'time2', label: 'Separate time-of-day column', kind: 'timeonly', aliases: [] },
    { key: 'open', label: 'Open', kind: 'number', aliases: ['open', 'o', 'openprice', 'opening', 'first'] },
    { key: 'high', label: 'High', kind: 'number', aliases: ['high', 'h', 'highprice', 'max'] },
    { key: 'low', label: 'Low', kind: 'number', aliases: ['low', 'l', 'lowprice', 'min'] },
    { key: 'close', label: 'Close', kind: 'number', aliases: ['close', 'c', 'closeprice', 'last', 'closing', 'price'] },
    { key: 'symbol', label: 'Symbol (optional)', kind: 'text', aliases: ['symbol', 'ticker', 'instrument', 'pair', 'contract', 'market', 'asset', 'sym'] }
  ];

  // Words that disqualify a header in the loose "contains" pass.
  var EXCLUDE = {
    pnl: ['max', 'mae', 'mfe', 'runup', 'drawdown', 'cum', 'balance', 'percent', 'pct', 'pips', 'points', 'ticks', 'take', 'target'],
    entryPrice: ['stop', 'take', 'target', 'limit'], exitPrice: ['stop', 'take', 'target', 'limit'],
    qty: ['pnl', 'profit'], symbol: ['account', 'strategy', 'user', 'file'], entryTime: ['close', 'exit'], exitTime: ['open', 'entry']
  };
  var LOOSE_ORDER = ['sl', 'tp', 'commission', 'swap', 'exitTime', 'entryTime', 'exitPrice', 'entryPrice', 'pnl', 'qty', 'side', 'symbol'];

  function sampleValues(table, col, n) {
    var out = [];
    for (var i = 0; i < table.rows.length && out.length < (n || 200); i++) {
      var v = table.rows[i][col];
      if (v != null && String(v).trim() !== '') out.push(v);
    }
    return out;
  }

  function fractionOk(values, fn) {
    if (!values.length) return 1;
    return values.filter(fn).length / values.length;
  }

  function valueFits(kind, values) {
    if (kind === 'number') return fractionOk(values, function (v) { return isFinite(P.parseNumber(v)); }) >= 0.6;
    if (kind === 'date') return fractionOk(values, function (v) { return isFinite(P.parseDate(v)) || P.isTimeOnly(v); }) >= 0.6;
    if (kind === 'side') return fractionOk(values, function (v) { return P.parseSide(v) !== 0 || /^(balance|deposit|withdraw|credit)/i.test(v); }) >= 0.6;
    if (kind === 'timeonly') return fractionOk(values, P.isTimeOnly) >= 0.8;
    return true;
  }

  function byAliases(table, fields, map, how) {
    var normed = table.headers.map(norm);
    var used = {};
    function take(f, col, tag) { map[f.key] = col; how[f.key] = tag; used[col] = true; }
    function fits(f, col) { return valueFits(f.kind, sampleValues(table, col)); }
    // pass 1: exact alias match
    fields.forEach(function (f) {
      if (map[f.key] >= 0) return;
      for (var a = 0; a < f.aliases.length; a++) {
        for (var c = 0; c < normed.length; c++) {
          if (used[c] || normed[c] !== f.aliases[a]) continue;
          if (f.key === 'pnl' && /%/.test(table.headers[c])) continue;
          if (!fits(f, c)) continue;
          take(f, c, 'header'); return;
        }
      }
    });
    Object.keys(map).forEach(function (k) { if (map[k] >= 0) used[map[k]] = true; });
    // pass 2: header contains an alias (only aliases of 4+ letters, to avoid "sl" matching "sell")
    var order = fields.map(function (f) { return f.key; });
    var loose = LOOSE_ORDER.filter(function (k) { return order.indexOf(k) >= 0; })
      .concat(order.filter(function (k) { return LOOSE_ORDER.indexOf(k) < 0; }));
    loose.forEach(function (key) {
      var f = fields.filter(function (x) { return x.key === key; })[0];
      if (!f || map[key] >= 0) return;
      var ex = EXCLUDE[key] || [];
      for (var a = 0; a < f.aliases.length; a++) {
        var al = f.aliases[a];
        if (al.length < 4) continue;
        for (var c = 0; c < normed.length; c++) {
          if (used[c] || normed[c].indexOf(al) < 0) continue;
          if (ex.some(function (w) { return normed[c].indexOf(w) >= 0 || table.headers[c].indexOf(w) >= 0; })) continue;
          if (key === 'pnl' && /%/.test(table.headers[c])) continue;
          if (!fits(f, c)) continue;
          take(f, c, 'header'); return;
        }
      }
    });
    return used;
  }

  function emptyMap(fields) {
    var map = {}, how = {};
    fields.forEach(function (f) { map[f.key] = -1; how[f.key] = ''; });
    return { map: map, how: how };
  }

  function detectTrades(table) {
    var r = emptyMap(TRADE_FIELDS), map = r.map, how = r.how;
    var used = byAliases(table, TRADE_FIELDS, map, how);
    var free = table.headers.map(function (_, i) { return i; }).filter(function (i) { return !used[i]; });
    // content fallback: direction column
    if (map.side < 0) {
      for (var i = 0; i < free.length; i++) {
        var vals = sampleValues(table, free[i]);
        if (vals.length && fractionOk(vals, function (v) { return P.parseSide(v) !== 0 && !isFinite(P.parseNumber(v)); }) >= 0.8) {
          map.side = free[i]; how.side = 'values'; free.splice(i, 1); break;
        }
      }
    }
    // content fallback: date columns
    if (map.entryTime < 0 || map.exitTime < 0) {
      var dateCols = free.filter(function (c) {
        var vals = sampleValues(table, c);
        return vals.length && fractionOk(vals, function (v) { return isFinite(P.parseDate(v)); }) >= 0.8;
      });
      if (map.entryTime < 0 && dateCols.length) { map.entryTime = dateCols.shift(); how.entryTime = 'values'; }
      if (map.exitTime < 0 && dateCols.length) { map.exitTime = dateCols.shift(); how.exitTime = 'values'; }
    }
    // An "entry time" that only holds dates while a separate exit column exists is fine; nothing else to do.
    return { map: map, how: how };
  }

  function detectOhlc(table) {
    var r = emptyMap(OHLC_FIELDS), map = r.map, how = r.how;
    var used = byAliases(table, OHLC_FIELDS.filter(function (f) { return f.key !== 'time2'; }), map, how);
    var normed = table.headers.map(norm);
    // Separate "Date" + "Time" columns (MetaTrader and many CSV exports)
    var timeOnlyCols = table.headers.map(function (_, i) { return i; }).filter(function (i) {
      return valueFits('timeonly', sampleValues(table, i, 50));
    });
    if (timeOnlyCols.length) {
      var dateCol = -1;
      for (var i = 0; i < normed.length; i++) {
        if (timeOnlyCols.indexOf(i) >= 0) continue;
        var vals = sampleValues(table, i, 50);
        if (vals.length && fractionOk(vals, function (v) { return isFinite(P.parseDate(v)); }) >= 0.8) { dateCol = i; break; }
      }
      if (dateCol >= 0) {
        map.time = dateCol; how.time = 'header';
        map.time2 = timeOnlyCols[0]; how.time2 = 'values';
      }
    }
    if (map.time < 0) {
      for (var j = 0; j < normed.length; j++) {
        if (used[j]) continue;
        var v2 = sampleValues(table, j, 50);
        if (v2.length && fractionOk(v2, function (v) { return isFinite(P.parseDate(v)); }) >= 0.8) { map.time = j; how.time = 'values'; break; }
      }
    }
    return { map: map, how: how };
  }

  return {
    TRADE_FIELDS: TRADE_FIELDS, OHLC_FIELDS: OHLC_FIELDS,
    detectTrades: detectTrades, detectOhlc: detectOhlc, norm: norm, sampleValues: sampleValues
  };
})();
