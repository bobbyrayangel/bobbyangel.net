/*
 * app.js: the page. All matching is done by engine.js (a port of match.py).
 * Every value from a CSV is written with textContent, never as HTML.
 */
(function () {
  "use strict";
  var TWM = window.TWM;
  var MAX_BYTES = 2 * 1024 * 1024;
  var MAX_ROWS = 5000;
  var SAMPLE = { pos: "/three-way-match/pos.csv", receipts: "/three-way-match/receipts.csv", invoices: "/three-way-match/invoices.csv" };

  var state = { data: null, out: null, source: "", approvals: {}, log: [], filter: "all", open: {} };

  // ---- small DOM helpers --------------------------------------------------
  function $(id) { return document.getElementById(id); }
  function el(tag, cls, text) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = text;
    return n;
  }
  function clear(n) { while (n.firstChild) n.removeChild(n.firstChild); }
  var money = TWM.money;
  function localTime() {
    // Local time like Python's datetime.now().isoformat(timespec="seconds")
    var d = new Date(), p = function (n) { return String(n).padStart(2, "0"); };
    return d.getFullYear() + "-" + p(d.getMonth() + 1) + "-" + p(d.getDate()) + "T" +
      p(d.getHours()) + ":" + p(d.getMinutes()) + ":" + p(d.getSeconds());
  }
  function plural(n, one, many) { return n + " " + (n === 1 ? one : many); }

  // ---- CSV download (guards against spreadsheet formula injection) ----------
  function cell(v) {
    var s = String(v == null ? "" : v);
    if (/^[=+\-@\t\r]/.test(s)) s = "'" + s;
    return /[",\r\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
  }
  function download(name, rows) {
    var text = rows.map(function (r) { return r.map(cell).join(","); }).join("\r\n") + "\r\n";
    var url = URL.createObjectURL(new Blob([text], { type: "text/csv;charset=utf-8" }));
    var a = el("a");
    a.href = url; a.download = name;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
  }

  // ---- load data --------------------------------------------------------------
  function loadSample() {
    $("src-name").textContent = "Loading sample data…";
    Promise.all(["pos", "receipts", "invoices"].map(function (k) {
      return fetch(SAMPLE[k], { cache: "no-cache" }).then(function (r) {
        if (!r.ok) throw new Error(SAMPLE[k] + " returned " + r.status);
        return r.text();
      });
    })).then(function (t) {
      use({ pos: TWM.parseCSV(t[0]), receipts: TWM.parseCSV(t[1]), invoices: TWM.parseCSV(t[2]) },
          "Sample data: a fictional supplement maker");
    }).catch(function (e) {
      $("src-name").textContent = "Could not load the sample data.";
      $("src-counts").textContent = e.message;
    });
  }

  function readFile(input) {
    return new Promise(function (resolve, reject) {
      var f = input.files && input.files[0];
      if (!f) return reject(new Error("Choose a file for " + input.previousElementSibling.textContent.toLowerCase() + "."));
      if (f.size > MAX_BYTES) return reject(new Error(f.name + " is larger than 2 MB."));
      var r = new FileReader();
      r.onload = function () { resolve(String(r.result)); };
      r.onerror = function () { reject(new Error("Could not read " + f.name + ".")); };
      r.readAsText(f);
    });
  }

  function runUploaded() {
    var errs = $("load-errors");
    clear(errs);
    var inputs = { pos: $("f-pos"), receipts: $("f-receipts"), invoices: $("f-invoices") };
    var names = { pos: "Purchase orders", receipts: "Receiving log", invoices: "Vendor invoices" };
    Promise.all(Object.keys(inputs).map(function (k) { return readFile(inputs[k]); })).then(function (t) {
      var data = { pos: TWM.parseCSV(t[0]), receipts: TWM.parseCSV(t[1]), invoices: TWM.parseCSV(t[2]) };
      var problems = [];
      Object.keys(data).forEach(function (k) {
        if (data[k].length > MAX_ROWS) problems.push(names[k] + ": more than " + MAX_ROWS + " rows.");
        TWM.validate(k, data[k]).forEach(function (m) { problems.push(names[k] + ": " + m); });
      });
      if (problems.length) { problems.forEach(function (m) { errs.appendChild(el("li", null, m)); }); return; }
      use(data, "Your files: " + [inputs.pos, inputs.receipts, inputs.invoices].map(function (i) { return i.files[0].name; }).join(", "));
      toggleLoader(false);
    }).catch(function (e) { errs.appendChild(el("li", null, e.message)); });
  }

  function use(data, source) {
    state.data = data;
    state.source = source;
    state.out = TWM.run(data.pos, data.receipts, data.invoices);
    state.approvals = {};
    state.log = [];
    state.open = {};
    render();
  }

  // ---- render -----------------------------------------------------------------
  function statusOf(i) {
    var r = state.out.results[i];
    return r.status === "HOLD" && state.approvals[i] ? "APPROVED" : r.status;
  }

  function render() {
    var d = state.data, o = state.out, t = o.totals;
    $("src-name").textContent = state.source;
    $("src-counts").textContent = plural(d.pos.length, "purchase order", "purchase orders") + " · " +
      plural(d.receipts.length, "receipt", "receipts") + " · " + plural(d.invoices.length, "invoice", "invoices");

    $("k-checked").textContent = t.checked;
    $("k-billed").textContent = money(t.billed) + " billed";
    $("k-ready").textContent = t.ready;
    $("k-ready-v").textContent = money(t.readyValue);
    $("k-held").textContent = t.held;
    var approved = Object.keys(state.approvals).length;
    $("k-held-v").textContent = money(t.heldValue) + (approved ? " · " + approved + " approved by reviewer" : "");
    $("k-risk").textContent = money(t.atRisk);

    $("fl-po").textContent = d.pos.length;
    $("fl-rc").textContent = d.receipts.length;
    $("fl-hold").textContent = t.held;
    $("fl-ready").textContent = t.ready;

    renderTable();
    renderCoa();
    renderMix();
    renderQueue();
    renderLog();
  }

  function pill(status) {
    var map = { "HOLD": ["hold", "On hold"], "READY TO PAY": ["ready", "Ready to pay"], "APPROVED": ["appr", "Approved"] };
    var m = map[status];
    return el("span", "pill " + m[0], m[1]);
  }

  function renderTable() {
    var body = $("inv-body");
    clear(body);
    var shown = 0;
    state.out.results.forEach(function (r, i) {
      var st = statusOf(i);
      if (state.filter !== "all" && state.filter !== st) return;
      shown++;
      var risk = r.issues.reduce(function (s, x) { return s + x.amount; }, 0);
      var tr = el("tr", "irow");
      var first = el("td", "num");
      if (r.issues.length) {
        var b = el("button", "rowbtn", r.invoice.invoice_number);
        b.type = "button";
        b.setAttribute("aria-expanded", state.open[i] ? "true" : "false");
        b.setAttribute("aria-controls", "why-" + i);
        b.addEventListener("click", function () { state.open[i] = !state.open[i]; renderTable(); });
        first.appendChild(b);
      } else first.textContent = r.invoice.invoice_number;
      tr.appendChild(first);
      tr.appendChild(el("td", null, r.invoice.vendor));
      tr.appendChild(el("td", "num", r.invoice.po_number));
      tr.appendChild(el("td", "num r", money(Number(r.invoice.invoice_total))));
      tr.appendChild(el("td", "num r" + (risk ? " neg" : " muted"), risk ? money(risk) : "—"));
      var s = el("td"); s.appendChild(pill(st)); tr.appendChild(s);
      body.appendChild(tr);
      if (r.issues.length && state.open[i]) {
        var why = el("tr", "why"); why.id = "why-" + i;
        var td = el("td"); td.colSpan = 6;
        var ul = el("ul");
        r.issues.forEach(function (x) {
          var li = el("li");
          li.appendChild(el("span", "code", x.code));
          li.appendChild(el("span", null, x.reason));
          ul.appendChild(li);
        });
        td.appendChild(ul);
        if (state.approvals[i]) td.appendChild(el("p", "small okt", "Approved: " + state.approvals[i].reason));
        why.appendChild(td);
        body.appendChild(why);
      }
    });
    if (!shown) {
      var tr0 = el("tr"), td0 = el("td", "muted", "No invoices in this view.");
      td0.colSpan = 6; tr0.appendChild(td0); body.appendChild(tr0);
    }
  }

  function renderCoa() {
    var o = state.out, gaps = [], ok = 0, all = 0;
    state.data.pos.forEach(function (p) {
      if (p.coa_required !== "yes") return;
      all++;
      var rc = o.receiptsByPo[p.po_number] || [];
      if (!rc.length) gaps.push({ p: p, why: "Not received yet" });
      else if (!rc.every(function (r) { return r.coa_on_file === "yes"; })) {
        gaps.push({ p: p, why: "Missing for lot " + rc.filter(function (r) { return r.coa_on_file !== "yes"; })
          .map(function (r) { return r.lot_number; }).join(", ") });
      } else ok++;
    });
    $("coa-ok").textContent = ok;
    $("coa-all").textContent = all;
    $("coa-bar").style.width = (all ? Math.round(ok / all * 100) : 100) + "%";
    var ul = $("coa-gaps");
    clear(ul);
    if (!gaps.length) { ul.appendChild(el("li", "muted small", "Every PO that needs a CoA has one on file.")); return; }
    gaps.forEach(function (gp) {
      var li = el("li");
      li.appendChild(el("strong", null, gp.p.item));
      li.appendChild(el("span", "num small muted", gp.p.po_number + " · " + gp.why));
      ul.appendChild(li);
    });
  }

  function renderMix() {
    var counts = {}, total = 0;
    state.out.results.forEach(function (r) {
      r.issues.forEach(function (x) { counts[x.code] = (counts[x.code] || 0) + 1; total++; });
    });
    $("mix-sub").textContent = plural(total, "exception", "exceptions") + " across " +
      plural(state.out.totals.held, "held invoice", "held invoices");
    var ul = $("mix");
    clear(ul);
    var max = Math.max.apply(null, TWM.RULES.map(function (k) { return counts[k] || 0; }).concat([1]));
    TWM.RULES.slice().sort(function (a, b) { return (counts[b] || 0) - (counts[a] || 0); }).forEach(function (k) {
      var li = el("li");
      li.appendChild(el("span", "code", k));
      var bar = el("span", "bar"); var fill = el("span");
      fill.style.width = Math.round((counts[k] || 0) / max * 100) + "%";
      bar.appendChild(fill); li.appendChild(bar);
      li.appendChild(el("span", "num", String(counts[k] || 0)));
      ul.appendChild(li);
    });
  }

  function renderQueue() {
    var q = $("queue");
    clear(q);
    var open = 0;
    state.out.results.forEach(function (r, i) {
      if (r.status !== "HOLD" || state.approvals[i]) return;
      open++;
      var art = el("article", "item");
      var top = el("div", "itop");
      top.appendChild(el("strong", "num", r.invoice.invoice_number));
      top.appendChild(el("span", "small muted", r.invoice.vendor + " · " + r.invoice.po_number + " · " + money(Number(r.invoice.invoice_total))));
      art.appendChild(top);
      var ul = el("ul");
      r.issues.forEach(function (x) {
        var li = el("li");
        li.appendChild(el("span", "code", x.code));
        li.appendChild(el("span", null, x.reason));
        ul.appendChild(li);
      });
      art.appendChild(ul);
      var form = el("div", "approve");
      var lab = el("label", "sr", "Reason to approve " + r.invoice.invoice_number);
      lab.htmlFor = "why-in-" + i;
      var inp = el("input");
      inp.type = "text"; inp.id = "why-in-" + i; inp.maxLength = 300;
      inp.placeholder = "Type a reason to approve (for example: vendor credit memo received)";
      inp.autocomplete = "off";
      var btn = el("button", "btn", "Approve");
      btn.type = "button"; btn.disabled = true;
      inp.addEventListener("input", function () { btn.disabled = !inp.value.trim(); });
      inp.addEventListener("keydown", function (e) { if (e.key === "Enter" && inp.value.trim()) btn.click(); });
      btn.addEventListener("click", function () {
        var reason = inp.value.trim();
        if (!reason) return;
        var entry = { time: localTime(), invoice: r.invoice.invoice_number,
          vendor: r.invoice.vendor, codes: r.issues.map(function (x) { return x.code; }).join(", "), reason: reason };
        state.approvals[i] = entry;
        state.log.push(entry);
        render();
      });
      form.appendChild(lab); form.appendChild(inp); form.appendChild(btn);
      art.appendChild(form);
      q.appendChild(art);
    });
    $("rev-count").textContent = open + " open";
    if (!open) q.appendChild(el("p", "muted", "No open holds."));
  }

  function renderLog() {
    var body = $("log-body");
    clear(body);
    if (!state.log.length) {
      var tr0 = el("tr"), td0 = el("td", "muted", "No approvals yet.");
      td0.colSpan = 5; tr0.appendChild(td0); body.appendChild(tr0); return;
    }
    state.log.forEach(function (e) {
      var tr = el("tr");
      [[e.time, "num"], [e.invoice, "num"], [e.vendor], [e.codes, "num"], [e.reason]].forEach(function (c) {
        tr.appendChild(el("td", c[1] || null, c[0]));
      });
      body.appendChild(tr);
    });
  }

  // ---- events -------------------------------------------------------------------
  function toggleLoader(show) {
    $("loader").hidden = !show;
    $("btn-load").setAttribute("aria-expanded", show ? "true" : "false");
    if (show) $("f-pos").focus();
  }
  $("btn-load").addEventListener("click", function () { toggleLoader($("loader").hidden); });
  $("btn-run").addEventListener("click", runUploaded);
  $("btn-sample").addEventListener("click", function () { toggleLoader(false); loadSample(); });
  $("btn-results").addEventListener("click", function () {
    if (!state.out) return;
    // Same columns as match_results.csv from match.py
    var rows = [["invoice_number", "vendor", "po_number", "invoice_total", "status", "issues"]];
    state.out.results.forEach(function (r) {
      rows.push([r.invoice.invoice_number, r.invoice.vendor, r.invoice.po_number, r.invoice.invoice_total, r.status,
        r.issues.map(function (x) { return x.code + ": " + x.reason; }).join(" | ")]);
    });
    download("match_results.csv", rows);
  });
  $("btn-log").addEventListener("click", function () {
    // Same columns match.py writes to approvals_log.csv, plus a header row
    var rows = [["timestamp", "invoice_number", "vendor", "rules", "reason"]];
    state.log.forEach(function (e) { rows.push([e.time, e.invoice, e.vendor, e.codes, e.reason]); });
    download("approvals_log.csv", rows);
  });
  Array.prototype.forEach.call(document.querySelectorAll(".chip"), function (c) {
    c.addEventListener("click", function () {
      state.filter = c.getAttribute("data-f");
      Array.prototype.forEach.call(document.querySelectorAll(".chip"), function (x) {
        x.setAttribute("aria-pressed", x === c ? "true" : "false");
      });
      if (state.out) renderTable();
    });
  });

  loadSample();
})();
