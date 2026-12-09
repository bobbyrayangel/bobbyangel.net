// Runs js/engine.js on pos.csv, receipts.csv and invoices.csv in the folder given
// and prints the results as JSON. Used by parity_test.py.
"use strict";
const fs = require("fs");
const path = require("path");
const TWM = require(path.join(__dirname, "..", "js", "engine.js"));
const dir = process.argv[2] || path.join(__dirname, "..");
const read = (f) => TWM.parseCSV(fs.readFileSync(path.join(dir, f), "utf8"));
const out = TWM.run(read("pos.csv"), read("receipts.csv"), read("invoices.csv"));
process.stdout.write(JSON.stringify(out.results.map((r) => ({
  invoice: r.invoice.invoice_number, status: r.status,
  issues: r.issues.map((i) => [i.code, i.reason, Math.round(i.amount * 100) / 100]),
}))));
