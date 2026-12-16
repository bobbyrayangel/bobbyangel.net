/*
 * engine.js: the three-way match rules, ported line for line from match.py.
 *
 * match.py is the reference. If a rule changes there, change it here too and
 * run tests/parity_test.py, which checks both engines give the same result on
 * the sample files.
 *
 * Works in the browser (window.TWM) and in Node (module.exports). No DOM access here.
 */
(function (root) {
  "use strict";

  // Same setting as match.py: 0.01 = 1% price tolerance.
  var PRICE_TOLERANCE = 0.01;

  // Columns each file must have (same names match.py reads).
  var COLUMNS = {
    pos: ["po_number", "vendor", "item", "unit", "qty_ordered", "unit_price", "coa_required"],
    receipts: ["po_number", "receipt_date", "qty_received", "lot_number", "coa_on_file"],
    invoices: ["invoice_number", "vendor", "po_number", "qty_billed", "unit_price", "invoice_total"]
  };

  var RULES = ["NO PO", "VENDOR", "PRICE", "QUANTITY", "NOT RECEIVED", "DUPLICATE", "NO CoA", "MATH"];

  // ---- formatting helpers that copy Python's output -------------------------
  function money(x) {
    // Python: f"${x:,.2f}"
    var neg = x < 0;
    var s = Math.abs(x).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    return (neg ? "-$" : "$") + s;
  }
  function g(x, grouped) {
    // Python: f"{x:g}" / f"{x:,g}" (6 significant digits, no trailing zeros)
    var n = Number(x.toPrecision(6));
    return grouped ? n.toLocaleString("en-US", { maximumFractionDigits: 6 }) : String(n);
  }
  function pct(x) {
    // Python: f"{x:+.1%}"
    var v = (x * 100).toFixed(1);
    return (x >= 0 ? "+" : "") + v + "%";
  }

  // ---- CSV ------------------------------------------------------------------
  // Header names from real exports vary: " PO Number ", "Qty-Received".
  // Make them lowercase snake_case so they match COLUMNS.
  function normalizeHeader(h) {
    return h.trim().toLowerCase()
      .replace(/[^a-z0-9]+/g, "_")
      .replace(/^_+|_+$/g, "");
  }

  // Small RFC 4180 reader: quoted fields, doubled quotes, CRLF or LF.
  function parseCSV(text) {
    var rows = [], row = [], field = "", i = 0, q = false;
    if (text.charCodeAt(0) === 0xfeff) i = 1; // skip BOM
    for (; i < text.length; i++) {
      var c = text[i];
      if (q) {
        if (c === '"') {
          if (text[i + 1] === '"') { field += '"'; i++; } else q = false;
        } else field += c;
      } else if (c === '"') q = true;
      else if (c === ",") { row.push(field); field = ""; }
      else if (c === "\n" || c === "\r") {
        if (c === "\r" && text[i + 1] === "\n") i++;
        row.push(field); rows.push(row); row = []; field = "";
      } else field += c;
    }
    if (field !== "" || row.length) { row.push(field); rows.push(row); }
    rows = rows.filter(function (r) { return r.some(function (v) { return v.trim() !== ""; }); });
    if (!rows.length) return [];
    var head = rows[0].map(normalizeHeader);
    return rows.slice(1).map(function (r) {
      var o = {};
      head.forEach(function (h, k) { o[h] = (r[k] == null ? "" : r[k]).trim(); });
      return o;
    });
  }

  // Check a loaded file has the columns and numbers the rules need.
  // match.py would stop with an error on bad input; here we say which row is wrong.
  function validate(kind, rows) {
    var errors = [];
    if (!rows.length) return ["The file has no data rows."];
    var missing = COLUMNS[kind].filter(function (c) { return !(c in rows[0]); });
    if (missing.length) {
      return ["Missing column(s): " + missing.join(", ") +
              ". Found: " + Object.keys(rows[0]).join(", ") + "."];
    }
    var nums = { pos: ["qty_ordered", "unit_price"], receipts: ["qty_received"],
                 invoices: ["qty_billed", "unit_price", "invoice_total"] }[kind];
    rows.forEach(function (r, i) {
      nums.forEach(function (c) {
        if (r[c] === "" || !isFinite(Number(r[c]))) errors.push("Row " + (i + 2) + ": " + c + " is not a number.");
      });
      if (kind === "pos" && Number(r.unit_price) === 0) errors.push("Row " + (i + 2) + ": unit_price can't be 0.");
    });
    return errors.slice(0, 8);
  }

  // ---- THE CORE LOGIC: same order and same rules as check_invoice() in match.py
  function checkInvoice(inv, posByNumber, receiptsByPo, seen, billedByPo) {
    var issues = [];
    var qty = Number(inv.qty_billed);
    var price = Number(inv.unit_price);
    var total = Number(inv.invoice_total);

    // DUPLICATE: same vendor + same invoice number already processed
    var key = inv.vendor + "\u0000" + inv.invoice_number;
    var isDuplicate = seen.has(key);
    if (isDuplicate) {
      issues.push(["DUPLICATE", "Invoice " + inv.invoice_number + " was already processed.", total]);
    }

    // MATH: total must equal qty x price (1 cent allowed for rounding)
    if (Math.abs(qty * price - total) > 0.01) {
      issues.push(["MATH", "Total " + money(total) + " doesn't equal " + g(qty) + " x " + money(price) + ".",
                   Math.abs(total - qty * price)]);
    }

    // NO PO: nothing else can be checked without the PO
    var po = Object.prototype.hasOwnProperty.call(posByNumber, inv.po_number) ? posByNumber[inv.po_number] : null;
    if (po === null) {
      issues.push(["NO PO", inv.po_number + " isn't on file. Purchase was never approved.", total]);
      return issues;
    }

    // VENDOR
    if (po.vendor !== inv.vendor) {
      issues.push(["VENDOR", po.po_number + " was issued to " + po.vendor + ".", total]);
    }

    // PRICE: more than 1% off the PO price, either way
    var poPrice = Number(po.unit_price);
    var diffPct = (price - poPrice) / poPrice;
    if (Math.abs(diffPct) > PRICE_TOLERANCE) {
      var extra = (price - poPrice) * qty;
      issues.push(["PRICE",
        "Billed " + money(price) + "/" + po.unit + " vs PO " + money(poPrice) + "/" + po.unit +
        " (" + pct(diffPct) + "). Difference: " + money(Math.abs(extra)) + ".",
        Math.abs(extra)]);
    }

    // QUANTITY / NOT RECEIVED: count earlier invoices on the same PO
    var receipts = receiptsByPo[po.po_number] || [];
    var received = receipts.reduce(function (s, r) { return s + Number(r.qty_received); }, 0);
    var earlier = billedByPo[po.po_number] || 0;
    var billedTotal = earlier + qty;

    if (!receipts.length) {
      issues.push(["NOT RECEIVED", "Nothing has been received against this PO.", total]);
    } else if (billedTotal > received && !isDuplicate) {
      var over = Math.min(billedTotal - received, qty) * price;
      var reason = earlier
        ? "Billed " + g(qty, true) + " here plus " + g(earlier, true) + " on earlier invoices = " + g(billedTotal, true) +
          ", but only " + g(received, true) + " received. Overbilled " + money(over) + "."
        : "Billed " + g(qty, true) + " but only " + g(received, true) + " received. Overbilled " + money(over) + ".";
      issues.push(["QUANTITY", reason, over]);
    }
    if (!isDuplicate) billedByPo[po.po_number] = billedTotal;

    // NO CoA: every delivery of a CoA item needs its certificate on file
    if (po.coa_required === "yes" && receipts.length &&
        !receipts.every(function (r) { return r.coa_on_file === "yes"; })) {
      var lots = receipts.map(function (r) { return r.lot_number; }).join(", ");
      issues.push(["NO CoA", "No certificate of analysis on file for lot " + lots + ".", 0]);
    }

    return issues;
  }

  // Same as run() in match.py, minus printing: returns results and totals.
  function run(pos, receipts, invoices) {
    var posByNumber = {};
    pos.forEach(function (p) { posByNumber[p.po_number] = p; });
    var receiptsByPo = {};
    receipts.forEach(function (r) { (receiptsByPo[r.po_number] = receiptsByPo[r.po_number] || []).push(r); });

    var seen = new Set(), billedByPo = {}, results = [];
    invoices.forEach(function (inv) {
      var issues = checkInvoice(inv, posByNumber, receiptsByPo, seen, billedByPo);
      seen.add(inv.vendor + "\u0000" + inv.invoice_number);
      results.push({ invoice: inv, status: issues.length ? "HOLD" : "READY TO PAY",
        issues: issues.map(function (x) { return { code: x[0], reason: x[1], amount: x[2] }; }) });
    });

    function sum(rows) { return rows.reduce(function (s, r) { return s + Number(r.invoice.invoice_total); }, 0); }
    var ready = results.filter(function (r) { return r.status === "READY TO PAY"; });
    var held = results.filter(function (r) { return r.status === "HOLD"; });
    var atRisk = held.reduce(function (s, r) {
      return s + r.issues.reduce(function (t, i) { return t + i.amount; }, 0);
    }, 0);
    return {
      results: results,
      totals: { checked: results.length, billed: sum(results), ready: ready.length, readyValue: sum(ready),
                held: held.length, heldValue: sum(held), atRisk: atRisk },
      posByNumber: posByNumber, receiptsByPo: receiptsByPo
    };
  }

  var api = { PRICE_TOLERANCE: PRICE_TOLERANCE, COLUMNS: COLUMNS, RULES: RULES, money: money,
              parseCSV: parseCSV, validate: validate, checkInvoice: checkInvoice, run: run };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.TWM = api;
})(typeof window !== "undefined" ? window : this);
